// ============================================================================
// FILE: src/features/games/fillblank/FillBlankPlayScreen.jsx
// NGUỒN GỐC: Tầng 5 (Features/Games/FillBlank) — Màn hình Chơi Điền Từ
// PHIÊN BẢN: Ver 1.2
// NGÀY GIỜ NÂNG CẤP: 30/12/2026 - 06:28 (GMT+7)
// NHIỆM VỤ: Màn hình chơi chính trò chơi Điền Từ (`FillBlankPlayScreen`,
//           < 650 dòng, 1/1 named export, 0 export default thừa):
//           1. Đấu nối `GameResultFooter` & `SourceAndAmmoBadges` (Phanh AI
//              `Option A` xám mờ + `Chờ AI (Xs)` trên cả `Tiếp theo` & `Bỏ qua`,
//              trạng thái `Đang nạp AI...` / `Đang tạo đạn AI...` và nhãn Cứu hộ
//              2 tầng `Bộ thẻ (Tạm)` vs `Kho dự phòng`).
//           2. Hiển thị pill `LOW` / `MID` / `HIGH` (bảng màu tĩnh chống JIT
//              purge) trên Header khi bật AI & gắn badge `[Tên chuyên đề]` cạnh
//              `✨ Giải thích ngữ pháp` CHỈ sau khi chốt đáp án.
//           3. Nâng cấp Ver 1.2 (Luật Số lượt thử 2 / 2 / 1 theo report3.md):
//              - Tính chuẩn `maxAttempts` từ `config?.maxAttempts` (mặc định `1`
//                cho Địa Ngục, `2` cho Dễ / Khó) thay thế hoàn toàn mốc cứng `3`.
//              - Hiển thị cảnh báo sắc nét `⚡ Địa Ngục: Bạn chỉ có 1 lượt thử
//                duy nhất! Bấm Enter để chốt.` ở Hell Mode và `Bạn còn X/2 lượt
//                thử` (nhấn màu cam khi còn lượt cuối) ở chế độ Dễ / Khó.
//              - Bổ sung nhãn `ĐỊA NGỤC • 1 LƯỢT` và placeholder song ngữ EN/ZH
//                rõ ràng cho Hell Mode, bảo toàn 100% Props, IME Guard & A11y.
// ============================================================================

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Icons } from '@/components/common/Icons';
import { GlobalLoadingScreen } from '@/components/common/GlobalLoadingScreen';
import { Utils } from '@/utils/helpers';
import { getSafeLevelString, formatGameTime } from '../common/gameHelpers';
import { SourceAndAmmoBadges, GameResultFooter } from '../common/GameSharedUI';
import { getFillBlankTheme } from './FillBlankSetup';

const BLANK_TOKEN_REGEX = /\[_{2,}\]/g;
const OPTION_LABELS = ['A', 'B', 'C', 'D'];
const NOOP = () => {};

/**
 * Bảng màu tĩnh cho pill bậc độ sâu kiến thức (`LOW` / `MID` / `HIGH`) chống Tailwind JIT purge.
 * @type {Record<'low' | 'middle' | 'high', { shortLabel: string, fullLabel: string, className: string }>}
 */
const CONTENT_TIER_BADGES = {
  low: {
    shortLabel: 'LOW',
    fullLabel: 'Độ sâu kiến thức: Low (Nền tảng)',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200'
  },
  middle: {
    shortLabel: 'MID',
    fullLabel: 'Độ sâu kiến thức: Middle (Chuẩn trọng tâm)',
    className: 'bg-indigo-50 text-indigo-700 border-indigo-200'
  },
  high: {
    shortLabel: 'HIGH',
    fullLabel: 'Độ sâu kiến thức: High (Nâng cao)',
    className: 'bg-purple-50 text-purple-700 border-purple-200'
  }
};

/**
 * Chuẩn hóa bậc độ sâu kiến thức về khóa hợp lệ trong `CONTENT_TIER_BADGES`.
 * @param {any} rawTier
 * @returns {'low' | 'middle' | 'high'}
 */
const resolveTierKey = (rawTier) => {
  const clean = String(rawTier || '')
    .trim()
    .toLowerCase();
  if (clean === 'low' || clean === 'high') return clean;
  return 'middle';
};

/**
 * Chuẩn hóa nhãn cấp độ hiển thị trên Header & GlobalLoadingScreen.
 * @param {string | string[] | undefined} levelInput
 * @returns {string}
 */
const formatLevelBadge = (levelInput) => {
  if (Array.isArray(levelInput)) {
    const clean = levelInput.filter(Boolean);
    if (clean.length > 1) return clean.length + ' CẤP ĐỘ';
    if (clean.length === 1) return formatLevelBadge(clean[0]);
    return 'LEVEL 4';
  }
  const safeStr = getSafeLevelString(levelInput, 'level_4');
  const numMatch = safeStr.match(/\d+/);
  if (safeStr.toLowerCase().includes('zh') || safeStr.toLowerCase().includes('hsk')) {
    return 'HSK ' + (numMatch ? numMatch[0] : '1');
  }
  return 'LEVEL ' + (numMatch ? numMatch[0] : '4');
};

/**
 * Thay thế mọi mẫu đục lỗ `[________]` / `[__________]` bằng từ đích an toàn.
 * @param {string} sentence
 * @param {string} replacement
 * @returns {string}
 */
