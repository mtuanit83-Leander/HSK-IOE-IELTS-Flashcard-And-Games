// ============================================================================
// FILE 15a: src/services/audio/ttsTextUtils.js
// NGUỒN GỐC: Tầng 2 - Tách từ backgroundAudioEngine.js Ver 2.0 (Sóng 3 - Đợt 3A)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 10/12/2026 - 05:56 (GMT+7)
// NHIỆM VỤ: Mô-đun Pure JS (0 DOM, 0 Side-Effects) chuyên trách:
//           1. Danh mục & bộ phân giải Giọng Phát nền cố định Phương án 1
//              (`BG_VOICE_PRESETS`, `DEFAULT_BG_VOICE_BY_LANG`, `resolveBgVoicePreset`)
//              — giữ nguyên khóa cứng 1 giọng duy nhất (Google / Baidu / System),
//              loại bỏ hoàn toàn Youdao khỏi mặc định.
//           2. Bộ chuẩn hóa ngôn ngữ thuần ngoại ngữ ('en' | 'zh', R06A = 0),
//              làm sạch chuỗi TTS (`sanitizeTtsText`), lọc bỏ dịch tiếng Việt &
//              Pinyin chú thích trong câu ví dụ (`extractForeignExampleText`) và
//              cắt đoạn tự nhiên (`splitTextIntoChunks`).
//           3. Bộ dựng URL khóa cứng 1 giọng (`buildWorkerEndpointUrl`,
//              `buildStickyVoiceCandidates`) cho Cloudflare Worker TTS & MP3.
// ============================================================================

const HANZI_REGEX = /[\u4e00-\u9fff]/;

// Dấu thanh & ký tự nguyên âm đặc trưng tiếng Việt (dùng để lọc bỏ phần dịch nghĩa trong card.example)
const VIETNAMESE_CHAR_REGEX =
  /[àáảãạăắằẳẵặâấầẩẫậđèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵ]/i;

// Ngưỡng cắt đoạn văn bản dài an toàn cho nguồn Google / Baidu / Worker MP3
export const MAX_TTS_CHUNK_LEN = 150;

/**
 * @typedef {Object} BgVoicePreset
 * @property {string} id
 * @property {'en' | 'zh'} lang
 * @property {string} label
 * @property {'google' | 'baidu' | 'system'} provider
 * @property {string} [regionCode]
 */

/**
 * @typedef {Object} VoiceCandidate
 * @property {string} url
 * @property {'worker' | 'mp3'} mode
 * @property {string} label
 * @property {string} [cacheKey]
 */

// ============================================================================
// 1. DANH SÁCH GIỌNG PHÁT NỀN CỐ ĐỊNH (PHƯƠNG ÁN 1 — GỠ BỎ YOUDAO KHỎI MẶC ĐỊNH)
// ============================================================================

/** @type {Record<'en' | 'zh', BgVoicePreset[]>} */
export const BG_VOICE_PRESETS = {
  en: [
    {
      id: 'google_en_us',
      lang: 'en',
      label: 'Google US English (Anh - Mỹ · Mặc định)',
      provider: 'google',
      regionCode: 'en-US'
    },
    {
      id: 'google_en_gb',
      lang: 'en',
      label: 'Google UK English (Anh - Anh)',
      provider: 'google',
      regionCode: 'en-GB'
    },
    {
      id: 'google_en_au',
      lang: 'en',
      label: 'Google AU English (Anh - Úc)',
      provider: 'google',
      regionCode: 'en-AU'
    },
    {
      id: 'baidu_en',
      lang: 'en',
      label: 'Baidu English (Nữ chuẩn)',
      provider: 'baidu',
      regionCode: 'en'
    },
    {
      id: 'system',
      lang: 'en',
      label: 'Theo giọng Hệ thống ở trên (Chỉ khi mở màn hình / PC)',
      provider: 'system',
      regionCode: 'en-US'
    }
  ],
  zh: [
    {
      id: 'google_zh_cn',
      lang: 'zh',
      label: 'Google 普通话 (Trung Quốc Đại lục · Mặc định)',
      provider: 'google',
      regionCode: 'zh-CN'
    },
    {
      id: 'google_zh_tw',
      lang: 'zh',
      label: 'Google 國語 (Đài Loan)',
      provider: 'google',
      regionCode: 'zh-TW'
    },
    {
      id: 'google_zh_hk',
      lang: 'zh',
      label: 'Google 粵語 (Quảng Đông)',
      provider: 'google',
      regionCode: 'zh-HK'
    },
    {
      id: 'baidu_zh',
      lang: 'zh',
      label: 'Baidu 中文 (Nữ Bắc Kinh)',
      provider: 'baidu',
      regionCode: 'zh'
    },
    {
      id: 'system',
      lang: 'zh',
      label: 'Theo giọng Hệ thống ở trên (Chỉ khi mở màn hình / PC)',
      provider: 'system',
      regionCode: 'zh-CN'
    }
  ]
};

