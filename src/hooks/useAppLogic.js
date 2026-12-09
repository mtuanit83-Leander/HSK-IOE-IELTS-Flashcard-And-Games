// ============================================================================
// FILE 83/86: src/hooks/useAppLogic.js
// NGUỒN GỐC: Tầng 6 - Block 6.4 (Main Controller - Version 1.09)
// PHIÊN BẢN: Ver 1.6
// NGÀY GIỜ NÂNG CẤP: 09/12/2026 - 22:50 (GMT+7)
// NHIỆM VỤ: "Switchboard" điều phối toàn cục. Hợp nhất AI Logic (6.2 - Facade
//           Sóng 1 Ver 2.0), Data I/O (6.3), Study Progress (6.5), AI Curator
//           (6.6), Mock Test Logic (6.7) và Exam Pool Logic (6.8).
//           Nâng cấp Ver 1.6 (Bọc thép Sóng 1 — Diệt triệt để lỗi nhảy số lẻ
//           `1 -> 3 -> 5...` trong Auto-Play nền):
//           1. Nâng cấp `advanceCardForBackground(delta, { bumpSession, fromIndex })`
//              nhận thêm chốt neo tường minh `fromIndex` từ `useAutoPlayEngine.js`:
//              khi `fromIndex` hợp lệ (`0 <= fromIndex < len`), luôn tính bước
//              nhảy trực tiếp từ đúng thẻ vừa phát xong (`fromIndex + delta`)
//              thay vì phụ thuộc gián tiếp vào `latestStateRef.current.currentCardIndex`
//              — đảm bảo toán học 100% tiến từng thẻ `1 -> 2 -> 3 -> 4 -> 5`,
//              không bao giờ cộng đúp `+2`.
//           2. Giữ nguyên tương thích 100% khi không truyền `fromIndex` (bấm
//              Next/Prev thủ công hoặc nút |<< >>| trên Màn hình khóa).
//           3. Bảo toàn 100% Ver 1.5 (`selectedVoice_en`/`zh`, `Diagnostic Probe`
//              có `| 'muted'`, `V6.0` Công tắc 2, Khiên WAV 15s, WakeLock tự
//              khôi phục, Túi Nháp 10/10, 0/0/0/0 Radar & 0 tsc).
// ============================================================================

import { useRef, useEffect, useCallback, useMemo } from 'react';
import { UI_TEXT } from '@/config/i18n';
import { STORAGE_KEYS } from '@/config/constants';
import { Utils } from '@/utils/helpers';
import { FcDB } from '@/services/db';
import {
  BackgroundAudioEngine,
  DEFAULT_BG_VOICE_BY_LANG
} from '@/services/backgroundAudioEngine';
import { useAiLogic } from './useAiLogic';
import { useDataIO } from './useDataIO';
import { useStudyProgress } from './useStudyProgress';
import { useAiCurator } from './useAiCurator';
import { useExamLogic } from './useExamLogic';
import { useExamPoolLogic } from './useExamPoolLogic';

// ============================================================================
// MODULE HELPERS: CHUẨN HÓA UNICODE NFC & BỘ KHÓA TÚI NHÁP 10/10 MINI-GAMES
// ============================================================================
const HANZI_REGEX = /[\u4e00-\u9fff]/;

const SPECIALIZED_RETRY_GAMES = new Set([
  'oddoneout',
  'fillblank',
  'spotmistake',
  'listening',
  'reading'
]);

/**
 * Chuẩn hóa khóa văn bản theo Unicode NFC + trim + lowercase
 * @param {any} val
 * @returns {string}
 */
const normalizeKey = (val) => {
  if (val === undefined || val === null) return '';
  const str = String(val).trim().toLowerCase();
  return typeof str.normalize === 'function' ? str.normalize('NFC') : str;
};

/**
 * Chuẩn hóa chữ ký mảng từ (dùng phân biệt bộ từ trong game OddOneOut)
 * @param {any} words
 * @returns {string}
 */
const normalizeWordSignature = (words) => {
  if (!Array.isArray(words)) return '';
  return words.map((w) => normalizeKey(w)).join('|');
};

/**
 * Chọn chuỗi không rỗng đầu tiên trong danh sách ứng viên
 * @param {Array<any>} candidates
 * @returns {string}
 */