const replaceBlankTokens = (sentence, replacement) => {
  const safeSentence = typeof sentence === 'string' ? sentence : '';
  const safeReplacement = typeof replacement === 'string' ? replacement : '';
  if (!safeSentence) return safeReplacement;
  BLANK_TOKEN_REGEX.lastIndex = 0;
  if (!BLANK_TOKEN_REGEX.test(safeSentence)) {
    BLANK_TOKEN_REGEX.lastIndex = 0;
    return safeSentence;
  }
  BLANK_TOKEN_REGEX.lastIndex = 0;
  const replaced = safeSentence.replace(BLANK_TOKEN_REGEX, () => safeReplacement);
  BLANK_TOKEN_REGEX.lastIndex = 0;
  return replaced;
};

/**
 * Chuẩn hóa chuỗi phục vụ khử trùng các từ gợi ý (Unicode NFC).
 * @param {string} value
 * @returns {string}
 */
const normalizeOptionKey = (value) =>
  String(value || '')
    .normalize('NFC')
    .trim()
    .toLowerCase();

// ============================================================================
// MÀN HÌNH CHƠI CHÍNH TRÒ CHƠI ĐIỀN TỪ (FILL BLANK PLAY SCREEN)
// ============================================================================

/**
 * @param {{
 *   t?: Record<string, any>,
 *   currentQuestion?: Record<string, any> | null,
 *   inputBuffer?: string,
 *   setInputBuffer?: (val: string) => void,
 *   checkStatus?: string,
 *   attempts?: number,
 *   time?: number,
 *   score?: number,
 *   combo?: number,
 *   playedCount?: number,
 *   isFinished?: boolean,
 *   isGenerating?: boolean,
 *   aiCountdown?: number,
 *   correctCount?: number,
 *   wrongCount?: number,
 *   resultTimer?: number,
 *   isResultPaused?: boolean,
 *   toggleResultPause?: () => void,
 *   timeLeft?: number,
 *   aiAmmoCount?: number,
 *   aiWaitTime?: number,
 *   isQueueFetching?: boolean,
 *   checkAnswer?: () => void,
 *   handleNext?: () => void,
 *   handleSkip?: () => void,
 *   handleSaveAndBack?: () => void,
 *   onBack?: () => void,
 *   onSaveToNotebook?: (payload: Record<string, any>) => void,
 *   isBookmarked?: boolean,
 *   settings?: Record<string, any>,
 *   onEndGame?: (stats: { correct: number, time: number, wrong: number }) => void,
 *   onPlay?: (text: string) => void,
 *   mainColor?: string,
 *   config?: Record<string, any>
 * }} props
 */
