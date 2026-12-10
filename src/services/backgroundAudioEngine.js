// ============================================================================
// FILE 15/86: src/services/backgroundAudioEngine.js
// NGUỒN GỐC: Tầng 2 - Background Audio Service (Universal Podcast Engine)
// PHIÊN BẢN: Ver 2.1 (Thin Facade + Single Immortal Loop State Machine — Sóng 3A)
// NGÀY GIỜ NÂNG CẤP: 10/12/2026 - 06:02 (GMT+7)
// NHIỆM VỤ: Động cơ Phát tự động xuyên tắt màn hình & chuyển tab ĐA NỀN TẢNG
//           ("Single Immortal Loop Audio" — Chuẩn kỹ thuật WebKit/CoreMedia).
//           Kiến trúc Ver 2.1 (Giải phẫu Sóng 3 - Đợt 3A):
//           1. Lắp ráp 3 mô-đun con chuyên biệt trong `src/services/audio/`:
//              - `ttsTextUtils.js` (Pure JS: Sticky Single-Voice, lọc ngoại ngữ,
//                cắt câu & dựng URL ứng viên, 0 DOM).
//              - `wavAndCache.js` (1 file WAV 60s 180Hz -62dB duy nhất, ảnh bìa
//                PNG 192x192 & LRU Pre-fetch Blob RAM 0ms).
//              - `mediaSessionBridge.js` (OS MediaSession, tắt Khiên WAV cũ &
//                fallback cục bộ khi màn hình sáng).
//           2. Giữ tập trung toàn bộ State Machine đồng bộ của 1 thẻ <audio>
//              bất tử gắn DOM (`loop = true` luôn bật, Pre-End Cutoff 80ms +
//              Wrap Detection, chống `onExternalPause` tự sát & Diagnostic Probe)
//              tại 1 tệp duy nhất -> 0% rủi ro race-condition trên Safari iOS.
//           3. Bảo toàn 100% hợp đồng API `Ver 2.0` (mọi named exports & default),
//              thuần ngoại ngữ ('en' | 'zh', R06A = 0), 0/0/0/0 Radar & 0 tsc.
// ============================================================================

import {
  MAX_TTS_CHUNK_LEN,
  BG_VOICE_PRESETS,
  DEFAULT_BG_VOICE_BY_LANG,
  resolveBgVoicePreset,
  resolveForeignAudioLang,
  sanitizeTtsText,
  extractForeignExampleText,
  splitTextIntoChunks,
  buildWorkerEndpointUrl,
  buildStickyVoiceCandidates
} from './audio/ttsTextUtils';

import {
  getSilenceLoop60sUrl,
  getPrefetchedBlob,
  prefetchWorkerBlob
} from './audio/wavAndCache';

import {
  setBeforePauseOrStopHook,
  registerMediaSessionHandlers,
  setMediaHandlers as bridgeSetMediaHandlers,
  invokeExternalPause,
  setMediaPlaybackState,
  syncMediaPositionState,
  updateMediaMetadata as bridgeUpdateMediaMetadata,
  stopLegacyTingAudio,
  speakLocalFallbackWhenVisible
} from './audio/mediaSessionBridge';

// Bảo toàn 100% Named Exports của Ver 2.0 cho toàn bộ dự án
export {
  BG_VOICE_PRESETS,
  DEFAULT_BG_VOICE_BY_LANG,
  resolveBgVoicePreset,
  resolveForeignAudioLang,
  sanitizeTtsText,
  extractForeignExampleText,
  splitTextIntoChunks
};

// ============================================================================
// HẰNG SỐ XÁC THỰC PAUSE NGOÀI Ý MUỐN (CHỐNG SAFARI iOS NHÁY PAUSE KHI KHÓA MÁY)
// ============================================================================
const EXTERNAL_PAUSE_CONFIRM_MS = 650;
const VISIBILITY_GRACE_WINDOW_MS = 1800;
const VISIBILITY_PAUSE_CONFIRM_MS = 1150;

/**
 * @typedef {import('./audio/mediaSessionBridge').MediaHandlers} MediaHandlers
 * @typedef {import('./audio/mediaSessionBridge').MediaMetadataInput} MediaMetadataInput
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
// LÕI STATE MACHINE: SINGLE IMMORTAL LOOP AUDIO (SINGLETON)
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

/**
 * Hủy bộ đếm xác nhận pause ngoài ý muốn (khi audio phát lại hoặc chuyển nguồn nội bộ)
 */
