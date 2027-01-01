// ============================================================================
// FILE: src/engines/bank/questionBankLegacyMigrator.js
// NGUỒN GỐC: Tầng 4 (Engines/Bank) — Phương án 2 (Hợp nhất Kho AI & Kho Cũ)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 01/01/2027 - 18:05 (GMT+7)
// NHIỆM VỤ: Bộ di cư Pure JS (0 React, 0 DOM, 0 export default -> Knip = 0)
//           chuyển đổi toàn bộ dữ liệu lịch sử về 6 Kho Đề Chuẩn
//           (`QuestionBankStore`, `source: 'legacy'`):
//           1. `migrateLegacyExamPoolData(examPool)`: Bảo toàn 100% thuật toán
//              quét 2 lượt gom chuẩn `ielts_reading_passage` + câu con cùng
//              `passageGroup` sang `cocoon`, di cư sạch câu đơn sang
//              `vocab` / `sentence` / `cocoon`.
//           2. `migrateLegacyHarvestPoolData(aiHarvestPool)`: Di cư 1-chạm kho
//              AI cũ (`fc_ai_harvest_pool`) hỗ trợ Dual-Format (Pre-4C Raw Game
//              Object & Post-4C 12-Col Harvest Payload), tái tạo `fullSentence`
//              khớp 1:1 `exactHash` với bản Auto-Vault, dùng thuật toán Diff
//              Prefix-Suffix đa ngôn ngữ (`extractDiffSpan`) cho `spot_mistake`
//              EN/ZH, bóc `grammar_type` (`Tier: LOW/MID/HIGH`), lọc sạch `[S17]`
//              (`vi`), Non-Destructive, Blacklist-safe và Idempotent 100%.
// ============================================================================

import { toCanonicalHarvestLevelKey } from '../../utils/aiRuntimeUtils.js';
import { QuestionBankStore } from './questionBankStore.js';

