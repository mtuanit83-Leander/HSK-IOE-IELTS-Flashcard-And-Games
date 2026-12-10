// ============================================================================
// FILE 15c: src/services/audio/mediaSessionBridge.js
// NGUỒN GỐC: Tầng 2 - Tách từ backgroundAudioEngine.js Ver 2.0 (Sóng 3 - Đợt 3A)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 10/12/2026 - 06:00 (GMT+7)
// NHIỆM VỤ: Cầu nối OS MediaSession, Khiên tương thích ngược & Fallback cục bộ
//           cho Động cơ Phát nền Xuyên Tắt Màn Hình (`BackgroundAudioEngine`):
//           1. Quản lý & đăng ký các nút điều khiển Màn hình khóa / Tai nghe
//              Bluetooth / Phím Media bàn phím (`setMediaHandlers`,
//              `registerMediaSessionHandlers`, `setMediaPlaybackState`,
//              `syncMediaPositionState`, `updateMediaMetadata`,
//              `invokeExternalPause`).
//           2. Tắt sạch Khiên WAV 15s cũ (`stopLegacyTingAudio`) để iOS chỉ
//              quản lý duy nhất 1 phiên âm thanh nền.
//           3. Fallback đọc bằng `window.speechSynthesis` khi màn hình đang
//              sáng (`speakLocalFallbackWhenVisible`) dành cho chế độ `'system'`
//              hoặc khi mạng chặn MP3 online.
// ============================================================================

import { getFallbackArtworkPng } from './wavAndCache';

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
 * @typedef {Object} LocalFallbackSpeakOptions
 * @property {string} chunk
 * @property {'en' | 'zh'} lang
 * @property {number} rate
 * @property {() => boolean} isTokenValid
 * @property {(cancelFn: (() => void) | null) => void} setCancelHandler
 * @property {() => ((() => void) | null)} getCancelHandler
 * @property {SpeechSynthesisVoice | null} [preferredVoice]
 */

// ============================================================================
// 1. TRẠNG THÁI HANDLERS & ĐIỀU KHIỂN MEDIA SESSION (MÀN HÌNH KHÓA / TAI NGHE)
// ============================================================================

/** @type {MediaHandlers} */
let registeredHandlers = {
  onPlay: null,
  onPause: null,
  onNext: null,
  onPrev: null,
  onStop: null,
  onExternalPause: null
};

/** @type {(() => void) | null} */
let beforePauseOrStopHook = null;

/**
 * Đăng ký hook nội bộ chạy trước khi xử lý pause/stop từ MediaSession
 * (dùng để xóa bộ đếm xác nhận pause ngoài ý muốn của lõi audio)
 * @param {(() => void) | null} hookFn
 */
export const setBeforePauseOrStopHook = (hookFn) => {
  beforePauseOrStopHook = typeof hookFn === 'function' ? hookFn : null;
};

/**
 * Đăng ký các nút điều khiển Màn hình khóa & Tai nghe Bluetooth an toàn cho mọi OS/Browser
 * (Ép null seekbackward/seekforward để iOS luôn hiện nút |<< và >>| thay vì ±10s)
 */
export const registerMediaSessionHandlers = () => {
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
    if (typeof beforePauseOrStopHook === 'function') {
      beforePauseOrStopHook();
    }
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
    if (typeof beforePauseOrStopHook === 'function') {
      beforePauseOrStopHook();
    }
    if (typeof registeredHandlers.onStop === 'function') {
      registeredHandlers.onStop();
    } else if (typeof registeredHandlers.onPause === 'function') {
      registeredHandlers.onPause();
    }
  });
};

/**
 * Cập nhật bộ hàm điều khiển Màn hình khóa, Tai nghe Bluetooth & Phím Media
 * @param {MediaHandlers} [handlers={}]
 */
export const setMediaHandlers = (handlers = {}) => {
  registeredHandlers = {
    ...registeredHandlers,
    ...handlers
  };
  registerMediaSessionHandlers();
};

/**
 * Kích hoạt callback `onExternalPause` khi hệ điều hành thực sự ngắt phiên phát
 */
export const invokeExternalPause = () => {
  if (typeof registeredHandlers.onExternalPause === 'function') {
    try {
      registeredHandlers.onExternalPause();
    } catch (err) {
      console.warn('[mediaSessionBridge] onExternalPause error:', err);
    }
  }
};