const clearPendingExternalPauseCheck = () => {
  if (pendingExternalPauseTimer) {
    clearTimeout(pendingExternalPauseTimer);
    pendingExternalPauseTimer = null;
  }
};

// Gắn hook dọn timer pause cho bridge MediaSession ngay khi nạp module
setBeforePauseOrStopHook(clearPendingExternalPauseCheck);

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
    if ('webkitPreservesPitch' in anyAudio) {
      anyAudio.webkitPreservesPitch = true;
    }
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

  // Mỗi lần thực sự phát: tái khẳng định MediaSession & hủy cờ cảnh báo pause thoáng qua
  audio.addEventListener('playing', () => {
    clearPendingExternalPauseCheck();
    setMediaPlaybackState('playing');
    registerMediaSessionHandlers();
    syncMediaPositionState(audio);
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

      // Xác nhận đúng là OS dừng thật (cuộc gọi đến / tháo tai nghe / app nhạc khác)
      isBackgroundPlaying = false;
      isPlayingSilenceLoop = false;
      setMediaPlaybackState('paused');
      invokeExternalPause();
    }, confirmDelay);
  });

  sharedAudio = audio;
  return sharedAudio;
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
      const effRate = Math.max(
        0.5,
        Number(audio.playbackRate) || opts.rate || 1
      );

      if (
        !hasStartedPlaying ||
        !Number.isFinite(duration) ||
        duration <= 0.25
      ) {
        return;
      }

      const remainingSec = Math.max(0, duration - currentTime - 0.06);
      const remainingMs = Math.max(
        80,
        Math.round((remainingSec / effRate) * 1000)
      );

      preEndTimer = setTimeout(() => {
        preEndTimer = null;
        if (settled || opts.token !== sessionToken) return;
        const cur = Number(audio.currentTime) || 0;
        const dur = Number(audio.duration) || duration;
        const elapsedSincePlay =
          playingStartTs > 0 ? Date.now() - playingStartTs : 0;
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
      if (
        hasStartedPlaying &&
        maxObservedTime > 0.2 &&
        cur < maxObservedTime - 0.12
      ) {
        finish('ended');
        return;
      }

      if (cur > maxObservedTime) {
        maxObservedTime = cur;
      }

      // Lưới an toàn 2 (Pre-End Cutoff): sát mép cuối 80ms -> kết thúc trước khi lặp!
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

// ============================================================================
// PUBLIC API CỦA BACKGROUND AUDIO ENGINE (Ver 2.1 — TƯƠNG THÍCH 100% Ver 2.0)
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
    bridgeSetMediaHandlers(handlers);
  },

  /**
   * Alias tương thích 2 lớp cho setMediaHandlers
   * @param {MediaHandlers} [handlers={}]
   */
  setControlHandlers(handlers = {}) {
    bridgeSetMediaHandlers(handlers);
  },

  /**
   * Cập nhật tiêu đề thẻ, phiên âm, bộ thẻ & ảnh bìa hiển thị trên Màn hình khóa / Notification
   * @param {MediaMetadataInput} [meta={}]
   */
  updateMediaMetadata(meta = {}) {
    bridgeUpdateMediaMetadata(meta);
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
    if (!this.isSupported()) return false;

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

    return await prefetchWorkerBlob(firstUrl);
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
        const cachedBlobUrl = candidate.cacheKey
          ? getPrefetchedBlob(candidate.cacheKey)
          : '';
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

      // Nhánh giọng Hệ thống (khi người dùng chọn 'system' HOẶC khi MP3 bị mạng/trình duyệt chặn lúc màn hình sáng)
      if (!chunkSpoken && token === sessionToken) {
        const spokeLocally = await speakLocalFallbackWhenVisible({
          chunk,
          lang: targetLang,
          rate: safeRate,
          isTokenValid: () => token === sessionToken,
          setCancelHandler: (fn) => {
            cancelCurrentPlaybackFn = fn;
          },
          getCancelHandler: () => cancelCurrentPlaybackFn,
          preferredVoice: options.fallbackVoice || null
        });
        if (token !== sessionToken) return false;

        if (spokeLocally) {
          usedMode = 'system';
          usedLabel =
            options.fallbackVoice?.name || 'Giọng Hệ thống (Trình duyệt)';
        } else {
          // Màn hình đang khóa và nguồn MP3 không phản hồi -> giữ nhịp WAV 60s chống treo phiên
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

    setMediaPlaybackState('paused');
  },

  extractForeignExampleText,
  resolveForeignAudioLang
};

export default BackgroundAudioEngine;