const CJK_CHAR_REGEX = /[\u4e00-\u9fff]/g;
const FLEXIBLE_BLANK_REGEX = /\[\s*_{2,}\s*\]|_{3,}/g;
const DEFAULT_BLANK = '[__________]';
const WORD_CHAR_EN_REGEX = /[a-zA-Z0-9']/;
const EDGE_PUNCT_TRIM_REGEX = /^[.,!?;:()[\]"'“”‘’。，！？；：（）【】]+|[.,!?;:()[\]"'“”‘’。，！？；：（）【】]+$/g;

// ============================================================================
// 1. TIỆN ÍCH CHUẨN HÓA NGÔN NGỮ, TIER, EXAMPLE & DIFF PREFIX-SUFFIX EN/ZH
// ============================================================================

/**
 * Tạo đối tượng tổng kết kết quả di cư chuẩn hóa.
 * @returns {{
 *   totalParsed: number,
 *   added: number,
 *   merged: number,
 *   skipped: number,
 *   byLang: Record<'en' | 'zh', { vocab: number, sentence: number, cocoon: number }>
 * }}
 */
const createEmptyMigrationSummary = () => ({
  totalParsed: 0,
  added: 0,
  merged: 0,
  skipped: 0,
  byLang: {
    en: { vocab: 0, sentence: 0, cocoon: 0 },
    zh: { vocab: 0, sentence: 0, cocoon: 0 }
  }
});

/**
 * Chuẩn hóa ngôn ngữ hợp lệ (`'en'` hoặc `'zh'`, trả `null` nếu là `'vi'` cũ — [S17]).
 * @param {any} rawLang
 * @returns {'en' | 'zh' | null}
 */
const normalizeSupportedLang = (rawLang) => {
  const s = String(rawLang || '')
    .trim()
    .toLowerCase();
  if (!s) return null;
  if (s === 'vi' || s.startsWith('vi_') || s.startsWith('vi-')) return null;
  if (s === 'en' || s.startsWith('en_') || s.startsWith('en-')) return 'en';
  if (
    s === 'zh' ||
    s === 'cn' ||
    s.startsWith('zh_') ||
    s.startsWith('zh-') ||
    s.startsWith('cn_') ||
    s.startsWith('hsk')
  ) {
    return 'zh';
  }
  return null;
};

/**
 * Kiểm tra chuỗi thuộc nhóm tiếng Việt cũ cần loại bỏ theo luật [S17].
 * @param {any} rawVal
 * @returns {boolean}
 */
const isDeprecatedViMarker = (rawVal) => {
  const s = String(rawVal || '')
    .trim()
    .toLowerCase();
  return s === 'vi' || s.startsWith('vi_') || s.startsWith('vi-');
};

/**
 * Kiểm tra câu đơn dài phù hợp phân loại sang Kho `sentence` thay vì `vocab`.
 * @param {string} text
 * @param {'en' | 'zh'} lang
 * @returns {boolean}
 */
const isLongSentenceText = (text, lang) => {
  const clean = String(text || '').trim();
  if (!clean) return false;
  if (lang === 'zh') {
    const cjk = clean.match(CJK_CHAR_REGEX);
    return Boolean(cjk && cjk.length >= 8);
  }
  return clean.split(/\s+/).filter(Boolean).length >= 5;
};

/**
 * Chuẩn hóa mọi biến thể lỗ trống về chuẩn `[__________]`.
 * @param {any} rawText
 * @returns {string}
 */
const normalizeBlankText = (rawText) => {
  const clean = String(rawText || '').trim();
  if (!clean) return '';
  return clean.replace(FLEXIBLE_BLANK_REGEX, DEFAULT_BLANK);
};

/**
 * Tách `Câu hoàn chỉnh` và `Bản dịch` / `Nghĩa` từ cột `example` dạng 12 cột Post-4C.
 * @param {any} rawExample
 * @returns {{ cleanSentence: string, translation: string }}
 */
const parseHarvestExampleMeta = (rawExample) => {
  const text = String(rawExample || '').trim();
  if (!text) return { cleanSentence: '', translation: '' };

  let cleanSentence = '';
  let translation = '';
  const segments = text.split('|').map((seg) => seg.trim()).filter(Boolean);

  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    if (/^câu hoàn chỉnh\s*:/i.test(seg)) {
      cleanSentence = seg.replace(/^câu hoàn chỉnh\s*:/i, '').trim();
    } else if (/^(?:bản dịch|dịch nghĩa|nghĩa)\s*:/i.test(seg)) {
      translation = seg.replace(/^(?:bản dịch|dịch nghĩa|nghĩa)\s*:/i, '').trim();
    }
  }

  return { cleanSentence, translation };
};

/**
 * Giải mã mảng hoặc chuỗi `grammar_type` (VD: `["Thì quá khứ đơn", "Tier: HIGH"]`)
 * để tách chuẩn `contentTier` (`low` | `middle` | `high`) và `grammarLabel`.
 * @param {any} rawGrammarType
 * @param {any} [explicitTier]
 * @returns {{ contentTier: 'low' | 'middle' | 'high', grammarLabel: string }}
 */
const parseGrammarMeta = (rawGrammarType, explicitTier = '') => {
  /** @type {'low' | 'middle' | 'high'} */
  let contentTier = 'middle';
  let grammarLabel = '';

  const tierRaw = String(explicitTier || '')
    .trim()
    .toLowerCase();
  if (tierRaw === 'low' || tierRaw === 'middle' || tierRaw === 'high') {
    contentTier = tierRaw;
  } else if (tierRaw === 'mid') {
    contentTier = 'middle';
  }

  const tokens = Array.isArray(rawGrammarType)
    ? rawGrammarType.map((t) => String(t || '').trim()).filter(Boolean)
    : String(rawGrammarType || '')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    const tierMatch = tok.match(/^tier\s*:\s*(low|mid|middle|high)$/i);
    if (tierMatch) {
      const m = tierMatch[1].toLowerCase();
      contentTier = m === 'low' ? 'low' : m === 'high' ? 'high' : 'middle';
      continue;
    }
    if (!grammarLabel && !/^(?:ai|auto|general|harvested)$/i.test(tok)) {
      grammarLabel = tok;
    }
  }

  return { contentTier, grammarLabel };
};

/**
 * Thuật toán Diff Prefix-Suffix đa ngôn ngữ EN/ZH (`O(L)`):
 * So khớp tiền tố chung dài nhất và hậu tố chung dài nhất giữa `wrongText` và `cleanText`
 * để trích xuất chính xác `wrongWord` (hỗ trợ cả đơn từ EN, cụm đa từ EN và câu ZH không dấu cách).
 * @param {string} wrongText
 * @param {string} cleanText
 * @param {'en' | 'zh'} lang
 * @returns {string}
 */
