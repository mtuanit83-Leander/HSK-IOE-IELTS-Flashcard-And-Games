// ============================================================================
// FILE 15/86: src/services/backgroundAudioEngine.js
// NGUỒN GỐC: Tầng 2 - Background Audio Service (Universal Podcast Engine)
// PHIÊN BẢN: Ver 2.0
// NGÀY GIỜ NÂNG CẤP: 04/12/2026 - 23:26 (GMT+7)
// NHIỆM VỤ: Động cơ Phát tự động xuyên tắt màn hình & chuyển tab ĐA NỀN TẢNG
//           ("Single Immortal Loop Audio" — Chuẩn kỹ thuật WebKit/CoreMedia).
//           Đại phẫu Ver 2.0 (Diệt 3 lỗi thực nghiệm trên iPhone & Đa nền tảng):
//           1. Kiến trúc Single Immortal Loop <audio> gắn ẩn trong DOM với
//              `audio.loop = true` luôn bật + cắt sát mép cuối (`Pre-End Cutoff`
//              & `Wrap Detection` qua `timeupdate`): KHÔNG BAO GIỜ chạm sự kiện
//              `ended` tự nhiên gây đóng `AVAudioSession` trên Safari iOS.
//           2. 1 file WAV im lặng duy nhất 60s (180Hz, biên độ 0.0008 ~ -62dB,
//              `loop = true`) giữ dải thông âm thanh vượt High-Pass Filter iOS
//              & Silence Detector Android, vận hành `waitMs()` bằng nhịp
//              `timeupdate` phần cứng CoreMedia (0 rác ObjectURL, 0 đóng băng).
//           3. Khóa cứng 1 Giọng Phát nền duy nhất (`BG_VOICE_PRESETS` - Phương
//              án 1): gỡ bỏ hoàn toàn `dict.youdao.com` khỏi mặc định (diệt
//              nhảy giọng loạn xạ & lỗi CoreMedia `-16041`), hỗ trợ tùy chọn
//              `'system'` theo giọng Hệ thống ở trên cho PC/màn hình sáng.
//           4. Chống `onExternalPause` tự sát lúc nháy khóa màn hình iOS (xác
//              thực độ bền pause kết hợp `internalTransitionDepth` & cửa sổ
//              `visibilitychange`).
//           5. Hỗ trợ Pre-fetch Blob RAM 0ms cho `bgTtsWorkerUrl` có CORS và
//              Bộ Chẩn đoán trực tiếp (`probeBackgroundAudio` + `getLastDiagnostic`)
//              ngay trên nút "Nghe thử giọng phát nền".
//           6. Thuần ngoại ngữ ('en' | 'zh', R06A = 0), 0/0/0/0 Radar & 0 tsc.
// ============================================================================

const HANZI_REGEX = /[\u4e00-\u9fff]/;

// Dấu thanh & ký tự nguyên âm đặc trưng tiếng Việt (dùng để lọc bỏ phần dịch nghĩa trong card.example)
const VIETNAMESE_CHAR_REGEX =
  /[àáảãạăắằẳẵặâấầẩẫậđèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵ]/i;

// Ngưỡng cắt đoạn văn bản dài an toàn cho nguồn Google / Baidu / Worker MP3
const MAX_TTS_CHUNK_LEN = 150;

// Thông số file WAV im lặng bất tử duy nhất (60s, 180Hz trong dải thông, -62dB vô thanh)
const SILENCE_LOOP_DURATION_SEC = 60;
const SILENCE_SAMPLE_RATE = 22050;
const SILENCE_FREQ_HZ = 180;
const SILENCE_AMPLITUDE_RATIO = 0.0008;

// Giới hạn bộ nhớ đệm Pre-fetch Blob URL cho Worker CORS
const MAX_PREFETCH_BLOB_ENTRIES = 16;

// Độ trễ xác thực pause ngoài ý muốn (chống Safari iOS nháy pause khi khóa màn hình)
const EXTERNAL_PAUSE_CONFIRM_MS = 650;
const VISIBILITY_GRACE_WINDOW_MS = 1800;
const VISIBILITY_PAUSE_CONFIRM_MS = 1150;

/**
 * @typedef {Object} BgVoicePreset
 * @property {string} id
 * @property {'en' | 'zh'} lang
 * @property {string} label
 * @property {'google' | 'baidu' | 'system'} provider
 * @property {string} [regionCode]
 */

/**
 * @typedef {Object} MediaHandlers
 * @property {(() => void) | null} [onPlay]
 * @property {(() => void) | null} [onPause]
 * @property {(() => void) | null} [onNext]
 * @property {(() => void) | null} [onPrev]
 * @property {(() => void) | null} [onStop]
 * @property {(() => void) | null} [onExternalPause]
 */

/**
 * @typedef {Object} MediaMetadataInput
 * @property {string} [title]
 * @property {string} [artist]
 * @property {string} [album]
 * @property {string} [artworkUrl]
 * @property {'en' | 'zh'} [lang]
 */

/**
 * @typedef {Object} SpeakOptions
 * @property {'en' | 'zh'} [lang]
 * @property {number} [rate]
 * @property {string} [voiceId]
 * @property {string} [workerUrl]
 * @property {boolean} [isMuted]
 * @property {number} [sessionToken]
 * @property {SpeechSynthesisVoice | null} [fallbackVoice]
 * @property {boolean} [keepSessionAlive]
 */

/**
 * @typedef {Object} AudioDiagnosticResult
 * @property {boolean} ok
 * @property {'worker' | 'mp3' | 'system' | 'muted' | 'failed'} mode
 * @property {string} providerLabel
 * @property {string} voiceId
 * @property {number} durationMs
 * @property {string} errorReason
 * @property {boolean} canRunLocked
 * @property {number} timestamp
 */

// ============================================================================
// DANH SÁCH GIỌNG PHÁT NỀN CỐ ĐỊNH (PHƯƠNG ÁN 1 — GỠ BỎ YOUDAO KHỎI MẶC ĐỊNH)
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
// BỘ LỌC NGÔN NGỮ & TRÍCH XUẤT CÂU VÍ DỤ NGOẠI NGỮ SẠCH (EN / ZH)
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
// 1 FILE WAV IM LẶNG DUY NHẤT 60s (180Hz, -62dB) — KHÔNG SINH RÁC OBJECT URL
// ============================================================================

/** @type {string | null} */
let silenceLoop60sUrl = null;

/**
 * Tạo (1 lần duy nhất) hoặc tái sử dụng Blob URL của file WAV 60s sóng sin 180Hz biên độ 0.0008
 * @returns {string}
 */
