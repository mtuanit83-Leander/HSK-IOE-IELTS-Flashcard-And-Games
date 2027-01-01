// ============================================================================
// FILE: src/features/games/fillblank/FillBlankSetup.jsx
// NGUỒN GỐC: Tầng 5 (Features/Games/FillBlank) — Màn hình Cài đặt Điền Từ
// PHIÊN BẢN: Ver 1.3
// NGÀY GIỜ NÂNG CẤP: 31/12/2026 - 22:02 (GMT+7)
// NHIỆM VỤ: Màn hình Cài đặt trò chơi Điền Từ (`FillBlankSetup`) & bảng màu
//           tĩnh dùng chung (`getFillBlankTheme`):
//           1. Nâng cấp Ver 1.3 (Phase 2A — 4 Chế độ Nguồn & Thư viện Đề):
//              - Tích hợp `<SourceModeSelector enableQuestionBank={true} />`
//                từ `../common/GameSharedUI` (lưới 2x2 đủ 4 nguồn: `card`,
//                `ai_pure`, `bank_only`, `bank_hybrid` kèm cảnh báo `0` đề có
//                nút 1-chạm chuyển sang `Lai Thông minh`, D8).
//              - StrictMode-safe Hydration qua `CrossGameAdapter.ensureReady`
//                và đếm số đề thật theo thời gian thực qua `countAvailable`
//                khớp 1:1 `Levels[] × ContentTiers[] × Chuyên đề × Độ khó`
//                (bao gồm lọc `openClozeSafeOnly` khi bật Địa Ngục).
//              - Mở `<SyllabusFocusSelector />` cho cả 3 chế độ (`ai_pure`,
//                `bank_only`, `bank_hybrid`) kèm `Pinned Guard`.
//              - Lưu & xuất chuẩn 4 mã `sourceMode` qua `Utils.safeLocalStorageSet`
//                (khóa cứng `aiMode: false` cho `bank_only` — Offline 0ms · 0 Token).
//           2. Bảo toàn 100% Phòng thủ Kép ngữ cảnh 3 bậc (`Props -> AppContext
//              -> STORAGE_KEYS.LANG` lọc chéo prefix EN/ZH), Multi-Select
//              `Low / Middle / High`, luật `2 / 2 / 1` & Timer Hell Mode.
//           3. Giữ đúng 2/2 named exports (`getFillBlankTheme`, `FillBlankSetup`),
//              0 `export default` thừa (`Knip = 0`), < 550 dòng, sạch `tsc` & Radar.
// ============================================================================

import React, { useState, useMemo, useCallback, useContext, useEffect } from 'react';
import { STORAGE_KEYS } from '@/config/constants';
import { AppContext } from '@/context/AppContext';
import { Icons } from '@/components/common/Icons';
import { MenuToggle } from '@/components/common/Controls';
import { Utils } from '@/utils/helpers';
import {
  normalizeContentTiers,
  reconcileGrammarFocus,
  getSyllabusTopics
} from '@/engines/pedagogy/grammarSyllabusEngine';
import { CrossGameAdapter } from '@/engines/bank/crossGameAdapter';
import { SourceModeSelector } from '../common/GameSharedUI';
import {
  ContentTierSelector,
  SyllabusFocusSelector
} from '../common/SyllabusControls';

/**
 * @typedef {'low' | 'middle' | 'high'} SyllabusTierKey
 * @typedef {'card' | 'ai_pure' | 'bank_only' | 'bank_hybrid'} FillBlankSourceMode
 */

const CONFIG_STORAGE_KEY = 'fc_fillblank_config';
const VALID_TIME_LIMITS = [15, 30, 45, 60];
const VALID_DIFFICULTIES = ['easy', 'hard', 'hell'];

/**
 * Bảng màu tĩnh bảo vệ khỏi Tailwind JIT purge ở bản build Production.
 * Dùng chung giữa `FillBlankSetup` và `FillBlankPlayScreen`.
 * @type {Record<string, {
 *   cardActive: string,
 *   iconActive: string,
 *   titleActive: string,
 *   checkIcon: string,
 *   primaryBtn: string,
 *   awardBg: string,
 *   accentText: string,
 *   progressBar: string,
 *   inputBorder: string,
 *   submitBtn: string
 * }>}
 */