const extractDiffSpan = (wrongText, cleanText, lang) => {
  const wrong = String(wrongText || '')
    .replace(/\s+/g, ' ')
    .trim();
  const clean = String(cleanText || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!wrong || !clean || wrong === clean) return '';

  const minLen = Math.min(wrong.length, clean.length);
  let prefixLen = 0;
  while (prefixLen < minLen && wrong[prefixLen] === clean[prefixLen]) {
    prefixLen += 1;
  }

  // Với Tiếng Anh, lùi điểm cắt tiền tố về ranh giới từ để không cắt giữa từ (VD: walk[ed] vs walk[ing])
  if (lang === 'en' && prefixLen > 0 && prefixLen < minLen) {
    while (
      prefixLen > 0 &&
      WORD_CHAR_EN_REGEX.test(wrong[prefixLen - 1]) &&
      (WORD_CHAR_EN_REGEX.test(wrong[prefixLen]) || WORD_CHAR_EN_REGEX.test(clean[prefixLen]))
    ) {
      prefixLen -= 1;
    }
  }

  let suffixLen = 0;
  const maxSuffix = minLen - prefixLen;
  while (
    suffixLen < maxSuffix &&
    wrong[wrong.length - 1 - suffixLen] === clean[clean.length - 1 - suffixLen]
  ) {
    suffixLen += 1;
  }

  // Với Tiếng Anh, lùi điểm cắt hậu tố về ranh giới từ để giữ trọn cụm khác biệt
  if (lang === 'en' && suffixLen > 0) {
    while (suffixLen > 0) {
      const wIdx = wrong.length - suffixLen;
      const cIdx = clean.length - suffixLen;
      const cutsWrongWord =
        wIdx > prefixLen &&
        WORD_CHAR_EN_REGEX.test(wrong[wIdx - 1]) &&
        WORD_CHAR_EN_REGEX.test(wrong[wIdx]);
      const cutsCleanWord =
        cIdx > prefixLen &&
        WORD_CHAR_EN_REGEX.test(clean[cIdx - 1]) &&
        WORD_CHAR_EN_REGEX.test(clean[cIdx]);
      if (cutsWrongWord || cutsCleanWord) {
        suffixLen -= 1;
      } else {
        break;
      }
    }
  }

  const rawSpan = wrong.slice(prefixLen, wrong.length - suffixLen).trim();
  const trimmedSpan = rawSpan.replace(EDGE_PUNCT_TRIM_REGEX, '').trim();
  const candidate = trimmedSpan || rawSpan;

  if (candidate && wrongText.toLowerCase().includes(candidate.toLowerCase())) {
    return candidate;
  }

  // Fallback an toàn nếu hai câu lệch nhau quá lớn
  if (lang === 'en') {
    const wWords = wrong.split(' ');
    const cWords = clean.split(' ');
    for (let i = 0; i < wWords.length; i += 1) {
      if (wWords[i] !== cWords[i]) {
        return wWords[i].replace(EDGE_PUNCT_TRIM_REGEX, '').trim() || wWords[i];
      }
    }
  }
  return '';
};

/**
 * Nạp O(N) toàn bộ các rổ đã gom theo `en`/`zh` x `vocab`/`sentence`/`cocoon`
 * vào `QuestionBankStore` với `source: 'legacy'` (Non-Destructive & Blacklist-safe).
 * @param {Record<'en' | 'zh', { vocab: any[], sentence: any[], cocoon: any[] }>} buckets
 * @param {ReturnType<typeof createEmptyMigrationSummary>} summary
 */
const flushMigrationBuckets = (buckets, summary) => {
  (['en', 'zh']).forEach((l) => {
    const lang = /** @type {'en' | 'zh'} */ (l);
    (['vocab', 'sentence', 'cocoon']).forEach((bt) => {
      const bankType = /** @type {'vocab' | 'sentence' | 'cocoon'} */ (bt);
      const list = buckets[lang][bankType];
      if (list.length === 0) return;

      summary.totalParsed += list.length;
      const res = QuestionBankStore.saveBatch(lang, bankType, list, {
        source: 'legacy'
      });
      summary.added += res.added;
      summary.merged += res.merged;
      summary.skipped += res.skipped;
      summary.byLang[lang][bankType] += res.added;
    });
  });
};

// ============================================================================
// 2. DI CƯ KHO KHẢO THÍ CŨ `fc_exam_pool` -> 6 KHO ĐỀ CHUẨN (QUÉT 2 LƯỢT)
// ============================================================================

/**
 * Chuyển 1 câu con thuộc nhóm `passageGroup` sang cấu trúc câu con của Tổ Kén `cocoon`.
 * @param {Record<string, any>} item
 * @param {string} qType
 * @returns {Record<string, any> | null}
 */