const getSilenceLoop60sUrl = () => {
  if (silenceLoop60sUrl) return silenceLoop60sUrl;

  const sampleRate = SILENCE_SAMPLE_RATE;
  const numSamples = Math.floor(sampleRate * SILENCE_LOOP_DURATION_SEC);
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  /**
   * @param {number} offset
   * @param {string} str
   */
  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  // Sóng sin 180Hz (nằm gọn trong dải thông âm thanh 20Hz-20kHz), biên độ ~-62dB vô thanh với tai người
  const amplitude = 32767 * SILENCE_AMPLITUDE_RATIO;
  const twoPiFreq = 2 * Math.PI * SILENCE_FREQ_HZ;
  for (let i = 0; i < numSamples; i++) {
    const sample = amplitude * Math.sin(twoPiFreq * (i / sampleRate));
    view.setInt16(44 + i * 2, Math.round(sample), true);
  }

  const blob = new Blob([buffer], { type: 'audio/wav' });
  silenceLoop60sUrl = URL.createObjectURL(blob);
  return silenceLoop60sUrl;
};

// ============================================================================
// BỘ SINH ẢNH BÌA PNG 192x192 CHO MÀN HÌNH KHÓA (CHUẨN ANDROID / iOS / DESKTOP)
// ============================================================================

/** @type {Record<string, string>} */
const artworkPngCache = {};

/**
 * Tạo ảnh bìa PNG 192x192 bằng Canvas (tương thích 100% Android/iOS MediaSession)
 * @param {'en' | 'zh'} lang
 * @returns {string}
 */
const getFallbackArtworkPng = (lang) => {
  const key = lang === 'zh' ? 'zh' : 'en';
  if (artworkPngCache[key]) return artworkPngCache[key];

  if (typeof document === 'undefined') return '';
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 192;
    canvas.height = 192;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    const grad = ctx.createLinearGradient(0, 0, 192, 192);
    if (key === 'zh') {
      grad.addColorStop(0, '#ef4444');
      grad.addColorStop(1, '#b91c1c');
    } else {
      grad.addColorStop(0, '#0ea5e9');
      grad.addColorStop(1, '#1d4ed8');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 192, 192);

    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    ctx.arc(154, 42, 54, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 58px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(key === 'zh' ? '中文' : 'EN', 96, 86);

    ctx.font = 'bold 20px sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fillText('Flashcard 3D', 96, 146);

    const pngDataUrl = canvas.toDataURL('image/png');
    artworkPngCache[key] = pngDataUrl;
    return pngDataUrl;
  } catch {
    return '';
  }
};

// ============================================================================
// BỘ XÂY DỰNG NGUỒN MP3 KHÓA CỨNG 1 GIỌNG DUY NHẤT (STICKY SINGLE-VOICE)
// ============================================================================

/**
 * Xây dựng URL chuẩn cho Cloudflare Worker TTS (nếu người dùng đã cấu hình)
 * @param {string} workerUrl
 * @param {string} chunk
 * @param {'en' | 'zh'} lang
 * @param {BgVoicePreset} preset
 * @returns {string}
 */