const FILL_COLOR_THEMES = {
  blue: {
    cardActive: 'border-blue-500 bg-blue-50 shadow-md',
    iconActive: 'bg-blue-500 text-white',
    titleActive: 'text-blue-700',
    checkIcon: 'text-blue-500',
    primaryBtn: 'bg-blue-600 hover:bg-blue-700 shadow-blue-200',
    awardBg: 'bg-blue-100 text-blue-500',
    accentText: 'text-blue-600',
    progressBar: 'bg-blue-500',
    inputBorder: 'border-blue-200 focus:border-blue-500 bg-white text-gray-800',
    submitBtn: 'bg-blue-600 hover:bg-blue-700'
  },
  sky: {
    cardActive: 'border-sky-500 bg-sky-50 shadow-md',
    iconActive: 'bg-sky-500 text-white',
    titleActive: 'text-sky-700',
    checkIcon: 'text-sky-500',
    primaryBtn: 'bg-sky-600 hover:bg-sky-700 shadow-sky-200',
    awardBg: 'bg-sky-100 text-sky-500',
    accentText: 'text-sky-600',
    progressBar: 'bg-sky-500',
    inputBorder: 'border-sky-200 focus:border-sky-500 bg-white text-gray-800',
    submitBtn: 'bg-sky-600 hover:bg-sky-700'
  },
  red: {
    cardActive: 'border-red-500 bg-red-50 shadow-md',
    iconActive: 'bg-red-500 text-white',
    titleActive: 'text-red-700',
    checkIcon: 'text-red-500',
    primaryBtn: 'bg-red-600 hover:bg-red-700 shadow-red-200',
    awardBg: 'bg-red-100 text-red-500',
    accentText: 'text-red-600',
    progressBar: 'bg-red-500',
    inputBorder: 'border-red-200 focus:border-red-500 bg-white text-gray-800',
    submitBtn: 'bg-red-600 hover:bg-red-700'
  },
  emerald: {
    cardActive: 'border-emerald-500 bg-emerald-50 shadow-md',
    iconActive: 'bg-emerald-500 text-white',
    titleActive: 'text-emerald-700',
    checkIcon: 'text-emerald-500',
    primaryBtn: 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-200',
    awardBg: 'bg-emerald-100 text-emerald-500',
    accentText: 'text-emerald-600',
    progressBar: 'bg-emerald-500',
    inputBorder: 'border-emerald-200 focus:border-emerald-500 bg-white text-gray-800',
    submitBtn: 'bg-emerald-600 hover:bg-emerald-700'
  },
  indigo: {
    cardActive: 'border-indigo-500 bg-indigo-50 shadow-md',
    iconActive: 'bg-indigo-500 text-white',
    titleActive: 'text-indigo-700',
    checkIcon: 'text-indigo-500',
    primaryBtn: 'bg-indigo-600 hover:bg-indigo-700 shadow-indigo-200',
    awardBg: 'bg-indigo-100 text-indigo-500',
    accentText: 'text-indigo-600',
    progressBar: 'bg-indigo-500',
    inputBorder: 'border-indigo-200 focus:border-indigo-500 bg-white text-gray-800',
    submitBtn: 'bg-indigo-600 hover:bg-indigo-700'
  },
  purple: {
    cardActive: 'border-purple-500 bg-purple-50 shadow-md',
    iconActive: 'bg-purple-500 text-white',
    titleActive: 'text-purple-700',
    checkIcon: 'text-purple-500',
    primaryBtn: 'bg-purple-600 hover:bg-purple-700 shadow-purple-200',
    awardBg: 'bg-purple-100 text-purple-500',
    accentText: 'text-purple-600',
    progressBar: 'bg-purple-500',
    inputBorder: 'border-purple-200 focus:border-purple-500 bg-white text-gray-800',
    submitBtn: 'bg-purple-600 hover:bg-purple-700'
  },
  pink: {
    cardActive: 'border-pink-500 bg-pink-50 shadow-md',
    iconActive: 'bg-pink-500 text-white',
    titleActive: 'text-pink-700',
    checkIcon: 'text-pink-500',
    primaryBtn: 'bg-pink-600 hover:bg-pink-700 shadow-pink-200',
    awardBg: 'bg-pink-100 text-pink-500',
    accentText: 'text-pink-600',
    progressBar: 'bg-pink-500',
    inputBorder: 'border-pink-200 focus:border-pink-500 bg-white text-gray-800',
    submitBtn: 'bg-pink-600 hover:bg-pink-700'
  },
  orange: {
    cardActive: 'border-orange-500 bg-orange-50 shadow-md',
    iconActive: 'bg-orange-500 text-white',
    titleActive: 'text-orange-700',
    checkIcon: 'text-orange-500',
    primaryBtn: 'bg-orange-600 hover:bg-orange-700 shadow-orange-200',
    awardBg: 'bg-orange-100 text-orange-500',
    accentText: 'text-orange-600',
    progressBar: 'bg-orange-500',
    inputBorder: 'border-orange-200 focus:border-orange-500 bg-white text-gray-800',
    submitBtn: 'bg-orange-600 hover:bg-orange-700'
  },
  cyan: {
    cardActive: 'border-cyan-500 bg-cyan-50 shadow-md',
    iconActive: 'bg-cyan-500 text-white',
    titleActive: 'text-cyan-700',
    checkIcon: 'text-cyan-500',
    primaryBtn: 'bg-cyan-600 hover:bg-cyan-700 shadow-cyan-200',
    awardBg: 'bg-cyan-100 text-cyan-500',
    accentText: 'text-cyan-600',
    progressBar: 'bg-cyan-500',
    inputBorder: 'border-cyan-200 focus:border-cyan-500 bg-white text-gray-800',
    submitBtn: 'bg-cyan-600 hover:bg-cyan-700'
  },
  teal: {
    cardActive: 'border-teal-500 bg-teal-50 shadow-md',
    iconActive: 'bg-teal-500 text-white',
    titleActive: 'text-teal-700',
    checkIcon: 'text-teal-500',
    primaryBtn: 'bg-teal-600 hover:bg-teal-700 shadow-teal-200',
    awardBg: 'bg-teal-100 text-teal-500',
    accentText: 'text-teal-600',
    progressBar: 'bg-teal-500',
    inputBorder: 'border-teal-200 focus:border-teal-500 bg-white text-gray-800',
    submitBtn: 'bg-teal-600 hover:bg-teal-700'
  }
};

