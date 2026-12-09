// ============================================================================
// FILE 83a/93: src/hooks/app/useSpeechController.js
// NGUỒN GỐC: Tách Sóng 2 từ src/hooks/useAppLogic.js (Block 6.4 - Ver 1.6)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 10/12/2026 - 05:36 (GMT+7)
// NHIỆM VỤ: Chuyên trách toàn bộ hệ thống Âm thanh & Phát âm cục bộ của
//           useAppLogic:
//           1. Bộ helper chọn giọng tách riêng EN/ZH (`selectedVoice_en` /
//              `selectedVoice_zh`, tương thích ngược `selectedVoice` cũ) và
//              khóa giọng phát nền cố định (`bgVoice_en` / `bgVoice_zh`).
//           2. Khiên Sưởi Ấm Âm Thanh WAV 10Hz 15s (`playTing`,
//              `releaseShieldDebounced`, `stopShieldImmediately`) giữ loa
//              Bluetooth không ngủ khi đọc Web Speech API.
//           3. Hook `useSpeechController`: cung cấp `speak()`, `stopSpeaking()`
//              (khóa phiên đơn điệu `speakSessionIdRef`, smart overload callback)
//              và `handleTestBackgroundAudio()` (Diagnostic Probe nối thẳng
//              `BackgroundAudioEngine.probeBackgroundAudio` đầy đủ `| 'muted'`).
//           4. Thuần ngoại ngữ ('en' | 'zh', R06A = 0), sạch 0/0/0/0 Radar
//              & 0 lỗi `tsc -p jsconfig.json --noEmit`.
// ============================================================================

import { useRef, useCallback } from 'react';
import {
  BackgroundAudioEngine,
  DEFAULT_BG_VOICE_BY_LANG
} from '@/services/backgroundAudioEngine';

const HANZI_REGEX = /[\u4e00-\u9fff]/;

// ============================================================================
// 1. PURE VOICE RESOLUTION HELPERS (EN / ZH — TƯƠNG THÍCH NGƯỢC)
// ============================================================================

/**
 * Đọc mã giọng phát nền cố định (`bgVoice_en` / `bgVoice_zh`) từ cấu hình
 * @param {Record<string, any> | null | undefined} settingsObj
 * @param {'en' | 'zh'} lang
 * @returns {string}
 */
export const resolveBgVoiceIdFromSettings = (settingsObj, lang) => {
  const safeLang = lang === 'zh' ? 'zh' : 'en';
  const key = safeLang === 'zh' ? 'bgVoice_zh' : 'bgVoice_en';
  const raw = settingsObj?.[key];
  if (typeof raw === 'string' && raw.trim()) {
    return raw.trim();
  }
  return DEFAULT_BG_VOICE_BY_LANG[safeLang];
};

/**
 * Đọc tên giọng Hệ thống tách riêng theo ngôn ngữ (`selectedVoice_en` / `selectedVoice_zh`)
 * có tương thích ngược với khóa `selectedVoice` cũ.
 * @param {Record<string, any> | null | undefined} settingsObj
 * @param {'en' | 'zh'} lang
 * @returns {string}
 */
export const resolveSystemVoiceNameFromSettings = (settingsObj, lang) => {
  const safeLang = lang === 'zh' ? 'zh' : 'en';
  const perLangKey = safeLang === 'zh' ? 'selectedVoice_zh' : 'selectedVoice_en';
  const perLangVal = settingsObj?.[perLangKey];
  if (typeof perLangVal === 'string' && perLangVal.trim()) {
    return perLangVal.trim();
  }
  const legacyVal = settingsObj?.selectedVoice;
  return typeof legacyVal === 'string' ? legacyVal.trim() : '';
};

/**
 * Kiểm tra 1 giọng Web Speech có khớp ngôn ngữ mục tiêu ('en' | 'zh') hay không
 * @param {any} voice
 * @param {'en' | 'zh'} lang
 * @returns {boolean}
 */
export const isVoiceMatchingLang = (voice, lang) => {
  if (!voice || typeof voice.lang !== 'string') return false;
  const tag = voice.lang.replace('_', '-').toLowerCase();
  if (lang === 'zh') {
    return tag.startsWith('zh') || tag.startsWith('cmn');
  }
  return tag.startsWith('en');
};