const buildWorkerEndpointUrl = (workerUrl, chunk, lang, preset) => {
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
 * @returns {Array<{ url: string, mode: 'worker' | 'mp3', label: string, cacheKey?: string }>}
 */
const buildStickyVoiceCandidates = (chunk, lang, preset, workerUrl = '') => {
  /** @type {Array<{ url: string, mode: 'worker' | 'mp3', label: string, cacheKey?: string }>} */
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

// ============================================================================
// BỘ NHỚ ĐỆM PRE-FETCH BLOB CHO WORKER CORS (CHUYỂN THẺ 0ms CHUẨN ZINGMP3)
// ============================================================================

/** @type {Map<string, string>} */
const prefetchedBlobCache = new Map();
/** @type {Set<string>} */
const prefetchInFlight = new Set();

/**
 * Lưu Blob URL đã tải trước vào cache LRU có giới hạn dung lượng
 * @param {string} key
 * @param {string} blobUrl
 */
const storePrefetchedBlob = (key, blobUrl) => {
  if (prefetchedBlobCache.has(key)) {
    const prev = prefetchedBlobCache.get(key);
    prefetchedBlobCache.delete(key);
    if (prev && prev !== blobUrl) {
      try {
        URL.revokeObjectURL(prev);
      } catch {
        // Bỏ qua an toàn
      }
    }
  }

  if (prefetchedBlobCache.size >= MAX_PREFETCH_BLOB_ENTRIES) {
    const oldestKey = prefetchedBlobCache.keys().next().value;
    if (oldestKey !== undefined) {
      const oldestUrl = prefetchedBlobCache.get(oldestKey);
      prefetchedBlobCache.delete(oldestKey);
      if (oldestUrl) {
        try {
          URL.revokeObjectURL(oldestUrl);
        } catch {
          // Bỏ qua an toàn
        }
      }
    }
  }

  prefetchedBlobCache.set(key, blobUrl);
};

// ============================================================================
// LÕI ĐỘNG CƠ SINGLE IMMORTAL LOOP AUDIO (SINGLETON)
// ============================================================================

/** @type {HTMLAudioElement | null} */
let sharedAudio = null;
let sessionToken = 0;
let isBackgroundPlaying = false;
let isPlayingSilenceLoop = false;

// Bộ đếm chiều sâu giao dịch nội bộ (diệt hoàn toàn Race Condition khi đổi audio.src)
let internalTransitionDepth = 0;

// Cờ theo dõi chuyển đổi ẩn/hiện màn hình chống false-pause trên Safari iOS
let lastVisibilityChangeTs = 0;
let visibilityListenerBound = false;

/** @type {ReturnType<typeof setTimeout> | null} */
let pendingExternalPauseTimer = null;

/** @type {(() => void) | null} */
let cancelCurrentPlaybackFn = null;

/** @type {AudioDiagnosticResult} */
let lastDiagnostic = {
  ok: false,
  mode: 'failed',
  providerLabel: '',
  voiceId: '',
  durationMs: 0,
  errorReason: '',
  canRunLocked: false,
  timestamp: 0
};

/** @type {MediaHandlers} */
let registeredHandlers = {
  onPlay: null,
  onPause: null,
  onNext: null,
  onPrev: null,
  onStop: null,
  onExternalPause: null
};

/**
 * Hủy bộ đếm xác nhận pause ngoài ý muốn (khi audio phát lại hoặc bắt đầu chuyển nguồn nội bộ)
 */
const clearPendingExternalPauseCheck = () => {
  if (pendingExternalPauseTimer) {
    clearTimeout(pendingExternalPauseTimer);
    pendingExternalPauseTimer = null;
  }
};

/**
 * Mở 1 phiên chuyển trạng thái nội bộ có chốt giải phóng idempotent & safety guard chống kẹt
 * @param {number} [safetyReleaseMs=0]
 * @returns {() => void}
 */
const beginInternalTransition = (safetyReleaseMs = 0) => {
  clearPendingExternalPauseCheck();
  internalTransitionDepth += 1;
  let released = false;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let guardTimer = null;

  const release = () => {
    if (released) return;
    released = true;
    if (guardTimer) {
      clearTimeout(guardTimer);
      guardTimer = null;
    }
    internalTransitionDepth = Math.max(0, internalTransitionDepth - 1);
  };

  if (safetyReleaseMs > 0) {
    guardTimer = setTimeout(release, safetyReleaseMs);
  }

  return release;
};

/**
 * Gắn bộ lắng nghe visibilitychange 1 lần duy nhất để phân biệt nháy khóa màn hình Safari iOS
 */
const ensureVisibilityListener = () => {
  if (visibilityListenerBound || typeof document === 'undefined') return;
  visibilityListenerBound = true;
  document.addEventListener('visibilitychange', () => {
    lastVisibilityChangeTs = Date.now();
  });
};

/**
 * Khóa giữ cao độ giọng đọc trên mọi nhân trình duyệt (Blink / WebKit / Gecko)
 * @param {HTMLAudioElement} audio
 */
const enforcePreservePitch = (audio) => {
  try {
    const anyAudio = /** @type {any} */ (audio);
    if ('preservesPitch' in anyAudio) anyAudio.preservesPitch = true;
    if ('webkitPreservesPitch' in anyAudio) anyAudio.webkitPreservesPitch = true;
    if ('mozPreservesPitch' in anyAudio) anyAudio.mozPreservesPitch = true;
  } catch {
    // Bỏ qua an toàn
  }
};

/**
 * Ép áp dụng tốc độ đọc an toàn chống trình duyệt tự reset về 1.0 khi đổi src
 * @param {HTMLAudioElement} audio
 * @param {number} rate
 */
const applyPlaybackRate = (audio, rate) => {
  const safeRate =
    typeof rate === 'number' && Number.isFinite(rate)
      ? Math.min(2.0, Math.max(0.5, rate))
      : 1.0;
  try {
    enforcePreservePitch(audio);
    audio.playbackRate = safeRate;
    audio.defaultPlaybackRate = safeRate;
  } catch {
    // Bỏ qua an toàn
  }
};

/**
 * Đăng ký các nút điều khiển Màn hình khóa & Tai nghe Bluetooth an toàn cho mọi OS/Browser
 * (Ép null seekbackward/seekforward để iOS luôn hiện nút |<< và >>| thay vì ±10s)
 */
const registerMediaSessionHandlers = () => {
  if (
    typeof navigator === 'undefined' ||
    !('mediaSession' in navigator) ||
    !navigator.mediaSession
  ) {
    return;
  }
  const ms = /** @type {any} */ (navigator.mediaSession);

  /**
   * @param {string} action
   * @param {(() => void) | null} handler
   */
  const safeBind = (action, handler) => {
    try {
      ms.setActionHandler(action, handler);
    } catch {
      // Một số trình duyệt không hỗ trợ action này -> bỏ qua an toàn
    }
  };

  safeBind('seekbackward', null);
  safeBind('seekforward', null);
  safeBind('seekto', null);

  safeBind('play', () => {
    if (typeof registeredHandlers.onPlay === 'function') {
      registeredHandlers.onPlay();
    }
  });
  safeBind('pause', () => {
    clearPendingExternalPauseCheck();
    if (typeof registeredHandlers.onPause === 'function') {
      registeredHandlers.onPause();
    }
  });
  safeBind('previoustrack', () => {
    if (typeof registeredHandlers.onPrev === 'function') {
      registeredHandlers.onPrev();
    }
  });
  safeBind('nexttrack', () => {
    if (typeof registeredHandlers.onNext === 'function') {
      registeredHandlers.onNext();
    }
  });
  safeBind('stop', () => {
    clearPendingExternalPauseCheck();
    if (typeof registeredHandlers.onStop === 'function') {
      registeredHandlers.onStop();
    } else if (typeof registeredHandlers.onPause === 'function') {
      registeredHandlers.onPause();
    }
  });
};

/**
 * Cập nhật trạng thái tiến trình phát (giúp thanh Media Notification trên Android Chrome không bị ẩn)
 * @param {HTMLAudioElement | null} audio
 */
const syncMediaPositionState = (audio) => {
  if (
    !audio ||
    typeof navigator === 'undefined' ||
    !('mediaSession' in navigator) ||
    !navigator.mediaSession
  ) {
    return;
  }
  const ms = /** @type {any} */ (navigator.mediaSession);
  if (typeof ms.setPositionState !== 'function') return;

  const duration = Number(audio.duration);
  const currentTime = Number(audio.currentTime);
  const rate = Number(audio.playbackRate) || 1;

  if (!Number.isFinite(duration) || duration <= 0 || duration === Infinity) {
    return;
  }

  try {
    ms.setPositionState({
      duration,
      playbackRate: Math.min(2.0, Math.max(0.5, rate)),
      position: Math.min(
        duration,
        Math.max(0, Number.isFinite(currentTime) ? currentTime : 0)
      )
    });
  } catch {
    // Bỏ qua an toàn
  }
};

/**
 * Tạo hoặc lấy thẻ <audio> bất tử duy nhất được gắn trực tiếp vào DOM (`document.body`)
 * để WebKit iOS không thu hồi khi tắt màn hình.
 * @returns {HTMLAudioElement | null}
 */
const getOrCreatePlayer = () => {
  if (sharedAudio) return sharedAudio;
  if (typeof Audio === 'undefined' && typeof document === 'undefined') {
    return null;
  }

  ensureVisibilityListener();

  /** @type {HTMLAudioElement | null} */
  let audio = null;

  if (typeof document !== 'undefined' && document.body) {
    const existing = /** @type {HTMLAudioElement | null} */ (
      document.querySelector('audio[data-fc-bg-audio="true"]')
    );
    if (existing) {
      audio = existing;
    } else {
      audio = document.createElement('audio');
      audio.setAttribute('data-fc-bg-audio', 'true');
      audio.setAttribute('aria-hidden', 'true');
      audio.style.display = 'none';
      document.body.appendChild(audio);
    }
  } else if (typeof Audio !== 'undefined') {
    audio = new Audio();
  }

  if (!audio) return null;

  audio.setAttribute('playsinline', 'true');
  audio.setAttribute('webkit-playsinline', 'true');
  audio.preload = 'auto';
  audio.loop = true; // LUÔN BẬT LOOP = TRUE -> KHÔNG BAO GIỜ CHẠM ENDED TỰ NHIÊN TRÊN iOS SAFARI!
  enforcePreservePitch(audio);

  // Mỗi lần thực sự phát: tái khẳng định MediaSession & hủy mọi cờ cảnh báo pause thoáng qua
  audio.addEventListener('playing', () => {
    clearPendingExternalPauseCheck();
    if (
      typeof navigator !== 'undefined' &&
      'mediaSession' in navigator &&
      navigator.mediaSession
    ) {
      try {
        navigator.mediaSession.playbackState = 'playing';
      } catch {
        // Bỏ qua an toàn
      }
      registerMediaSessionHandlers();
      syncMediaPositionState(audio);
    }
  });

  // Xác thực pause ngoài ý muốn có độ trễ chống Safari iOS tự sát lúc khóa màn hình
  audio.addEventListener('pause', () => {
    if (internalTransitionDepth > 0 || audio.ended) return;
    if (!isBackgroundPlaying) return;

    clearPendingExternalPauseCheck();
    const justToggledScreen =
      Date.now() - lastVisibilityChangeTs <= VISIBILITY_GRACE_WINDOW_MS;
    const confirmDelay = justToggledScreen
      ? VISIBILITY_PAUSE_CONFIRM_MS
      : EXTERNAL_PAUSE_CONFIRM_MS;

    pendingExternalPauseTimer = setTimeout(() => {
      pendingExternalPauseTimer = null;
      if (!isBackgroundPlaying || internalTransitionDepth > 0) return;
      if (!sharedAudio || !sharedAudio.paused) return;

      // Xác nhận đúng là OS dừng thật (cuộc gọi đến / tháo tai nghe / mở app nhạc khác)
      isBackgroundPlaying = false;
      isPlayingSilenceLoop = false;
      if (
        typeof navigator !== 'undefined' &&
        'mediaSession' in navigator &&
        navigator.mediaSession
      ) {
        try {
          navigator.mediaSession.playbackState = 'paused';
        } catch {
          // Bỏ qua an toàn
        }
      }

      if (typeof registeredHandlers.onExternalPause === 'function') {
        try {
          registeredHandlers.onExternalPause();
        } catch (err) {
          console.warn('[BackgroundAudioEngine] onExternalPause error:', err);
        }
      }
    }, confirmDelay);
  });

  sharedAudio = audio;
  return sharedAudio;
};

/**
 * Tạm dừng thẻ <audio> Khiên WAV cũ (nếu có) để iOS chỉ quản lý đúng 1 phiên âm thanh nền
 */
const stopLegacyTingAudio = () => {
  if (typeof window === 'undefined') return;
  const win = /** @type {any} */ (window);
  if (win.fc_tingAudioTimeout) {
    clearTimeout(win.fc_tingAudioTimeout);
    win.fc_tingAudioTimeout = null;
  }
  if (win.fc_tingAudio) {
    try {
      win.fc_tingAudio.pause();
    } catch {
      // Bỏ qua an toàn
    }
  }
};

/**
 * Diễn giải mã lỗi MediaError thành chuỗi ngắn gọn cho Bộ Chẩn đoán
 * @param {HTMLAudioElement} audio
 * @param {string} [fallback='Lỗi tải âm thanh']
 * @returns {string}
 */
const describeMediaError = (audio, fallback = 'Lỗi tải âm thanh') => {
  const code = audio?.error?.code;
  switch (code) {
    case 1:
      return 'MEDIA_ERR_ABORTED';
    case 2:
      return 'MEDIA_ERR_NETWORK';
    case 3:
      return 'MEDIA_ERR_DECODE';
    case 4:
      return 'MEDIA_ERR_SRC_NOT_SUPPORTED';
    default:
      return fallback;
  }
};

/**
 * Chuyển ngay thẻ <audio> duy nhất sang trạng thái phát nền file WAV im lặng 60s (`loop = true`)
 * mà KHÔNG tải lại nếu đang phát sẵn WAV im lặng.
 * @param {HTMLAudioElement} audio
 * @returns {Promise<boolean>}
 */
const ensureSilenceLoopPlaying = async (audio) => {
  const silenceUrl = getSilenceLoop60sUrl();
  const alreadyOnSilence = isPlayingSilenceLoop && audio.src === silenceUrl;

  if (alreadyOnSilence && !audio.paused) {
    audio.loop = true;
    applyPlaybackRate(audio, 1.0);
    return true;
  }

  const releaseTransition = beginInternalTransition(2500);
  try {
    if (!alreadyOnSilence) {
      audio.pause();
      audio.loop = true;
      audio.src = silenceUrl;
    } else {
      audio.loop = true;
    }
    applyPlaybackRate(audio, 1.0);
    isPlayingSilenceLoop = true;
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.then === 'function') {
      await playPromise;
    }
    releaseTransition();
    return true;
  } catch {
    isPlayingSilenceLoop = false;
    releaseTransition();
    return false;
  }
};

/**
 * Phát 1 URL giọng đọc MP3 trên thẻ <audio> bất tử với `loop = true` luôn bật,
 * sử dụng Pre-End Cutoff + Wrap Detection qua `timeupdate` (KHÔNG BAO GIỜ chạm `ended` tự nhiên!).
 * @param {string} url
 * @param {{ rate: number, token: number, loadTimeoutMs: number, maxPlayMs: number, keepSessionAlive: boolean }} opts
 * @returns {Promise<{ status: 'ended' | 'error' | 'aborted', durationMs: number, errorReason: string }>}
 */
const playSpeechUrlImmortal = (url, opts) => {
  const audio = getOrCreatePlayer();
  if (!audio) {
    return Promise.resolve({
      status: 'error',
      durationMs: 0,
      errorReason: 'NO_AUDIO_ELEMENT'
    });
  }
  if (opts.token !== sessionToken) {
    return Promise.resolve({
      status: 'aborted',
      durationMs: 0,
      errorReason: 'ABORTED'
    });
  }

  return new Promise((resolve) => {
    const startTs = Date.now();
    let settled = false;
    let hasStartedPlaying = false;
    let playingStartTs = 0;
    let maxObservedTime = 0;

    /** @type {ReturnType<typeof setTimeout> | null} */
    let loadTimer = null;
    /** @type {ReturnType<typeof setTimeout> | null} */
    let playTimer = null;
    /** @type {ReturnType<typeof setTimeout> | null} */
    let preEndTimer = null;
    /** @type {(() => void) | null} */
    let releaseTransition = null;

    const clearPreEndTimer = () => {
      if (preEndTimer) {
        clearTimeout(preEndTimer);
        preEndTimer = null;
      }
    };

    /**
     * @param {'ended' | 'error' | 'aborted'} status
     * @param {string} [errorReason='']
     */
    const finish = (status, errorReason = '') => {
      if (settled) return;
      settled = true;

      if (loadTimer) clearTimeout(loadTimer);
      if (playTimer) clearTimeout(playTimer);
      clearPreEndTimer();

      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('ended', onEndedFallback);
      audio.removeEventListener('error', onError);
      audio.removeEventListener('loadedmetadata', onLoadedMeta);
      audio.removeEventListener('playing', onPlaying);

      if (cancelCurrentPlaybackFn === abortNow) {
        cancelCurrentPlaybackFn = null;
      }

      // Cắt lặp tức thì bằng audio.pause() (KHÔNG đóng AVAudioSession trên Safari iOS!)
      if (status === 'ended' || status === 'error') {
        const pauseGuard = beginInternalTransition(400);
        try {
          if (!audio.paused) {
            audio.pause();
          }
        } catch {
          // Bỏ qua an toàn
        } finally {
          pauseGuard();
        }
      }

      if (releaseTransition) {
        releaseTransition();
        releaseTransition = null;
      }

      resolve({
        status,
        durationMs: Math.max(0, Date.now() - startTs),
        errorReason
      });
    };

    const abortNow = () => {
      finish('aborted', 'ABORTED');
    };

    // Lập lịch cắt sát mép cuối (trợ lực cho timeupdate nếu trình duyệt bắn thưa)
    const armPreEndTimer = () => {
      clearPreEndTimer();
      const duration = Number(audio.duration);
      const currentTime = Number(audio.currentTime) || 0;
      const effRate = Math.max(0.5, Number(audio.playbackRate) || opts.rate || 1);

      if (!hasStartedPlaying || !Number.isFinite(duration) || duration <= 0.25) {
        return;
      }

      const remainingSec = Math.max(0, duration - currentTime - 0.06);
      const remainingMs = Math.max(80, Math.round((remainingSec / effRate) * 1000));

      preEndTimer = setTimeout(() => {
        preEndTimer = null;
        if (settled || opts.token !== sessionToken) return;
        const cur = Number(audio.currentTime) || 0;
        const dur = Number(audio.duration) || duration;
        const elapsedSincePlay = playingStartTs > 0 ? Date.now() - playingStartTs : 0;
        const expectedPlayMs = Math.round((dur / effRate) * 1000);

        if (
          cur >= dur - 0.14 ||
          (maxObservedTime > 0.18 && cur < maxObservedTime - 0.1) ||
          (!audio.paused && elapsedSincePlay >= expectedPlayMs - 60)
        ) {
          finish('ended');
        } else {
          // Audio đang bị lag mạng ngắn -> đặt lại lịch kiểm tra theo vị trí mới
          armPreEndTimer();
        }
      }, remainingMs);
    };

    const onTimeUpdate = () => {
      if (settled) return;
      if (opts.token !== sessionToken) {
        finish('aborted', 'ABORTED');
        return;
      }

      const cur = Number(audio.currentTime) || 0;
      const dur = Number(audio.duration);

      if (cur > 0.01 && !hasStartedPlaying) {
        hasStartedPlaying = true;
        playingStartTs = Date.now();
        if (loadTimer) {
          clearTimeout(loadTimer);
          loadTimer = null;
        }
      }

      // Lưới an toàn 1 (Wrap Detection): vừa cuộn vòng qua điểm cuối về lại đầu clip -> kết thúc ngay!
      if (hasStartedPlaying && maxObservedTime > 0.2 && cur < maxObservedTime - 0.12) {
        finish('ended');
        return;
      }

      if (cur > maxObservedTime) {
        maxObservedTime = cur;
      }

      // Lưới an toàn 2 (Pre-End Cutoff): sát mép cuối 80ms (khoảng lặng đuôi câu TTS) -> kết thúc trước khi lặp!
      if (
        hasStartedPlaying &&
        Number.isFinite(dur) &&
        dur > 0.35 &&
        cur >= dur - 0.08
      ) {
        finish('ended');
      }
    };

    // Phòng thủ cho môi trường test / trình duyệt không lặp
    const onEndedFallback = () => {
      finish(opts.token === sessionToken ? 'ended' : 'aborted');
    };

    const onError = () => {
      finish(
        opts.token === sessionToken ? 'error' : 'aborted',
        describeMediaError(audio, 'MEDIA_ERR')
      );
    };

    const onLoadedMeta = () => {
      applyPlaybackRate(audio, opts.rate);
      syncMediaPositionState(audio);
      if (hasStartedPlaying) {
        armPreEndTimer();
      }
    };

    const onPlaying = () => {
      hasStartedPlaying = true;
      if (playingStartTs === 0) {
        playingStartTs = Date.now();
      }
      if (loadTimer) {
        clearTimeout(loadTimer);
        loadTimer = null;
      }
      applyPlaybackRate(audio, opts.rate);
      syncMediaPositionState(audio);
      armPreEndTimer();
    };

    if (cancelCurrentPlaybackFn) {
      cancelCurrentPlaybackFn();
    }
    cancelCurrentPlaybackFn = abortNow;

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('ended', onEndedFallback);
    audio.addEventListener('error', onError);
    audio.addEventListener('loadedmetadata', onLoadedMeta);
    audio.addEventListener('playing', onPlaying);

    // Watchdog 1: Giới hạn thời gian chờ nạp mạng
    loadTimer = setTimeout(() => {
      if (!hasStartedPlaying) {
        finish('error', 'LOAD_TIMEOUT');
      }
    }, opts.loadTimeoutMs);

    // Watchdog 2: Giới hạn trần thời gian phát clip
    playTimer = setTimeout(() => {
      finish('ended');
    }, opts.maxPlayMs);

    // Chuyển nguồn bằng pause() -> gán src (loop = true) -> play() ngay lập tức
    releaseTransition = beginInternalTransition(opts.loadTimeoutMs + 600);
    isPlayingSilenceLoop = false;

    try {
      audio.pause();
      audio.loop = true; // LUÔN GIỮ LOOP = TRUE!
      audio.src = url;
      applyPlaybackRate(audio, opts.rate);
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            if (releaseTransition) {
              releaseTransition();
              releaseTransition = null;
            }
            if (opts.token !== sessionToken) {
              finish('aborted', 'ABORTED');
            }
          })
          .catch((err) => {
            if (releaseTransition) {
              releaseTransition();
              releaseTransition = null;
            }
            const errName =
              err && typeof err === 'object' && 'name' in err
                ? String(/** @type {any} */ (err).name)
                : 'PLAY_REJECTED';
            finish('error', errName);
          });
      } else if (releaseTransition) {
        releaseTransition();
        releaseTransition = null;
      }
    } catch {
      if (releaseTransition) {
        releaseTransition();
        releaseTransition = null;
      }
      finish('error', 'PLAY_EXCEPTION');
    }
  });
};