/**
 * Lấy bảng màu tĩnh an toàn theo `mainColor` (mặc định `'blue'`).
 * @param {string} [mainColor='blue']
 */
export const getFillBlankTheme = (mainColor = 'blue') =>
  FILL_COLOR_THEMES[mainColor] || FILL_COLOR_THEMES.blue;

/**
 * Chuẩn hóa mã chế độ nguồn hợp lệ về 1 trong 4 mã chuẩn Phase 2A.
 * @param {any} rawMode
 * @returns {FillBlankSourceMode}
 */
const normalizeSetupSourceMode = (rawMode) => {
  const clean = String(rawMode || '')
    .trim()
    .toLowerCase();
  if (clean === 'card' || clean === 'local' || clean === 'cards') return 'card';
  if (clean === 'bank_only') return 'bank_only';
  if (clean === 'bank_hybrid') return 'bank_hybrid';
  return 'ai_pure';
};

/**
 * Chuẩn hóa mã ngôn ngữ học hợp lệ (`'en' | 'zh' | null`, R06A = 0).
 * @param {any} rawValue
 * @returns {'en' | 'zh' | null}
 */
const parseLangCode = (rawValue) => {
  const clean = String(rawValue ?? '')
    .replace(/"/g, '')
    .trim()
    .toLowerCase();
  if (clean === 'zh' || clean === 'cn') return 'zh';
  if (clean === 'en') return 'en';
  return null;
};

/**
 * Xác định ngôn ngữ học tập hiện hành theo chuỗi ưu tiên 3 bậc:
 * 1. `propLang` -> 2. `AppContext` -> 3. `localStorage` (`STORAGE_KEYS.LANG`).
 *
 * @param {any} propLang
 * @param {any} ctxLang
 * @returns {'en' | 'zh'}
 */
const readActiveLang = (propLang, ctxLang) => {
  const fromProp = parseLangCode(propLang);
  if (fromProp) return fromProp;

  const fromCtx = parseLangCode(ctxLang);
  if (fromCtx) return fromCtx;

  try {
    if (typeof localStorage !== 'undefined') {
      const primaryKey = (STORAGE_KEYS && STORAGE_KEYS.LANG) || 'fc_lang';
      const fromPrimary = parseLangCode(localStorage.getItem(primaryKey));
      if (fromPrimary) return fromPrimary;

      if (primaryKey !== 'fc_lang') {
        const fromLegacy = parseLangCode(localStorage.getItem('fc_lang'));
        if (fromLegacy) return fromLegacy;
      }
    }
  } catch {
    // Bỏ qua lỗi đọc localStorage ở chế độ ẩn danh
  }
  return 'en';
};

/**
 * Chuẩn hóa một nguồn cấp độ (`string[] | string`) và loại bỏ cấp độ lệch ngôn ngữ.
 *
 * @param {any} candidate
 * @param {'en' | 'zh'} activeLang
 * @returns {string[]}
 */
const extractMatchingLevels = (candidate, activeLang) => {
  const foreignPrefix = activeLang === 'zh' ? 'en_level_' : 'zh_level_';
  /** @type {string[]} */
  let rawList = [];

  if (Array.isArray(candidate)) {
    rawList = candidate.map((item) => String(item ?? '').trim()).filter(Boolean);
  } else if (typeof candidate === 'string' && candidate.trim()) {
    rawList = [candidate.trim()];
  }

  if (rawList.length === 0) return [];
  return rawList.filter((lv) => !lv.toLowerCase().startsWith(foreignPrefix));
};

/**
 * Xác định danh sách cấp độ hiện hành theo chuỗi ưu tiên 3 bậc chống nhiễm chéo EN/ZH.
 *
 * @param {any} propLevel
 * @param {any} ctxLevel
 * @param {'en' | 'zh'} activeLang
 * @returns {string[]}
 */
const readActiveLevel = (propLevel, ctxLevel, activeLang) => {
  const fallback = [activeLang === 'zh' ? 'zh_level_1' : 'en_level_4'];

  const fromProp = extractMatchingLevels(propLevel, activeLang);
  if (fromProp.length > 0) return fromProp;

  const fromCtx = extractMatchingLevels(ctxLevel, activeLang);
  if (fromCtx.length > 0) return fromCtx;

  const storageKey = 'fc_current_level_' + activeLang;
  try {
    const parsed =
      Utils && typeof Utils.safeJsonParse === 'function'
        ? Utils.safeJsonParse(storageKey, null)
        : null;
    const fromParsed = extractMatchingLevels(parsed, activeLang);
    if (fromParsed.length > 0) return fromParsed;

    if (typeof localStorage !== 'undefined') {
      const raw = String(localStorage.getItem(storageKey) || '')
        .replace(/"/g, '')
        .trim();
      if (raw && !raw.startsWith('[')) {
        const fromRaw = extractMatchingLevels(raw, activeLang);
        if (fromRaw.length > 0) return fromRaw;
      }
    }
  } catch {
    // Dùng cấp độ mặc định an toàn
  }

  return fallback;
};

/**
 * Đọc cấu hình đã lưu từ LocalStorage qua `Utils.safeJsonParse` kèm kiểm duyệt whitelist
 * đủ 4 chế độ `sourceMode` và nâng mượt khóa cũ `contentTier` -> `contentTiers[]`.
 * @returns {{
 *   sourceMode: FillBlankSourceMode,
 *   timerMode: boolean,
 *   timeLimit: number,
 *   difficulty: 'easy' | 'hard' | 'hell',
 *   aiChallenge: boolean,
 *   contentTiers: SyllabusTierKey[],
 *   grammarFocusId: string
 * }}
 */
const getSavedFillBlankConfig = () => {
  /** @type {Record<string, any>} */
  const raw =
    Utils && typeof Utils.safeJsonParse === 'function'
      ? Utils.safeJsonParse(CONFIG_STORAGE_KEY, {})
      : {};
  const cfg = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};

  const parsedLimit = Number(cfg.timeLimit);
  const safeLimit = VALID_TIME_LIMITS.includes(parsedLimit) ? parsedLimit : 30;
  const safeDifficulty = VALID_DIFFICULTIES.includes(cfg.difficulty)
    ? cfg.difficulty
    : 'easy';
  const safeTiers = normalizeContentTiers(cfg.contentTiers ?? cfg.contentTier);
  const rawFocus = String(cfg.grammarFocusId || 'auto').trim();
  const safeFocus = rawFocus ? rawFocus : 'auto';

  return {
    sourceMode: normalizeSetupSourceMode(cfg.sourceMode),
    timerMode: Boolean(cfg.timerMode),
    timeLimit: safeLimit,
    difficulty: /** @type {'easy' | 'hard' | 'hell'} */ (safeDifficulty),
    aiChallenge: Boolean(cfg.aiChallenge),
    contentTiers: safeTiers,
    grammarFocusId: safeFocus
  };
};

// ============================================================================
// MÀN HÌNH CÀI ĐẶT TRÒ CHƠI ĐIỀN TỪ (FILL BLANK SETUP)
// ============================================================================

/**
 * Màn hình cài đặt cấu hình trước khi vào trò chơi Điền Từ.
 *
 * @param {{
 *   mainColor?: string,
 *   lang?: string,
 *   currentLevel?: any,
 *   cardsCount?: number,
 *   onStart?: (config: Record<string, any>) => void,
 *   onBack?: () => void
 * }} props
 */
export const FillBlankSetup = ({
  mainColor = 'blue',
  lang = undefined,
  currentLevel = undefined,
  cardsCount = undefined,
  onStart = undefined,
  onBack = undefined
}) => {
  // Đọc trực tiếp AppContext (an toàn khi trả về null trong Unit Test không có AppProvider)
  const appCtx = useContext(AppContext);
  const ctxLang = appCtx?.state?.lang ?? appCtx?.coreState?.lang;
  const ctxLevel =
    appCtx?.state?.currentLevel ?? appCtx?.coreState?.currentLevel;
  const ctxCardsLen = Array.isArray(appCtx?.state?.cards)
    ? appCtx.state.cards.length
    : Array.isArray(appCtx?.coreState?.cards)
      ? appCtx.coreState.cards.length
      : 0;
  const effectiveCardsCount =
    typeof cardsCount === 'number' && Number.isFinite(cardsCount)
      ? Math.max(0, Math.floor(cardsCount))
      : ctxCardsLen;

  const theme = getFillBlankTheme(mainColor);
  const initialCfg = useMemo(() => getSavedFillBlankConfig(), []);
  const activeLang = useMemo(
    () => readActiveLang(lang, ctxLang),
    [lang, ctxLang]
  );
  const activeLevel = useMemo(
    () => readActiveLevel(currentLevel, ctxLevel, activeLang),
    [currentLevel, ctxLevel, activeLang]
  );

  const [sourceMode, setSourceMode] = useState(
    /** @type {() => FillBlankSourceMode} */ (() => initialCfg.sourceMode)
  );
  const [timerMode, setTimerMode] = useState(() => initialCfg.timerMode);
  const [timeLimit, setTimeLimit] = useState(() => initialCfg.timeLimit);
  const [difficulty, setDifficulty] = useState(() => initialCfg.difficulty);
  const [aiChallenge, setAiChallenge] = useState(() => initialCfg.aiChallenge);
  const [contentTiers, setContentTiers] = useState(
    /** @type {() => SyllabusTierKey[]} */ (() => initialCfg.contentTiers)
  );
  const [grammarFocusId, setGrammarFocusId] = useState(
    () => initialCfg.grammarFocusId
  );

  // StrictMode-safe Hydration cho Kho Câu Văn (`fc_qbank_{en|zh}_sentence`)
  const [isBankLoading, setIsBankLoading] = useState(true);
  const [bankHydrateTick, setBankHydrateTick] = useState(0);

  useEffect(() => {
    let isCancelled = false;
    setIsBankLoading(true);
    CrossGameAdapter.ensureReady('fillblank', activeLang, 'sentence')
      .then(() => {
        if (!isCancelled) {
          setIsBankLoading(false);
          setBankHydrateTick((n) => n + 1);
        }
      })
      .catch(() => {
        if (!isCancelled) {
          setIsBankLoading(false);
        }
      });
    return () => {
      isCancelled = true;
    };
  }, [activeLang]);

  const isCardMode = sourceMode === 'card';
  const isAiPureMode = sourceMode === 'ai_pure';
  const isBankOnlyMode = sourceMode === 'bank_only';
  const isBankHybridMode = sourceMode === 'bank_hybrid';
  const usesQuestionBank = isBankOnlyMode || isBankHybridMode;

  const showSyllabusFocus = isAiPureMode || isBankOnlyMode || isBankHybridMode;
  const showTierControls = showSyllabusFocus || (isCardMode && aiChallenge);
  const effectiveLimitPreview =
    difficulty === 'hell' ? Math.min(15, timeLimit) : timeLimit;

  const availableTopics = useMemo(
    () =>
      getSyllabusTopics({
        lang: activeLang,
        level: activeLevel,
        contentTiers,
        gameType: 'fill_blank'
      }),
    [activeLang, activeLevel, contentTiers]
  );

  // Pinned Guard tự động đối chiếu khi cấp độ/ngôn ngữ hoặc tập bậc thay đổi
  const effectiveGrammarFocusId = useMemo(
    () => reconcileGrammarFocus(grammarFocusId, availableTopics),
    [grammarFocusId, availableTopics]
  );

  // Bộ đếm số đề thật trong Kho khớp 1:1 Levels[] × ContentTiers[] × Chuyên đề × Độ khó
  const bankStats = useMemo(() => {
    void bankHydrateTick;
    return CrossGameAdapter.countAvailable({
      gameType: 'fillblank',
      lang: activeLang,
      levels: activeLevel,
      contentTiers,
      grammarFocusId: effectiveGrammarFocusId,
      difficulty,
      openClozeSafeOnly: difficulty === 'hell'
    });
  }, [
    activeLang,
    activeLevel,
    contentTiers,
    effectiveGrammarFocusId,
    difficulty,
    bankHydrateTick
  ]);

  const handleSourceModeChange = useCallback((/** @type {string} */ nextMode) => {
    setSourceMode(normalizeSetupSourceMode(nextMode));
  }, []);

  const handleTiersChange = useCallback(
    /** @param {SyllabusTierKey[]} nextTiers */
    (nextTiers) => {
      const normalized = normalizeContentTiers(nextTiers);
      setContentTiers(normalized);
      const nextTopics = getSyllabusTopics({
        lang: activeLang,
        level: activeLevel,
        contentTiers: normalized,
        gameType: 'fill_blank'
      });
      setGrammarFocusId((prevFocus) =>
        reconcileGrammarFocus(prevFocus, nextTopics)
      );
    },
    [activeLang, activeLevel]
  );

  const handleStart = () => {
    const safeTiers = normalizeContentTiers(contentTiers);
    const safeSource = normalizeSetupSourceMode(sourceMode);
    const safeFocusId =
      safeSource === 'card' ? 'auto' : effectiveGrammarFocusId;
    const isAiEnabled =
      safeSource === 'bank_only'
        ? false
        : safeSource === 'ai_pure' ||
          safeSource === 'bank_hybrid' ||
          (safeSource === 'card' && aiChallenge);

    const config = {
      sourceMode: safeSource,
      aiMode: isAiEnabled,
      effectiveAiMode: isAiEnabled,
      timerMode: Boolean(timerMode),
      timeLimit: VALID_TIME_LIMITS.includes(timeLimit) ? timeLimit : 30,
      difficulty: VALID_DIFFICULTIES.includes(difficulty) ? difficulty : 'easy',
      aiChallenge: Boolean(aiChallenge),
      contentTiers: safeTiers,
      contentTier: safeTiers[0] || 'middle',
      grammarFocusId: safeFocusId
    };
    if (Utils && typeof Utils.safeLocalStorageSet === 'function') {
      Utils.safeLocalStorageSet(CONFIG_STORAGE_KEY, config);
    }
    if (typeof onStart === 'function') {
      onStart(config);
    }
  };

  return (
    <div className="w-full h-full flex flex-col items-center min-h-0">
      <div className="w-full max-w-md mx-auto bg-white p-5 sm:p-6 md:p-8 rounded-3xl shadow-xl border border-gray-100 flex flex-col items-center animate-in zoom-in duration-300 h-full max-h-full min-h-0">
        <div className="w-full flex items-center justify-between mb-3 sm:mb-4 shrink-0">
          <button
            type="button"
            onClick={() => typeof onBack === 'function' && onBack()}
            className="p-2 rounded-full hover:bg-gray-100 text-gray-500 transition-colors"
            aria-label="Quay lại menu trò chơi"
          >
            <Icons.ChevronLeft size={24} />
          </button>
          <div className="w-10" />
        </div>

        <h2 className="text-2xl md:text-3xl font-black text-gray-800 mb-1.5 sm:mb-2 text-center shrink-0">
          Luyện Điền Từ
        </h2>
        <p className="text-gray-500 text-xs sm:text-sm mb-4 sm:mb-5 text-center px-3 sm:px-4 shrink-0">
          Luyện tập gõ chính xác từ vựng trong ngữ cảnh câu hoàn chỉnh.
        </p>

        <div className="w-full flex-1 min-h-0 overflow-y-auto custom-scrollbar space-y-3.5 sm:space-y-4 px-1 pb-4">
          {/* Lưới 2x2 đủ 4 chế độ nguồn (Thẻ / AI Thuần / Thư viện Đề 0ms / Lai Thông minh) */}
          <SourceModeSelector
            sourceMode={sourceMode}
            setSourceMode={handleSourceModeChange}
            cardsCount={effectiveCardsCount}
            minCards={2}
            lang={activeLang}
            mainColor={mainColor}
            cardSubtitle="Ôn từ đã lưu"
            aiSubtitle="Đúc mới vô hạn"
            enableQuestionBank={true}
            bankStats={bankStats}
            isBankLoading={isBankLoading}
            bankSubtitle="Offline 0ms • 0 Token"
            hybridSubtitle="Đề mới trước • Tự gọi AI"
          />

          {/* Dải tóm tắt nhanh trạng thái Kho Đề khi chơi Lai Thông minh hoặc Địa Ngục */}
          {usesQuestionBank && !isBankLoading && (
            <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-[11px] text-slate-600">
              <span className="flex items-center gap-1.5 font-medium">
                <Icons.Database size={13} className="text-emerald-600 shrink-0" />
                {isBankHybridMode ? (
                  <span>
                    Kho khớp bộ lọc: <b className="text-slate-800">{bankStats.total}</b> đề (
                    <b className="text-emerald-700">{bankStats.unplayed} mới</b>)
                  </span>
                ) : (
                  <span>
                    Đề sẵn sàng Offline: <b className="text-emerald-700">{bankStats.total}</b> câu (
                    <b className="text-slate-800">{bankStats.unplayed} chưa chơi</b>)
                  </span>
                )}
              </span>
              {difficulty === 'hell' && (
                <span className="shrink-0 px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 font-bold text-[10px]">
                  Open-Cloze
                </span>
              )}
            </div>
          )}

          {isCardMode && (
            <div className="animate-in fade-in slide-in-from-top-2">
              <MenuToggle
                active={aiChallenge}
                setActive={setAiChallenge}
                icon={Icons.Sparkles}
                color="indigo"
                title="Thử Thách AI Đục Lỗ"
                subtitle="AI tự chọn từ cốt lõi để đục lỗ thay vì chọn ngẫu nhiên."
                disabled={false}
                extra={null}
              />
            </div>
          )}

          {/* Bộ điều khiển Giáo trình Ngữ pháp: Multi-Select Low / Middle / High & Chuyên đề */}
          {showTierControls && (
            <div className="space-y-3 animate-in fade-in slide-in-from-top-2">
              <ContentTierSelector
                value={contentTiers}
                onChange={handleTiersChange}
                level={activeLevel}
                lang={activeLang}
                compact={true}
              />

              {showSyllabusFocus && (
                <SyllabusFocusSelector
                  value={effectiveGrammarFocusId}
                  onChange={setGrammarFocusId}
                  lang={activeLang}
                  level={activeLevel}
                  contentTiers={contentTiers}
                  gameType="fill_blank"
                />
              )}
            </div>
          )}

          {/* Chọn Độ Khó: Dễ (2 lượt) / Khó (2 lượt) / Địa Ngục (1 lượt • x3) */}
          <div className="w-full flex gap-2 pt-1 sm:pt-1.5" role="group" aria-label="Chọn độ khó">
            <button
              type="button"
              onClick={() => setDifficulty('easy')}
              aria-pressed={difficulty === 'easy'}
              className={
                'flex-1 py-2.5 sm:py-3 px-1 rounded-2xl border-2 flex flex-col items-center justify-center transition-all ' +
                (difficulty === 'easy'
                  ? 'border-green-500 bg-green-50 shadow-md text-green-700'
                  : 'border-gray-200 hover:border-gray-300 bg-white text-gray-500')
              }
            >
              <Icons.CheckCircle size={20} className="mb-1" />
              <span className="font-bold text-sm">Dễ</span>
              <span className="text-[9px] sm:text-[10px] opacity-75">
                Có gợi ý • 2 lượt
              </span>
            </button>

            <button
              type="button"
              onClick={() => setDifficulty('hard')}
              aria-pressed={difficulty === 'hard'}
              className={
                'flex-1 py-2.5 sm:py-3 px-1 rounded-2xl border-2 flex flex-col items-center justify-center transition-all ' +
                (difficulty === 'hard'
                  ? 'border-red-500 bg-red-50 shadow-md text-red-700'
                  : 'border-gray-200 hover:border-gray-300 bg-white text-gray-500')
              }
            >
              <Icons.AlertCircle size={20} className="mb-1" />
              <span className="font-bold text-sm">Khó</span>
              <span className="text-[9px] sm:text-[10px] opacity-75">
                Khóa gợi ý • 2 lượt
              </span>
            </button>

            <button
              type="button"
              onClick={() => setDifficulty('hell')}
              aria-pressed={difficulty === 'hell'}
              className={
                'flex-1 py-2.5 sm:py-3 px-1 rounded-2xl border-2 flex flex-col items-center justify-center transition-all ' +
                (difficulty === 'hell'
                  ? 'border-purple-600 bg-purple-50 shadow-md text-purple-800'
                  : 'border-gray-200 hover:border-gray-300 bg-white text-gray-500')
              }
            >
              <Icons.Zap size={20} className="mb-1" />
              <span className="font-bold text-sm">Địa Ngục</span>
              <span className="text-[9px] sm:text-[10px] opacity-75">
                Ẩn đáp án • 1 lượt • x3
              </span>
            </button>
          </div>

          <MenuToggle
            active={timerMode}
            setActive={setTimerMode}
            icon={Icons.Clock}
            color="orange"
            title="Giới hạn thời gian"
            subtitle={
              timerMode
                ? difficulty === 'hell'
                  ? effectiveLimitPreview + ' giây / câu (Cưỡng chế Địa Ngục)'
                  : timeLimit + ' giây / câu'
                : 'Thoải mái thời gian'
            }
            disabled={false}
            extra={
              <div className="mt-3 pt-2 border-t border-orange-100 flex justify-between items-center animate-in fade-in">
                <span className="text-[10px] font-bold text-orange-400 uppercase">
                  Chọn thời gian:
                </span>
                <div className="flex gap-1">
                  {VALID_TIME_LIMITS.map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setTimeLimit(sec);
                      }}
                      className={
                        'px-3 py-1 text-xs font-bold rounded-lg border transition-all ' +
                        (timeLimit === sec
                          ? 'bg-orange-500 text-white border-orange-500 shadow-md'
                          : 'bg-white text-gray-500 border-gray-200 hover:bg-orange-50')
                      }
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
              </div>
            }
          />
        </div>

        <div className="w-full pt-3 sm:pt-4 pb-safe shrink-0">
          <button
            type="button"
            onClick={handleStart}
            className={
              'w-full py-3.5 sm:py-4 text-white font-bold rounded-2xl shadow-lg transition-all active:scale-95 flex items-center justify-center gap-2 text-base sm:text-lg ' +
              theme.primaryBtn
            }
          >
            <Icons.Play size={22} fill="currentColor" /> Bắt đầu
          </button>
        </div>
      </div>
    </div>
  );
};