const mapLegacyChildToCocoonQuestion = (item, qType) => {
  const c = item?.content;
  if (!c || typeof c !== 'object') return null;

  const lowerType = String(qType || '').toLowerCase();
  const prompt = String(c.term || c.displaySentence || c.question || '').trim();
  if (!prompt) return null;

  const explanation = String(c.explanation || c.analysis || c.hint || '').trim();
  if (lowerType.includes('fill_blank')) {
    const answer = String(c.targetWord || c.definition || '').trim();
    if (!answer) return null;
    return { type: 'fill_blank', prompt, answer, distractors: [], explanation };
  }

  if (lowerType.includes('tfng')) {
    const answer = String(c.correctAnswer || c.definition || 'True').trim();
    return { type: 'tfng', prompt, answer, distractors: [], explanation };
  }

  if (Array.isArray(c.options) && c.options.length > 0) {
    return {
      type: 'mcq',
      prompt,
      answer: String(c.correctAnswer || c.definition || '').trim(),
      options: c.options,
      explanation
    };
  }

  const answer = String(c.correctAnswer || c.definition || '').trim();
  if (!answer) return null;
  return {
    type: 'mcq',
    prompt,
    answer,
    distractors: Array.isArray(c.distractors) ? c.distractors : [],
    explanation
  };
};

/**
 * Di cư 1-chạm toàn bộ dữ liệu hợp lệ từ Kho Khảo thí cũ (`fc_exam_pool`) sang
 * 6 Kho Đề Chuẩn (`QuestionBankStore`, `source: 'legacy'`):
 * - Bỏ qua tuyệt đối khóa tiếng Việt cũ (`vi` — [S17]).
 * - **Lượt 1:** Gom `ielts_reading_passage` + mọi câu con cùng `passageGroup` -> `cocoon`.
 * - **Lượt 2:** Ánh xạ mọi câu đơn còn lại sang đúng `vocab` / `sentence` / `cocoon`.
 * - **Idempotent 100%:** Bấm di cư lặp lại lần 2 cho `added: 0` (khử trùng qua `exactHash`).
 *
 * @param {Record<string, any> | null | undefined} examPool
 * @returns {ReturnType<typeof createEmptyMigrationSummary>}
 */
