// ============================================================================
// FILE NEW: src/services/backgroundAudioEngine.js
// PHIÊN BẢN: Ver 1.1
// NGÀY GIỜ NÂNG CẤP: 03/12/2026 - 22:25 (GMT+7)
// NHIỆM VỤ: Động cơ Phát tự động xuyên tắt màn hình & chuyển tab ĐA NỀN TẢNG
//           ("Universal Single-Audio Podcast Engine" — chuẩn zingmp3.vn).
//           Nâng cấp Ver 1.1:
//           1. Diệt Race Condition khi chuyển nguồn <audio>: thay cờ boolean
//              `isInternalTransition` bằng bộ đếm chiều sâu giao dịch
//              `internalTransitionDepth` (kèm chốt idempotent & safety guard)
//              để `unlockFromUserGesture()` -> `playSingleUrl()` tuyệt đối
//              không kích hoạt oan `onExternalPause()` làm tắt Auto-Play.
//           2. Giữ tên phương thức chuẩn `setMediaHandlers` và bổ sung alias
//              phòng thủ `setControlHandlers` nhằm tương thích 2 lớp.
//           3. Bảo toàn 100% tương thích đa nền tảng (iOS WebKit, Android
//              Chrome/Samsung/Firefox, Windows/macOS/Linux Desktop), thuần
//              ngoại ngữ ('en' | 'zh', R06A = 0), 0/0/0/0 Radar & 0 lỗi tsc.
// ============================================================================

const HANZI_REGEX = /[\u4e00-\u9fff]/;

// Dấu thanh & ký tự nguyên âm đặc trưng tiếng Việt (dùng để lọc bỏ phần dịch nghĩa trong card.example)
const VIETNAMESE_CHAR_REGEX =
  /[àáảãạăắằẳẵặâấầẩẫậđèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵ]/i;

// Giới hạn bộ nhớ đệm WAV trên RAM (chống rò rỉ ObjectURL khi học hàng giờ)
const MAX_WAV_CACHE_ENTRIES = 48;

// Ngưỡng cắt đoạn văn bản dài an toàn cho mọi nguồn TTS MP3
const MAX_TTS_CHUNK_LEN = 150;

// Nhịp chờ tối thiểu & tối đa cho bộ sinh WAV đồng hồ
const MIN_WAV_MS = 100;
const MAX_WAV_MS = 25000;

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
 * @property {string} [workerUrl]
 * @property {boolean} [isMuted]
 * @property {number} [sessionToken]
 * @property {SpeechSynthesisVoice | null} [fallbackVoice]
 */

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
    // Bỏ tiền tố nhãn phổ biến như "Example:", "Ex:", "Ví dụ:", "VD:", "A:", "B:"
    let cleaned = line
      .replace(/^(?:example|ex|e\.g\.|ví dụ|vd|例句|例)\s*[:：\-–—]\s*/i, '')
      .replace(/^[A-Z]\s*[:：]\s*/, '')
      .trim();

    if (!cleaned) continue;

    if (safeLang === 'zh') {
      // Tiếng Trung: chỉ giữ các dòng thực sự chứa chữ Hán
      if (!HANZI_REGEX.test(cleaned)) continue;

      // Xóa các cụm trong ngoặc () hoặc （） không chứa chữ Hán (thường là Pinyin hoặc nghĩa Việt)
      cleaned = cleaned
        .replace(/\([^)]*\)/g, (seg) => (HANZI_REGEX.test(seg) ? seg : ''))
        .replace(/（[^）]*）/g, (seg) => (HANZI_REGEX.test(seg) ? seg : ''))
        .trim();

      // Nếu có dấu phân cách phần dịch phía sau (" - ", " / ", " -> ", " => ", " : ")
      const splitParts = cleaned.split(/\s*(?:->|=>|\||\/|—|–|\s-\s|:\s)\s*/);
      const hanziParts = splitParts
        .map((p) => p.trim())
        .filter((p) => HANZI_REGEX.test(p) && !VIETNAMESE_CHAR_REGEX.test(p));

      const finalZh = hanziParts.join(' ').replace(/\s+/g, ' ').trim();
      if (finalZh && HANZI_REGEX.test(finalZh)) {
        extractedParts.push(finalZh);
      }
    } else {
      // Tiếng Anh: bỏ dòng thuần chú thích dịch tiếng Việt
      // Trước tiên gỡ ngoặc đơn có chứa ký tự tiếng Việt hoặc chữ Hán
      cleaned = cleaned
        .replace(/\([^)]*\)/g, (seg) =>
          VIETNAMESE_CHAR_REGEX.test(seg) || HANZI_REGEX.test(seg) ? '' : seg
        )
        .replace(/（[^）]*）/g, '')
        .trim();

      // Nếu dòng có ngăn cách phần dịch bằng " - ", " – ", " — ", " => ", " -> ", " | "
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

      // Nếu vẫn còn dấu tiếng Việt hoặc không có chữ cái Latin -> bỏ qua dòng dịch này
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

  // Không đọc lặp nếu câu ví dụ trùng hệt mặt trước thẻ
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

    // Nếu 1 câu đơn vẫn dài hơn maxLen -> tách tiếp theo dấu phẩy hoặc khoảng trắng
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
// BỘ SINH WAV 10Hz (CHỐNG SILENCE DETECTOR ANDROID + GIỮ BLUETOOTH iOS)
// ============================================================================