/**
 * Chọn giọng đọc cục bộ dự phòng theo ngôn ngữ ngoại ngữ ('en' | 'zh')
 * @param {any[]} voices
 * @param {'en' | 'zh'} lang
 * @param {string} [selectedVoiceName='']
 * @returns {SpeechSynthesisVoice | null}
 */
export const resolveLocalFallbackVoice = (
  voices,
  lang,
  selectedVoiceName = ''
) => {
  if (!Array.isArray(voices) || voices.length === 0) return null;
  if (selectedVoiceName) {
    const exact = voices.find(
      (v) => v && v.name === selectedVoiceName && isVoiceMatchingLang(v, lang)
    );
    if (exact) return exact;
  }
  const exactLocale = lang === 'zh' ? 'zh-cn' : 'en-us';
  return (
    voices.find(
      (v) =>
        v &&
        typeof v.lang === 'string' &&
        v.lang.replace('_', '-').toLowerCase() === exactLocale
    ) ||
    voices.find((v) => isVoiceMatchingLang(v, lang)) ||
    null
  );
};

// ============================================================================
// 2. [AUDIO WAKE LOCK] KHIÊN SƯỞI ẤM ÂM THANH LIÊN TỤC (15s WAV LOOP)
// ============================================================================

/**
 * Khởi tạo luồng WAV 10Hz siêu trầm lặp vô tận để giữ loa Bluetooth không bị ngủ
 * @returns {HTMLAudioElement | null}
 */
export const createTingAudio = () => {
  const win = typeof window !== 'undefined' ? /** @type {any} */ (window) : null;
  if (win && win.fc_tingAudio) {
    return win.fc_tingAudio;
  }
  try {
    const sampleRate = 44100;
    const duration = 15.0; // 15 giây
    const numSamples = Math.floor(sampleRate * duration);
    const buffer = new ArrayBuffer(44 + numSamples * 2);
    const view = new DataView(buffer);

    /**
     * @param {DataView} dataView
     * @param {number} offset
     * @param {string} str
     */
    const writeString = (dataView, offset, str) => {
      for (let i = 0; i < str.length; i++) {
        dataView.setUint8(offset + i, str.charCodeAt(i));
      }
    };

    // Viết Header chuẩn cho file .WAV
    writeString(view, 0, 'RIFF');
    view.setUint32(4, 36 + numSamples * 2, true);
    writeString(view, 8, 'WAVE');
    writeString(view, 12, 'fmt ');
    view.setUint32(16, 16, true); // PCM
    view.setUint16(20, 1, true); // Format 1
    view.setUint16(22, 1, true); // 1 Channel (Mono)
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true); // Byte rate
    view.setUint16(32, 2, true); // Block align
    view.setUint16(34, 16, true); // 16 bit
    writeString(view, 36, 'data');
    view.setUint32(40, numSamples * 2, true);

    // Tạo sóng Sine 10Hz với âm lượng không đổi 5% (không fade-out)
    for (let i = 0; i < numSamples; i++) {
      const timeSec = i / sampleRate;
      const amplitude = 32767 * 0.05;
      const sample = amplitude * Math.sin(2 * Math.PI * 10 * timeSec);
      view.setInt16(44 + i * 2, sample, true);
    }

    const blob = new Blob([buffer], { type: 'audio/wav' });
    const audio = new Audio(URL.createObjectURL(blob));
    audio.setAttribute('playsinline', 'true');
    audio.setAttribute('webkit-playsinline', 'true');
    audio.preload = 'auto';
    audio.loop = true; // Lặp vô tận tạo lớp Khiên bền vững
    if (win) {
      win.fc_tingAudio = audio;
    }
    return audio;
  } catch (e) {
    console.warn('WAV Gen Error:', e);
    return null;
  }
};

/**
 * Kích hoạt hoặc duy trì luồng Khiên Sưởi Ấm Âm Thanh WAV 15s trước khi đọc TTS
 */
export const playTing = () => {
  try {
    const win = typeof window !== 'undefined' ? /** @type {any} */ (window) : null;
    const audio = createTingAudio();
    if (audio) {
      // Hủy đồng hồ hẹn giờ tắt khiên (nếu có)
      if (win && win.fc_tingAudioTimeout) {
        clearTimeout(win.fc_tingAudioTimeout);
        win.fc_tingAudioTimeout = null;
      }
      // Chỉ gọi play() nếu luồng đang ngủ. Nếu đang mở thì tái sử dụng!
      if (audio.paused) {
        audio.currentTime = 0;
        const playPromise = audio.play();
        if (playPromise !== undefined) {
          playPromise.catch(() => {
            /* Bỏ qua lỗi Auto-play của trình duyệt */
          });
        }
      }
    }
  } catch (e) {
    console.warn('Play Ting Error:', e);
  }
};