export const migrateLegacyExamPoolData = (examPool) => {
  const summary = createEmptyMigrationSummary();
  if (!examPool || typeof examPool !== 'object' || Array.isArray(examPool)) {
    return summary;
  }

  /** @type {Record<'en' | 'zh', { vocab: any[], sentence: any[], cocoon: any[] }>} */
  const buckets = {
    en: { vocab: [], sentence: [], cocoon: [] },
    zh: { vocab: [], sentence: [], cocoon: [] }
  };

  /** @type {Array<{ lang: 'en' | 'zh', level: string, topic: string, type: string, item: Record<string, any>, uid: string }>} */
  const flatEntries = [];
  let seq = 0;

  Object.entries(examPool).forEach(([rawLang, langObj]) => {
    const lang = normalizeSupportedLang(rawLang);
    if (!lang || !langObj || typeof langObj !== 'object') return;

    Object.entries(langObj).forEach(([level, levelObj]) => {
      if (!levelObj || typeof levelObj !== 'object') return;
      const canonicalLevel = toCanonicalHarvestLevelKey(level, lang);
      Object.entries(levelObj).forEach(([topic, topicObj]) => {
        if (!topicObj || typeof topicObj !== 'object') return;
        Object.entries(topicObj).forEach(([qType, items]) => {
          if (!Array.isArray(items)) return;
          for (let i = 0; i < items.length; i += 1) {
            const it = items[i];
            if (!it || typeof it !== 'object' || !it.content) continue;
            seq += 1;
            flatEntries.push({
              lang,
              level: canonicalLevel,
              topic: topic || 'General',
              type: String(qType || '').trim(),
              item: it,
              uid: String(it.id || `legacy_${seq}`)
            });
          }
        });
      });
    });
  });

  if (flatEntries.length === 0) return summary;

  // ---- LƯỢT 1: GOM ĐOẠN VĂN `ielts_reading_passage` + CÂU CON CÙNG `passageGroup` ----
  /** @type {Map<string, Record<string, any>>} */
  const passageMap = new Map();
  /** @type {Set<string>} */
  const consumedUids = new Set();

  for (let i = 0; i < flatEntries.length; i += 1) {
    const entry = flatEntries[i];
    const c = entry.item.content;
    const isPassageNode =
      entry.type.toLowerCase() === 'ielts_reading_passage' ||
      (typeof c.passage === 'string' && c.passage.trim().length > 0 && !c.term);
    if (!isPassageNode) continue;

    const pGroup = String(c.passageGroup || entry.uid).trim();
    const mapKey = `${entry.lang}::${pGroup}`;
    if (!passageMap.has(mapKey)) {
      passageMap.set(mapKey, {
        id: `leg_coc_${pGroup}`,
        lang: entry.lang,
        level: entry.level,
        topic: entry.topic,
        originGame: 'reading',
        passageTitle: String(c.title || c.passageTitle || '').trim(),
        passageText: String(c.passage || c.passageText || '').trim(),
        passageTranslation: String(c.translation || c.passageTranslation || '').trim(),
        questions: [],
        source: 'legacy'
      });
    }
    consumedUids.add(entry.uid);
  }

  for (let i = 0; i < flatEntries.length; i += 1) {
    const entry = flatEntries[i];
    if (consumedUids.has(entry.uid)) continue;
    const pGroup = String(entry.item.content?.passageGroup || '').trim();
    if (!pGroup) continue;

    const mapKey = `${entry.lang}::${pGroup}`;
    const targetCocoon = passageMap.get(mapKey);
    if (!targetCocoon) continue;

    const mappedChild = mapLegacyChildToCocoonQuestion(entry.item, entry.type);
    if (mappedChild) {
      targetCocoon.questions.push(mappedChild);
      consumedUids.add(entry.uid);
    }
  }

  passageMap.forEach((cocoon) => {
    if (cocoon.passageText && Array.isArray(cocoon.questions) && cocoon.questions.length > 0) {
      buckets[/** @type {'en' | 'zh'} */ (cocoon.lang)].cocoon.push(cocoon);
    }
  });

  // ---- LƯỢT 2: ÁNH XẠ CÁC CÂU ĐƠN CÒN LẠI SANG VOCAB / SENTENCE / COCOON ----
  for (let i = 0; i < flatEntries.length; i += 1) {
    const entry = flatEntries[i];
    if (consumedUids.has(entry.uid)) continue;

    const { lang, level, topic, type, item } = entry;
    const c = item.content;
    const t = type.toLowerCase();
    const baseMeta = {
      id: item.id || undefined,
      level,
      topic,
      contentTier: 'middle',
      source: 'legacy'
    };

    if (t.includes('listening') || c.audioScript) {
      const script = String(c.audioScript || c.passage || '').trim();
      const child = mapLegacyChildToCocoonQuestion(item, 'mcq');
      if (script && child) {
        buckets[lang].cocoon.push({
          ...baseMeta,
          originGame: 'listening',
          passageText: script,
          passageTranslation: String(c.translation || '').trim(),
          questions: [child]
        });
      }
      continue;
    }

    if (t.includes('fill_blank')) {
      buckets[lang].sentence.push({
        ...baseMeta,
        originType: 'fill_blank',
        blankSentence: normalizeBlankText(c.displaySentence),
        targetWord: String(c.targetWord || '').trim(),
        distractors: Array.isArray(c.distractors) ? c.distractors : [],
        translation: String(c.hint || c.translation || '').trim(),
        explanation: String(c.explanation || c.analysis || '').trim()
      });
      continue;
    }

    if (t.includes('spot_mistake')) {
      buckets[lang].sentence.push({
        ...baseMeta,
        originType: 'spot_mistake',
        wrongSentence: String(c.wrongSentence || '').trim(),
        wrongWord: String(c.wrongWord || '').trim(),
        targetWord: String(c.correction || c.targetWord || '').trim(),
        translation: String(c.translation || '').trim(),
        explanation: String(c.explanation || c.analysis || '').trim()
      });
      continue;
    }

    if (t.includes('scramble')) {
      buckets[lang].sentence.push({
        ...baseMeta,
        originType: 'scramble',
        fullSentence: String(c.term || c.fullSentence || '').trim(),
        translation: String(c.definition || c.translation || '').trim(),
        explanation: String(c.explanation || c.analysis || '').trim()
      });
      continue;
    }

    if (t.includes('odd_one_out')) {
      buckets[lang].vocab.push({
        ...baseMeta,
        subType: 'odd_one_out',
        target: String(c.oddWord || '').trim(),
        words: Array.isArray(c.words) ? c.words : [],
        explanation: String(c.explanation || c.analysis || '').trim()
      });
      continue;
    }

    if (t.includes('pronunciation')) {
      buckets[lang].vocab.push({
        ...baseMeta,
        subType: 'pronunciation',
        target: String(c.target || c.term || '').trim(),
        options: Array.isArray(c.options) ? c.options : [],
        words: Array.isArray(c.words) ? c.words : [],
        phonetics: Array.isArray(c.phonetics) ? c.phonetics : [],
        explanation: String(c.explanation || c.analysis || '').trim()
      });
      continue;
    }

    if (t.includes('image_quiz')) {
      buckets[lang].vocab.push({
        ...baseMeta,
        subType: 'image_quiz',
        target: String(c.term || c.target || '').trim(),
        definition: String(c.definition || '').trim(),
        imageKeyword: String(c.imageKeyword || c.image || '').trim(),
        options: Array.isArray(c.options) ? c.options : [],
        explanation: String(c.explanation || c.analysis || '').trim()
      });
      continue;
    }

    const termStr = String(c.term || '').trim();
    if (!termStr) continue;

    if (isLongSentenceText(termStr, lang)) {
      buckets[lang].sentence.push({
        ...baseMeta,
        originType: 'sentence_mcq',
        fullSentence: termStr,
        translation: String(c.definition || '').trim(),
        options: Array.isArray(c.options) ? c.options : [],
        explanation: String(c.explanation || c.analysis || '').trim()
      });
    } else {
      buckets[lang].vocab.push({
        ...baseMeta,
        subType: 'vocab_mcq',
        target: termStr,
        definition: String(c.definition || '').trim(),
        options: Array.isArray(c.options) ? c.options : [],
        explanation: String(c.explanation || c.analysis || '').trim()
      });
    }
  }

  flushMigrationBuckets(buckets, summary);
  return summary;
};