/**
 * Fallback cục bộ bằng window.speechSynthesis CHỈ KHI màn hình đang mở (Offline / chọn 'system')
 * @param {string} chunk
 * @param {'en' | 'zh'} lang
 * @param {number} rate
 * @param {number} token
 * @param {SpeechSynthesisVoice | null} [preferredVoice=null]
 * @returns {Promise<boolean>}
 */
const speakLocalFallbackWhenVisible = (
  chunk,
  lang,
  rate,
  token,
  preferredVoice = null
) => {
  if (
    typeof window === 'undefined' ||
    !window.speechSynthesis ||
    (typeof document !== 'undefined' && document.visibilityState === 'hidden')
  ) {
    return Promise.resolve(false);
  }
  if (token !== sessionToken) return Promise.resolve(false);

  return new Promise((resolve) => {
    let settled = false;
    /** @type {ReturnType<typeof setTimeout> | null} */
    let guardTimer = null;

    /** @param {boolean} ok */
    const done = (ok) => {
      if (settled) return;
      settled = true;
      if (guardTimer) clearTimeout(guardTimer);
      if (cancelCurrentPlaybackFn === abortLocal) {
        cancelCurrentPlaybackFn = null;
      }
      resolve(ok);
    };

    const abortLocal = () => {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Bỏ qua an toàn
      }
      done(false);
    };

    cancelCurrentPlaybackFn = abortLocal;

    try {
      window.speechSynthesis.cancel();
      if (window.speechSynthesis.paused) window.speechSynthesis.resume();

      const u = new SpeechSynthesisUtterance(chunk);
      const targetLangTag = lang === 'zh' ? 'zh-CN' : 'en-US';
      u.lang = targetLangTag;
      u.rate = Math.min(2.0, Math.max(0.5, Number.isFinite(rate) ? rate : 0.9));

      if (
        preferredVoice &&
        typeof preferredVoice.lang === 'string' &&
        preferredVoice.lang.toLowerCase().startsWith(lang)
      ) {
        u.voice = preferredVoice;
      }

      u.onend = () => done(token === sessionToken);
      u.onerror = () => done(false);

      guardTimer = setTimeout(
        () => done(token === sessionToken),
        Math.max(8000, chunk.length * (lang === 'zh' ? 420 : 180))
      );

      window.speechSynthesis.speak(u);
    } catch {
      done(false);
    }
  });
};