/**
 * Đóng khiên WAV 15s an toàn bằng kỹ thuật Debounce 3.5 giây sau khi kết thúc câu đọc
 */
export const releaseShieldDebounced = () => {
  if (typeof window === 'undefined') return;
  const win = /** @type {any} */ (window);
  if (win.fc_tingAudioTimeout) clearTimeout(win.fc_tingAudioTimeout);
  win.fc_tingAudioTimeout = setTimeout(() => {
    win.fc_tingAudioTimeout = null;
    if (win.fc_tingAudio) win.fc_tingAudio.pause();
  }, 3500);
};

/**
 * Cắt khiên WAV 15s tức thời (khi Dừng / Mute / Unmount / chuyển sang BackgroundAudioEngine)
 */
export const stopShieldImmediately = () => {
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

// ============================================================================
// 3. MAIN SUB-HOOK: useSpeechController
// ============================================================================

/**
 * @typedef {Object} SpeechControllerParams
 * @property {import('react').MutableRefObject<Record<string, any>>} latestStateRef
 * @property {any[]} voices
 * @property {import('react').MutableRefObject<any>} audioTimeoutRef
 * @property {import('react').MutableRefObject<any>} autoPlayTimeoutRef
 */

/**
 * Hook quản lý đọc TTS cục bộ, Khiên WAV 15s & Bộ Chẩn đoán phát nền (Diagnostic Probe)
 * @param {SpeechControllerParams} params
 */
export const useSpeechController = ({
  latestStateRef,
  voices,
  audioTimeoutRef,
  autoPlayTimeoutRef
}) => {
  const speakSessionIdRef = useRef(0);
  const explicitStopRef = useRef(false);

  // Đọc văn bản ngoại ngữ bằng giọng Hệ thống tách riêng EN/ZH (`selectedVoice_en` / `selectedVoice_zh`),
  // chốt chặn safeRate/safePitch, smart overload callback & khóa phiên đơn điệu
  const speak = useCallback(
    /**
     * @param {any} text
     * @param {any} [rate=null]
     * @param {any} [voice=null]
     * @param {any} [onEnd=null]
     */
    (text, rate = null, voice = null, onEnd = null) => {
      // Tương thích ngược thông minh: nếu bất kỳ Mini-Game nào truyền nhầm callback vào vị trí 2/3
      let resolvedRate = rate;
      let resolvedVoice = voice;
      let resolvedOnEnd = onEnd;

      if (typeof resolvedRate === 'function') {
        resolvedOnEnd = resolvedRate;
        resolvedRate = null;
        resolvedVoice = null;
      } else if (typeof resolvedVoice === 'function') {
        resolvedOnEnd = resolvedVoice;
        resolvedVoice = null;
      }

      let ended = false;
      const safeOnEnd = () => {
        if (ended) return;
        ended = true;
        if (typeof resolvedOnEnd === 'function') {
          try {
            resolvedOnEnd();
          } catch (err) {
            console.warn('[useSpeechController] speak onEnd error:', err);
          }
        }
      };

      explicitStopRef.current = false;
      const mySessionId = ++speakSessionIdRef.current;

      if (audioTimeoutRef?.current) {
        clearTimeout(audioTimeoutRef.current);
        audioTimeoutRef.current = null;
      }

      const cleanText =
        typeof text === 'string'
          ? text.trim()
          : typeof text === 'number' && Number.isFinite(text)
          ? String(text)
          : '';

      if (!cleanText) {
        safeOnEnd();
        return;
      }

      if (latestStateRef.current?.isMuted) {
        const simulatedDuration = 1200 + cleanText.length * 80;
        const onSimDone = () => {
          if (audioTimeoutRef) audioTimeoutRef.current = null;
          if (
            !explicitStopRef.current &&
            mySessionId === speakSessionIdRef.current
          ) {
            safeOnEnd();
          }
        };
        if (audioTimeoutRef) {
          audioTimeoutRef.current = setTimeout(onSimDone, simulatedDuration);
        } else {
          setTimeout(onSimDone, simulatedDuration);
        }
        return;
      }

      if (typeof window === 'undefined' || !window.speechSynthesis) {
        safeOnEnd();
        return;
      }

      // Kích hoạt "Khiên Sưởi Ấm Liên Tục" trước khi đọc TTS
      playTing();
      try {
        window.speechSynthesis.cancel();
        if (window.speechSynthesis.paused) window.speechSynthesis.resume();
      } catch {
        // Bỏ qua an toàn
      }

      const createAndSpeak = () => {
        if (audioTimeoutRef) audioTimeoutRef.current = null;
        if (
          explicitStopRef.current ||
          mySessionId !== speakSessionIdRef.current
        ) {
          return;
        }

        const currentSettings = latestStateRef.current?.settings || {};
        const defaultRate =
          typeof currentSettings.rate === 'number' &&
          Number.isFinite(currentSettings.rate) &&
          currentSettings.rate >= 0.3 &&
          currentSettings.rate <= 2.5
            ? currentSettings.rate
            : 0.9;

        const safeRate =
          typeof resolvedRate === 'number' &&
          Number.isFinite(resolvedRate) &&
          resolvedRate >= 0.3 &&
          resolvedRate <= 2.5
            ? resolvedRate
            : defaultRate;

        const safePitch =
          typeof currentSettings.pitch === 'number' &&
          Number.isFinite(currentSettings.pitch) &&
          currentSettings.pitch >= 0.5 &&
          currentSettings.pitch <= 2.0
            ? currentSettings.pitch
            : 1;

        const u = new SpeechSynthesisUtterance(cleanText);
        /** @type {any} */ (window).fc_currentUtterance = u;

        const detectedShortLang = HANZI_REGEX.test(cleanText) ? 'zh' : 'en';
        const detectedLang = detectedShortLang === 'zh' ? 'zh-CN' : 'en-US';
        u.lang = detectedLang;

        const availableVoices =
          Array.isArray(voices) && voices.length > 0
            ? voices
            : typeof window.speechSynthesis.getVoices === 'function'
            ? window.speechSynthesis.getVoices() || []
            : [];

        let v =
          resolvedVoice &&
          typeof resolvedVoice === 'object' &&
          typeof resolvedVoice.lang === 'string'
            ? resolvedVoice
            : null;

        if (!v && availableVoices.length > 0) {
          const preferredVoiceName = resolveSystemVoiceNameFromSettings(
            currentSettings,
            detectedShortLang
          );
          v = resolveLocalFallbackVoice(
            availableVoices,
            detectedShortLang,
            preferredVoiceName
          );
        }

        if (v) u.voice = v;
        u.rate = safeRate;
        u.pitch = safePitch;

        const handleSpeechSettled = () => {
          // Chỉ thu hồi Khiên WAV 15s & bắn callback nếu đây đúng là phiên đọc mới nhất!
          if (mySessionId === speakSessionIdRef.current) {
            /** @type {any} */ (window).fc_currentUtterance = null;
            releaseShieldDebounced();
            if (!explicitStopRef.current) {
              safeOnEnd();
            }
          }
        };

        u.onend = handleSpeechSettled;
        u.onerror = handleSpeechSettled;

        try {
          window.speechSynthesis.speak(u);
        } catch (err) {
          console.warn('[useSpeechController] speechSynthesis.speak error:', err);
          handleSpeechSettled();
        }
      };

      if (audioTimeoutRef) {
        audioTimeoutRef.current = setTimeout(createAndSpeak, 300);
      } else {
        setTimeout(createAndSpeak, 300);
      }
    },
    [audioTimeoutRef, latestStateRef, voices]
  );

  // Dừng tức thời mọi phát âm TTS cục bộ, Khiên WAV 15s và bộ hẹn giờ âm thanh
  const stopSpeaking = useCallback(() => {
    explicitStopRef.current = true;
    speakSessionIdRef.current += 1;
    stopShieldImmediately();

    if (typeof window !== 'undefined') {
      try {
        if (window.speechSynthesis) window.speechSynthesis.cancel();
      } catch {
        // Bỏ qua an toàn
      }
      /** @type {any} */ (window).fc_currentUtterance = null;
    }
    if (audioTimeoutRef?.current) {
      clearTimeout(audioTimeoutRef.current);
      audioTimeoutRef.current = null;
    }
    if (autoPlayTimeoutRef?.current) {
      clearTimeout(autoPlayTimeoutRef.current);
      autoPlayTimeoutRef.current = null;
    }
  }, [audioTimeoutRef, autoPlayTimeoutRef]);

  // Nghe thử & Chẩn đoán trực tiếp giọng phát nền đa nền tảng (phục vụ SettingsModal Ver 1.2)
  const handleTestBackgroundAudio = useCallback(
    /**
     * @param {string} [sampleText='']
     * @param {number | null} [customRate=null]
     * @param {string} [customWorkerUrl='']
     * @param {string} [customBgVoiceId='']
     * @returns {Promise<{ ok: boolean, mode: 'worker' | 'mp3' | 'system' | 'failed' | 'muted', providerLabel: string, durationMs: number, errorReason: string, canRunLocked: boolean }>}
     */
    async (
      sampleText = '',
      customRate = null,
      customWorkerUrl = '',
      customBgVoiceId = ''
    ) => {
      const s = latestStateRef.current || {};
      const activeLang = BackgroundAudioEngine.resolveForeignAudioLang(
        s.lang,
        sampleText
      );
      const cleanText =
        typeof sampleText === 'string' && sampleText.trim()
          ? sampleText.trim()
          : activeLang === 'zh'
          ? '你好，欢迎学习中文。'
          : 'Hello, welcome to Flashcard 3D.';

      const settingsObj = s.settings || {};
      const safeRate =
        typeof customRate === 'number' && Number.isFinite(customRate)
          ? customRate
          : typeof settingsObj.rate === 'number' &&
            Number.isFinite(settingsObj.rate)
          ? settingsObj.rate
          : 0.9;
      const workerUrl =
        typeof customWorkerUrl === 'string' && customWorkerUrl.trim()
          ? customWorkerUrl.trim()
          : typeof settingsObj.bgTtsWorkerUrl === 'string'
          ? settingsObj.bgTtsWorkerUrl.trim()
          : '';
      const activeBgVoiceId =
        typeof customBgVoiceId === 'string' && customBgVoiceId.trim()
          ? customBgVoiceId.trim()
          : resolveBgVoiceIdFromSettings(settingsObj, activeLang);

      const selectedSysVoiceName = resolveSystemVoiceNameFromSettings(
        settingsObj,
        activeLang
      );
      const fallbackVoice = resolveLocalFallbackVoice(
        voices,
        activeLang,
        selectedSysVoiceName
      );

      if (!BackgroundAudioEngine.isSupported()) {
        const startedAt = Date.now();
        await new Promise((resolve) => {
          speak(cleanText, safeRate, fallbackVoice, () => resolve(undefined));
        });
        return {
          ok: true,
          mode: 'system',
          providerLabel: fallbackVoice?.name || 'Giọng Hệ thống',
          durationMs: Date.now() - startedAt,
          errorReason: 'Trình duyệt không hỗ trợ Audio Blob nền',
          canRunLocked: false
        };
      }

      stopShieldImmediately();

      if (typeof BackgroundAudioEngine.probeBackgroundAudio === 'function') {
        return await BackgroundAudioEngine.probeBackgroundAudio(cleanText, {
          lang: activeLang,
          rate: safeRate,
          voiceId: activeBgVoiceId,
          workerUrl,
          fallbackVoice
        });
      }

      const startedAt = Date.now();
      BackgroundAudioEngine.unlockFromUserGesture();
      const token = BackgroundAudioEngine.bumpSession();
      const ok = await BackgroundAudioEngine.speakText(cleanText, {
        lang: activeLang,
        rate: safeRate,
        voiceId: activeBgVoiceId,
        workerUrl,
        isMuted: false,
        sessionToken: token,
        fallbackVoice
      });
      return {
        ok: Boolean(ok),
        mode: ok ? (activeBgVoiceId === 'system' ? 'system' : 'mp3') : 'failed',
        providerLabel: activeBgVoiceId,
        durationMs: Date.now() - startedAt,
        errorReason: ok ? '' : 'Không phát được âm thanh thử',
        canRunLocked: Boolean(ok && activeBgVoiceId !== 'system')
      };
    },
    [latestStateRef, speak, voices]
  );

  return {
    speak,
    stopSpeaking,
    handleTestBackgroundAudio,
    playTing,
    stopShieldImmediately
  };
};

export default useSpeechController;