// ============================================================================
// 3. DI CƯ KHO AI TỰ SINH CŨ `fc_ai_harvest_pool` -> 6 KHO ĐỀ CHUẨN (DUAL-FORMAT)
// ============================================================================

/**
 * Chuẩn hóa câu con bên trong tổ kén của `fc_ai_harvest_pool` (nếu có).
 * @param {Record<string, any>} q
 * @returns {Record<string, any> | null}
 */
const normalizeHarvestCocoonChild = (q) => {
  if (!q || typeof q !== 'object') return null;
  const prompt = String(q.prompt || q.question || q.term || q.displaySentence || '').trim();
  const answer = String(q.answer || q.correctAnswer || q.targetWord || q.definition || '').trim();
  if (!prompt || !answer) return null;

  const rawType = String(q.type || 'mcq').toLowerCase();
  const type =
    rawType === 'tfng' || rawType.includes('true')
      ? 'tfng'
      : rawType.includes('fill')
        ? 'fill_blank'
        : 'mcq';

  return {
    type,
    prompt,
    answer,
    ...(Array.isArray(q.options) && q.options.length > 0 ? { options: q.options } : {}),
    distractors: Array.isArray(q.distractors) ? q.distractors : [],
    explanation: String(q.explanation || q.analysis || '').trim()
  };
};

/**
 * Di cư 1-chạm toàn bộ dữ liệu hợp lệ từ Kho AI Tự Sinh cũ (`fc_ai_harvest_pool`)
 * sang 6 Kho Đề Chuẩn (`QuestionBankStore`, `source: 'legacy'`):
 * - Hỗ trợ song song cả **Thế hệ Pre-4C** (Raw Game Object) lẫn **Thế hệ Post-4C**
 *   (Payload 12 cột có `term`, `definition`, `partOfSpeech`, `grammar_type`, `example`).
 * - Tái tạo `fullSentence` chính xác từ lỗ trống để **khớp 1:1 `exactHash`** với bản
 *   AI Auto-Vault, tránh sinh bản sao kép hỏng.
 * - Dùng `extractDiffSpan` (Diff Prefix-Suffix EN/ZH) tách chính xác `wrongWord` cho
 *   `spot_mistake` cả trên Tiếng Anh cụm đa từ lẫn Tiếng Trung không khoảng trắng.
 * - Lọc sạch `[S17]` (`vi` / `vi_level_*`), tôn trọng Blacklist, Non-Destructive & Idempotent 100%.
 *
 * @param {Record<string, any> | null | undefined} aiHarvestPool
 * @returns {ReturnType<typeof createEmptyMigrationSummary>}
 */