/** @type {Record<'en' | 'zh', string>} */
export const DEFAULT_BG_VOICE_BY_LANG = {
  en: 'google_en_us',
  zh: 'google_zh_cn'
};

/**
 * Tra cứu cấu hình giọng phát nền hợp lệ theo ngôn ngữ ('en' | 'zh')
 * @param {'en' | 'zh'} lang
 * @param {string} [voiceId='']
 * @returns {BgVoicePreset}
 */
export const resolveBgVoicePreset = (lang, voiceId = '') => {
  const safeLang = lang === 'zh' ? 'zh' : 'en';
  const list = BG_VOICE_PRESETS[safeLang];
  const cleanId = typeof voiceId === 'string' ? voiceId.trim() : '';
  if (cleanId) {
    const matched = list.find((item) => item.id === cleanId);
    if (matched) return matched;
  }
  return list[0];
};

// ============================================================================
// 2. BỘ LỌC NGÔN NGỮ & TRÍCH XUẤT CÂU VÍ DỤ NGOẠI NGỮ SẠCH (EN / ZH)
// ============================================================================

/**
 * Chuẩn hóa ngôn ngữ học về duy nhất 'en' | 'zh'
 * @param {any} lang
 * @param {string} [text='']
 * @returns {'en' | 'zh'}
 */
export const resolveForeignAudioLang = (lang, text = '') => {
  if (typeof text === 'string' && HANZI_REGEX.test(text)) {
    return 'zh';
  }
  return lang === 'zh' ? 'zh' : 'en';
};

/**
 * Làm sạch chuỗi trước khi đọc TTS (bỏ markdown, gạch chân, khoảng trắng thừa)
 * @param {any} raw
 * @returns {string}
 */