// ============================================================================
// PUBLIC API CỦA BACKGROUND AUDIO ENGINE (Ver 2.0)
// ============================================================================

export const BackgroundAudioEngine = {
  BG_VOICE_PRESETS,
  DEFAULT_BG_VOICE_BY_LANG,
  resolveBgVoicePreset,

  /**
   * Kiểm tra trình duyệt có hỗ trợ đầy đủ thẻ <audio> & Blob WAV không
   * @returns {boolean}
   */
  isSupported() {
    return (
      typeof window !== 'undefined' &&
      (typeof Audio !== 'undefined' || typeof document !== 'undefined') &&
      typeof Blob !== 'undefined' &&
      typeof URL !== 'undefined' &&
      typeof URL.createObjectURL === 'function'
    );
  },

  /**
   * Kiểm tra phiên phát nền có đang chạy không
   * @returns {boolean}
   */
  isKeepAliveActive() {
    return isBackgroundPlaying;
  },

  /**
   * Lấy kết quả chẩn đoán mới nhất của phiên phát giọng nền
   * @returns {AudioDiagnosticResult}
   */
  getLastDiagnostic() {
    return { ...lastDiagnostic };
  },

  /**
   * Lấy mã phiên hiện tại (dùng để kiểm tra hủy 0ms trong vòng lặp Auto-Play)
   * @returns {number}
   */
  getSessionToken() {
    return sessionToken;
  },

  /**
   * Tăng mã phiên (vô hiệu hóa mọi bước đang chạy) mà không hủy trạng thái mở khóa
   * @returns {number}
   */
  bumpSession() {
    sessionToken += 1;
    if (cancelCurrentPlaybackFn) {
      cancelCurrentPlaybackFn();
      cancelCurrentPlaybackFn = null;
    }
    return sessionToken;
  },

  /**
   * Đăng ký các hàm điều khiển cho Màn hình khóa, Tai nghe Bluetooth & Phím Media bàn phím
   * @param {MediaHandlers} [handlers={}]
   */
  setMediaHandlers(handlers = {}) {
    registeredHandlers = {
      ...registeredHandlers,
      ...handlers
    };
    registerMediaSessionHandlers();
  },

  /**
   * Alias tương thích 2 lớp cho setMediaHandlers
   * @param {MediaHandlers} [handlers={}]
   */
  setControlHandlers(handlers = {}) {
    this.setMediaHandlers(handlers);
  },

  /**
   * Cập nhật tiêu đề thẻ, phiên âm, bộ thẻ & ảnh bìa hiển thị trên Màn hình khóa / Notification
   * @param {MediaMetadataInput} [meta={}]
   */
  updateMediaMetadata(meta = {}) {
    if (
      typeof navigator === 'undefined' ||
      !('mediaSession' in navigator) ||
      !navigator.mediaSession ||
      typeof MediaMetadata !== 'function'
    ) {
      return;
    }

    const safeLang = meta.lang === 'zh' ? 'zh' : 'en';
    const pngFallback = getFallbackArtworkPng(safeLang);
    /** @type {Array<{ src: string, sizes: string, type: string }>} */
    const artwork = [];

    if (
      typeof meta.artworkUrl === 'string' &&
      /^https?:\/\/.+/i.test(meta.artworkUrl.trim())
    ) {
      artwork.push({
        src: meta.artworkUrl.trim(),
        sizes: '512x512',
        type: 'image/jpeg'
      });
    }
    if (pngFallback) {
      artwork.push({
        src: pngFallback,
        sizes: '192x192',
        type: 'image/png'
      });
    }

    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: meta.title || 'Flashcard 3D',
        artist: meta.artist || (safeLang === 'zh' ? 'Tiếng Trung' : 'Tiếng Anh'),
        album: meta.album || 'Flashcard 3D • Nghe nền',
        artwork
      });
    } catch {
      // Bỏ qua an toàn trên trình duyệt không hỗ trợ MediaMetadata đầy đủ
    }
  },

  /**
   * MỞ KHÓA ÂM THANH NỀN NGAY TRONG CÚ CHẠM NGƯỜI DÙNG (BẮT BUỘC GỌI TRONG CLICK HANDLER)
   * Khởi chạy ngay file WAV 60s (`loop = true`) trên 1 thẻ <audio> duy nhất gắn DOM.
   * @returns {boolean}
   */
  unlockFromUserGesture() {
    if (!this.isSupported()) return false;

    stopLegacyTingAudio();
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Bỏ qua an toàn
      }
    }

    // iOS 17+ Safari AudioSession API: ép chế độ 'playback' để phát cả khi gạt công tắc Im lặng
    try {
      const navAny = /** @type {any} */ (navigator);
      if (navAny?.audioSession && 'type' in navAny.audioSession) {
        navAny.audioSession.type = 'playback';
      }
    } catch {
      // Bỏ qua an toàn
    }

    const audio = getOrCreatePlayer();
    if (!audio) return false;

    isBackgroundPlaying = true;
    registerMediaSessionHandlers();
    const releaseTransition = beginInternalTransition(2500);

    try {
      const silenceUrl = getSilenceLoop60sUrl();
      audio.loop = true; // LUÔN BẬT LOOP = TRUE!
      if (!isPlayingSilenceLoop || audio.src !== silenceUrl) {
        audio.src = silenceUrl;
      }
      applyPlaybackRate(audio, 1.0);
      isPlayingSilenceLoop = true;
      const p = audio.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          releaseTransition();
        }).catch(() => {
          isPlayingSilenceLoop = false;
          releaseTransition();
        });
      } else {
        releaseTransition();
      }
      return true;
    } catch {
      isPlayingSilenceLoop = false;
      releaseTransition();
      return false;
    }
  },

  /**
   * Tải trước Blob MP3 vào RAM 0ms cho thẻ kế tiếp (chỉ kích hoạt khi có `workerUrl` hỗ trợ CORS)
   * @param {string} text
   * @param {{ lang?: 'en' | 'zh', voiceId?: string, workerUrl?: string }} [options={}]
   * @returns {Promise<boolean>}
   */
  async prefetchText(text, options = {}) {
    const cleanWorker =
      typeof options.workerUrl === 'string' ? options.workerUrl.trim() : '';
    if (!cleanWorker || !/^https?:\/\/.+/i.test(cleanWorker)) return false;
    if (typeof fetch !== 'function' || !this.isSupported()) return false;

    const clean = sanitizeTtsText(text);
    if (!clean) return false;

    const targetLang = resolveForeignAudioLang(options.lang, clean);
    const preset = resolveBgVoicePreset(targetLang, options.voiceId || '');
    const chunks = splitTextIntoChunks(clean, MAX_TTS_CHUNK_LEN);
    if (chunks.length === 0) return false;

    const firstUrl = buildWorkerEndpointUrl(
      cleanWorker,
      chunks[0],
      targetLang,
      preset
    );
    if (!firstUrl) return false;
    if (prefetchedBlobCache.has(firstUrl) || prefetchInFlight.has(firstUrl)) {
      return true;
    }

    prefetchInFlight.add(firstUrl);
    try {
      const res = await fetch(firstUrl, { mode: 'cors' });
      if (!res.ok) return false;
      const blob = await res.blob();
      if (!blob || blob.size < 200) return false;
      const blobUrl = URL.createObjectURL(blob);
      storePrefetchedBlob(firstUrl, blobUrl);
      return true;
    } catch {
      return false;
    } finally {
      prefetchInFlight.delete(firstUrl);
    }
  },

  /**
   * Đợi chính xác `ms` mili-giây bằng 1 file WAV 60s duy nhất (`loop = true`)
   * kết hợp nhịp `timeupdate` của CoreMedia + `setTimeout` dự phòng
   * (KHÔNG tạo rác ObjectURL, KHÔNG bị đóng băng khi tắt màn hình Safari/Android!).
   * @param {number} ms
   * @param {number} [expectedToken]
   * @returns {Promise<boolean>}
   */
  async waitMs(ms, expectedToken = sessionToken) {
    const safeTotal = Math.max(0, Math.round(Number(ms) || 0));
    if (safeTotal <= 0) return expectedToken === sessionToken;
    if (expectedToken !== sessionToken) return false;

    if (!this.isSupported()) {
      return await new Promise((resolve) => {
        const id = setTimeout(
          () => resolve(expectedToken === sessionToken),
          safeTotal
        );
        cancelCurrentPlaybackFn = () => {
          clearTimeout(id);
          resolve(false);
        };
      });
    }

    const audio = getOrCreatePlayer();
    if (!audio) return expectedToken === sessionToken;

    isBackgroundPlaying = true;
    const deadline = Date.now() + safeTotal;

    // Giữ thẻ <audio> chạy liên tục trên file WAV im lặng 60s (`loop = true`)
    const silenceStarted = await ensureSilenceLoopPlaying(audio);
    if (expectedToken !== sessionToken) return false;

    const remainingNow = deadline - Date.now();
    if (remainingNow <= 0) return expectedToken === sessionToken;

    return await new Promise((resolve) => {
      let settled = false;
      /** @type {ReturnType<typeof setTimeout> | null} */
      let timerId = null;

      /** @param {boolean} ok */
      const done = (ok) => {
        if (settled) return;
        settled = true;
        if (timerId) {
          clearTimeout(timerId);
          timerId = null;
        }
        audio.removeEventListener('timeupdate', checkDeadline);
        if (cancelCurrentPlaybackFn === abortWait) {
          cancelCurrentPlaybackFn = null;
        }
        resolve(ok);
      };

      const abortWait = () => done(false);

      const checkDeadline = () => {
        if (settled) return;
        if (expectedToken !== sessionToken) {
          done(false);
          return;
        }
        if (Date.now() >= deadline) {
          done(true);
        }
      };

      if (cancelCurrentPlaybackFn) {
        cancelCurrentPlaybackFn();
      }
      cancelCurrentPlaybackFn = abortWait;

      if (silenceStarted) {
        audio.addEventListener('timeupdate', checkDeadline);
      }

      // Luôn chạy song song 1 setTimeout chính xác cho lúc màn hình sáng / môi trường test
      timerId = setTimeout(checkDeadline, Math.max(10, deadline - Date.now()));
    });
  },

  /**
   * Đọc văn bản ngoại ngữ ('en' | 'zh') xuyên tắt màn hình bằng Sticky Single-Voice
   * @param {string} text
   * @param {SpeakOptions} [options={}]
   * @returns {Promise<boolean>}
   */
  async speakText(text, options = {}) {
    const token =
      typeof options.sessionToken === 'number'
        ? options.sessionToken
        : sessionToken;
    if (token !== sessionToken) return false;

    const clean = sanitizeTtsText(text);
    if (!clean) return true;

    const targetLang = resolveForeignAudioLang(options.lang, clean);
    const preset = resolveBgVoicePreset(targetLang, options.voiceId || '');
    const safeRate =
      typeof options.rate === 'number' && Number.isFinite(options.rate)
        ? Math.min(2.0, Math.max(0.5, options.rate))
        : 0.9;
    const keepSessionAlive = options.keepSessionAlive !== false;
    const speakStartTs = Date.now();

    // Chế độ tắt tiếng (giả lập nhịp đọc bằng đồng hồ WAV im lặng 60s)
    if (options.isMuted) {
      const simMs = Math.min(8000, Math.max(1200, 1000 + clean.length * 75));
      const ok = await this.waitMs(simMs, token);
      lastDiagnostic = {
        ok,
        mode: 'muted',
        providerLabel: 'Tắt tiếng (Giả lập)',
        voiceId: preset.id,
        durationMs: Date.now() - speakStartTs,
        errorReason: '',
        canRunLocked: true,
        timestamp: Date.now()
      };
      return ok;
    }

    isBackgroundPlaying = keepSessionAlive;
    const chunks = splitTextIntoChunks(clean, MAX_TTS_CHUNK_LEN);

    /** @type {'worker' | 'mp3' | 'system' | 'failed'} */
    let usedMode = 'failed';
    let usedLabel = preset.label;
    let lastErrorReason = '';

    for (const chunk of chunks) {
      if (token !== sessionToken) return false;

      const candidates = buildStickyVoiceCandidates(
        chunk,
        targetLang,
        preset,
        options.workerUrl || ''
      );

      let chunkSpoken = false;

      for (const candidate of candidates) {
        if (token !== sessionToken) return false;

        // Ưu tiên phát ngay từ RAM nếu Worker đã Pre-fetch thành Blob URL
        const cachedBlobUrl =
          candidate.cacheKey && prefetchedBlobCache.get(candidate.cacheKey);
        const playUrl = cachedBlobUrl || candidate.url;

        const maxPlayMs = Math.max(
          12000,
          Math.round(
            (chunk.length * (targetLang === 'zh' ? 450 : 220)) / safeRate
          ) + 4500
        );

        const result = await playSpeechUrlImmortal(playUrl, {
          rate: safeRate,
          token,
          loadTimeoutMs: 7500,
          maxPlayMs,
          keepSessionAlive
        });

        if (result.status === 'aborted' || token !== sessionToken) {
          return false;
        }
        if (result.status === 'ended') {
          chunkSpoken = true;
          usedMode = candidate.mode;
          usedLabel = candidate.label;
          lastErrorReason = '';
          break;
        }
        lastErrorReason = result.errorReason || 'MEDIA_ERR';
      }

      // Nhánh giọng Hệ thống (khi người dùng chọn 'system' HOẶC khi MP3 bị mạng/trình duyệt chặn lúc màn hình đang sáng)
      if (!chunkSpoken && token === sessionToken) {
        const spokeLocally = await speakLocalFallbackWhenVisible(
          chunk,
          targetLang,
          safeRate,
          token,
          options.fallbackVoice || null
        );
        if (token !== sessionToken) return false;

        if (spokeLocally) {
          usedMode = 'system';
          usedLabel =
            options.fallbackVoice?.name || 'Giọng Hệ thống (Trình duyệt)';
        } else {
          // Màn hình đang khóa và nguồn MP3 không phản hồi -> giữ nhịp WAV 60s để không bao giờ treo phiên
          if (!lastErrorReason) {
            lastErrorReason =
              preset.provider === 'system'
                ? 'SYSTEM_VOICE_LOCKED_BLOCKED'
                : 'OFFLINE_OR_BLOCKED';
          }
          const fallbackWaitMs = Math.min(
            4500,
            Math.max(1000, chunk.length * 70)
          );
          const waited = await this.waitMs(fallbackWaitMs, token);
          if (!waited) return false;
        }
      }
    }

    lastDiagnostic = {
      ok: usedMode === 'worker' || usedMode === 'mp3' || usedMode === 'system',
      mode: usedMode,
      providerLabel: usedLabel,
      voiceId: preset.id,
      durationMs: Math.max(0, Date.now() - speakStartTs),
      errorReason: lastErrorReason,
      canRunLocked: usedMode === 'worker' || usedMode === 'mp3',
      timestamp: Date.now()
    };

    return token === sessionToken;
  },

  /**
   * Bộ Chẩn đoán trực tiếp ngay trên thiết bị (phục vụ nút "Nghe thử giọng phát nền" trong SettingsModal)
   * @param {string} text
   * @param {SpeakOptions} [options={}]
   * @returns {Promise<AudioDiagnosticResult>}
   */
  async probeBackgroundAudio(text, options = {}) {
    if (!this.isSupported()) {
      return {
        ok: false,
        mode: 'failed',
        providerLabel: 'Không hỗ trợ Audio',
        voiceId: options.voiceId || '',
        durationMs: 0,
        errorReason: 'AUDIO_UNSUPPORTED',
        canRunLocked: false,
        timestamp: Date.now()
      };
    }

    this.unlockFromUserGesture();
    const token = this.bumpSession();
    await this.speakText(text, {
      ...options,
      sessionToken: token,
      isMuted: false,
      keepSessionAlive: false
    });

    // Sau khi nghe thử xong, dừng sạch thẻ <audio> để không chạy ngầm im lặng
    const result = this.getLastDiagnostic();
    if (token === sessionToken) {
      this.stop();
    }
    return result;
  },

  /**
   * Dừng hẳn phát nền, hủy mọi bước đang chờ & đồng bộ trạng thái Màn hình khóa
   */
  stop() {
    sessionToken += 1;
    isBackgroundPlaying = false;
    isPlayingSilenceLoop = false;
    clearPendingExternalPauseCheck();

    if (cancelCurrentPlaybackFn) {
      cancelCurrentPlaybackFn();
      cancelCurrentPlaybackFn = null;
    }

    if (sharedAudio) {
      const releaseTransition = beginInternalTransition(300);
      try {
        sharedAudio.pause();
      } catch {
        // Bỏ qua an toàn
      } finally {
        releaseTransition();
      }
    }

    if (
      typeof navigator !== 'undefined' &&
      'mediaSession' in navigator &&
      navigator.mediaSession
    ) {
      try {
        navigator.mediaSession.playbackState = 'paused';
      } catch {
        // Bỏ qua an toàn
      }
    }
  },

  extractForeignExampleText,
  resolveForeignAudioLang
};

export default BackgroundAudioEngine;