/** @type {Map<number, string>} */
const wavBlobUrlCache = new Map();

/**
 * Tạo hoặc lấy lại ObjectURL WAV sóng sin 10Hz biên độ 0.5% (tai người không nghe thấy)
 * @param {number} durationMs
 * @returns {string}
 */
const getSilenceWavUrl = (durationMs) => {
  const safeMs = Math.min(
    MAX_WAV_MS,
    Math.max(
      MIN_WAV_MS,
      Math.round((Number.isFinite(durationMs) ? durationMs : 500) / 100) * 100
    )
  );

  const cached = wavBlobUrlCache.get(safeMs);
  if (cached) return cached;

  const sampleRate = 22050;
  const durationSec = safeMs / 1000;
  const numSamples = Math.max(1, Math.floor(sampleRate * durationSec));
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

  // Sóng sin 10Hz biên độ 0.5% (amplitude ~164/32767) — vô thanh với tai người nhưng vượt Silence Detector
  const amplitude = 32767 * 0.005;
  const twoPiFreq = 2 * Math.PI * 10;
  for (let i = 0; i < numSamples; i++) {
    const sample = amplitude * Math.sin(twoPiFreq * (i / sampleRate));
    view.setInt16(44 + i * 2, Math.round(sample), true);
  }

  const blob = new Blob([buffer], { type: 'audio/wav' });
  const url = URL.createObjectURL(blob);

  // Giới hạn kích thước cache (LRU đơn giản)
  if (wavBlobUrlCache.size >= MAX_WAV_CACHE_ENTRIES) {
    const oldestKey = wavBlobUrlCache.keys().next().value;
    if (oldestKey !== undefined) {
      const oldestUrl = wavBlobUrlCache.get(oldestKey);
      wavBlobUrlCache.delete(oldestKey);
      if (oldestUrl) {
        try {
          URL.revokeObjectURL(oldestUrl);
        } catch {
          // Bỏ qua an toàn
        }
      }
    }
  }

  wavBlobUrlCache.set(safeMs, url);
  return url;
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
// BỘ XÂY DỰNG NGUỒN MP3 ĐA TẦNG (CHỈ HỖ TRỢ EN & ZH)
// ============================================================================

/**
 * Xây dựng danh sách URL MP3 theo thứ tự ưu tiên từ cao xuống thấp
 * @param {string} chunk
 * @param {'en' | 'zh'} lang
 * @param {string} [workerUrl='']
 * @returns {string[]}
 */
const buildTtsCandidateUrls = (chunk, lang, workerUrl = '') => {
  const encoded = encodeURIComponent(chunk);
  /** @type {string[]} */
  const urls = [];

  // Tầng 0: Cloudflare Worker Neural TTS (nếu người dùng tự cấu hình trong Cài đặt)
  const cleanWorker = typeof workerUrl === 'string' ? workerUrl.trim() : '';
  if (cleanWorker && /^https?:\/\/.+/i.test(cleanWorker)) {
    const sep = cleanWorker.includes('?') ? '&' : '?';
    urls.push(
      `${cleanWorker}${sep}text=${encoded}&lang=${lang === 'zh' ? 'zh' : 'en'}`
    );
  }

  // Tầng 1: Nguồn MP3 Online tích hợp sẵn (0 cần API Key, hoạt động ngay trên GitHub Pages)
  if (lang === 'zh') {
    urls.push(
      `https://fanyi.baidu.com/gettts?lan=zh&text=${encoded}&spd=5&source=web`
    );
    urls.push(`https://dict.youdao.com/dictvoice?audio=${encoded}&le=zh`);
    urls.push(
      `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=gtx&tl=zh-CN&q=${encoded}`
    );
  } else {
    urls.push(`https://dict.youdao.com/dictvoice?audio=${encoded}&type=2`);
    urls.push(
      `https://fanyi.baidu.com/gettts?lan=en&text=${encoded}&spd=3&source=web`
    );
    urls.push(
      `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=gtx&tl=en&q=${encoded}`
    );
  }

  return urls;
};

// ============================================================================
// LÕI ĐỘNG CƠ SINGLE-AUDIO PODCAST ĐA NỀN TẢNG (SINGLETON)
// ============================================================================

/** @type {HTMLAudioElement | null} */
let sharedAudio = null;
let sessionToken = 0;
let isBackgroundPlaying = false;

// Bộ đếm chiều sâu giao dịch nội bộ (diệt hoàn toàn Race Condition khi đổi audio.src chồng nhau)
let internalTransitionDepth = 0;

/** @type {(() => void) | null} */
let cancelCurrentPlaybackFn = null;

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
 * Mở 1 phiên chuyển trạng thái nội bộ có chốt giải phóng idempotent & safety guard chống kẹt
 * @param {number} [safetyReleaseMs=0]
 * @returns {() => void}
 */
const beginInternalTransition = (safetyReleaseMs = 0) => {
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
      // Một số trình duyệt (Firefox cũ / WebView) không hỗ trợ action này -> bỏ qua an toàn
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
    // Bỏ qua an toàn nếu trình duyệt không chấp nhận giá trị nhất thời
  }
};