const pickFirstNonEmptyString = (candidates) => {
  for (const val of candidates) {
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  return '';
};

/**
 * Đọc mã giọng phát nền cố định (`bgVoice_en` / `bgVoice_zh`) từ cấu hình
 * @param {Record<string, any> | null | undefined} settingsObj
 * @param {'en' | 'zh'} lang
 * @returns {string}
 */
const resolveBgVoiceIdFromSettings = (settingsObj, lang) => {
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
const resolveSystemVoiceNameFromSettings = (settingsObj, lang) => {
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
const isVoiceMatchingLang = (voice, lang) => {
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
const resolveLocalFallbackVoice = (voices, lang, selectedVoiceName = '') => {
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

/**
 * Trích xuất khóa định danh chính theo từng gameType — khớp 1:1 với db.js
 * @param {any} item
 * @param {string} [gameType='']
 * @returns {string}
 */
const extractRetryKey = (item, gameType = '') => {
  if (!item || typeof item !== 'object') return '';

  switch (gameType) {
    case 'listening':
      return pickFirstNonEmptyString([
        item.audioScript,
        item.questionText,
        item.term,
        item.origin?.term,
        item.question?.term
      ]);
    case 'reading': {
      const qText =
        typeof item.questionText === 'string' ? item.questionText.trim() : '';
      const pCtx =
        typeof item.passageContext === 'string'
          ? item.passageContext.trim()
          : '';
      if (qText && pCtx) return `${qText}::${pCtx}`;
      return pickFirstNonEmptyString([
        qText,
        pCtx,
        item.term,
        item.origin?.term,
        item.question?.term
      ]);
    }
    case 'fillblank':
      return pickFirstNonEmptyString([
        item.displaySentence,
        item.targetWord,
        item.term,
        item.origin?.term,
        item.question?.term
      ]);
    case 'spotmistake':
      return pickFirstNonEmptyString([
        item.wrongSentence,
        item.term,
        item.origin?.term,
        item.question?.term
      ]);
    case 'oddoneout':
      return pickFirstNonEmptyString([
        item.oddWord,
        item.term,
        item.origin?.term,
        item.question?.term
      ]);
    default:
      return pickFirstNonEmptyString([
        item.term,
        item.origin?.term,
        item.question?.term,
        item.displaySentence,
        item.wrongSentence,
        item.oddWord,
        item.audioScript,
        item.questionText
      ]);
  }
};

/**
 * Lấy tập toàn bộ khóa ứng viên chuẩn hóa NFC để removeFromRetryBag không bao giờ lệch khóa
 * @param {any} item
 * @param {string} [gameType='']
 * @returns {string[]}
 */
const getRetryCandidateKeys = (item, gameType = '') => {
  if (!item || typeof item !== 'object') return [];
  const rawList = [
    extractRetryKey(item, gameType),
    item.term,
    item.origin?.term,
    item.question?.term,
    item.displaySentence,
    item.targetWord,
    item.wrongSentence,
    item.oddWord,
    item.audioScript,
    item.questionText,
    item.passageContext
  ];
  /** @type {Set<string>} */
  const keySet = new Set();
  for (const val of rawList) {
    const k = normalizeKey(val);
    if (k) keySet.add(k);
  }
  return Array.from(keySet);
};

/**
 * Tự động đẩy (hoist) top-level term & definition để tương thích 100% Validator của db.js
 * @param {string} gameType
 * @param {Record<string, any>} questionData
 * @returns {Record<string, any>}
 */
const normalizeRetryItem = (gameType, questionData) => {
  const cloned = { ...questionData };
  const nestedOrigin =
    cloned.origin && typeof cloned.origin === 'object' ? cloned.origin : null;
  const nestedQuestion =
    cloned.question && typeof cloned.question === 'object'
      ? cloned.question
      : null;

  if (!SPECIALIZED_RETRY_GAMES.has(gameType)) {
    const rawTerm =
      cloned.term ||
      nestedQuestion?.term ||
      nestedOrigin?.term ||
      cloned.displaySentence ||
      '';
    const rawDef =
      cloned.definition ||
      nestedQuestion?.definition ||
      nestedOrigin?.definition ||
      cloned.meaning ||
      nestedQuestion?.meaning ||
      nestedOrigin?.meaning ||
      '';

    if (typeof rawTerm === 'string' && rawTerm.trim()) {
      cloned.term = rawTerm.trim();
    }
    if (typeof rawDef === 'string' && rawDef.trim()) {
      cloned.definition = rawDef.trim();
    } else if (cloned.term) {
      // Bảo vệ trường hợp thẻ khuyết nghĩa không bị db.js từ chối rút ra câm lặng
      cloned.definition = cloned.term;
    }
  }

  return cloned;
};

// ============================================================================
// [AUDIO WAKE LOCK] KHIÊN SƯỞI ẤM ÂM THANH LIÊN TỤC (15s WAV LOOP)
// ============================================================================
/**
 * Khởi tạo luồng WAV 10Hz siêu trầm lặp vô tận để giữ loa Bluetooth không bị ngủ
 * @returns {HTMLAudioElement | null}
 */
const createTingAudio = () => {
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

const playTing = () => {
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

// Hàm đóng khiên an toàn bằng kỹ thuật Debounce 3.5 giây
const releaseShieldDebounced = () => {
  if (typeof window === 'undefined') return;
  const win = /** @type {any} */ (window);
  if (win.fc_tingAudioTimeout) clearTimeout(win.fc_tingAudioTimeout);
  win.fc_tingAudioTimeout = setTimeout(() => {
    win.fc_tingAudioTimeout = null;
    if (win.fc_tingAudio) win.fc_tingAudio.pause();
  }, 3500);
};

// Cắt khiên tức thời (dùng khi người dùng chủ động bấm Dừng / Mute / Unmount / Chuyển sang BackgroundAudioEngine)
const stopShieldImmediately = () => {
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
// MAIN HOOK: useAppLogic
// ============================================================================
/**
 * Tổng đài điều phối toàn cục (Switchboard) kết nối CoreState và 6 Sub-Hooks
 * @param {Record<string, any>} core
 */
export const useAppLogic = (core) => {
  // 1. LẤY CORE STATE & STABLE SETTERS
  const {
    viewMode,
    lang,
    uiLang,
    cards,
    notebook,
    apiKey,
    currentCardIndex,
    isFlipped,
    isAutoPlaying,
    isShuffle,
    isAutoMode,
    isFlipLocked,
    settings,
    voices,
    globalRetryBag,
    aiHarvestPool,
    isDbReady,
    // Setters ổn định từ useState (không bao giờ đổi tham chiếu khi re-render)
    setToast,
    setIsFlipped,
    setIsContentHidden,
    setCards,
    setCurrentCardIndex,
    setIsAutoPlaying,
    setIsAutoMode,
    setIsBatterySaverMode,
    setIsMuted,
    setIsShuffle,
    setIsAiEnrichAll,
    setGlobalRetryBag,
    setIncorrectList,
    setShowIncorrectModal,
    setIsStudyingNotebook,
    setShowNotebook,
    setStudySourceName,
    setViewMode,
    setShowHelp,
    setWordSelectTarget,
    setShowHanziSelector,
    setCurrentHanziChar,
    setShowHanziWriter,
    setIsFlipLocked,
    setShowSettings,
    setShowAiConfigModal,
    setShowApiKeyModal,
    setShowWordSelect,
    setShowSaveLoadModal,
    setShowExamPoolManager,
    setIsGamePlaying,
    // Refs ổn định
    audioTimeoutRef,
    autoPlayTimeoutRef
  } = core;

  // Derived State
  const mainColor = lang === 'zh' ? 'red' : 'sky';
  const isCurrentCardInNotebookDerived = useMemo(() => {
    const currentTermKey = normalizeKey(cards?.[currentCardIndex]?.term);
    if (!currentTermKey || !Array.isArray(notebook)) return false;
    return notebook.some((n) => normalizeKey(n?.term) === currentTermKey);
  }, [cards, currentCardIndex, notebook]);

  // Ref nội bộ quản lý phiên đọc đơn điệu, dừng chủ động, timer điều hướng & hàng đợi ghi Túi Nháp
  const speakSessionIdRef = useRef(0);
  const explicitStopRef = useRef(false);
  const navTimeoutsRef = useRef(
    /** @type {Set<ReturnType<typeof setTimeout>>} */ (new Set())
  );
  const pendingRetryPersistMapRef = useRef(
    /** @type {Map<string, Record<string, any>>} */ (new Map())
  );
  const prevViewModeRef = useRef(viewMode);

  // Theo dõi trạng thái mở Modal qua Ref để không phải gỡ/gắn lại keydown listener liên tục
  const isAnyModalOpenRef = useRef(false);
  isAnyModalOpenRef.current = Boolean(
    core.showSettings ||
      core.showApiKeyModal ||
      core.showNotebook ||
      core.showManual ||
      core.showLinkManager ||
      core.showWordSelect ||
      core.showMastered ||
      core.showIncorrectModal ||
      core.showHelp ||
      core.showHanziSelector ||
      core.showHanziWriter ||
      core.showSaveLoadModal ||
      core.showAiChat ||
      core.showExamPoolManager ||
      core.showAiConfigModal
  );

  // [VÁ LỖI ĐỨT CÁP THU HOẠCH] Proxy Pattern truyền hàm thu hoạch vào useExamLogic
  const handleAutoHarvestToPoolRef = useRef(
    /** @type {((item: any, targetLang?: any, level?: any, topic?: any, typeToHarvest?: any) => void) | null} */ (
      null
    )
  );
  const harvestProxy = useCallback(
    /**
     * @param {any} item
     * @param {any} targetLang
     * @param {any} level
     * @param {any} topic
     * @param {any} typeToHarvest
     */
    (item, targetLang, level, topic, typeToHarvest) => {
      if (handleAutoHarvestToPoolRef.current) {
        handleAutoHarvestToPoolRef.current(
          item,
          targetLang,
          level,
          topic,
          typeToHarvest
        );
      }
    },
    []
  );

  // [MOCK TEST ERA] Khởi tạo ExamLogic tại cấp cao nhất để giữ State khi chuyển Tab
  const examLogic = useExamLogic(apiKey, harvestProxy);

  // Ref Isolation Pattern: Phong ấn State để dùng trong các hàm Async (Đồng bộ tức thời 0ms)
  const latestStateRef = useRef({
    cards,
    currentCardIndex,
    isFlipped,
    settings,
    isAutoPlaying,
    isFlipLocked,
    isAutoMode,
    notebook,
    incorrectList: core.incorrectList,
    mastered: core.mastered,
    isStudyingNotebook: core.isStudyingNotebook,
    studySourceName: core.studySourceName,
    isMuted: core.isMuted,
    isShuffle,
    isBatterySaverMode: core.isBatterySaverMode,
    aiHarvestPool,
    globalRetryBag,
    isDbReady,
    lang,
    dataMode: core.dataMode,
    currentLevel: core.currentLevel,
    currentTopic: core.currentTopic,
    viewMode,
    apiKey,
    aiConfig: core.aiConfig,
    isAiModeLearn: Boolean(core.isAiModeLearn),
    isAiEnrichAll: Boolean(core.isAiEnrichAll)
  });

  latestStateRef.current = {
    cards,
    currentCardIndex,
    isFlipped,
    settings,
    isAutoPlaying,
    isFlipLocked,
    isAutoMode,
    notebook,
    incorrectList: core.incorrectList,
    mastered: core.mastered,
    isStudyingNotebook: core.isStudyingNotebook,
    studySourceName: core.studySourceName,
    isMuted: core.isMuted,
    isShuffle,
    isBatterySaverMode: core.isBatterySaverMode,
    aiHarvestPool,
    globalRetryBag,
    isDbReady,
    lang,
    dataMode: core.dataMode,
    currentLevel: core.currentLevel,
    currentTopic: core.currentTopic,
    viewMode,
    apiKey,
    aiConfig: core.aiConfig,
    isAiModeLearn: Boolean(core.isAiModeLearn),
    isAiEnrichAll: Boolean(core.isAiEnrichAll)
  };

  // Helper quản lý bộ hẹn giờ điều hướng thẻ 150ms (chống rò rỉ & stale snapshot)
  const clearPendingNavTimeouts = useCallback(() => {
    navTimeoutsRef.current.forEach((id) => clearTimeout(id));
    navTimeoutsRef.current.clear();
  }, []);

  const scheduleNavTimeout = useCallback(
    /**
     * @param {() => void} fn
     * @param {number} [delay=150]
     */
    (fn, delay = 150) => {
      const id = setTimeout(() => {
        navTimeoutsRef.current.delete(id);
        fn();
      }, delay);
      navTimeoutsRef.current.add(id);
      return id;
    },
    []
  );

  // ==========================================================================
  // 2. UTILITY FUNCTIONS (t, showToast, getCardStyle, speak, stopSpeaking)
  // ==========================================================================
  const t = useCallback(
    /**
     * @param {string} key
     * @param {Record<string, any>} [params={}]
     * @returns {string}
     */
    (key, params = {}) => {
      const textDict = /** @type {Record<string, any>} */ (UI_TEXT || {});
      const dict = textDict[uiLang] || textDict.en || {};
      let text = dict[key] || key;
      if (typeof text === 'string' && params && typeof params === 'object') {
        Object.keys(params).forEach((p) => {
          text = text.split(`{${p}}`).join(String(params[p] ?? ''));
        });
      }
      return text;
    },
    [uiLang]
  );

  // Chuẩn hóa Toast: luôn đảm bảo `text` là String thuần (diệt 100% bẫy Object crash React)
  const showToast = useCallback(
    /**
     * @param {any} message
     * @param {string} [type='success']
     */
    (message, type = 'success') => {
      let normalizedText = 'Thông báo';
      let normalizedType =
        typeof type === 'string' && type.trim() ? type : 'success';

      if (typeof message === 'string') {
        normalizedText = message;
      } else if (message && typeof message === 'object') {
        normalizedText = String(message.text ?? message.message ?? 'Thông báo');
        if (typeof message.type === 'string' && message.type.trim()) {
          normalizedType = message.type;
        }
      } else if (message !== null && message !== undefined) {
        normalizedText = String(message);
      }

      setToast({ text: normalizedText, type: normalizedType, id: Date.now() });
    },
    [setToast]
  );

  const getCardStyle = useCallback(
    /**
     * @param {boolean} [isBack=false]
     * @returns {Record<string, any>}
     */
    (isBack = false) => {
      const fallbackSize = isBack ? 1.25 : 3;
      const rawSize = Number(
        isBack ? settings?.backFontSize : settings?.fontSize
      );
      // Chốt chặn an toàn chống NaN, số âm hoặc cỡ chữ lệch 26rem/36rem
      const size =
        Number.isFinite(rawSize) && rawSize > 0 && rawSize <= 10
          ? rawSize
          : fallbackSize;

      /** @type {Record<string, any>} */
      const style = {
        fontSize: `${size}rem`,
        fontWeight: settings?.fontWeight || 'bold'
      };
      switch (settings?.fontFamily) {
        case 'serif':
          style.fontFamily = '"Noto Serif SC", serif';
          break;
        case 'kaiti':
          style.fontFamily =
            '"KaiTi", "STKaiti", "楷体", "LXGW WenKai Lite", serif';
          break;
        case 'callig':
          style.fontFamily = '"Long Cang", cursive';
          break;
        default:
          style.fontFamily = 'ui-sans-serif, system-ui, sans-serif';
      }
      return style;
    },
    [settings]
  );

  // Đại phẫu speak(): hỗ trợ giọng tách riêng EN/ZH (`selectedVoice_en` / `selectedVoice_zh`),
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
            console.warn('[useAppLogic] speak onEnd error:', err);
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

      if (latestStateRef.current.isMuted) {
        const simulatedDuration = 1200 + cleanText.length * 80;
        const onSimDone = () => {
          if (audioTimeoutRef) audioTimeoutRef.current = null;
          if (!explicitStopRef.current && mySessionId === speakSessionIdRef.current) {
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
        if (explicitStopRef.current || mySessionId !== speakSessionIdRef.current) {
          return;
        }

        const currentSettings = latestStateRef.current.settings || {};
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
          console.warn('[useAppLogic] speechSynthesis.speak error:', err);
          handleSpeechSettled();
        }
      };

      if (audioTimeoutRef) {
        audioTimeoutRef.current = setTimeout(createAndSpeak, 300);
      } else {
        setTimeout(createAndSpeak, 300);
      }
    },
    [voices, audioTimeoutRef]
  );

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
      const s = latestStateRef.current;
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
    [speak, voices]
  );

  // Dọn đồng bộ toàn bộ trạng thái Auto-Play / Lật thẻ / TTS của màn hình Học Thẻ
  const resetLearnPlaybackState = useCallback(() => {
    clearPendingNavTimeouts();
    setIsAutoPlaying(false);
    setIsAutoMode(false);
    setIsFlipped(false);
    setIsContentHidden(false);
    BackgroundAudioEngine.stop();
    stopSpeaking();
  }, [
    clearPendingNavTimeouts,
    setIsAutoMode,
    setIsAutoPlaying,
    setIsContentHidden,
    setIsFlipped,
    stopSpeaking
  ]);

  // Tự động dừng Auto-Play, TTS & Công tắc 2 (V6.0) khi người dùng rời màn hình Học Thẻ qua BottomNav
  useEffect(() => {
    if (prevViewModeRef.current === 'learn' && viewMode !== 'learn') {
      resetLearnPlaybackState();
      if (typeof setIsAiEnrichAll === 'function') {
        setIsAiEnrichAll(false);
      }
    }
    prevViewModeRef.current = viewMode;
  }, [viewMode, resetLearnPlaybackState, setIsAiEnrichAll]);

  // Tự động xin lại WakeLock khi quay lại màn hình (nếu đang bật Chế độ Rảnh tay)
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const handleVisibilityChange = () => {
      if (
        document.visibilityState === 'visible' &&
        latestStateRef.current.isBatterySaverMode
      ) {
        Utils.requestWakeLock().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  // Cleanup toàn bộ timer, Audio nền & Khiên âm thanh khi unmount
  useEffect(() => {
    return () => {
      clearPendingNavTimeouts();
      BackgroundAudioEngine.stop();
      stopSpeaking();
    };
  }, [clearPendingNavTimeouts, stopSpeaking]);

  // ==========================================================================
  // 3. NAVIGATION (ĐIỀU HƯỚNG THẺ & PLAYBACK CONTROLS ĐA NỀN TẢNG VER 2.0)
  // ==========================================================================
  // Chuyển thẻ 0ms KHÔNG gọi stop()/stopSpeaking() để giữ phiên <audio> nền sống liên tục.
  // - Khi vòng lặp `while` tự hành của `useAutoPlayEngine.js` gọi:
  //   `advanceCardForBackground(1, { bumpSession: false, fromIndex: loopIndex })`:
  //   neo cứng bước nhảy từ đúng `fromIndex` vừa phát xong -> tuyệt đối không nhảy cóc `+2`,
  //   giữ nguyên `bgToken` và trả về `nextIdx` tức thì!
  // - Khi người dùng bấm Next/Prev thủ công hoặc nút |<< >>| trên Màn hình khóa:
  //   `bumpSession` = true -> ngắt ngay thẻ đang phát để nhảy sang thẻ mới!
  const advanceCardForBackground = useCallback(
    /**
     * @param {number} [delta=1]
     * @param {{ bumpSession?: boolean, fromIndex?: number }} [options={}]
     * @returns {number | null}
     */
    (delta = 1, options = {}) => {
      clearPendingNavTimeouts();
      if (options?.bumpSession) {
        BackgroundAudioEngine.bumpSession();
      }
      setIsFlipped(false);
      setIsContentHidden(false);
      if (latestStateRef.current) {
        latestStateRef.current.isFlipped = false;
      }

      const {
        cards: currentCards,
        isShuffle: currentShuffle,
        currentCardIndex: idx
      } = latestStateRef.current;

      if (!Array.isArray(currentCards) || currentCards.length === 0) {
        return null;
      }

      const len = currentCards.length;
      const safeDelta =
        typeof delta === 'number' && Number.isInteger(delta) ? delta : 1;

      // Bọc thép chốt neo `fromIndex`: nếu caller truyền chỉ số thẻ vừa phát xong hợp lệ
      // thì luôn tính bước tiến từ chính mốc đó (diệt hoàn toàn lỗi cộng đúp `+2`).
      const hasExplicitAnchor =
        typeof options?.fromIndex === 'number' &&
        Number.isInteger(options.fromIndex) &&
        options.fromIndex >= 0 &&
        options.fromIndex < len;

      const safeIdx = hasExplicitAnchor
        ? /** @type {number} */ (options.fromIndex)
        : typeof idx === 'number' &&
          Number.isInteger(idx) &&
          idx >= 0 &&
          idx < len
        ? idx
        : 0;

      if (safeDelta === 0) {
        latestStateRef.current.currentCardIndex = safeIdx;
        setCurrentCardIndex(safeIdx);
        return safeIdx;
      }

      /** @type {number} */
      let nextIdx = 0;

      if (safeDelta < 0) {
        nextIdx = (((safeIdx + safeDelta) % len) + len) % len;
        latestStateRef.current.currentCardIndex = nextIdx;
        setCurrentCardIndex(nextIdx);
        return nextIdx;
      }

      if (currentShuffle) {
        if (safeIdx >= len - 1) {
          const reshuffled = Utils.shuffleArray([...currentCards]);
          latestStateRef.current.cards = reshuffled;
          latestStateRef.current.currentCardIndex = 0;
          setCards(reshuffled);
          setCurrentCardIndex(0);
          showToast('Đã đi hết 1 vòng! Đang xáo trộn lại bộ bài.', 'info');
          return 0;
        }
        nextIdx = Math.min(safeIdx + safeDelta, len - 1);
        latestStateRef.current.currentCardIndex = nextIdx;
        setCurrentCardIndex(nextIdx);
        return nextIdx;
      }

      nextIdx = (safeIdx + safeDelta) % len;
      latestStateRef.current.currentCardIndex = nextIdx;
      setCurrentCardIndex(nextIdx);
      return nextIdx;
    },
    [
      clearPendingNavTimeouts,
      setCards,
      setCurrentCardIndex,
      setIsContentHidden,
      setIsFlipped,
      showToast
    ]
  );

  const handleNext = useCallback(() => {
    const s = latestStateRef.current;
    if (
      s.isAutoPlaying &&
      s.settings?.backgroundAudioMode !== false &&
      BackgroundAudioEngine.isSupported()
    ) {
      advanceCardForBackground(1, { bumpSession: true });
      return;
    }

    clearPendingNavTimeouts();
    setIsFlipped(false);
    setIsContentHidden(false);
    stopSpeaking();

    scheduleNavTimeout(() => {
      const {
        cards: currentCards,
        isShuffle: currentShuffle,
        currentCardIndex: idx
      } = latestStateRef.current;

      if (!Array.isArray(currentCards) || currentCards.length === 0) return;

      if (currentShuffle) {
        if (idx >= currentCards.length - 1) {
          const reshuffled = Utils.shuffleArray([...currentCards]);
          setCards(reshuffled);
          setCurrentCardIndex(0);
          showToast('Đã đi hết 1 vòng! Đang xáo trộn lại bộ bài.', 'info');
        } else {
          setCurrentCardIndex((/** @type {number} */ prev) =>
            Math.min(prev + 1, currentCards.length - 1)
          );
        }
      } else {
        setCurrentCardIndex(
          (/** @type {number} */ prev) => (prev + 1) % currentCards.length
        );
      }
    }, 150);
  }, [
    advanceCardForBackground,
    clearPendingNavTimeouts,
    scheduleNavTimeout,
    setCards,
    setCurrentCardIndex,
    setIsContentHidden,
    setIsFlipped,
    showToast,
    stopSpeaking
  ]);

  const handlePrev = useCallback(() => {
    const s = latestStateRef.current;
    if (
      s.isAutoPlaying &&
      s.settings?.backgroundAudioMode !== false &&
      BackgroundAudioEngine.isSupported()
    ) {
      advanceCardForBackground(-1, { bumpSession: true });
      return;
    }

    clearPendingNavTimeouts();
    setIsFlipped(false);
    setIsContentHidden(false);
    stopSpeaking();

    scheduleNavTimeout(() => {
      const { cards: currentCards } = latestStateRef.current;
      if (!Array.isArray(currentCards) || currentCards.length === 0) return;
      const len = currentCards.length;
      setCurrentCardIndex(
        (/** @type {number} */ prev) => (((prev - 1) % len) + len) % len
      );
    }, 150);
  }, [
    advanceCardForBackground,
    clearPendingNavTimeouts,
    scheduleNavTimeout,
    setCurrentCardIndex,
    setIsContentHidden,
    setIsFlipped,
    stopSpeaking
  ]);

  const handleJumpToCard = useCallback(
    /** @param {string | number} inputNumber */
    (inputNumber) => {
      clearPendingNavTimeouts();
      const s = latestStateRef.current;
      const currentCards = s.cards;
      if (!Array.isArray(currentCards) || currentCards.length === 0) return;
      const targetIndex = parseInt(String(inputNumber), 10) - 1;
      if (
        !Number.isNaN(targetIndex) &&
        targetIndex >= 0 &&
        targetIndex < currentCards.length
      ) {
        if (
          s.isAutoPlaying &&
          s.settings?.backgroundAudioMode !== false &&
          BackgroundAudioEngine.isSupported()
        ) {
          BackgroundAudioEngine.bumpSession();
        } else {
          stopSpeaking();
        }
        latestStateRef.current.currentCardIndex = targetIndex;
        latestStateRef.current.isFlipped = false;
        setCurrentCardIndex(targetIndex);
        setIsFlipped(false);
        setIsContentHidden(false);
      }
    },
    [
      clearPendingNavTimeouts,
      setCurrentCardIndex,
      setIsContentHidden,
      setIsFlipped,
      stopSpeaking
    ]
  );

  const toggleAutoPlay = useCallback(() => {
    const s = latestStateRef.current;
    if (s.isAutoPlaying) {
      clearPendingNavTimeouts();
      setIsAutoPlaying(false);
      setIsContentHidden(false);
      BackgroundAudioEngine.stop();
      stopSpeaking();
    } else {
      const useBgAudio = Boolean(
        s.settings?.backgroundAudioMode !== false &&
          BackgroundAudioEngine.isSupported()
      );
      if (useBgAudio) {
        // Tắt fc_tingAudio cũ & mở khóa thẻ <audio> bất tử ngay trong cú chạm Play (iOS/Android/Desktop)
        stopShieldImmediately();
        BackgroundAudioEngine.unlockFromUserGesture();
      } else if (!s.isMuted) {
        playTing();
      }
      setIsAutoMode(true);
      setIsAutoPlaying(true);
      setIsContentHidden(false);
      showToast(
        useBgAudio
          ? 'Bắt đầu tự động phát (Hỗ trợ tắt màn hình)'
          : 'Bắt đầu tự động phát',
        'success'
      );
    }
  }, [
    clearPendingNavTimeouts,
    setIsAutoMode,
    setIsAutoPlaying,
    setIsContentHidden,
    showToast,
    stopSpeaking
  ]);

  const handleStopAutoPlay = useCallback(() => {
    resetLearnPlaybackState();
    setCurrentCardIndex(0);
    showToast('Đã dừng và quay về đầu!', 'info');
  }, [resetLearnPlaybackState, setCurrentCardIndex, showToast]);

  // Đăng ký nút điều khiển Màn hình khóa, Tai nghe Bluetooth, Windows/macOS Media Keys & bắt OS Pause
  useEffect(() => {
    BackgroundAudioEngine.setMediaHandlers({
      onPlay: () => {
        const s = latestStateRef.current;
        if (s.viewMode !== 'learn') return;
        if (!s.isAutoPlaying) {
          stopShieldImmediately();
          BackgroundAudioEngine.unlockFromUserGesture();
          setIsAutoMode(true);
          setIsAutoPlaying(true);
          setIsContentHidden(false);
        }
      },
      onPause: () => {
        if (latestStateRef.current.isAutoPlaying) {
          clearPendingNavTimeouts();
          setIsAutoPlaying(false);
          setIsContentHidden(false);
          BackgroundAudioEngine.stop();
          stopSpeaking();
        }
      },
      onStop: () => {
        handleStopAutoPlay();
      },
      onNext: () => {
        const s = latestStateRef.current;
        if (s.viewMode !== 'learn') return;
        if (s.isAutoPlaying) {
          advanceCardForBackground(1, { bumpSession: true });
        } else {
          handleNext();
        }
      },
      onPrev: () => {
        const s = latestStateRef.current;
        if (s.viewMode !== 'learn') return;
        if (s.isAutoPlaying) {
          advanceCardForBackground(-1, { bumpSession: true });
        } else {
          handlePrev();
        }
      },
      onExternalPause: () => {
        // Hệ điều hành xác thực đã ngắt âm thanh (cuộc gọi đến, tháo tai nghe, app nhạc khác) -> đồng bộ UI
        if (latestStateRef.current.isAutoPlaying) {
          clearPendingNavTimeouts();
          setIsAutoPlaying(false);
          setIsContentHidden(false);
          BackgroundAudioEngine.stop();
        }
      }
    });

    return () => {
      BackgroundAudioEngine.setMediaHandlers({
        onPlay: null,
        onPause: null,
        onStop: null,
        onNext: null,
        onPrev: null,
        onExternalPause: null
      });
    };
  }, [
    advanceCardForBackground,
    clearPendingNavTimeouts,
    handleNext,
    handlePrev,
    handleStopAutoPlay,
    setIsAutoMode,
    setIsAutoPlaying,
    setIsContentHidden,
    stopSpeaking
  ]);

  const toggleBatterySaver = useCallback(async () => {
    if (!latestStateRef.current.isBatterySaverMode) {
      setIsBatterySaverMode(true);
      try {
        await Utils.requestWakeLock();
        showToast('Đã bật Chế độ Rảnh tay (Màn hình tối tiết kiệm pin)', 'success');
      } catch (err) {
        console.warn('[useAppLogic] WakeLock fallback:', err);
        showToast('Đã bật lớp phủ Rảnh tay tiết kiệm pin', 'info');
      }
    } else {
      setIsBatterySaverMode(false);
      try {
        await Utils.releaseWakeLock();
      } catch (err) {
        console.warn('[useAppLogic] Release WakeLock error:', err);
      }
    }
  }, [setIsBatterySaverMode, showToast]);

  // Loại bỏ 100% side-effect khỏi React state updater & cắt Khiên âm thanh đầy đủ khi Mute
  const handleToggleMute = useCallback(() => {
    const s = latestStateRef.current;
    const newState = !s.isMuted;
    setIsMuted(newState);
    if (newState) {
      stopSpeaking();
      if (!s.isAutoPlaying) {
        BackgroundAudioEngine.stop();
      }
    }
    showToast(
      newState ? 'Đã tắt tiếng (Giả lập thời gian đọc)' : 'Đã bật tiếng',
      'info'
    );
  }, [setIsMuted, showToast, stopSpeaking]);

  // Tham chiếu ổn định vĩnh viễn (đọc từ latestStateRef chống re-bind keydown)
  // Bảo toàn 100% Công tắc 2 đang chạy ngầm khi bật/tắt Shuffle (V6.0)
  const handleToggleShuffle = useCallback(() => {
    const s = latestStateRef.current;
    const nextState = !s.isShuffle;
    setIsShuffle(nextState);

    if (nextState) {
      showToast('Đã bật trộn bài', 'info');
    } else {
      resetLearnPlaybackState();
      /** @type {Array<any>} */
      let originalData = [];
      if (s.studySourceName && s.studySourceName.includes('Sổ tay cần nhớ')) {
        originalData = Array.isArray(s.incorrectList) ? s.incorrectList : [];
      } else if (
        (s.studySourceName && s.studySourceName.includes('Sổ tay từ vựng')) ||
        s.isStudyingNotebook
      ) {
        originalData = Array.isArray(s.notebook) ? s.notebook : [];
      } else {
        const savedList = Utils?.safeJsonParse('fc_data_' + s.lang, []);
        originalData = Array.isArray(savedList) ? savedList : [];
      }
      setCards(originalData);
      setCurrentCardIndex(0);
      showToast('Đã tắt trộn bài (Về thứ tự gốc)', 'info');
    }
  }, [
    resetLearnPlaybackState,
    setCards,
    setCurrentCardIndex,
    setIsShuffle,
    showToast
  ]);

  // ==========================================================================
  // 4. RETRY BAG APIS (QUẢN LÝ TÚI NHÁP TOÀN CỤC — KHỚP 1:1 VỚI db.js)
  // ==========================================================================
  // Hàng đợi Map đa phân vùng ngôn ngữ: chống tuyệt đối race condition khi đổi ngôn ngữ trong cùng 1 tick
  useEffect(() => {
    if (!isDbReady || pendingRetryPersistMapRef.current.size === 0) return;

    if (!FcDB || typeof FcDB.set !== 'function') return;

    const entries = Array.from(pendingRetryPersistMapRef.current.entries());
    pendingRetryPersistMapRef.current.clear();

    entries.forEach(([targetLang, bagSnapshot]) => {
      const safeTargetLang = targetLang === 'zh' ? 'zh' : 'en';
      FcDB.set('fc_global_retry_bag_' + safeTargetLang, bagSnapshot).catch(
        () => {}
      );
    });
  }, [globalRetryBag, isDbReady]);

  const addToRetryBag = useCallback(
    /**
     * @param {string} gameType
     * @param {Record<string, any>} questionData
     */
    (gameType, questionData) => {
      if (!gameType || !questionData || typeof questionData !== 'object') return;
      const normalizedItem = normalizeRetryItem(gameType, questionData);
      const termToCheck = extractRetryKey(normalizedItem, gameType);
      const targetKey = normalizeKey(termToCheck);
      if (!targetKey) return;

      const safeLang = latestStateRef.current.lang === 'zh' ? 'zh' : 'en';

      setGlobalRetryBag((/** @type {any} */ prev) => {
        const safePrev = prev && typeof prev === 'object' ? prev : {};
        const currentBag = Array.isArray(safePrev[gameType])
          ? safePrev[gameType]
          : [];

        const isDup = currentBag.some((/** @type {any} */ item) => {
          const itemKey = normalizeKey(extractRetryKey(item, gameType));
          if (!itemKey) return false;
          if (
            gameType === 'oddoneout' &&
            Array.isArray(item.words) &&
            Array.isArray(normalizedItem.words)
          ) {
            return (
              itemKey === targetKey &&
              normalizeWordSignature(item.words) ===
                normalizeWordSignature(normalizedItem.words)
            );
          }
          return itemKey === targetKey;
        });

        if (isDup) return safePrev;

        // Giới hạn 100 thẻ gần nhất / loại game chống phình IndexedDB
        const updatedList = [...currentBag, normalizedItem].slice(-100);
        const nextBag = {
          ...safePrev,
          [gameType]: updatedList
        };
        pendingRetryPersistMapRef.current.set(safeLang, nextBag);
        return nextBag;
      });
    },
    [setGlobalRetryBag]
  );

  const removeFromRetryBag = useCallback(
    /**
     * @param {string} gameType
     * @param {any} termToRemove
     * @param {any} [extraData=null]
     */
    (gameType, termToRemove, extraData = null) => {
      if (!gameType || !termToRemove) return;
      const targetKey = normalizeKey(termToRemove);
      if (!targetKey) return;

      const safeLang = latestStateRef.current.lang === 'zh' ? 'zh' : 'en';
      const extraPassageKey =
        gameType === 'reading' && typeof extraData === 'string'
          ? normalizeKey(extraData)
          : '';
      const extraOddWordsSig =
        gameType === 'oddoneout' && Array.isArray(extraData)
          ? normalizeWordSignature(extraData)
          : '';

      setGlobalRetryBag((/** @type {any} */ prev) => {
        const safePrev = prev && typeof prev === 'object' ? prev : {};
        const currentBag = Array.isArray(safePrev[gameType])
          ? safePrev[gameType]
          : [];
        if (currentBag.length === 0) return safePrev;

        const newBag = currentBag.filter((/** @type {any} */ item) => {
          const primaryKey = normalizeKey(extractRetryKey(item, gameType));

          if (
            gameType === 'oddoneout' &&
            extraOddWordsSig &&
            Array.isArray(item?.words)
          ) {
            if (
              primaryKey === targetKey &&
              normalizeWordSignature(item.words) === extraOddWordsSig
            ) {
              return false;
            }
            return true;
          }

          if (gameType === 'reading' && extraPassageKey) {
            const itemQuestionKey = normalizeKey(item?.questionText);
            const itemPassageKey = normalizeKey(item?.passageContext);
            if (
              itemQuestionKey === targetKey &&
              itemPassageKey === extraPassageKey
            ) {
              return false;
            }
            return true;
          }

          const candidateKeys = getRetryCandidateKeys(item, gameType);
          return !candidateKeys.includes(targetKey);
        });

        if (newBag.length === currentBag.length) return safePrev;

        const nextBag = {
          ...safePrev,
          [gameType]: newBag
        };
        pendingRetryPersistMapRef.current.set(safeLang, nextBag);
        return nextBag;
      });
    },
    [setGlobalRetryBag]
  );

  // ==========================================================================
  // 5. LẮP RÁP CÁC MODULE (SUB-HOOKS ASSEMBLY)
  // ==========================================================================
  const aiLogic = useAiLogic(core, latestStateRef, {
    speak,
    handleNext,
    advanceCardForBackground,
    showToast,
    stopSpeaking
  });

  const sharedCallbacks = {
    t,
    showToast,
    handleNext,
    processAiQueue: aiLogic.processAiQueue
  };

  const dataIO = useDataIO(core, latestStateRef, { t, showToast });
  const studyProgress = useStudyProgress(core, latestStateRef, sharedCallbacks);
  const aiCurator = useAiCurator(core, latestStateRef, { t, showToast });
  const examPoolLogic = useExamPoolLogic(core, sharedCallbacks);

  // Đồng bộ hàm thu hoạch vào Ref Proxy
  handleAutoHarvestToPoolRef.current = examPoolLogic.handleAutoHarvestToPool;

  // ==========================================================================
  // 6. UI ORCHESTRATION & UNIVERSAL REVIEW ROUTER (MEMOIZED)
  // ==========================================================================
  const handleOpenSettings = useCallback(
    () => setShowSettings(true),
    [setShowSettings]
  );
  const handleCloseSettings = useCallback(
    () => setShowSettings(false),
    [setShowSettings]
  );
  const handleOpenAiConfig = useCallback(
    () => setShowAiConfigModal(true),
    [setShowAiConfigModal]
  );

  const onMissingKey = useCallback(() => {
    showToast('Cần Google Gemini API Key', 'warning');
    setShowApiKeyModal(true);
  }, [setShowApiKeyModal, showToast]);

  const handleOpenWordSelector = useCallback(
    /** @param {any} [payload] */
    (payload = undefined) => {
      let targetData;
      if (payload && typeof payload === 'object' && payload.isSmartTarget) {
        targetData = payload;
      } else if (typeof payload === 'string' && payload.trim() !== '') {
        targetData = payload;
      } else {
        const s = latestStateRef.current;
        targetData = s.cards?.[s.currentCardIndex]?.term || '';
      }
      setWordSelectTarget(targetData);
      setShowWordSelect(true);
    },
    [setShowWordSelect, setWordSelectTarget]
  );

  const handleOpenIncorrect = useCallback(
    () => setShowIncorrectModal(true),
    [setShowIncorrectModal]
  );
  const handleCloseIncorrect = useCallback(
    () => setShowIncorrectModal(false),
    [setShowIncorrectModal]
  );

  const handleRemoveAllIncorrect = useCallback(() => {
    const safeLang = latestStateRef.current.lang === 'zh' ? 'zh' : 'en';
    setIncorrectList([]);
    const incorrectKey =
      (STORAGE_KEYS?.INCORRECT_LIST || 'fc_incorrect_list') + '_' + safeLang;
    if (FcDB && typeof FcDB.set === 'function') {
      FcDB.set(incorrectKey, []).catch(() => {});
    }
    showToast('Đã xóa toàn bộ danh sách cần nhớ', 'success');
    setShowIncorrectModal(false);
  }, [setIncorrectList, setShowIncorrectModal, showToast]);

  // ROUTER ÔN TẬP VẠN NĂNG (UNIVERSAL REVIEW ROUTER — ĐỒNG BỘ GameView Ver 1.5)
  const handleReviewWithGame = useCallback(
    /**
     * @param {string} gameType
     * @param {Array<any>} sourceData
     * @param {string} sourceName
     */
    (gameType, sourceData, sourceName) => {
      if (!Array.isArray(sourceData) || sourceData.length === 0) {
        showToast('Không có dữ liệu để ôn tập!', 'warning');
        return;
      }

      resetLearnPlaybackState();
      // Đổi ngữ cảnh sang Sổ tay/Lỗi sai hoặc Tab Game -> dừng ngay Công tắc 2 (V6.0)
      if (typeof setIsAiEnrichAll === 'function') {
        setIsAiEnrichAll(false);
      }

      const currentShuffle = latestStateRef.current.isShuffle;
      let targetList = [...sourceData];
      if (currentShuffle) targetList = Utils.shuffleArray(targetList);
      setCards(targetList);
      setIsStudyingNotebook(true);

      setShowNotebook(false);
      setShowIncorrectModal(false);

      if (gameType === 'flashcard') {
        setStudySourceName(sourceName);
        setViewMode('learn');
        setCurrentCardIndex(0);
        showToast(
          currentShuffle
            ? `Đã trộn ngẫu nhiên ${sourceName}!`
            : `Đang học ${sourceName}!`
        );
      } else {
        /** @type {Record<string, string>} */
        const gameNames = {
          match: 'Nối Ô',
          scramble: 'Ghép Câu',
          quiz: 'Trắc Nghiệm',
          fillblank: 'Điền Từ',
          spotmistake: 'Tìm Lỗi Sai',
          oddoneout: 'Từ Khác Loại',
          imagequiz: 'Đoán Hình',
          pronunciation: 'Ngữ Âm',
          listening: 'Nghe Hiểu',
          reading: 'Đọc Hiểu'
        };
        const suffix = gameNames[gameType] || gameType;
        setStudySourceName(`${sourceName} (${suffix})`);
        setViewMode('game');

        if (typeof window !== 'undefined') {
          const route = `${gameType}_setup`;
          /** @type {any} */ (window).__pendingGameRoute = route;
          try {
            window.dispatchEvent(
              new CustomEvent('fc-pending-game-route', { detail: route })
            );
          } catch {
            // Fallback an toàn cho trình duyệt cũ
          }
        }
        showToast(`Chuyển sang Game để ôn tập ${sourceName}!`);
      }
    },
    [
      resetLearnPlaybackState,
      setCards,
      setCurrentCardIndex,
      setIsAiEnrichAll,
      setIsStudyingNotebook,
      setShowIncorrectModal,
      setShowNotebook,
      setStudySourceName,
      setViewMode,
      showToast
    ]
  );

  const handleExitStudyMode = useCallback(() => {
    resetLearnPlaybackState();
    // Thoát chế độ ôn tập Sổ tay về danh sách gốc -> dừng ngay Công tắc 2 (V6.0)
    if (typeof setIsAiEnrichAll === 'function') {
      setIsAiEnrichAll(false);
    }
    const s = latestStateRef.current;
    const savedData = Utils?.safeJsonParse('fc_data_' + s.lang, []);
    let targetList = Array.isArray(savedData) ? savedData : [];
    if (s.isShuffle) targetList = Utils.shuffleArray([...targetList]);
    setCards(targetList);
    setStudySourceName(null);
    setIsStudyingNotebook(false);
    setCurrentCardIndex(0);
    showToast('Đã thoát chế độ ôn tập, quay lại danh sách gốc', 'info');
  }, [
    resetLearnPlaybackState,
    setCards,
    setCurrentCardIndex,
    setIsAiEnrichAll,
    setIsStudyingNotebook,
    setStudySourceName,
    showToast
  ]);

  const handleOpenHelp = useCallback(() => setShowHelp(true), [setShowHelp]);
  const handleCloseHelp = useCallback(() => setShowHelp(false), [setShowHelp]);
  const handleOpenSaveLoad = useCallback(
    () => setShowSaveLoadModal(true),
    [setShowSaveLoadModal]
  );
  const handleCloseSaveLoad = useCallback(
    () => setShowSaveLoadModal(false),
    [setShowSaveLoadModal]
  );

  const handleOpenHanziStudy = useCallback(
    /** @param {any} [textOrEvent] */
    (textOrEvent = undefined) => {
      const s = latestStateRef.current;
      const text =
        typeof textOrEvent === 'string'
          ? textOrEvent
          : s.cards?.[s.currentCardIndex]?.term || '';
      setWordSelectTarget(text);
      setShowHanziSelector(true);
    },
    [setShowHanziSelector, setWordSelectTarget]
  );

  const handleCloseHanziSelector = useCallback(
    () => setShowHanziSelector(false),
    [setShowHanziSelector]
  );
  const handleStartWriting = useCallback(
    /** @param {string} char */
    (char) => {
      setCurrentHanziChar(char);
      setShowHanziSelector(false);
      setShowHanziWriter(true);
    },
    [setCurrentHanziChar, setShowHanziSelector, setShowHanziWriter]
  );
  const handleCloseHanziWriter = useCallback(
    () => setShowHanziWriter(false),
    [setShowHanziWriter]
  );

  const handleOpenExamPoolManager = useCallback(
    () => setShowExamPoolManager(true),
    [setShowExamPoolManager]
  );
  const handleCloseExamPoolManager = useCallback(
    () => setShowExamPoolManager(false),
    [setShowExamPoolManager]
  );

  // ==========================================================================
  // 7. KEYBOARD SHORTCUTS (CHẶN CƯỚP PHÍM HỆ THỐNG, CHỐNG LẶP PHÍM GIỮ)
  // ==========================================================================
  useEffect(() => {
    /** @param {KeyboardEvent} e */
    const handleKeyDown = (e) => {
      if (viewMode !== 'learn') return; // Chỉ chạy ở Learn Mode
      if (isAnyModalOpenRef.current) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const target = /** @type {HTMLElement | null} */ (e.target);
      const tagName = target?.tagName;
      if (
        tagName === 'INPUT' ||
        tagName === 'TEXTAREA' ||
        tagName === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }

      switch (e.key) {
        case 'ArrowRight':
        case 'd':
        case 'D':
          handleNext();
          break;
        case 'ArrowLeft':
        case 'a':
        case 'A':
          handlePrev();
          break;
        case ' ':
          // Luôn preventDefault trước khi chặn e.repeat để chống cuộn trang khi giữ phím Space
          e.preventDefault();
          if (e.repeat) break;
          setIsFlipped((/** @type {boolean} */ prev) => !prev);
          break;
        case 's':
        case 'S': {
          if (e.repeat) break;
          const s = latestStateRef.current;
          const card = s.cards?.[s.currentCardIndex];
          if (card?.term) speak(card.term);
          break;
        }
        case 'p':
        case 'P':
          if (e.repeat) break;
          toggleAutoPlay();
          break;
        case 'm':
        case 'M':
          if (e.repeat) break;
          handleToggleMute();
          break;
        case 'r':
        case 'R':
          if (e.repeat) break;
          handleToggleShuffle();
          break;
        case 'Escape':
        case 'x':
        case 'X':
          if (e.repeat) break;
          if (
            latestStateRef.current.isAutoPlaying ||
            latestStateRef.current.isAutoMode
          ) {
            handleStopAutoPlay();
          }
          break;
        case 'l':
        case 'L':
          if (e.repeat) break;
          if (latestStateRef.current.isAutoMode) {
            const nextLocked = !latestStateRef.current.isFlipLocked;
            setIsFlipLocked(nextLocked);
            showToast(
              nextLocked ? 'Đã khóa lật' : 'Đã mở khóa lật',
              'info'
            );
          }
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    viewMode,
    handleNext,
    handlePrev,
    speak,
    toggleAutoPlay,
    handleStopAutoPlay,
    handleToggleMute,
    handleToggleShuffle,
    setIsFlipped,
    setIsFlipLocked,
    showToast
  ]);

  // ==========================================================================
  // 8. RETURN MERGED ACTIONS (BẢO TOÀN 100% HỢP ĐỒNG API CHO TẦNG 7)
  // ==========================================================================
  return {
    state: {
      ...core,
      mainColor,
      isCurrentCardInNotebook: isCurrentCardInNotebookDerived,
      incorrectCount: core.incorrectList?.length || 0,
      enrichWorkerStatus: aiLogic.enrichWorkerStatus,
      examLogic
    },
    setters: { ...core, setIsShuffle: handleToggleShuffle },
    actions: {
      t,
      showToast,
      getCardStyle,
      speak,
      stopSpeaking,
      handleTestBackgroundAudio,
      advanceCardForBackground,
      handleNext,
      handlePrev,
      toggleAutoPlay,
      handleStopAutoPlay,
      handleJumpToCard,
      handleOpenSettings,
      handleCloseSettings,
      handleCancelSettings: handleCloseSettings,
      handleOpenAiConfig,
      onMissingKey,
      handleOpenWordSelector,
      handleNextWithToast: handleNext,
      ...aiLogic,
      toggleBatterySaver,
      handleToggleMute,
      handleOpenIncorrect,
      handleCloseIncorrect,
      handleRemoveAllIncorrect,
      handleReviewWithGame,
      handleExitStudyMode,
      handleOpenHelp,
      handleCloseHelp,
      handleOpenSaveLoad,
      handleCloseSaveLoad,
      handleOpenHanziStudy,
      handleCloseHanziSelector,
      handleStartWriting,
      handleCloseHanziWriter,
      handleOpenExamPoolManager,
      handleCloseExamPoolManager,
      setIsGamePlaying,
      addToRetryBag,
      removeFromRetryBag,
      ...dataIO,
      ...studyProgress,
      ...aiCurator,
      ...examPoolLogic
    },
    examPoolData: examPoolLogic,
    refs: { audioTimeoutRef }
  };
};

export const Block6_4_useAppLogic = useAppLogic;

if (typeof window !== 'undefined') {
  /** @type {any} */ (window).Block6_4_useAppLogic = useAppLogic;
  /** @type {any} */ (window).useAppLogic = useAppLogic;
}

export default useAppLogic;