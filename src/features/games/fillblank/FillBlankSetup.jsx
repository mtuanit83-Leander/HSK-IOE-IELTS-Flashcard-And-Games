// ============================================================================
// FILE: src/features/games/fillblank/FillBlankSetup.jsx
// NGUỒN GỐC: Tầng 5 (Features/Games/FillBlank) — Màn hình Cài đặt Điền Từ
// PHIÊN BẢN: Ver 1.1
// NGÀY GIỜ NÂNG CẤP: 30/12/2026 - 00:42 (GMT+7)
// NHIỆM VỤ: Màn hình Cài đặt trò chơi Điền Từ (FillBlankSetup) & bảng màu tĩnh
//           dùng chung (`getFillBlankTheme`):
//           1. Giữ nguyên 100% hợp đồng Props (`mainColor`, `onStart`, `onBack`)
//              và tự nhận diện ngữ cảnh học tập (`fc_lang`, `fc_current_level_*`)
//              mà KHÔNG cần chỉnh sửa `GameView.jsx` (Zero Breaking Changes).
//           2. Nâng cấp Ver 1.1 (Hệ thống Low/Middle/High + Giáo trình 486
//              Chuyên đề + Luật Số lượt thử 2 / 2 / 1 theo report2.md & report3.md):
//              - Gắn `<ContentTierSelector />` (hiện ở cả `AI Sinh Câu Hỏi` lẫn
//                `Dùng Bộ Thẻ Gốc + Thử Thách AI Đục Lỗ`).
//              - Gắn `<SyllabusFocusSelector />` (hiện ở `AI Sinh Câu Hỏi`:
//                mặc định Tự động xoay vòng hoặc Ghim 1 chuyên đề luyện sâu).
//              - Tự reset `grammarFocusId` về `'auto'` khi đổi bậc `contentTier`
//                hoặc khi chuyên đề đã lưu không còn thuộc cấp độ hiện hành.
//              - Lưu & khôi phục sạch `contentTier`, `grammarFocusId` qua
//                `Utils.safeLocalStorageSet` (`R05 = 0`).
//              - Cập nhật phụ đề rõ ràng cho 3 độ khó:
//                Dễ (`Có gợi ý • 2 lượt`), Khó (`Khóa gợi ý • 2 lượt`),
//                Địa Ngục (`Ẩn đáp án • 1 lượt • x3`).
//           3. Xuất đúng 2/2 named exports (`getFillBlankTheme`, `FillBlankSetup`),
//              0 `export default` thừa, < 450 dòng, sạch `tsc` / `Knip` / Radar.
// ============================================================================

import React, { useState, useMemo, useCallback } from 'react';
import { Icons } from '@/components/common/Icons';
import { MenuToggle } from '@/components/common/Controls';
import { Utils } from '@/utils/helpers';
import { getSyllabusTopics } from '@/engines/pedagogy/grammarSyllabusEngine';
import {
  ContentTierSelector,
  SyllabusFocusSelector
} from '../common/SyllabusControls';

const CONFIG_STORAGE_KEY = 'fc_fillblank_config';
const VALID_TIME_LIMITS = [15, 30, 45, 60];
const VALID_DIFFICULTIES = ['easy', 'hard', 'hell'];
const VALID_CONTENT_TIERS = ['low', 'middle', 'high'];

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
 * Tự nhận diện ngôn ngữ học tập đang chọn (`'en' | 'zh'`, R06A = 0) khi chưa
 * nhận prop trực tiếp từ `GameView.jsx`.
 * @param {any} propLang
 * @returns {'en' | 'zh'}
 */