/**
 * Khởi tạo hoặc lấy thẻ <audio> bất tử duy nhất của toàn ứng dụng
 * @returns {HTMLAudioElement | null}
 */
const getOrCreatePlayer = () => {
  if (sharedAudio) return sharedAudio;
  if (typeof Audio === 'undefined') return null;

  const audio = new Audio();
  audio.setAttribute('playsinline', 'true');
  audio.setAttribute('webkit-playsinline', 'true');
  audio.preload = 'auto';
  enforcePreservePitch(audio);

  // Mỗi lần thực sự bắt đầu phát: tái khẳng định MediaSession (fix iOS Safari ẩn |<< >>|)
  audio.addEventListener('playing', () => {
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

  // Bắt sự kiện PAUSE từ hệ điều hành (cuộc gọi đến, tháo tai nghe Bluetooth, app nhạc khác)
  audio.addEventListener('pause', () => {
    if (internalTransitionDepth > 0 || audio.ended) return;
    if (!isBackgroundPlaying) return;

    // Xác nhận đúng là OS dừng ngoài ý muốn -> đồng bộ lại UI về Tạm dừng
    isBackgroundPlaying = false;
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
 * Phát 1 URL âm thanh trên thẻ <audio> duy nhất kèm Watchdog chống treo mạng & kiểm tra phiên
 * @param {string} url
 * @param {{ rate: number, token: number, loadTimeoutMs: number, maxPlayMs: number, isWaitClip?: boolean }} opts
 * @returns {Promise<'ended' | 'error' | 'aborted'>}
 */
const playSingleUrl = (url, opts) => {
  const audio = getOrCreatePlayer();
  if (!audio) return Promise.resolve('error');
  if (opts.token !== sessionToken) return Promise.resolve('aborted');

  return new Promise((resolve) => {
    let settled = false;
    let hasStartedPlaying = false;
    /** @type {ReturnType<typeof setTimeout> | null} */
    let loadTimer = null;
    /** @type {ReturnType<typeof setTimeout> | null} */
    let playTimer = null;
    /** @type {(() => void) | null} */
    let releaseTransition = null;

    /** @param {'ended' | 'error' | 'aborted'} status */
    const finish = (status) => {
      if (settled) return;
      settled = true;
      if (loadTimer) clearTimeout(loadTimer);
      if (playTimer) clearTimeout(playTimer);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
      audio.removeEventListener('loadedmetadata', onLoadedMeta);
      audio.removeEventListener('playing', onPlaying);
      if (cancelCurrentPlaybackFn === abortNow) {
        cancelCurrentPlaybackFn = null;
      }
      if (releaseTransition) {
        releaseTransition();
        releaseTransition = null;
      }
      resolve(status);
    };

    const abortNow = () => {
      finish('aborted');
    };

    const onEnded = () => {
      finish(opts.token === sessionToken ? 'ended' : 'aborted');
    };

    const onError = () => {
      finish(opts.token === sessionToken ? 'error' : 'aborted');
    };

    const onLoadedMeta = () => {
      applyPlaybackRate(audio, opts.isWaitClip ? 1.0 : opts.rate);
      syncMediaPositionState(audio);
    };

    const onPlaying = () => {
      hasStartedPlaying = true;
      if (loadTimer) {
        clearTimeout(loadTimer);
        loadTimer = null;
      }
      applyPlaybackRate(audio, opts.isWaitClip ? 1.0 : opts.rate);
      syncMediaPositionState(audio);
    };

    if (cancelCurrentPlaybackFn) {
      cancelCurrentPlaybackFn();
    }
    cancelCurrentPlaybackFn = abortNow;

    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);
    audio.addEventListener('loadedmetadata', onLoadedMeta);
    audio.addEventListener('playing', onPlaying);

    // Watchdog 1: Giới hạn thời gian chờ nạp mạng (tránh treo mãi khi mạng chập chờn)
    loadTimer = setTimeout(() => {
      if (!hasStartedPlaying) {
        finish('error');
      }
    }, opts.loadTimeoutMs);

    // Watchdog 2: Giới hạn trần thời gian phát clip
    playTimer = setTimeout(() => {
      finish('ended');
    }, opts.maxPlayMs);

    // Chuyển src liền mạch trong giao dịch nội bộ (an toàn khi chồng chéo với unlockFromUserGesture)
    releaseTransition = beginInternalTransition(opts.loadTimeoutMs + 500);
    try {
      audio.loop = false;
      audio.src = url;
      applyPlaybackRate(audio, opts.isWaitClip ? 1.0 : opts.rate);
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            if (releaseTransition) {
              releaseTransition();
              releaseTransition = null;
            }
            if (opts.token !== sessionToken) {
              finish('aborted');
            }
          })
          .catch(() => {
            if (releaseTransition) {
              releaseTransition();
              releaseTransition = null;
            }
            finish('error');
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
      finish('error');
    }
  });
};

/**
 * Fallback cục bộ bằng window.speechSynthesis CHỈ KHI màn hình đang mở (Offline / tường lửa chặn MP3)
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
// PUBLIC API CỦA BACKGROUND AUDIO ENGINE
// ============================================================================

export const BackgroundAudioEngine = {
  /**
   * Kiểm tra trình duyệt có hỗ trợ đầy đủ thẻ <audio> & Blob WAV không
   * @returns {boolean}
   */
  isSupported() {
    return (
      typeof window !== 'undefined' &&
      typeof Audio !== 'undefined' &&
      typeof Blob !== 'undefined' &&
      typeof URL !== 'undefined' &&
      typeof URL.createObjectURL === 'function'
    );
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
   * Cấp quyền phát xuyên tắt màn hình trên iOS Safari/Chrome, Android Chrome/Firefox & Desktop.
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
      // Bỏ qua an toàn trên trình duyệt chưa hỗ trợ audioSession
    }

    const audio = getOrCreatePlayer();
    if (!audio) return false;

    isBackgroundPlaying = true;
    registerMediaSessionHandlers();
    const releaseTransition = beginInternalTransition(2000);

    try {
      const primeUrl = getSilenceWavUrl(150);
      audio.loop = false;
      audio.src = primeUrl;
      applyPlaybackRate(audio, 1.0);
      const p = audio.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          releaseTransition();
        }).catch(() => {
          releaseTransition();
        });
      } else {
        releaseTransition();
      }
      return true;
    } catch {
      releaseTransition();
      return false;
    }
  },

  /**
   * Đợi chính xác `ms` mili-giây bằng đồng hồ WAV 10Hz chạy trên <audio> duy nhất
   * (KHÔNG bị iOS Safari hay Android Chrome đóng băng/bóp nhịp khi tắt màn hình!)
   * @param {number} ms
   * @param {number} [expectedToken]
   * @returns {Promise<boolean>} true nếu chờ đủ trọn vẹn, false nếu bị dừng giữa chừng
   */
  async waitMs(ms, expectedToken = sessionToken) {
    const safeTotal = Math.max(0, Math.round(Number(ms) || 0));
    if (safeTotal <= 0) return expectedToken === sessionToken;
    if (expectedToken !== sessionToken) return false;

    // Fallback setTimeout an toàn trong môi trường test (jsdom / Vitest)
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

    isBackgroundPlaying = true;
    let remaining = safeTotal;

    while (remaining > 0 && expectedToken === sessionToken) {
      const sliceMs = Math.min(MAX_WAV_MS, Math.max(MIN_WAV_MS, remaining));
      const wavUrl = getSilenceWavUrl(sliceMs);
      const res = await playSingleUrl(wavUrl, {
        rate: 1.0,
        token: expectedToken,
        loadTimeoutMs: 4000,
        maxPlayMs: sliceMs + 3500,
        isWaitClip: true
      });

      if (res === 'aborted' || expectedToken !== sessionToken) {
        return false;
      }

      // Nếu trình duyệt chặn audio (vd chưa unlock) -> rơi về timeout để không vòng lặp 0ms
      if (res === 'error') {
        const ok = await new Promise((resolve) => {
          const id = setTimeout(
            () => resolve(expectedToken === sessionToken),
            sliceMs
          );
          cancelCurrentPlaybackFn = () => {
            clearTimeout(id);
            resolve(false);
          };
        });
        if (!ok) return false;
      }

      remaining -= sliceMs;
    }

    return expectedToken === sessionToken;
  },

  /**
   * Đọc văn bản ngoại ngữ ('en' | 'zh') xuyên tắt màn hình bằng 3-Tier TTS Cascade
   * @param {string} text
   * @param {SpeakOptions} [options={}]
   * @returns {Promise<boolean>} true nếu hoàn tất trọn vẹn phiên đọc, false nếu bị hủy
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
    const safeRate =
      typeof options.rate === 'number' && Number.isFinite(options.rate)
        ? Math.min(2.0, Math.max(0.5, options.rate))
        : 0.9;

    // Chế độ tắt tiếng (giả lập nhịp đọc bằng đồng hồ WAV không âm thanh)
    if (options.isMuted) {
      const simMs = Math.min(8000, Math.max(1200, 1000 + clean.length * 75));
      return await this.waitMs(simMs, token);
    }

    isBackgroundPlaying = true;
    const chunks = splitTextIntoChunks(clean, MAX_TTS_CHUNK_LEN);

    for (const chunk of chunks) {
      if (token !== sessionToken) return false;

      const candidateUrls = buildTtsCandidateUrls(
        chunk,
        targetLang,
        options.workerUrl || ''
      );

      let chunkSpoken = false;

      for (const url of candidateUrls) {
        if (token !== sessionToken) return false;

        const maxPlayMs = Math.max(
          12000,
          Math.round(
            (chunk.length * (targetLang === 'zh' ? 450 : 220)) / safeRate
          ) + 4000
        );

        const result = await playSingleUrl(url, {
          rate: safeRate,
          token,
          loadTimeoutMs: 7500,
          maxPlayMs,
          isWaitClip: false
        });

        if (result === 'aborted' || token !== sessionToken) {
          return false;
        }
        if (result === 'ended') {
          chunkSpoken = true;
          break;
        }
      }

      // Tầng 2 (Cứu hộ khi Offline / mọi nguồn MP3 đều thất bại):
      if (!chunkSpoken && token === sessionToken) {
        const spokeLocally = await speakLocalFallbackWhenVisible(
          chunk,
          targetLang,
          safeRate,
          token,
          options.fallbackVoice || null
        );
        if (token !== sessionToken) return false;
        if (!spokeLocally) {
          // Màn hình đang tắt và mất mạng -> giữ luồng chạy bằng nhịp WAV ngắn, không treo app
          const fallbackWaitMs = Math.min(
            5000,
            Math.max(1000, chunk.length * 70)
          );
          const waited = await this.waitMs(fallbackWaitMs, token);
          if (!waited) return false;
        }
      }
    }

    return token === sessionToken;
  },

  /**
   * Dừng hẳn phát nền, hủy mọi bước đang chờ & đồng bộ trạng thái Màn hình khóa
   */
  stop() {
    sessionToken += 1;
    isBackgroundPlaying = false;

    if (cancelCurrentPlaybackFn) {
      cancelCurrentPlaybackFn();
      cancelCurrentPlaybackFn = null;
    }

    if (sharedAudio) {
      const releaseTransition = beginInternalTransition();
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