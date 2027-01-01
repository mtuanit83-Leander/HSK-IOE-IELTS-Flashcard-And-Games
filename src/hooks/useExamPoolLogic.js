// ============================================================================
// FILE: src/hooks/useExamPoolLogic.js
// NGUỒN GỐC: Tầng 5 (Hooks) — Phase 3 (Quản trị 6 Kho Đề, Sổ Đen & Kho Khảo thí)
// PHIÊN BẢN: Ver 1.1
// NGÀY GIỜ NÂNG CẤP: 01/01/2027 - 09:22 (GMT+7)
// NHIỆM VỤ: "Thủ kho" thống nhất điều phối đồng thời:
//           1. Toàn bộ 11/11 API Kho Khảo thí cũ (`fc_exam_pool`, `hybridRatio`,
//              `userExamHistory`, `handleAutoHarvestToPool`, Thu mua từ Game,
//              Nhập/Xuất Excel Kho cũ — Zero Breaking Changes với `AppContext`).
//           2. Cầu nối quản trị 6 Kho Đề Chuẩn (`QuestionBankStore`), Sổ Đen
//              Blacklist (`InstantDedupLedger`) & Excel/Sheets/GitHub I/O
//              (`QuestionBankExcelUtils`) cho `ExamPoolManagerModal (Ver 1.1)`.
//           3. Xuất hàm Pure JS `migrateLegacyExamPoolData(examPool)` (P3-7):
//              quét 2 lượt gom chuẩn `ielts_reading_passage` + câu con cùng
//              `passageGroup` thành `cocoon`, di cư sạch câu đơn sang `vocab` /
//              `sentence` / `cocoon` (`source: 'legacy'`, bỏ `_vi`, Idempotent 100%).
//           4. Lắng nghe sự kiện Web Standard `fc:qbank-updated` (P3-14, R06B=0)
//              để tự đồng bộ tức thì khi `LinkManagerModal` nạp dữ liệu mới.
// ============================================================================

import { useState, useEffect, useRef, useCallback } from 'react';
import * as XLSX from 'xlsx';
import { Utils } from '@/utils/helpers';
import { FcDB } from '@/services/db';
import { InstantDedupLedger } from '@/engines/bank/instantDedupLedger';
import { QuestionBankStore } from '@/engines/bank/questionBankStore';
import { QuestionBankExcelUtils } from '@/engines/bank/questionBankExcelUtils';

const QBANK_UPDATED_EVENT = 'fc:qbank-updated';
const CJK_CHAR_REGEX = /[\u4e00-\u9fff]/g;

/**
 * Chuẩn hóa ngôn ngữ hợp lệ (`'en'` hoặc `'zh'`, trả `null` nếu là `'vi'` cũ — [S17]).
 * @param {any} rawLang
 * @returns {'en' | 'zh' | null}
 */