/**
 * Đồng bộ trạng thái phát (`playing` | `paused` | `none`) lên OS MediaSession
 * @param {'playing' | 'paused' | 'none'} playbackState
 */
export const setMediaPlaybackState = (playbackState) => {
  if (
    typeof navigator === 'undefined' ||
    !('mediaSession' in navigator) ||
    !navigator.mediaSession
  ) {
    return;
  }
  try {
    navigator.mediaSession.playbackState = playbackState;
  } catch {
    // Bỏ qua an toàn
  }
};

/**
 * Cập nhật trạng thái tiến trình phát (giúp thanh Media Notification trên Android Chrome không bị ẩn)
 * @param {HTMLAudioElement | null} audio
 */
export const syncMediaPositionState = (audio) => {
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
 * Cập nhật tiêu đề thẻ, phiên âm, bộ thẻ & ảnh bìa hiển thị trên Màn hình khóa / Notification
 * @param {MediaMetadataInput} [meta={}]
 */
export const updateMediaMetadata = (meta = {}) => {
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
};

// ============================================================================
// 2. KHIÊN TƯƠNG THÍCH NGƯỢC & FALLBACK GIỌNG HỆ THỐNG KHI MÀN HÌNH SÁNG
// ============================================================================

/**
 * Tạm dừng thẻ <audio> Khiên WAV cũ (nếu có) để iOS chỉ quản lý đúng 1 phiên âm thanh nền
 */
export const stopLegacyTingAudio = () => {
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
 * Kiểm tra 1 giọng Web Speech có khớp ngôn ngữ ngoại ngữ mục tiêu ('en' | 'zh') không
 * @param {SpeechSynthesisVoice | null | undefined} voice
 * @param {'en' | 'zh'} lang
 * @returns {boolean}
 */
const isVoiceMatchingForeignLang = (voice, lang) => {
  if (!voice || typeof voice.lang !== 'string') return false;
  const tag = voice.lang.replace('_', '-').toLowerCase();
  if (lang === 'zh') {
    return tag.startsWith('zh') || tag.startsWith('cmn');
  }
  return tag.startsWith('en');
};

/**
 * Fallback cục bộ bằng `window.speechSynthesis` CHỈ KHI màn hình đang mở
 * (dành cho tùy chọn `'system'` hoặc khi nguồn MP3 bị mạng/trình duyệt chặn lúc sáng màn)
 * @param {LocalFallbackSpeakOptions} opts
 * @returns {Promise<boolean>}
 */
export const speakLocalFallbackWhenVisible = ({
  chunk,
  lang,
  rate,
  isTokenValid,
  setCancelHandler,
  getCancelHandler,
  preferredVoice = null
}) => {
  if (
    typeof window === 'undefined' ||
    !window.speechSynthesis ||
    (typeof document !== 'undefined' && document.visibilityState === 'hidden')
  ) {
    return Promise.resolve(false);
  }
  if (!isTokenValid()) return Promise.resolve(false);

  return new Promise((resolve) => {
    let settled = false;
    /** @type {ReturnType<typeof setTimeout> | null} */
    let guardTimer = null;

    /** @param {boolean} ok */
    const done = (ok) => {
      if (settled) return;
      settled = true;
      if (guardTimer) {
        clearTimeout(guardTimer);
        guardTimer = null;
      }
      if (getCancelHandler() === abortLocal) {
        setCancelHandler(null);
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

    setCancelHandler(abortLocal);

    try {
      window.speechSynthesis.cancel();
      if (window.speechSynthesis.paused) window.speechSynthesis.resume();

      const u = new SpeechSynthesisUtterance(chunk);
      const targetLangTag = lang === 'zh' ? 'zh-CN' : 'en-US';
      u.lang = targetLangTag;
      u.rate = Math.min(2.0, Math.max(0.5, Number.isFinite(rate) ? rate : 0.9));

      if (isVoiceMatchingForeignLang(preferredVoice, lang) && preferredVoice) {
        u.voice = preferredVoice;
      }

      u.onend = () => done(isTokenValid());
      u.onerror = () => done(false);

      guardTimer = setTimeout(
        () => done(isTokenValid()),
        Math.max(8000, chunk.length * (lang === 'zh' ? 420 : 180))
      );

      window.speechSynthesis.speak(u);
    } catch {
      done(false);
    }
  });
};