export const migrateLegacyHarvestPoolData = (aiHarvestPool) => {
  const summary = createEmptyMigrationSummary();
  if (!aiHarvestPool || typeof aiHarvestPool !== 'object' || Array.isArray(aiHarvestPool)) {
    return summary;
  }

  /** @type {Record<'en' | 'zh', { vocab: any[], sentence: any[], cocoon: any[] }>} */
  const buckets = {
    en: { vocab: [], sentence: [], cocoon: [] },
    zh: { vocab: [], sentence: [], cocoon: [] }
  };

  Object.entries(aiHarvestPool).forEach(([rawLevelKey, items]) => {
    if (!Array.isArray(items) || items.length === 0) return;

    // Lọc cứng mọi khóa cấp độ tiếng Việt cũ ([S17])
    if (isDeprecatedViMarker(rawLevelKey)) {
      summary.skipped += items.length;
      return;
    }

    const levelLang = normalizeSupportedLang(rawLevelKey);

    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (!item || typeof item !== 'object') {
        summary.skipped += 1;
        continue;
      }

      if (isDeprecatedViMarker(item.language) || isDeprecatedViMarker(item.level)) {
        summary.skipped += 1;
        continue;
      }

      const lang = levelLang || normalizeSupportedLang(item.language || item.level);
      if (!lang) {
        summary.skipped += 1;
        continue;
      }

      const canonicalLevel = toCanonicalHarvestLevelKey(item.level || rawLevelKey, lang);
      const { contentTier, grammarLabel } = parseGrammarMeta(
        item.grammar_type,
        item.contentTier
      );
      const parsedEx = parseHarvestExampleMeta(item.example);
      const posHint = String(item.partOfSpeech || item.originType || item.subType || '')
        .trim()
        .toLowerCase();
      const rawText = String(
        item.displaySentence || item.wrongSentence || item.term || ''
      ).trim();
      const rawAns = String(
        item.targetWord || item.correction || item.oddWord || item.definition || ''
      ).trim();

      const baseMeta = {
        level: canonicalLevel,
        topic: String(item.topic || 'General').trim() || 'General',
        contentTier,
        ...(grammarLabel ? { grammarLabel } : {}),
        ...(item.grammarTopicId ? { grammarTopicId: String(item.grammarTopicId).trim() } : {}),
        source: 'legacy'
      };

      // ---- NHÁNH 1: SPOT MISTAKE (Pre-4C hoặc Post-4C 12 cột) ----
      const isSpotMistake =
        Boolean(item.wrongSentence && (item.correction || item.targetWord)) ||
        posHint.includes('spot');
      if (isSpotMistake) {
        const wrongSentence = String(item.wrongSentence || item.term || '').trim();
        const targetWord = String(
          item.correction || item.targetWord || item.definition || ''
        ).trim();
        let fullSentence = String(item.fullSentence || parsedEx.cleanSentence || '').trim();
        let wrongWord = String(item.wrongWord || '').trim();

        if (!wrongWord && wrongSentence && fullSentence) {
          wrongWord = extractDiffSpan(wrongSentence, fullSentence, lang);
        }
        if (!fullSentence && wrongSentence && wrongWord && targetWord) {
          fullSentence = wrongSentence.includes(wrongWord)
            ? wrongSentence.replace(wrongWord, targetWord)
            : wrongSentence;
        }

        if (!wrongSentence || !targetWord) {
          summary.skipped += 1;
          continue;
        }

        buckets[lang].sentence.push({
          ...baseMeta,
          originType: 'spot_mistake',
          fullSentence: fullSentence || wrongSentence,
          wrongSentence,
          wrongWord,
          targetWord,
          translation: String(item.translation || item.hint || parsedEx.translation || '').trim(),
          explanation: String(item.explanation || item.analysis || '').trim()
        });
        continue;
      }

      // ---- NHÁNH 2: FILL BLANK (Pre-4C hoặc Post-4C 12 cột — Khớp 1:1 exactHash Auto-Vault) ----
      const hasBlankInText = FLEXIBLE_BLANK_REGEX.test(rawText);
      FLEXIBLE_BLANK_REGEX.lastIndex = 0;
      const isFillBlank = (posHint.includes('fill') || hasBlankInText) && Boolean(rawAns);
      if (isFillBlank) {
        const blankSentence = normalizeBlankText(
          item.displaySentence || item.blankSentence || item.term
        );
        const targetWord = String(item.targetWord || item.definition || '').trim();
        if (!blankSentence.includes(DEFAULT_BLANK) || !targetWord) {
          summary.skipped += 1;
          continue;
        }

        // Tái tạo `fullSentence` trực tiếp từ lỗ trống để khớp 1:1 `exactHash` với bản Auto-Vault
        const reconstructedFull = blankSentence.replace(DEFAULT_BLANK, targetWord);
        const cleanExistingFull = String(item.fullSentence || '').trim();
        const fullSentence =
          cleanExistingFull && !cleanExistingFull.includes(DEFAULT_BLANK)
            ? cleanExistingFull
            : reconstructedFull;

        buckets[lang].sentence.push({
          ...baseMeta,
          originType: 'fill_blank',
          fullSentence,
          blankSentence,
          targetWord,
          distractors: Array.isArray(item.distractors) ? item.distractors : [],
          translation: String(item.translation || item.hint || parsedEx.translation || '').trim(),
          explanation: String(item.explanation || item.analysis || '').trim()
        });
        continue;
      }

      // ---- NHÁNH 3: ODD ONE OUT ----
      const isOddOneOut =
        Boolean(Array.isArray(item.words) && item.words.length >= 4 && item.oddWord) ||
        (posHint.includes('odd') && rawText.includes('•'));
      if (isOddOneOut) {
        const words =
          Array.isArray(item.words) && item.words.length >= 4
            ? item.words.map((w) => String(w || '').trim()).filter(Boolean)
            : rawText
                .split(/\s*[•|]\s*/)
                .map((w) => w.trim())
                .filter(Boolean);
        const target = String(item.oddWord || item.target || item.definition || '').trim();
        if (words.length < 4 || !target) {
          summary.skipped += 1;
          continue;
        }
        const distractors = words
          .filter((w) => w.toLowerCase() !== target.toLowerCase())
          .slice(0, 3);

        buckets[lang].vocab.push({
          ...baseMeta,
          subType: 'odd_one_out',
          target,
          words: words.slice(0, 4),
          distractors,
          definition: String(item.hint || parsedEx.translation || '').trim(),
          explanation: String(item.explanation || item.analysis || '').trim()
        });
        continue;
      }

      // ---- NHÁNH 4: PRONUNCIATION ----
      const isPronunciation =
        posHint.includes('pron') ||
        (rawText.includes('•') && /\*[^*]+\*/.test(rawText));
      if (isPronunciation) {
        const words =
          Array.isArray(item.words) && item.words.length >= 4
            ? item.words.map((w) => String(w || '').trim()).filter(Boolean)
            : rawText
                .split(/\s*[•|]\s*/)
                .map((w) => w.trim())
                .filter(Boolean);
        const target = String(item.target || item.definition || words[0] || '').trim();
        if (!target) {
          summary.skipped += 1;
          continue;
        }
        const distractors =
          words.length >= 4
            ? words.filter((w) => w.toLowerCase() !== target.toLowerCase()).slice(0, 3)
            : Array.isArray(item.distractors)
              ? item.distractors
              : [];
        const phonetics = Array.isArray(item.phonetics)
          ? item.phonetics
          : String(item.pronunciation || '').includes('|')
            ? String(item.pronunciation)
                .split('|')
                .map((p) => p.trim())
                .filter(Boolean)
            : [];

        buckets[lang].vocab.push({
          ...baseMeta,
          subType: 'pronunciation',
          target,
          words: words.length >= 4 ? words.slice(0, 4) : [],
          distractors,
          phonetics,
          pronunciation: String(item.pronunciation || '').trim(),
          explanation: String(item.explanation || item.analysis || '').trim()
        });
        continue;
      }

      // ---- NHÁNH 5: COCOON (READING / LISTENING CÓ ĐOẠN VĂN + CÂU HỎI CON) ----
      const passageText = String(item.passage || item.passageText || item.audioScript || '').trim();
      if (passageText && Array.isArray(item.questions) && item.questions.length > 0) {
        const mappedQuestions = item.questions
          .map(normalizeHarvestCocoonChild)
          .filter(Boolean);
        if (mappedQuestions.length > 0) {
          buckets[lang].cocoon.push({
            ...baseMeta,
            originGame: item.audioScript ? 'listening' : 'reading',
            passageTitle: String(item.passageTitle || item.title || '').trim(),
            passageText,
            passageTranslation: String(
              item.passageTranslation || item.translation || parsedEx.translation || ''
            ).trim(),
            questions: mappedQuestions
          });
          continue;
        }
      }

      // ---- NHÁNH 6: PURE AI CONTENT (SCRAMBLE / SENTENCE MCQ / VOCAB MCQ) ----
      const primaryText = String(item.displaySentence || item.term || '').trim();
      if (!primaryText) {
        summary.skipped += 1;
        continue;
      }

      const isSentenceItem =
        posHint.includes('scramble') ||
        posHint.includes('sentence') ||
        isLongSentenceText(primaryText, lang);

      if (isSentenceItem) {
        buckets[lang].sentence.push({
          ...baseMeta,
          originType: posHint.includes('scramble') ? 'scramble' : 'sentence_mcq',
          fullSentence: primaryText,
          translation: String(
            item.translation || item.definition || item.hint || parsedEx.translation || ''
          ).trim(),
          ...(Array.isArray(item.options) && item.options.length > 0 ? { options: item.options } : {}),
          distractors: Array.isArray(item.distractors) ? item.distractors : [],
          explanation: String(item.explanation || item.analysis || '').trim()
        });
      } else {
        buckets[lang].vocab.push({
          ...baseMeta,
          subType: posHint.includes('image') ? 'image_quiz' : 'vocab_mcq',
          target: primaryText,
          definition: String(item.definition || item.targetWord || '').trim(),
          pronunciation: String(item.pronunciation || '').trim(),
          imageKeyword: String(item.imageKeyword || item.image || '').trim(),
          partOfSpeech: String(item.partOfSpeech || '').trim(),
          ...(Array.isArray(item.options) && item.options.length > 0 ? { options: item.options } : {}),
          distractors: Array.isArray(item.distractors) ? item.distractors : [],
          explanation: String(item.explanation || item.analysis || '').trim()
        });
      }
    }
  });

  flushMigrationBuckets(buckets, summary);
  return summary;
};