const normalizeSupportedLang = (rawLang) => {
  const s = String(rawLang || '')
    .trim()
    .toLowerCase();
  if (s === 'en' || s.startsWith('en_')) return 'en';
  if (s === 'zh' || s === 'cn' || s.startsWith('zh_') || s.startsWith('hsk')) return 'zh';
  return null;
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
 * Lấy thông điệp lỗi chuỗi sạch.
 * @param {any} err
 * @returns {string}
 */
const getErrText = (err) =>
  err instanceof Error ? err.message : String(err || 'Lỗi không xác định');

// ============================================================================
// 1. TRẠM GÁC & CHÈN DỮ LIỆU KHO KHẢO THÍ CŨ (`fc_exam_pool` — BẢO TOÀN 100%)
// ============================================================================

/**
 * Kiểm định toàn vẹn dữ liệu cho Kho Khảo thí cũ (`fc_exam_pool`).
 * @param {any} itemObj
 * @param {string} qType
 * @returns {boolean}
 */
const validateQuestionData = (itemObj, qType) => {
  const c = itemObj?.content;
  if (!c) return false;

  const exp = c.explanation || c.analysis || c.hint || c.definition || '';
  if (!exp || String(exp).trim() === '') return false;

  const isOptionsType =
    qType.includes('multiple_choice') ||
    qType.includes('match') ||
    qType.includes('listening') ||
    qType.includes('image_quiz') ||
    qType.includes('pronunciation');

  if (isOptionsType) {
    if (!Array.isArray(c.options) || c.options.length < 3) return false;
    const hasCorrect = c.options.some(
      (opt) =>
        opt?.isCorrect === true || String(opt?.isCorrect || '').toLowerCase() === 'true'
    );
    if (!hasCorrect) return false;
    const termText = c.term || c.audioScript || c.passage || '';
    if (!termText || String(termText).trim() === '') return false;
  } else if (qType.includes('spot_mistake')) {
    if (!c.wrongSentence || !c.wrongWord || !c.correction) return false;
    if (!String(c.wrongSentence).toLowerCase().includes(String(c.wrongWord).toLowerCase())) {
      return false;
    }
  } else if (qType.includes('fill_blank')) {
    if (!c.displaySentence || !c.targetWord) return false;
    if (!String(c.displaySentence).includes('[__________]')) return false;
  } else if (qType.includes('odd_one_out')) {
    if (!Array.isArray(c.words) || c.words.length < 4 || !c.oddWord) return false;
  }

  return true;
};

/**
 * Phân bổ 1 câu hỏi vào cây 4 tầng `fc_exam_pool` kèm màng lọc trùng 70%.
 * @param {Record<string, any>} poolObj
 * @param {Record<string, any>} item
 * @param {string} lang
 * @param {string} level
 * @param {string} topic
 * @param {string} type
 * @returns {boolean}
 */
const insertIntoPool = (poolObj, item, lang, level, topic, type) => {
  if (!validateQuestionData(item, type)) return false;

  if (!poolObj[lang]) poolObj[lang] = {};
  if (!poolObj[lang][level]) poolObj[lang][level] = {};
  const safeTopic = topic || 'General';
  if (!poolObj[lang][level][safeTopic]) poolObj[lang][level][safeTopic] = {};
  if (!poolObj[lang][level][safeTopic][type]) {
    poolObj[lang][level][safeTopic][type] = [];
  }

  const targetArray = poolObj[lang][level][safeTopic][type];
  let isDup = false;
  let replaceIdx = -1;

  /** @param {any} content */
  const getCompareText = (content) => {
    if (!content) return '';
    if (content.wrongSentence) return content.wrongSentence;
    if (content.displaySentence) return content.displaySentence;
    if (Array.isArray(content.words)) return content.words.join(' ');
    if (content.audioScript) return content.audioScript;
    if (content.passage) return content.passage;
    return content.term || '';
  };

  const newItemText = getCompareText(item.content);

  for (let i = 0; i < targetArray.length; i += 1) {
    const existing = targetArray[i];
    if (existing.id && item.id && existing.id === item.id) {
      isDup = true;
      replaceIdx = i;
      break;
    }

    const existingText = getCompareText(existing.content);
    if (newItemText && existingText && Utils && Utils.calculateSimilarity) {
      if (Utils.calculateSimilarity(newItemText, existingText) >= 0.7) {
        isDup = true;
        break;
      }
    } else if (JSON.stringify(existing.content) === JSON.stringify(item.content)) {
      isDup = true;
      break;
    }
  }

  if (!isDup) {
    if (!item.id) {
      item.id = `ex_${type}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    }
    targetArray.push(item);
    return true;
  }
  if (replaceIdx !== -1) {
    targetArray[replaceIdx] = item;
    return true;
  }
  return false;
};

// ============================================================================
// 2. HÀM PURE JS DI CƯ KHO CŨ `fc_exam_pool` -> 6 KHO ĐỀ CHUẨN (2 LƯỢT P3-7)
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
 * @returns {{
 *   totalParsed: number,
 *   added: number,
 *   merged: number,
 *   skipped: number,
 *   byLang: Record<'en' | 'zh', { vocab: number, sentence: number, cocoon: number }>
 * }}
 */
export const migrateLegacyExamPoolData = (examPool) => {
  const summary = {
    totalParsed: 0,
    added: 0,
    merged: 0,
    skipped: 0,
    byLang: {
      en: { vocab: 0, sentence: 0, cocoon: 0 },
      zh: { vocab: 0, sentence: 0, cocoon: 0 }
    }
  };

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
              level,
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
        blankSentence: String(c.displaySentence || '').trim(),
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

    // Câu trắc nghiệm hoặc dạng hỗn hợp -> phân loại theo độ dài (Câu dài vs Từ vựng)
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

  // Nạp O(N) toàn bộ các rổ hợp lệ sang `QuestionBankStore` với `source: 'legacy'`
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

  return summary;
};

// ============================================================================
// 3. HOOK QUẢN TRỊ KHO ĐỀ THỐNG NHẤT (`useExamPoolLogic` Ver 1.1)
// ============================================================================

/**
 * Hook quản lý cả Kho Khảo thí cũ (`fc_exam_pool` — 11/11 API cũ) lẫn
 * Trung tâm 6 Kho Đề Chuẩn (`QuestionBankStore` + `InstantDedupLedger` + Excel/Sheets).
 * @param {Record<string, any>} [core]
 * @param {{ showToast?: (msg: string, type?: string) => void }} [callbacks={}]
 */
export const useExamPoolLogic = function (core, callbacks = {}) {
  const { showToast } = callbacks || {};

  const notify = useCallback(
    /** @param {string} msg @param {string} [type='success'] */
    (msg, type = 'success') => {
      if (typeof showToast === 'function') {
        showToast(msg, type);
      } else if (
        typeof window !== 'undefined' &&
        typeof window.globalShowToast === 'function'
      ) {
        window.globalShowToast(msg, type);
      }
    },
    [showToast]
  );

  // --- 1. STATE KHO KHẢO THÍ CŨ + ĐỒNG BỘ 6 KHO ĐỀ CHUẨN ---
  const [examPool, setExamPool] = useState(/** @type {Record<string, any>} */ ({}));
  const [hybridRatio, setHybridRatio] = useState(70);
  const [userExamHistory, setUserExamHistory] = useState(/** @type {any[]} */ ([]));
  const [isPoolLoading, setIsPoolLoading] = useState(false);
  const [bankRevision, setBankRevision] = useState(0);

  /** @type {import('react').MutableRefObject<any[]>} */
  const harvestQueueRef = useRef([]);
  const isProcessingHarvestRef = useRef(false);

  // --- 2. KHỞI TẠO INDEXEDDB + HYDRATE 6 KHO ĐỀ & 2 SỔ TAY + LẮNG NGHE SỰ KIỆN P3-14 ---
  const refreshQuestionBanks = useCallback(async (targetLang = undefined) => {
    try {
      const langs = targetLang ? [targetLang] : ['en', 'zh'];
      await Promise.all(
        langs.flatMap((l) => [
          InstantDedupLedger.ensureHydrated(l),
          QuestionBankStore.ensureAllHydrated(l)
        ])
      );
      setBankRevision((v) => v + 1);
    } catch (err) {
      console.warn('[useExamPoolLogic] refreshQuestionBanks warning:', getErrText(err));
    }
  }, []);

  useEffect(() => {
    if (core?.isDbReady && FcDB) {
      FcDB.get('fc_exam_pool').then((data) => {
        if (data && typeof data === 'object') setExamPool(data);
      });
      FcDB.get('fc_exam_ratio').then((data) => {
        if (data !== undefined && data !== null) setHybridRatio(Number(data));
      });
      FcDB.get('fc_user_exam_history').then((data) => {
        if (Array.isArray(data)) setUserExamHistory(data);
      });
      refreshQuestionBanks();
    }
  }, [core?.isDbReady, refreshQuestionBanks]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onBankUpdated = () => {
      setBankRevision((v) => v + 1);
    };
    window.addEventListener(QBANK_UPDATED_EVENT, onBankUpdated);
    return () => window.removeEventListener(QBANK_UPDATED_EVENT, onBankUpdated);
  }, []);

  // --- 3. TIỆN ÍCH LƯU TRỮ & HÀNG ĐỢI THU HOẠCH KHO KHẢO THÍ CŨ ---
  const savePoolToDB = useCallback(async (newPool) => {
    setExamPool(newPool);
    if (FcDB) await FcDB.set('fc_exam_pool', newPool);
  }, []);

  const handleRatioChange = useCallback(async (newRatio) => {
    const num = Number(newRatio);
    setHybridRatio(num);
    if (FcDB) await FcDB.set('fc_exam_ratio', num);
  }, []);

  const handleClearPool = useCallback(async () => {
    await savePoolToDB({});
    if (FcDB) await FcDB.set('fc_user_exam_history', []);
    setUserExamHistory([]);
    notify('Đã làm rỗng Kho Khảo thí cũ và Sổ luân hồi!', 'success');
  }, [savePoolToDB, notify]);

  const processHarvestQueue = useCallback(async () => {
    if (isProcessingHarvestRef.current || harvestQueueRef.current.length === 0) return;
    isProcessingHarvestRef.current = true;
    try {
      let currentPool = {};
      if (FcDB) {
        const dbData = await FcDB.get('fc_exam_pool');
        if (dbData && typeof dbData === 'object') currentPool = dbData;
      }
      let hasChanges = false;
      while (harvestQueueRef.current.length > 0) {
        const { item, lang, level, topic, type } = harvestQueueRef.current.shift();
        if (insertIntoPool(currentPool, item, lang, level, topic, type)) {
          hasChanges = true;
        }
      }
      if (hasChanges) {
        setExamPool(currentPool);
        if (FcDB) await FcDB.set('fc_exam_pool', currentPool);
      }
    } catch (e) {
      console.error('[ExamPool] Harvest Queue Error:', e);
    } finally {
      isProcessingHarvestRef.current = false;
      if (harvestQueueRef.current.length > 0) processHarvestQueue();
    }
  }, []);

  const handleAutoHarvestToPool = useCallback(
    (item, lang, level, topic, type) => {
      harvestQueueRef.current.push({ item, lang, level, topic, type });
      processHarvestQueue();
    },
    [processHarvestQueue]
  );

  // --- 4. THU MUA TỪ MINI-GAME & NHẬP/XUẤT EXCEL KHO KHẢO THÍ CŨ ---
  const handleImportFromMiniGame = useCallback(
    (file) => {
      if (!file) return;
      setIsPoolLoading(true);
      const reader = new FileReader();
      reader.onload = async (evt) => {
        try {
          const wb = XLSX.read(evt?.target?.result, { type: 'binary' });
          let addedCount = 0;
          const currentPool = { ...examPool };

          for (let i = 0; i < wb.SheetNames.length; i += 1) {
            const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[i]], { header: 1 });
            if (rows.length < 2) continue;

            for (let r = 1; r < rows.length; r += 1) {
              const row = /** @type {any[]} */ (rows[r]);
              if (!Array.isArray(row) || row.length < 11) continue;

              const term = String(row[0] || '').trim();
              if (!term) continue;
              const definition = String(row[2] || '').trim();
              const analysis = String(row[3] || '').trim();
              const example = String(row[5] || '').trim();
              const pos = String(row[7] || '').trim();
              const topic = String(row[8] || 'General').trim();
              const hasGrammarCol = row.length >= 12;
              const levelCode = String(row[hasGrammarCol ? 10 : 9] || 'en_level_4').trim();
              const langCode = String(row[hasGrammarCol ? 11 : 10] || 'en').trim();

              /** @type {Record<string, any>} */
              let questionContent = {};
              let qType = 'ioe_multiple_choice';

              if (pos === 'Spot Mistake') {
                qType = 'ioe_spot_mistake';
                questionContent = {
                  wrongSentence: term,
                  wrongWord: '',
                  correction: definition,
                  explanation: analysis
                };
                if (example.includes('Câu hoàn chỉnh:')) {
                  const cleanWords = example.replace('Câu hoàn chỉnh:', '').trim().split(' ');
                  const origWords = term.split(' ');
                  for (let w = 0; w < origWords.length; w += 1) {
                    if (origWords[w] !== cleanWords[w]) {
                      questionContent.wrongWord = origWords[w];
                      break;
                    }
                  }
                }
              } else if (pos === 'Fill Blank') {
                qType = 'ioe_fill_blank';
                questionContent = { displaySentence: term, targetWord: definition, hint: analysis };
              } else if (pos === 'Odd One Out') {
                qType = 'ioe_odd_one_out';
                questionContent = {
                  words: term.split(' • '),
                  oddWord: definition,
                  explanation: analysis
                };
              } else {
                questionContent = { term, definition, analysis, example };
              }

              const newItem = {
                id: `ex_${qType}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                content: questionContent,
                timestamp: Date.now()
              };
              if (insertIntoPool(currentPool, newItem, langCode, levelCode, topic, qType)) {
                addedCount += 1;
              }
            }
          }

          if (addedCount > 0) {
            await savePoolToDB(currentPool);
            notify(`Đã nạp thành công ${addedCount} câu hỏi từ Mini-Game!`, 'success');
          } else {
            notify('Không tìm thấy dữ liệu hợp lệ hoặc tất cả đã bị loại bỏ.', 'warning');
          }
        } catch (err) {
          notify('Lỗi đọc file: ' + getErrText(err), 'error');
        } finally {
          setIsPoolLoading(false);
        }
      };
      reader.readAsBinaryString(file);
    },
    [examPool, savePoolToDB, notify]
  );

  const handleExportExamPoolToExcel = useCallback(() => {
    /** @type {any[]} */
    const flatData = [];
    Object.keys(examPool).forEach((lang) => {
      Object.keys(examPool[lang] || {}).forEach((level) => {
        Object.keys(examPool[lang][level] || {}).forEach((topic) => {
          Object.keys(examPool[lang][level][topic] || {}).forEach((type) => {
            const items = examPool[lang][level][topic][type] || [];
            items.forEach((item) => {
              const c = item.content || {};
              const termText =
                c.term ||
                c.displaySentence ||
                c.wrongSentence ||
                (Array.isArray(c.words) ? c.words.join(' • ') : '') ||
                c.audioScript ||
                c.passage ||
                '';
              let defText =
                c.definition || c.targetWord || c.correction || c.oddWord || c.correctAnswer || '';

              if (Array.isArray(c.options)) {
                const correctOpt = c.options.find(
                  (o) => o?.isCorrect === true || String(o?.isCorrect || '').toLowerCase() === 'true'
                );
                if (correctOpt) defText = correctOpt.text;
              }

              flatData.push({
                ID: item.id,
                Language: lang,
                Level: level,
                Topic: topic,
                Type: type,
                Question_Term: termText,
                Correct_Answer: defText,
                Options_JSON: c.options ? JSON.stringify(c.options) : '',
                Explanation: c.explanation || c.analysis || c.hint || c.definition || '',
                AudioScript: c.audioScript || '',
                PassageId: c.passageGroup || '',
                Timestamp: item.timestamp || ''
              });
            });
          });
        });
      });
    });

    if (flatData.length === 0) {
      notify('Kho Khảo thí cũ đang trống rỗng!', 'warning');
      return;
    }

    const ws = XLSX.utils.json_to_sheet(flatData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Exam_Master_Pool');
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    XLSX.writeFile(wb, `Exam_Harvest_Pool_${dateStr}.xlsx`);
    notify('Đã tải xuống file Kho Khảo thí cũ thành công!', 'success');
  }, [examPool, notify]);

  const handleImportFromExcel = useCallback(
    (file) => {
      if (!file) return;
      setIsPoolLoading(true);
      const reader = new FileReader();
      reader.onload = async (evt) => {
        try {
          const wb = XLSX.read(evt?.target?.result, { type: 'binary' });
          let addedCount = 0;
          const currentPool = { ...examPool };
          const sheetName = wb.SheetNames.includes('Exam_Master_Pool')
            ? 'Exam_Master_Pool'
            : wb.SheetNames[0];
          const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1 });

          if (rows.length < 2) {
            throw new Error('File trống hoặc không đúng định dạng chuẩn của Kho Khảo thí.');
          }

          const headers = /** @type {any[]} */ (rows[0]).map((h) => String(h || '').trim());
          const getCol = (/** @type {string} */ name) => headers.indexOf(name);
          const cols = {
            id: getCol('ID'),
            lang: getCol('Language'),
            level: getCol('Level'),
            topic: getCol('Topic'),
            type: getCol('Type'),
            term: getCol('Question_Term'),
            ans: getCol('Correct_Answer'),
            opts: getCol('Options_JSON'),
            exp: getCol('Explanation'),
            audio: getCol('AudioScript'),
            passage: getCol('PassageId'),
            timestamp: getCol('Timestamp')
          };

          if (cols.lang === -1 || cols.level === -1 || cols.type === -1) {
            throw new Error('File bị khuyết cột bắt buộc (Language, Level, Type).');
          }

          for (let r = 1; r < rows.length; r += 1) {
            const row = /** @type {any[]} */ (rows[r]);
            if (!Array.isArray(row) || row.length === 0) continue;

            const langCode = String(row[cols.lang] || '').trim();
            const levelCode = String(row[cols.level] || '').trim();
            const topic = String(row[cols.topic] || 'General').trim();
            const qType = String(row[cols.type] || '').trim();
            if (!langCode || !levelCode || !qType) continue;

            const id = cols.id !== -1 ? String(row[cols.id] || '') : '';
            const termText = cols.term !== -1 ? String(row[cols.term] || '') : '';
            const ansText = cols.ans !== -1 ? String(row[cols.ans] || '') : '';
            const expText = cols.exp !== -1 ? String(row[cols.exp] || '') : '';
            const audioText = cols.audio !== -1 ? String(row[cols.audio] || '') : '';
            const passageId = cols.passage !== -1 ? String(row[cols.passage] || '') : '';

            /** @type {any[]} */
            let optsArr = [];
            if (cols.opts !== -1 && row[cols.opts]) {
              try {
                optsArr = JSON.parse(String(row[cols.opts]));
              } catch {
                optsArr = [];
              }
            }
            if (Array.isArray(optsArr) && optsArr.length > 0 && ansText) {
              let foundCorrect = false;
              optsArr.forEach((o) => {
                if (o && o.text === ansText) {
                  o.isCorrect = true;
                  foundCorrect = true;
                } else if (o) {
                  o.isCorrect = false;
                }
              });
              if (!foundCorrect && optsArr[0]) {
                optsArr[0].text = ansText;
                optsArr[0].isCorrect = true;
              }
            }

            /** @type {Record<string, any>} */
            let content = {};
            if (qType === 'ioe_spot_mistake') {
              content = { wrongSentence: termText, correction: ansText, explanation: expText, wrongWord: ansText };
            } else if (qType === 'ioe_fill_blank') {
              content = { displaySentence: termText, targetWord: ansText, hint: expText };
            } else if (qType === 'ioe_odd_one_out') {
              content = { words: termText.split(' • '), oddWord: ansText, explanation: expText };
            } else if (qType === 'ioe_listening') {
              content = { audioScript: audioText, term: termText, options: optsArr, explanation: expText };
            } else if (qType === 'ielts_reading_passage') {
              content = { passage: termText, passageGroup: passageId };
            } else {
              content = { term: termText, definition: ansText, options: optsArr, explanation: expText, passageGroup: passageId };
            }

            const newItem = {
              id: id || `ex_${qType}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
              content,
              timestamp:
                cols.timestamp !== -1 && row[cols.timestamp]
                  ? Number(row[cols.timestamp])
                  : Date.now()
            };
            if (insertIntoPool(currentPool, newItem, langCode, levelCode, topic, qType)) {
              addedCount += 1;
            }
          }

          if (addedCount > 0) {
            await savePoolToDB(currentPool);
            notify(`Đã nhập thành công ${addedCount} câu hỏi từ Excel Kho cũ!`, 'success');
          } else {
            notify('Không có thay đổi mới nào được ghi nhận.', 'warning');
          }
        } catch (err) {
          notify('Lỗi đọc file: ' + getErrText(err), 'error');
        } finally {
          setIsPoolLoading(false);
        }
      };
      reader.readAsBinaryString(file);
    },
    [examPool, savePoolToDB, notify]
  );

  // --- 5. CẦU NỐI QUẢN TRỊ 6 KHO ĐỀ CHUẨN, SỔ ĐEN & DI CƯ 1-CHẠM (PHASE 3) ---
  const getBankMatrix = useCallback((lang) => QuestionBankStore.getMatrixStats(lang), []);
  const getBankStats = useCallback((lang) => QuestionBankStore.getStats(lang), []);
  const getBankItems = useCallback(
    (lang, bankType) => QuestionBankStore.getBankItems(lang, bankType),
    []
  );
  const getBlacklistEntries = useCallback((lang) => InstantDedupLedger.getBlacklist(lang), []);

  const handleDownloadBankTemplate = useCallback(
    (lang, bankType) => {
      try {
        const res = QuestionBankExcelUtils.downloadBankTemplate(lang, bankType);
        notify(`Đã tải mẫu ${res.fileName} (${res.count} dòng mẫu)!`, 'success');
      } catch (err) {
        notify('Lỗi tải mẫu Excel: ' + getErrText(err), 'error');
      }
    },
    [notify]
  );

  const handleExportStandardBank = useCallback(
    async (lang, bankType) => {
      setIsPoolLoading(true);
      try {
        const res = await QuestionBankExcelUtils.exportBankToExcel(lang, bankType);
        notify(`Đã xuất ${res.fileName} (${res.count} dòng dữ liệu)!`, 'success');
      } catch (err) {
        notify('Lỗi xuất Excel Kho Đề: ' + getErrText(err), 'error');
      } finally {
        setIsPoolLoading(false);
      }
    },
    [notify]
  );

  const handleImportBankFile = useCallback(
    async (file, lang, bankType) => {
      if (!file) return null;
      setIsPoolLoading(true);
      try {
        const res = await QuestionBankExcelUtils.importBankFromFile(file, lang, bankType);
        setBankRevision((v) => v + 1);
        notify(
          `Đã nhập ${res.fileName}: +${res.added} mới, ${res.merged} cập nhật, ${res.skipped} bỏ qua.`,
          res.added > 0 || res.merged > 0 ? 'success' : 'warning'
        );
        return res;
      } catch (err) {
        notify('Lỗi nhập tệp Kho Đề: ' + getErrText(err), 'error');
        return null;
      } finally {
        setIsPoolLoading(false);
      }
    },
    [notify]
  );

  const handleImportBankUrl = useCallback(
    async (url, lang, bankType) => {
      setIsPoolLoading(true);
      try {
        const res = await QuestionBankExcelUtils.importBankFromUrl(url, lang, bankType);
        setBankRevision((v) => v + 1);
        notify(
          `Tải từ ${res.providerLabel}: +${res.added} mới, ${res.merged} cập nhật, ${res.skipped} bỏ qua.`,
          res.added > 0 || res.merged > 0 ? 'success' : 'warning'
        );
        return res;
      } catch (err) {
        notify('Lỗi tải Link Kho Đề: ' + getErrText(err), 'error');
        return null;
      } finally {
        setIsPoolLoading(false);
      }
    },
    [notify]
  );

  const handleRemoveBankItem = useCallback(
    (lang, bankType, itemId, withBlacklist = false) => {
      const ok = withBlacklist
        ? QuestionBankStore.removeAndBlacklist(lang, bankType, itemId, 'admin_deleted')
        : QuestionBankStore.removeItemOnly(lang, bankType, itemId);
      if (ok) {
        setBankRevision((v) => v + 1);
        notify(
          withBlacklist ? 'Đã xóa câu khỏi Kho và đưa vào Sổ Đen!' : 'Đã xóa câu hỏi khỏi Kho Đề!',
          'success'
        );
      }
      return ok;
    },
    [notify]
  );

  const handleClearStandardBank = useCallback(
    (lang, bankType) => {
      const cleared = QuestionBankStore.clearBank(lang, bankType);
      setBankRevision((v) => v + 1);
      notify(`Đã làm rỗng kho (${cleared} bản ghi đã xóa)!`, 'success');
      return cleared;
    },
    [notify]
  );

  const handleRestoreBlacklistHash = useCallback(
    (lang, exactHash) => {
      const ok = InstantDedupLedger.removeFromBlacklist(lang, exactHash);
      if (ok) {
        setBankRevision((v) => v + 1);
        notify('Đã khôi phục mã băm khỏi Sổ Đen Blacklist!', 'success');
      }
      return ok;
    },
    [notify]
  );

  const handleClearBlacklist = useCallback(
    (lang) => {
      const count = InstantDedupLedger.clearBlacklist(lang);
      setBankRevision((v) => v + 1);
      notify(`Đã dọn sạch Sổ Đen (${count} mục đã gỡ)!`, 'success');
      return count;
    },
    [notify]
  );

  const handleMigrateLegacyPool = useCallback(async () => {
    setIsPoolLoading(true);
    try {
      await refreshQuestionBanks();
      const res = migrateLegacyExamPoolData(examPool);
      setBankRevision((v) => v + 1);
      notify(
        `Di cư hoàn tất: +${res.added} câu mới, ${res.merged} đã đồng bộ, ${res.skipped} bỏ qua.`,
        res.added > 0 ? 'success' : 'info'
      );
      return res;
    } catch (err) {
      notify('Lỗi di cư Kho cũ: ' + getErrText(err), 'error');
      return null;
    } finally {
      setIsPoolLoading(false);
    }
  }, [examPool, refreshQuestionBanks, notify]);

  return {
    // 11/11 API Kho Khảo thí cũ (Zero Breaking Changes)
    examPool,
    hybridRatio,
    userExamHistory,
    setUserExamHistory,
    isPoolLoading,
    handleRatioChange,
    handleClearPool,
    handleImportFromMiniGame,
    handleExportExamPoolToExcel,
    handleImportFromExcel,
    handleAutoHarvestToPool,
    // API Trung tâm 6 Kho Đề Chuẩn & Sổ Đen Blacklist (Phase 3)
    bankRevision,
    refreshQuestionBanks,
    getBankMatrix,
    getBankStats,
    getBankItems,
    getBlacklistEntries,
    handleDownloadBankTemplate,
    handleExportStandardBank,
    handleImportBankFile,
    handleImportBankUrl,
    handleRemoveBankItem,
    handleClearStandardBank,
    handleRestoreBlacklistHash,
    handleClearBlacklist,
    handleMigrateLegacyPool
  };
};

export const Block6_8_useExamPoolLogic = useExamPoolLogic;

if (typeof window !== 'undefined') {
  /** @type {any} */ (window).Block6_8_useExamPoolLogic = useExamPoolLogic;
  /** @type {any} */ (window).useExamPoolLogic = useExamPoolLogic;
}

export default useExamPoolLogic;