export const FillBlankPlayScreen = ({
  currentQuestion = null,
  inputBuffer = '',
  setInputBuffer = undefined,
  checkStatus = 'idle',
  attempts = 0,
  time = 0,
  combo = 1,
  playedCount = 0,
  isFinished = false,
  isGenerating = false,
  aiCountdown = 0,
  correctCount = 0,
  wrongCount = 0,
  resultTimer = 0,
  isResultPaused = false,
  toggleResultPause = undefined,
  timeLeft = 30,
  aiAmmoCount = 0,
  aiWaitTime = 0,
  isQueueFetching = false,
  checkAnswer = undefined,
  handleNext = undefined,
  handleSkip = undefined,
  handleSaveAndBack = undefined,
  onBack = undefined,
  onSaveToNotebook = undefined,
  isBookmarked = false,
  settings = undefined,
  onEndGame = undefined,
  onPlay = undefined,
  mainColor = 'blue',
  config = undefined
}) => {
  const theme = getFillBlankTheme(mainColor);
  const [showConfirmEnd, setShowConfirmEnd] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const inputRef = useRef(/** @type {HTMLInputElement | null} */ (null));
  const backdropMouseDownRef = useRef(false);

  const onBackClick = onBack || handleSaveAndBack;
  const isResultState = checkStatus === 'correct' || checkStatus === 'wrong';
  const isHellMode = config?.difficulty === 'hell';
  const isHintDisabled = config?.difficulty === 'hard' || isHellMode;
  const rawMaxAttempts = Number(config?.maxAttempts);
  const maxAttempts =
    Number.isFinite(rawMaxAttempts) && rawMaxAttempts >= 1
      ? Math.floor(rawMaxAttempts)
      : isHellMode
        ? 1
        : 2;
  const remainingAttempts = Math.max(0, maxAttempts - (Number(attempts) || 0));

  const isAiActiveMode = Boolean(
    config?.sourceMode === 'ai_pure' ||
      config?.aiMode ||
      config?.effectiveAiMode
  );
  const isZhLang =
    String(config?.safeLang || config?.lang || '')
      .trim()
      .toLowerCase() === 'zh';

  const isRescuedQuestion = Boolean(
    currentQuestion?.origin?._isRescued || currentQuestion?._isRescued
  );
  const rescueSource =
    currentQuestion?._rescueSource ||
    currentQuestion?.origin?._rescueSource ||
    null;

  // Nhãn bậc độ sâu kiến thức (LOW / MID / HIGH) trên Header khi bật AI
  const activeTierKey = resolveTierKey(
    (!isRescuedQuestion && currentQuestion?.contentTier) || config?.contentTier
  );
  const tierBadge = CONTENT_TIER_BADGES[activeTierKey];
  const tierTooltip =
    String(
      (!isRescuedQuestion && currentQuestion?.contentTierLabel) || ''
    ).trim() || tierBadge.fullLabel;

  const baseLimit = Number(config?.timeLimit);
  const safeBaseLimit =
    Number.isFinite(baseLimit) && baseLimit > 0 ? baseLimit : 30;
  const effectiveTimeLimit = isHellMode
    ? Math.min(15, safeBaseLimit)
    : safeBaseLimit;
  const progressPct = Math.max(
    0,
    Math.min(100, (Math.max(0, Number(timeLeft) || 0) / effectiveTimeLimit) * 100)
  );

  // Tự động đóng gợi ý và focus ô nhập liệu khi sang câu mới
  useEffect(() => {
    const focusTimer = setTimeout(() => {
      setShowHint(false);
      if (checkStatus === 'idle' && inputRef.current) {
        inputRef.current.focus();
      }
    }, 50);
    return () => clearTimeout(focusTimer);
  }, [currentQuestion, checkStatus]);

  // Đóng Modal xác nhận thoát bằng phím Escape (bảo vệ bộ gõ IME)
  useEffect(() => {
    if (!showConfirmEnd) return undefined;
    /** @param {KeyboardEvent} e */
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !e.isComposing) {
        setShowConfirmEnd(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showConfirmEnd]);

  // Tổng hợp tối đa 4 từ gợi ý (khử trùng NFC + trộn ngẫu nhiên 1 lần mỗi câu hỏi)
  const displayOptions = useMemo(() => {
    if (!currentQuestion || !currentQuestion.targetWord) return [];
    /** @type {string[]} */
    const candidates = [String(currentQuestion.targetWord).trim()];

    if (Array.isArray(currentQuestion.distractors)) {
      currentQuestion.distractors.forEach((d) => {
        if (typeof d === 'string' && d.trim()) {
          candidates.push(d.trim());
        } else if (
          d &&
          typeof d === 'object' &&
          typeof d.text === 'string' &&
          d.text.trim()
        ) {
          candidates.push(d.text.trim());
        }
      });
    } else if (Array.isArray(currentQuestion.options)) {
      currentQuestion.options.forEach((o) => {
        if (typeof o === 'string' && o.trim()) {
          candidates.push(o.trim());
        } else if (
          o &&
          typeof o === 'object' &&
          typeof o.text === 'string' &&
          o.text.trim()
        ) {
          candidates.push(o.text.trim());
        }
      });
    }

    const seen = new Set();
    /** @type {string[]} */
    const uniqueOpts = [];
    for (let i = 0; i < candidates.length; i += 1) {
      const text = candidates[i];
      const key = normalizeOptionKey(text);
      if (key && !seen.has(key)) {
        seen.add(key);
        uniqueOpts.push(text);
      }
      if (uniqueOpts.length >= 4) break;
    }

    if (uniqueOpts.length === 0) return [];
    return Utils && typeof Utils.shuffleArray === 'function'
      ? Utils.shuffleArray(uniqueOpts)
      : uniqueOpts;
  }, [currentQuestion]);

  const resolvedHint = useMemo(() => {
    if (!currentQuestion) return '';
    return String(
      currentQuestion.hint || currentQuestion.origin?.definition || ''
    ).trim();
  }, [currentQuestion]);

  const resolvedExplanation = useMemo(() => {
    if (!currentQuestion) return '';
    const exp = String(
      currentQuestion.explanation || currentQuestion.origin?.analysis || ''
    ).trim();
    if (!exp || exp === resolvedHint) return '';
    return exp;
  }, [currentQuestion, resolvedHint]);

  // Chỉ trích xuất tên chuyên đề ngữ pháp cho câu AI hợp lệ (ẩn trên câu cứu hộ & trước khi chốt)
  const resolvedGrammarLabel = useMemo(() => {
    if (!currentQuestion || isRescuedQuestion) return '';
    return String(
      currentQuestion.grammarLabel ||
        currentQuestion.origin?.grammarLabel ||
        ''
    ).trim();
  }, [currentQuestion, isRescuedQuestion]);

  const completedSentence = useMemo(() => {
    if (!currentQuestion) return '';
    const target = String(currentQuestion.targetWord || '').trim();
    const display = String(currentQuestion.displaySentence || '').trim();
    if (!display) return target;
    return replaceBlankTokens(display, target);
  }, [currentQuestion]);

  const sentenceParts = useMemo(() => {
    const raw = String(currentQuestion?.displaySentence || '');
    BLANK_TOKEN_REGEX.lastIndex = 0;
    return raw.split(BLANK_TOKEN_REGEX);
  }, [currentQuestion]);

  const inputPlaceholder = isHellMode
    ? isZhLang
      ? 'ĐỊA NGỤC (1 lượt): Gõ chữ Hán / Pinyin...'
      : 'ĐỊA NGỤC (1 lượt): Gõ đáp án...'
    : isZhLang
      ? 'Gõ chữ Hán hoặc Pinyin (VD: xiangzi)...'
      : 'Gõ đáp án Tiếng Anh...';

  const handleBookmark = useCallback(
    (e) => {
      e.stopPropagation();
      if (typeof onSaveToNotebook !== 'function' || !currentQuestion) return;

      const target = String(currentQuestion.targetWord || '').trim();
      const rawSentence = String(currentQuestion.displaySentence || '');
      const cleanSentence = rawSentence
        ? replaceBlankTokens(rawSentence, target)
        : target;

      const underlinedTarget = target
        ? target
            .split('')
            .map((c) => c + '\u0332')
            .join('')
        : '';

      const displayWithUnderline = rawSentence
        ? replaceBlankTokens(rawSentence, underlinedTarget)
        : target;

      onSaveToNotebook({
        isSmartTarget: true,
        display: displayWithUnderline,
        save: cleanSentence,
        analysis: resolvedExplanation || resolvedHint || ''
      });
    },
    [currentQuestion, onSaveToNotebook, resolvedExplanation, resolvedHint]
  );

  // Màn hình chờ khi đang khởi tạo câu hỏi đầu tiên
  if (isGenerating && !currentQuestion) {
    if (config?.sourceMode === 'card' && !config?.aiMode) {
      return (
        <div className="w-full h-full bg-gray-50 flex items-center justify-center pointer-events-none" />
      );
    }

    const levelBadgeStr = formatLevelBadge(config?.level);

    return (
      <GlobalLoadingScreen
        duration={aiCountdown > 0 ? aiCountdown : 0}
        onComplete={NOOP}
        onCancel={onBackClick || NOOP}
        queueLength={aiAmmoCount}
        text={
          aiCountdown > 0
            ? 'AI đang phân tích dữ liệu...'
            : config?.sourceMode === 'ai_pure'
              ? 'AI đang tạo câu đố...'
              : 'Đang thiết lập trò chơi...'
        }
        subText={
          aiCountdown > 0 ? '(Vui lòng đợi giây lát để có câu hỏi hay)' : ''
        }
        mainColor={mainColor}
        levelStr={config?.sourceMode === 'ai_pure' ? levelBadgeStr : ''}
      />
    );
  }

  // Fallback an toàn nếu không nạp được câu hỏi
  if (!isGenerating && !currentQuestion && !isFinished) {
    return (
      <div className="w-full h-full bg-gray-50 rounded-2xl shadow-xl flex flex-col border-2 border-gray-200 items-center justify-center animate-in fade-in p-6 text-center">
        <Icons.AlertCircle size={48} className="text-red-500 mb-4" />
        <h3 className="text-xl font-bold text-gray-800 mb-2">
          Lỗi nạp dữ liệu
        </h3>
        <p className="text-gray-600 mb-6 text-sm max-w-sm">
          Hệ thống không thể tải được câu hỏi điền từ. Vui lòng thử lại sau.
        </p>
        <button
          type="button"
          onClick={() =>
            typeof onEndGame === 'function' &&
            onEndGame({
              correct: correctCount || 0,
              time: time || 0,
              wrong: wrongCount || 0
            })
          }
          className="px-6 py-3 bg-red-600 text-white font-bold rounded-xl shadow-lg hover:bg-red-700 transition-colors"
        >
          Thoát về Menu
        </button>
      </div>
    );
  }

  // Màn hình tổng kết khi hoàn thành
  if (isFinished) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center p-6 bg-gray-50 rounded-2xl animate-in fade-in zoom-in duration-300">
        <div
          className={
            'w-24 h-24 rounded-full flex items-center justify-center mb-6 shadow-inner ' +
            theme.awardBg
          }
        >
          <Icons.Award size={48} />
        </div>
        <h2 className="text-3xl font-bold text-gray-800 mb-2">Hoàn thành!</h2>
        <div className="grid grid-cols-3 gap-3 w-full max-w-sm mb-8 mt-6">
          <div className="bg-white p-4 rounded-xl border border-gray-100 shadow-sm text-center">
            <div className="text-[10px] text-gray-400 font-bold uppercase mb-1">
              Thời gian
            </div>
            <div className={'text-xl font-bold ' + theme.accentText}>
              {formatGameTime(time || 0)}
            </div>
          </div>
          <div className="bg-white p-4 rounded-xl border border-green-100 shadow-sm text-center">
            <div className="text-[10px] text-green-500 font-bold uppercase mb-1 flex items-center justify-center gap-1">
              <Icons.Check size={12} /> Đúng
            </div>
            <div className="text-xl font-bold text-green-600">
              {correctCount || 0}
            </div>
          </div>
          <div className="bg-white p-4 rounded-xl border border-red-100 shadow-sm text-center">
            <div className="text-[10px] text-red-400 font-bold uppercase mb-1 flex items-center justify-center gap-1">
              <Icons.X size={12} /> Sai
            </div>
            <div className="text-xl font-bold text-red-500">
              {wrongCount || 0}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() =>
            typeof onEndGame === 'function' &&
            onEndGame({
              correct: correctCount || 0,
              time: time || 0,
              wrong: wrongCount || 0
            })
          }
          className={
            'w-full max-w-xs py-4 rounded-xl text-white font-bold text-lg shadow-lg transition-all active:scale-95 flex items-center justify-center gap-2 ' +
            theme.primaryBtn
          }
        >
          <Icons.CheckCircle size={24} /> Hoàn tất
        </button>
      </div>
    );
  }

  if (!currentQuestion) return null;

  const fontFamilyStyle =
    Utils && typeof Utils.getFontFamily === 'function'
      ? Utils.getFontFamily(settings)
      : 'inherit';

  return (
    <div className="game-play-shell flex flex-col h-full w-full max-w-4xl mx-auto bg-gray-50 relative overflow-hidden min-h-0">
      {/* Thanh đếm ngược thời gian chuẩn Hell Mode */}
      {config?.timerMode && !isResultState && !isGenerating && (
        <div className="absolute top-0 left-0 w-full h-1.5 bg-gray-100 z-50">
          <div
            className={
              'h-full transition-all duration-1000 ease-linear ' +
              (timeLeft <= 5 ? 'bg-red-500' : theme.progressBar)
            }
            style={{ width: progressPct + '%' }}
          />
        </div>
      )}

      {/* Popup xác nhận kết thúc sớm (A11y + Backdrop 2 nhịp + Escape) */}
      {showConfirmEnd && (
        <div
          className="absolute inset-0 z-[100] bg-black/40 backdrop-blur-sm flex items-center justify-center animate-in fade-in p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="fillblank-confirm-end-title"
          onMouseDown={(e) => {
            backdropMouseDownRef.current =
              e.button === 0 && e.target === e.currentTarget;
          }}
          onClick={(e) => {
            if (backdropMouseDownRef.current && e.target === e.currentTarget) {
              setShowConfirmEnd(false);
            }
            backdropMouseDownRef.current = false;
          }}
        >
          <div className="bg-white p-6 rounded-2xl shadow-2xl max-w-sm w-full text-center border-2 border-red-100 flex flex-col items-center">
            <div className="w-16 h-16 bg-red-100 text-red-500 rounded-full flex items-center justify-center mb-4">
              <Icons.AlertCircle size={32} />
            </div>
            <h3
              id="fillblank-confirm-end-title"
              className="text-xl font-black text-gray-800 mb-2"
            >
              Kết thúc phiên học?
            </h3>
            <p className="text-gray-600 text-sm mb-6">
              Tiến trình của câu hiện tại sẽ không được lưu tiếp. Bạn có chắc chắn muốn thoát?
            </p>
            <div className="flex w-full gap-3">
              <button
                type="button"
                onClick={() => setShowConfirmEnd(false)}
                className="flex-1 py-3 bg-gray-100 text-gray-700 font-bold rounded-xl hover:bg-gray-200 transition-colors"
              >
                Chơi tiếp
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowConfirmEnd(false);
                  if (typeof onEndGame === 'function') {
                    onEndGame({
                      correct: correctCount || 0,
                      time: time || 0,
                      wrong: wrongCount || 0
                    });
                  }
                }}
                className="flex-1 py-3 bg-red-600 text-white font-bold rounded-xl hover:bg-red-700 transition-colors shadow-lg shadow-red-200"
              >
                Kết thúc
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Overlay nhẹ khi đang tải vòng tiếp theo */}
      {isGenerating && currentQuestion && (
        <div className="absolute inset-0 z-[90] bg-white/40 backdrop-blur-sm flex items-center justify-center animate-in fade-in duration-200">
          <div className="px-6 py-4 bg-white/95 rounded-2xl shadow-2xl border-2 border-gray-200 flex items-center gap-4">
            <div className="w-6 h-6 border-4 border-gray-200 border-t-indigo-600 rounded-full animate-spin" />
            <span className="font-bold text-gray-700 text-base">
              Đang chuẩn bị câu tiếp theo...
            </span>
          </div>
        </div>
      )}

      {/* HEADER */}
      <div className="game-play-header-bar flex items-center justify-between p-2.5 sm:p-4 bg-white border-b border-gray-200 shadow-sm shrink-0 z-10 relative gap-1.5">
        <button
          type="button"
          onClick={() => typeof onBackClick === 'function' && onBackClick()}
          className="p-2 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors shrink-0"
          title="Tạm dừng / Quay lại"
          aria-label="Tạm dừng và quay lại"
        >
          <Icons.ChevronLeft size={24} />
        </button>

        <div className="flex items-center gap-1.5 sm:gap-2.5 flex-wrap justify-center min-w-0">
          <div className="text-[10px] font-bold text-gray-400 bg-gray-50 border px-2 py-1 rounded hidden sm:block whitespace-nowrap">
            {formatLevelBadge(config?.level)}
          </div>

          {isAiActiveMode && (
            <span
              className={
                'text-[9px] sm:text-[10px] font-extrabold border px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-full tracking-wide whitespace-nowrap shrink-0 ' +
                tierBadge.className
              }
              title={tierTooltip}
            >
              {tierBadge.shortLabel}
            </span>
          )}

          <div className="text-xs sm:text-sm font-bold text-gray-500 bg-gray-100 px-2.5 sm:px-3 py-1 rounded-full shadow-inner flex items-center gap-1 whitespace-nowrap">
            Câu {playedCount + 1}{' '}
            <span className="font-serif text-lg leading-none text-gray-400 ml-0.5">
              ∞
            </span>
          </div>

          {isHellMode && (
            <div className="text-[10px] font-bold text-purple-100 bg-purple-600 border border-purple-800 px-2 py-1 rounded hidden sm:flex items-center gap-1 animate-pulse shadow-sm whitespace-nowrap">
              <Icons.Zap size={12} /> ĐỊA NGỤC • 1 LƯỢT
            </div>
          )}

          <div className="flex items-center gap-1.5 sm:gap-2 bg-white border px-2.5 sm:px-3 py-1 rounded-full shadow-sm whitespace-nowrap tabular-nums">
            <span className="text-xs sm:text-sm font-bold text-green-600 flex items-center gap-0.5 sm:gap-1">
              <Icons.Check size={14} /> {correctCount || 0}
            </span>
            <span className="text-gray-300">|</span>
            <span className="text-xs sm:text-sm font-bold text-red-500 flex items-center gap-0.5 sm:gap-1">
              <Icons.X size={14} /> {wrongCount || 0}
            </span>
          </div>

          {config?.timerMode && !isResultState && (
            <div
              className={
                'text-xs sm:text-sm font-mono font-bold px-2.5 py-1 rounded-full border flex items-center gap-1 tabular-nums ' +
                (timeLeft <= 5
                  ? 'bg-red-50 text-red-600 border-red-200 animate-pulse'
                  : 'bg-orange-50 text-orange-600 border-orange-200')
              }
              title="Thời gian còn lại của câu hiện tại"
            >
              <Icons.Clock size={12} /> {timeLeft}s
            </div>
          )}

          <div
            className={
              'hidden sm:flex items-center gap-1 font-bold transition-all ' +
              (combo > 1 ? 'text-orange-500 scale-110' : 'text-gray-400')
            }
          >
            <Icons.Sparkles size={18} /> x{combo}
          </div>

          <div
            className={
              'text-lg sm:text-xl font-mono font-bold w-12 text-right hidden sm:block tabular-nums ' +
              theme.accentText
            }
          >
            {time}s
          </div>
        </div>

        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          <SourceAndAmmoBadges
            isRescued={isRescuedQuestion}
            rescueSource={rescueSource}
            isAiGenerated={Boolean(currentQuestion?.isAiGenerated)}
            showAmmo={isAiActiveMode}
            queueLength={aiAmmoCount}
            isQueueFetching={isQueueFetching}
            ammoLabel="Đạn AI"
            aiWaitTime={aiWaitTime}
            hideOnMobile={true}
          />

          {/* [ANTI-CHEAT LOCK]: Chỉ hiển thị nút Bookmark khi đã chốt đáp án để chống lộ từ */}
          {isResultState && (
            <button
              type="button"
              onClick={handleBookmark}
              className={
                'p-2 rounded-lg transition-colors ' +
                (isBookmarked
                  ? 'text-yellow-500 bg-yellow-50 hover:bg-yellow-100'
                  : 'text-gray-400 hover:text-yellow-500 hover:bg-gray-100')
              }
              title={isBookmarked ? 'Đã lưu trong Sổ tay' : 'Lưu vào Sổ tay'}
              aria-label="Lưu vào Sổ tay"
            >
              <Icons.Bookmark
                size={20}
                fill={isBookmarked ? 'currentColor' : 'none'}
              />
            </button>
          )}
        </div>
      </div>

      {/* BODY */}
      <div className="game-play-body flex-1 min-h-0 overflow-y-auto custom-scrollbar p-3 sm:p-4 md:p-6 flex flex-col items-center">
        <div className="game-play-stage shrink-0 my-auto w-full max-w-3xl bg-white p-5 sm:p-6 md:p-8 rounded-3xl shadow-sm border border-gray-100 flex flex-col items-center relative animate-in zoom-in duration-300">
          {/* Nhãn trạng thái nhỏ gọn trên Mobile khi dùng Cứu hộ 2 tầng hoặc đang nạp đạn AI */}
          {(isRescuedQuestion || (isAiActiveMode && aiAmmoCount === 0 && isQueueFetching)) && (
            <div className="sm:hidden w-full flex items-center justify-center gap-1.5 flex-wrap mb-3">
              {isRescuedQuestion && (
                <span
                  className={
                    'text-[10px] px-2.5 py-0.5 rounded-full font-bold uppercase tracking-wider inline-flex items-center gap-1 ' +
                    (rescueSource === 'deck'
                      ? 'bg-amber-100 text-amber-800 border border-amber-200'
                      : 'bg-orange-100 text-orange-700 border border-orange-200')
                  }
                >
                  {rescueSource === 'deck' ? (
                    <>
                      <Icons.Layers size={11} /> Bộ thẻ (Tạm)
                    </>
                  ) : (
                    <>
                      <Icons.AlertCircle size={11} /> Kho dự phòng
                    </>
                  )}
                </span>
              )}
              {isAiActiveMode && aiAmmoCount === 0 && isQueueFetching && (
                <span className="text-[10px] px-2.5 py-0.5 rounded-full font-bold uppercase tracking-wider inline-flex items-center gap-1 bg-indigo-50 text-indigo-600 border border-indigo-200">
                  <span className="w-2.5 h-2.5 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
                  Đang nạp AI...
                </span>
              )}
            </div>
          )}

          <div className="flex flex-col items-center gap-2 w-full mb-5 sm:mb-6 relative">
            <button
              type="button"
              onClick={() => !isHintDisabled && setShowHint((prev) => !prev)}
              disabled={isHintDisabled}
              aria-label={
                isHintDisabled
                  ? 'Gợi ý bị khóa ở chế độ Khó hoặc Địa Ngục'
                  : 'Bật hoặc tắt gợi ý dịch nghĩa'
              }
              className={
                'p-2.5 sm:p-3 rounded-full flex items-center justify-center transition-all shadow-sm ' +
                (isHintDisabled
                  ? 'bg-gray-100 text-gray-300 cursor-not-allowed border border-gray-200'
                  : showHint
                    ? 'bg-yellow-100 text-yellow-600 border border-yellow-300'
                    : 'bg-white border border-gray-200 text-gray-400 hover:text-yellow-500 hover:border-yellow-300 hover:shadow-md active:scale-95')
              }
              title={
                isHintDisabled
                  ? 'Gợi ý bị khóa ở chế độ Khó/Địa Ngục'
                  : 'Bật/Tắt gợi ý dịch nghĩa'
              }
            >
              <Icons.Info
                size={24}
                className={showHint && !isHintDisabled ? 'animate-pulse' : ''}
              />
            </button>

            {showHint && !isHintDisabled && resolvedHint && (
              <div className="mt-2 z-20 px-4 sm:px-5 py-2.5 sm:py-3 bg-yellow-50 rounded-2xl text-sm md:text-base text-yellow-800 italic font-medium border border-yellow-200 text-center shadow-sm max-w-2xl w-full animate-in slide-in-from-top-2">
                {resolvedHint}
              </div>
            )}

            <div className="mt-3 sm:mt-4 text-xl sm:text-2xl md:text-3xl font-bold text-gray-800 text-center leading-relaxed w-full [overflow-wrap:anywhere]">
              {sentenceParts.map((part, i) => (
                <React.Fragment key={i}>
                  <span
                    style={{
                      fontFamily: fontFamilyStyle,
                      fontWeight: settings?.fontWeight || 'bold'
                    }}
                  >
                    {part}
                  </span>
                  {i < sentenceParts.length - 1 && (
                    <span className="inline-block w-24 sm:w-32 border-b-4 border-gray-300 mx-2 mb-1 align-middle" />
                  )}
                </React.Fragment>
              ))}
            </div>
          </div>

          {/* 4 Từ gợi ý (Ẩn khi ở chế độ Địa Ngục) */}
          {displayOptions.length > 0 && !isHellMode && (
            <div className="w-full max-w-xl mx-auto mt-1 sm:mt-2 grid grid-cols-2 gap-2.5 sm:gap-3 px-1 sm:px-4 animate-in fade-in">
              {displayOptions.map((opt, i) => (
                <div
                  key={opt + '_' + i}
                  className="bg-gray-50 border-2 border-dashed border-gray-200 text-gray-600 font-bold py-2.5 sm:py-3 px-3 sm:px-4 rounded-xl text-center flex items-center justify-center min-h-[3rem] sm:min-h-[3.5rem] [overflow-wrap:anywhere] shadow-sm opacity-90 cursor-not-allowed select-none text-sm sm:text-base"
                  title="Chỉ để nhìn, hãy gõ đáp án vào ô bên dưới"
                >
                  <span className="opacity-40 mr-2 text-xs bg-gray-200 px-1.5 py-0.5 rounded-md font-black shrink-0">
                    {OPTION_LABELS[i] || String(i + 1)}
                  </span>
                  <span>{opt}</span>
                </div>
              ))}
            </div>
          )}

          {/* Ô gõ đáp án */}
          <div className="mt-6 sm:mt-8 flex gap-2.5 sm:gap-3 w-full max-w-md animate-in slide-in-from-bottom-4">
            <input
              ref={inputRef}
              type="text"
              value={inputBuffer}
              onChange={(e) =>
                typeof setInputBuffer === 'function' &&
                setInputBuffer(e.target.value)
              }
              onKeyDown={(e) => {
                if (
                  e.key === 'Enter' &&
                  !e.nativeEvent?.isComposing &&
                  e.keyCode !== 229
                ) {
                  e.preventDefault();
                  if (typeof checkAnswer === 'function') checkAnswer();
                }
              }}
              disabled={isResultState}
              className={
                'flex-1 min-w-0 p-3.5 sm:p-5 text-center text-lg sm:text-xl md:text-2xl font-bold border-4 rounded-2xl outline-none shadow-inner transition-colors ' +
                (checkStatus === 'correct'
                  ? 'border-green-400 bg-green-50 text-green-700'
                  : checkStatus === 'wrong'
                    ? 'border-red-400 bg-red-50 text-red-700'
                    : checkStatus === 'wrong_retry'
                      ? 'border-orange-400 bg-orange-50 text-orange-700 animate-[shake_0.4s_ease-in-out]'
                      : isHellMode
                        ? 'border-purple-500 focus:border-purple-600 bg-purple-50 text-purple-900 placeholder-purple-300 shadow-[0_0_15px_rgba(168,85,247,0.3)]'
                        : theme.inputBorder)
              }
              placeholder={inputPlaceholder}
              autoComplete="off"
              spellCheck={false}
            />
            <button
              type="button"
              onClick={() => typeof checkAnswer === 'function' && checkAnswer()}
              disabled={!String(inputBuffer || '').trim() || isResultState}
              aria-label="Kiểm tra đáp án"
              className={
                'px-4 sm:px-6 text-white rounded-2xl font-bold shadow-lg disabled:opacity-50 active:scale-95 transition-all shrink-0 ' +
                (isHellMode && !isResultState
                  ? 'bg-purple-600 hover:bg-purple-700'
                  : theme.submitBtn)
              }
            >
              <Icons.Check size={28} />
            </button>
          </div>

          {/* Thông báo số lượt thử chuẩn 2 / 2 / 1 (Cảnh báo Sudden Death cho Địa Ngục) */}
          {!isResultState && (
            <p
              className={
                'text-xs text-center mt-3 sm:mt-4 ' +
                (isHellMode || maxAttempts === 1
                  ? 'text-purple-600 font-bold'
                  : remainingAttempts <= 1
                    ? 'text-orange-500 font-semibold'
                    : 'text-gray-400 font-medium')
              }
            >
              {isHellMode || maxAttempts === 1
                ? '⚡ Địa Ngục: Bạn chỉ có 1 lượt thử duy nhất! Bấm Enter để chốt.'
                : `Bạn còn ${remainingAttempts}/${maxAttempts} lượt thử. Bấm Enter để kiểm tra.`}
            </p>
          )}

          {/* Bảng Kết Quả + Nghĩa + Giải thích & Badge Chuyên đề + Loa đọc lại */}
          {isResultState && (
            <div
              className={
                'mt-6 sm:mt-8 w-full rounded-2xl animate-in slide-in-from-bottom-4 flex flex-col shadow-lg border-2 ' +
                (checkStatus === 'correct'
                  ? 'border-green-200'
                  : 'border-red-200')
              }
            >
              <div
                className={
                  'p-3.5 sm:p-4 text-white flex items-center justify-between px-4 sm:px-6 font-bold rounded-t-xl relative ' +
                  (checkStatus === 'correct' ? 'bg-green-500' : 'bg-red-500')
                }
              >
                <div className="flex items-center gap-2 text-base sm:text-lg">
                  {checkStatus === 'correct' ? (
                    <Icons.CheckCircle size={22} />
                  ) : (
                    <Icons.X size={22} />
                  )}
                  {checkStatus === 'correct'
                    ? 'CHÍNH XÁC!'
                    : isHellMode
                      ? 'SAI RỒI!'
                      : 'HẾT LƯỢT!'}
                </div>

                {typeof onPlay === 'function' && completedSentence && (
                  <button
                    type="button"
                    onClick={() => onPlay(completedSentence)}
                    className="bg-white/20 hover:bg-white/30 px-3 py-1.5 rounded-lg flex items-center gap-1.5 text-xs font-bold transition-colors"
                    title="Nghe phát âm câu hoàn chỉnh"
                  >
                    <Icons.Volume2 size={16} /> Nghe lại
                  </button>
                )}
              </div>

              <div className="p-4 sm:p-6 bg-white rounded-b-xl flex flex-col items-center gap-3.5 sm:gap-4 text-center">
                <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">
                  Đáp án đúng là
                </span>
                <span className="text-2xl sm:text-3xl font-black text-green-600 tracking-wider bg-green-50 px-5 sm:px-6 py-2 rounded-2xl border border-green-100 [overflow-wrap:anywhere]">
                  {currentQuestion.targetWord}
                </span>

                {completedSentence &&
                  completedSentence !== currentQuestion.targetWord && (
                    <p
                      className="text-sm sm:text-base font-semibold text-gray-700 leading-relaxed max-w-2xl"
                      style={{ fontFamily: fontFamilyStyle }}
                    >
                      {completedSentence}
                    </p>
                  )}

                {resolvedHint && (
                  <div className="w-full max-w-2xl bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-sm text-amber-900 text-left">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-amber-600 block mb-1">
                      Dịch nghĩa / Gợi ý
                    </span>
                    <p className="font-medium leading-relaxed">{resolvedHint}</p>
                  </div>
                )}

                {(resolvedExplanation || resolvedGrammarLabel) && (
                  <div className="w-full max-w-2xl bg-blue-50 border border-blue-100 rounded-xl px-4 py-3 text-sm text-blue-900 text-left">
                    <div className="flex items-center flex-wrap gap-1.5 mb-1">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-blue-500 flex items-center gap-1">
                        <Icons.Sparkles size={13} /> Giải thích ngữ pháp
                      </span>
                      {resolvedGrammarLabel && (
                        <span
                          className="text-[10px] sm:text-[11px] font-bold text-indigo-700 bg-indigo-100/90 border border-indigo-200 px-2 py-0.5 rounded-full whitespace-nowrap"
                          title={'Chuyên đề ngữ pháp: ' + resolvedGrammarLabel}
                        >
                          {resolvedGrammarLabel}
                        </span>
                      )}
                    </div>
                    {resolvedExplanation && (
                      <p className="font-medium leading-relaxed">
                        {resolvedExplanation}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* FOOTER CHUẨN PHANH AI OPTION A (XÁM MỜ + CHỜ AI (Xs) + ĐANG TẠO ĐẠN AI...) */}
      <GameResultFooter
        isFinishedState={isResultState}
        isCorrect={checkStatus === 'correct'}
        isGenerating={isGenerating}
        aiWaitTime={aiWaitTime}
        isAiMode={isAiActiveMode}
        aiAmmoCount={aiAmmoCount}
        isQueueFetching={isQueueFetching}
        lockWhenAmmoEmpty={false}
        resultTimer={resultTimer}
        isResultPaused={isResultPaused}
        onToggleResultPause={toggleResultPause}
        onNext={handleNext}
        onSkip={handleSkip}
        onRequestEnd={() => setShowConfirmEnd(true)}
        nextLabel="Tiếp theo"
        skipLabel="Bỏ qua"
        pauseLabel="Xem"
        mainColor={mainColor}
      />

      <style>{`
        @keyframes shake {
          0%, 100% { transform: translateX(0); }
          20%, 60% { transform: translateX(-5px); }
          40%, 80% { transform: translateX(5px); }
        }
      `}</style>
    </div>
  );
};