const readActiveLang = (propLang) => {
  const direct = String(propLang || '')
    .replace(/"/g, '')
    .trim()
    .toLowerCase();
  if (direct === 'zh' || direct === 'cn') return 'zh';
  if (direct === 'en') return 'en';

  try {
    if (typeof localStorage !== 'undefined') {
      const stored = String(localStorage.getItem('fc_lang') || '')
        .replace(/"/g, '')
        .trim()
        .toLowerCase();
      if (stored === 'zh' || stored === 'cn') return 'zh';
    }
  } catch {
    // Bỏ qua lỗi đọc localStorage ở chế độ ẩn danh
  }
  return 'en';
};

/**
 * Tự nhận diện danh sách cấp độ hiện hành (`fc_current_level_en` / `fc_current_level_zh`)
 * hỗ trợ cả mảng Multi-select lẫn chuỗi đơn mà không cần sửa `GameView.jsx`.
 * @param {any} propLevel
 * @param {'en' | 'zh'} activeLang
 * @returns {string[]}
 */
const readActiveLevel = (propLevel, activeLang) => {
  const fallback = [activeLang === 'zh' ? 'zh_level_1' : 'en_level_4'];

  if (Array.isArray(propLevel) && propLevel.length > 0) {
    const clean = propLevel.map((item) => String(item || '').trim()).filter(Boolean);
    if (clean.length > 0) return clean;
  } else if (typeof propLevel === 'string' && propLevel.trim()) {
    return [propLevel.trim()];
  }

  const storageKey = 'fc_current_level_' + activeLang;
  try {
    const parsed =
      Utils && typeof Utils.safeJsonParse === 'function'
        ? Utils.safeJsonParse(storageKey, null)
        : null;
    if (Array.isArray(parsed) && parsed.length > 0) {
      const clean = parsed.map((item) => String(item || '').trim()).filter(Boolean);
      if (clean.length > 0) return clean;
    }
    if (typeof parsed === 'string' && parsed.trim()) {
      return [parsed.trim()];
    }
    if (typeof localStorage !== 'undefined') {
      const raw = String(localStorage.getItem(storageKey) || '')
        .replace(/"/g, '')
        .trim();
      if (raw && !raw.startsWith('[')) {
        return [raw];
      }
    }
  } catch {
    // Dùng cấp độ mặc định an toàn
  }

  return fallback;
};

/**
 * Đọc cấu hình đã lưu từ LocalStorage qua `Utils.safeJsonParse` kèm kiểm duyệt whitelist.
 * @returns {{
 *   sourceMode: 'card' | 'ai_pure',
 *   timerMode: boolean,
 *   timeLimit: number,
 *   difficulty: 'easy' | 'hard' | 'hell',
 *   aiChallenge: boolean,
 *   contentTier: 'low' | 'middle' | 'high',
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
  const rawTier = String(cfg.contentTier || '')
    .trim()
    .toLowerCase();
  const safeTier = VALID_CONTENT_TIERS.includes(rawTier) ? rawTier : 'middle';
  const rawFocus = String(cfg.grammarFocusId || 'auto').trim();
  const safeFocus = rawFocus ? rawFocus : 'auto';

  return {
    sourceMode: cfg.sourceMode === 'card' ? 'card' : 'ai_pure',
    timerMode: Boolean(cfg.timerMode),
    timeLimit: safeLimit,
    difficulty: /** @type {'easy' | 'hard' | 'hell'} */ (safeDifficulty),
    aiChallenge: Boolean(cfg.aiChallenge),
    contentTier: /** @type {'low' | 'middle' | 'high'} */ (safeTier),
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
 *   onStart?: (config: Record<string, any>) => void,
 *   onBack?: () => void
 * }} props
 */
export const FillBlankSetup = ({
  mainColor = 'blue',
  lang = undefined,
  currentLevel = undefined,
  onStart = undefined,
  onBack = undefined
}) => {
  const theme = getFillBlankTheme(mainColor);
  const initialCfg = useMemo(() => getSavedFillBlankConfig(), []);
  const activeLang = useMemo(() => readActiveLang(lang), [lang]);
  const activeLevel = useMemo(
    () => readActiveLevel(currentLevel, activeLang),
    [currentLevel, activeLang]
  );

  const [mode, setMode] = useState(() =>
    initialCfg.sourceMode === 'card' ? 'cards' : 'ai'
  );
  const [timerMode, setTimerMode] = useState(() => initialCfg.timerMode);
  const [timeLimit, setTimeLimit] = useState(() => initialCfg.timeLimit);
  const [difficulty, setDifficulty] = useState(() => initialCfg.difficulty);
  const [aiChallenge, setAiChallenge] = useState(() => initialCfg.aiChallenge);
  const [contentTier, setContentTier] = useState(() => initialCfg.contentTier);
  const [grammarFocusId, setGrammarFocusId] = useState(
    () => initialCfg.grammarFocusId
  );

  const showTierControls = mode === 'ai' || (mode === 'cards' && aiChallenge);
  const effectiveLimitPreview =
    difficulty === 'hell' ? Math.min(15, timeLimit) : timeLimit;

  const availableTopicIds = useMemo(() => {
    const list = getSyllabusTopics({
      lang: activeLang,
      level: activeLevel,
      contentTier,
      gameType: 'fill_blank'
    });
    return new Set(list.map((item) => item.id));
  }, [activeLang, activeLevel, contentTier]);

  const handleTierChange = useCallback(
    /** @param {'low' | 'middle' | 'high'} nextTier */
    (nextTier) => {
      setContentTier(nextTier);
      setGrammarFocusId('auto');
    },
    []
  );

  const handleStart = () => {
    const safeTier = VALID_CONTENT_TIERS.includes(contentTier)
      ? contentTier
      : 'middle';
    const safeFocusId =
      mode === 'ai' &&
      grammarFocusId !== 'auto' &&
      availableTopicIds.has(grammarFocusId)
        ? grammarFocusId
        : 'auto';

    const config = {
      sourceMode: mode === 'ai' ? 'ai_pure' : 'card',
      aiMode: mode === 'ai' || (mode === 'cards' && aiChallenge),
      timerMode: Boolean(timerMode),
      timeLimit: VALID_TIME_LIMITS.includes(timeLimit) ? timeLimit : 30,
      difficulty: VALID_DIFFICULTIES.includes(difficulty) ? difficulty : 'easy',
      aiChallenge: Boolean(aiChallenge),
      contentTier: safeTier,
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
          <button
            type="button"
            onClick={() => setMode('ai')}
            aria-pressed={mode === 'ai'}
            className={
              'w-full p-3.5 sm:p-4 rounded-2xl border-2 flex items-center gap-3.5 sm:gap-4 transition-all ' +
              (mode === 'ai'
                ? theme.cardActive
                : 'border-gray-200 hover:border-gray-300 bg-white')
            }
          >
            <div
              className={
                'p-2.5 sm:p-3 rounded-xl shrink-0 ' +
                (mode === 'ai'
                  ? theme.iconActive
                  : 'bg-gray-100 text-gray-500')
              }
            >
              <Icons.Sparkles size={24} />
            </div>
            <div className="text-left flex-1 min-w-0">
              <div
                className={
                  'font-bold text-base sm:text-lg ' +
                  (mode === 'ai' ? theme.titleActive : 'text-gray-700')
                }
              >
                AI Sinh Câu Hỏi
              </div>
              <div className="text-xs text-gray-500 mt-0.5 sm:mt-1">
                Vô hạn ngữ cảnh theo giáo trình chuẩn
              </div>
            </div>
            {mode === 'ai' && (
              <Icons.CheckCircle size={20} className={theme.checkIcon + ' shrink-0'} />
            )}
          </button>

          <button
            type="button"
            onClick={() => setMode('cards')}
            aria-pressed={mode === 'cards'}
            className={
              'w-full p-3.5 sm:p-4 rounded-2xl border-2 flex items-center gap-3.5 sm:gap-4 transition-all ' +
              (mode === 'cards'
                ? 'border-gray-800 bg-gray-50 shadow-md'
                : 'border-gray-200 hover:border-gray-300 bg-white')
            }
          >
            <div
              className={
                'p-2.5 sm:p-3 rounded-xl shrink-0 ' +
                (mode === 'cards'
                  ? 'bg-gray-800 text-white'
                  : 'bg-gray-100 text-gray-500')
              }
            >
              <Icons.Layers size={24} />
            </div>
            <div className="text-left flex-1 min-w-0">
              <div
                className={
                  'font-bold text-base sm:text-lg ' +
                  (mode === 'cards' ? 'text-gray-800' : 'text-gray-700')
                }
              >
                Dùng Bộ Thẻ Gốc
              </div>
              <div className="text-xs text-gray-500 mt-0.5 sm:mt-1">
                Ôn tập chính xác từ đã lưu
              </div>
            </div>
            {mode === 'cards' && (
              <Icons.CheckCircle size={20} className="text-gray-800 shrink-0" />
            )}
          </button>

          {mode === 'cards' && (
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

          {/* Bộ điều khiển Giáo trình Ngữ pháp: Low / Middle / High & Chuyên đề */}
          {showTierControls && (
            <div className="space-y-3 animate-in fade-in slide-in-from-top-2">
              <ContentTierSelector
                value={contentTier}
                onChange={handleTierChange}
                level={activeLevel}
                lang={activeLang}
                compact={true}
              />

              {mode === 'ai' && (
                <SyllabusFocusSelector
                  value={grammarFocusId}
                  onChange={setGrammarFocusId}
                  lang={activeLang}
                  level={activeLevel}
                  contentTier={contentTier}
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