export const sanitizeTtsText = (raw) => {
  if (raw === null || raw === undefined) return '';
  return String(raw)
    .replace(/[*_`#~]/g, '')
    .replace(/\u0332/g, '')
    .replace(/\s+/g, ' ')
    .trim();
};

/**
 * Trích xuất DUY NHẤT câu ví dụ ngoại ngữ ('en' | 'zh') từ trường `card.example`,
 * loại bỏ hoàn toàn phần dịch tiếng Việt, chú thích Pinyin trong ngoặc và tiền tố nhãn.
 * @param {any} rawExample
 * @param {'en' | 'zh'} [lang='en']
 * @param {string} [cardTerm='']
 * @returns {string}
 */
export const extractForeignExampleText = (
  rawExample,
  lang = 'en',
  cardTerm = ''
) => {
  if (typeof rawExample !== 'string' || !rawExample.trim()) return '';

  const safeLang = lang === 'zh' ? 'zh' : 'en';
  const rawLines = rawExample
    .split(/\r?\n/)
    .map((line) => sanitizeTtsText(line))
    .filter(Boolean);

  if (rawLines.length === 0) return '';

  /** @type {string[]} */
  const extractedParts = [];

  for (const line of rawLines) {
    let cleaned = line
      .replace(/^(?:example|ex|e\.g\.|ví dụ|vd|例句|例)\s*[:：\-–—]\s*/i, '')
      .replace(/^[A-Z]\s*[:：]\s*/, '')
      .trim();

    if (!cleaned) continue;

    if (safeLang === 'zh') {
      if (!HANZI_REGEX.test(cleaned)) continue;

      cleaned = cleaned
        .replace(/\([^)]*\)/g, (seg) => (HANZI_REGEX.test(seg) ? seg : ''))
        .replace(/（[^）]*）/g, (seg) => (HANZI_REGEX.test(seg) ? seg : ''))
        .trim();

      const splitParts = cleaned.split(/\s*(?:->|=>|\||\/|—|–|\s-\s|:\s)\s*/);
      const hanziParts = splitParts
        .map((p) => p.trim())
        .filter((p) => HANZI_REGEX.test(p) && !VIETNAMESE_CHAR_REGEX.test(p));

      const finalZh = hanziParts.join(' ').replace(/\s+/g, ' ').trim();
      if (finalZh && HANZI_REGEX.test(finalZh)) {
        extractedParts.push(finalZh);
      }
    } else {
      cleaned = cleaned
        .replace(/\([^)]*\)/g, (seg) =>
          VIETNAMESE_CHAR_REGEX.test(seg) || HANZI_REGEX.test(seg) ? '' : seg
        )
        .replace(/（[^）]*）/g, '')
        .trim();

      const sepParts = cleaned.split(/\s+(?:-|–|—|=>|->|\|)\s+/);
      if (sepParts.length > 1) {
        const englishOnly = sepParts.filter(
          (p) =>
            /[a-zA-Z]/.test(p) &&
            !VIETNAMESE_CHAR_REGEX.test(p) &&
            !HANZI_REGEX.test(p)
        );
        cleaned = englishOnly.join(' ').trim();
      }

      if (
        !cleaned ||
        VIETNAMESE_CHAR_REGEX.test(cleaned) ||
        HANZI_REGEX.test(cleaned) ||
        !/[a-zA-Z]/.test(cleaned)
      ) {
        continue;
      }

      extractedParts.push(cleaned);
    }
  }

  const result = extractedParts.join(' ').replace(/\s+/g, ' ').trim();
  if (!result) return '';

  if (
    typeof cardTerm === 'string' &&
    cardTerm.trim() &&
    result.toLowerCase() === sanitizeTtsText(cardTerm).toLowerCase()
  ) {
    return '';
  }

  return result;
};

/**
 * Chia văn bản dài thành từng đoạn ngắn <= maxLen theo dấu câu tự nhiên
 * để các máy chủ MP3 TTS đọc mượt không bị cắt cụt.
 * @param {string} text
 * @param {number} [maxLen=MAX_TTS_CHUNK_LEN]
 * @returns {string[]}
 */
export const splitTextIntoChunks = (text, maxLen = MAX_TTS_CHUNK_LEN) => {
  const clean = sanitizeTtsText(text);
  if (!clean) return [];
  if (clean.length <= maxLen) return [clean];

  const isZh = HANZI_REGEX.test(clean);
  const sentenceSegments = clean
    .split(/(?<=[.?!;。？！；])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  /** @type {string[]} */
  const chunks = [];
  let current = '';

  /** @param {string} piece */
  const pushPiece = (piece) => {
    if (!piece) return;
    if (piece.length <= maxLen) {
      const joiner = current ? (isZh ? '' : ' ') : '';
      if ((current + joiner + piece).length <= maxLen) {
        current = current + joiner + piece;
      } else {
        if (current) chunks.push(current);
        current = piece;
      }
      return;
    }

    const subParts = isZh
      ? piece.split(/(?<=[，,、：:])/)
      : piece.split(/\s+/);

    for (const token of subParts) {
      const t = token.trim();
      if (!t) continue;
      if (t.length > maxLen) {
        if (current) {
          chunks.push(current);
          current = '';
        }
        for (let i = 0; i < t.length; i += maxLen) {
          chunks.push(t.slice(i, i + maxLen));
        }
        continue;
      }
      const joiner = current ? (isZh ? '' : ' ') : '';
      if ((current + joiner + t).length <= maxLen) {
        current = current + joiner + t;
      } else {
        if (current) chunks.push(current);
        current = t;
      }
    }
  };

  for (const seg of sentenceSegments) {
    pushPiece(seg);
  }
  if (current) chunks.push(current);

  return chunks;
};

// ============================================================================
// 3. BỘ XÂY DỰNG NGUỒN MP3 KHÓA CỨNG 1 GIỌNG DUY NHẤT (STICKY SINGLE-VOICE)
// ============================================================================

/**
 * Xây dựng URL chuẩn cho Cloudflare Worker TTS (nếu người dùng đã cấu hình)
 * @param {string} workerUrl
 * @param {string} chunk
 * @param {'en' | 'zh'} lang
 * @param {BgVoicePreset} preset
 * @returns {string}
 */
export const buildWorkerEndpointUrl = (workerUrl, chunk, lang, preset) => {
  const cleanWorker = typeof workerUrl === 'string' ? workerUrl.trim() : '';
  if (!cleanWorker || !/^https?:\/\/.+/i.test(cleanWorker)) return '';
  const sep = cleanWorker.includes('?') ? '&' : '?';
  const encoded = encodeURIComponent(chunk);
  const voiceParam = encodeURIComponent(preset.id);
  return `${cleanWorker}${sep}text=${encoded}&lang=${
    lang === 'zh' ? 'zh' : 'en'
  }&voice=${voiceParam}`;
};

/**
 * Xây dựng danh sách ứng viên URL KHÓA CỨNG ĐÚNG 1 GIỌNG (KHÔNG nhảy sang Youdao/nhà cung cấp khác)
 * @param {string} chunk
 * @param {'en' | 'zh'} lang
 * @param {BgVoicePreset} preset
 * @param {string} [workerUrl='']
 * @returns {VoiceCandidate[]}
 */
export const buildStickyVoiceCandidates = (
  chunk,
  lang,
  preset,
  workerUrl = ''
) => {
  /** @type {VoiceCandidate[]} */
  const candidates = [];

  // Tầng 0: Cloudflare Worker TTS (có thể hỗ trợ CORS Blob Pre-fetch & HTTP 206 chuẩn iOS)
  const workerEndpoint = buildWorkerEndpointUrl(workerUrl, chunk, lang, preset);
  if (workerEndpoint) {
    candidates.push({
      url: workerEndpoint,
      mode: 'worker',
      label: 'TTS Worker (Cloudflare)',
      cacheKey: workerEndpoint
    });
  }

  // Nếu người dùng chọn "Theo giọng Hệ thống ở trên" -> không tải MP3 online trừ khi đã dán Worker
  if (preset.provider === 'system') {
    return candidates;
  }

  const encoded = encodeURIComponent(chunk);

  if (preset.provider === 'google') {
    const tl = preset.regionCode || (lang === 'zh' ? 'zh-CN' : 'en-US');
    // Chỉ fallback giữa 2 cổng của CÙNG 1 giọng Google & CÙNG 1 vùng miền -> giọng đọc đồng nhất 100%
    candidates.push({
      url: `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(
        tl
      )}&q=${encoded}`,
      mode: 'mp3',
      label: preset.label
    });
    candidates.push({
      url: `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=gtx&tl=${encodeURIComponent(
        tl
      )}&q=${encoded}`,
      mode: 'mp3',
      label: preset.label
    });
  } else if (preset.provider === 'baidu') {
    const baiduLang = lang === 'zh' ? 'zh' : 'en';
    const spd = lang === 'zh' ? 5 : 3;
    candidates.push({
      url: `https://fanyi.baidu.com/gettts?lan=${baiduLang}&text=${encoded}&spd=${spd}&source=web`,
      mode: 'mp3',
      label: preset.label
    });
  }

  return candidates;
};