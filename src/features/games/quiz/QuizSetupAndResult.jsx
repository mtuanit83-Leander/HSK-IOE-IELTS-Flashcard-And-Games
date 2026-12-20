// ============================================================================
// FILE: src/features/games/quiz/QuizSetupAndResult.jsx
// NGUỒN GỐC: Tầng 5 (Features/Games/Quiz — Giải phẫu từ QuizUI.jsx)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 20/12/2026 - 23:29 (GMT+7)
// NHIỆM VỤ: Chứa 2 màn hình trước/sau ván chơi của Game Trắc Nghiệm:
//           1. `QuizSetup`: Cấu hình nguồn câu hỏi (Thẻ của tôi / AI Tự Sinh),
//              Chuyên đề bẫy ngữ pháp AI, Chế độ Đảo ngược, Hard Mode,
//              Thử thách AI, Địa ngục, Luyện Nghe, Phiên âm, Đọc lại đáp án
//              và Giới hạn thời gian.
//           2. `GameResult`: Màn hình tổng kết số câu đúng/sai/tỷ lệ và ngắt
//              giọng đọc khi kết thúc ván.
//           Tối ưu Hiển thị Đa Thiết bị (6 lớp thiết bị):
//           - Triệt tiêu Double Padding ngang trên Mobile (`px-0 sm:px-2`) khi
//             được bọc bên trong container của `GameView.jsx`.
//           - Hỗ trợ cuộn nội bộ mượt `min-h-0 overflow-y-auto` và chuyển 2 cột
//             gọn trên Phone Landscape (`<= 500px` cao) + nút đáy co theo chiều cao.
//           - Tuân thủ Cycle-free DAG (`0` `export default` thừa — Knip sạch).
// ============================================================================

import React, { useState, useEffect, useMemo } from 'react';
import { Icons } from '@/components/common/Icons';
import { MenuToggle } from '@/components/common/Controls';
import { getGrammarTopics } from '@/engines/microPrompts';
import { getSafeLevelString } from '../common/gameHelpers';
import {
  VALID_TIME_LIMITS,
  getQuizThemeStyle,
  sanitizeTimeLimit,
  getSavedQuizConfig,
  saveQuizConfig
} from './quizUiHelpers';

// ============================================================================
// 1. MÀN HÌNH CÀI ĐẶT (QUIZ SETUP — TỐI ƯU ĐA THIẾT BỊ)
// ============================================================================

/**
 * Màn hình cấu hình trước ván chơi Trắc Nghiệm.
 * @param {Object} props
 * @param {string} [props.mainColor='blue']
 * @param {string} [props.lang='en']
 * @param {any} [props.currentLevel=undefined]
 * @param {((type: string, config: Record<string, any>) => void) | undefined} [props.onStart=undefined]
 * @param {(() => void) | undefined} [props.onBack=undefined]
 * @param {(() => void) | undefined} [props.onOpenAiConfig=undefined]
 */
export const QuizSetup = ({
  mainColor = 'blue',
  lang = 'en',
  currentLevel = undefined,
  onStart = undefined,
  onBack = undefined,
  onOpenAiConfig = undefined
}) => {
  const theme = getQuizThemeStyle(mainColor);
  const initialCfg = useMemo(() => getSavedQuizConfig(), []);

  const [sourceMode, setSourceMode] = useState(() => initialCfg.sourceMode ?? 'card');
  const [timerMode, setTimerMode] = useState(() => Boolean(initialCfg.timerMode ?? false));
  const [listenMode, setListenMode] = useState(() => Boolean(initialCfg.listenMode ?? false));
  const [hardMode, setHardMode] = useState(() => Boolean(initialCfg.hardMode ?? false));
  const [aiMode, setAiMode] = useState(() => Boolean(initialCfg.aiMode ?? false));
  const [timeLimit, setTimeLimit] = useState(() => sanitizeTimeLimit(initialCfg.timeLimit));
  const [askMode, setAskMode] = useState(() => initialCfg.askMode ?? 'term');
  const [showPronun, setShowPronun] = useState(() => Boolean(initialCfg.showPronun ?? false));
  const [autoReadAnswer, setAutoReadAnswer] = useState(() =>
    Boolean(initialCfg.autoReadAnswer ?? false)
  );
  const [suddenDeath, setSuddenDeath] = useState(() => Boolean(initialCfg.suddenDeath ?? false));
  const [grammarFocus, setGrammarFocus] = useState(() => initialCfg.grammarFocus ?? 'random');

  // Lấy danh sách chuyên đề ngữ pháp theo ngôn ngữ & trình độ hiện tại
  const grammarTopics = useMemo(() => {
    const repLevel = getSafeLevelString(
      currentLevel,
      lang === 'zh' ? 'zh_level_1' : 'en_level_4'
    );
    if (typeof getGrammarTopics === 'function') {
      const list = getGrammarTopics('quiz', lang, repLevel);
      return Array.isArray(list) ? list : [];
    }
    return [];
  }, [lang, currentLevel]);

  // Kiểm duyệt grammarFocus theo danh sách chuyên đề hiện hành
  const effectiveGrammarFocus = useMemo(() => {
    if (!grammarFocus || grammarFocus === 'random') return 'random';
    const isValid = grammarTopics.some((topic) => topic && topic.id === grammarFocus);
    return isValid ? grammarFocus : 'random';
  }, [grammarFocus, grammarTopics]);

  useEffect(() => {
    if (grammarFocus !== effectiveGrammarFocus) {
      setGrammarFocus(effectiveGrammarFocus);
    }
  }, [grammarFocus, effectiveGrammarFocus]);

  const groupedTopics = useMemo(() => {
    return grammarTopics.reduce(
      /** @param {Record<string, Array<any>>} acc */
      (acc, topic) => {
        const grp = topic?.group || 'Chuyên đề Khác';
        if (!acc[grp]) acc[grp] = [];
        acc[grp].push(topic);
        return acc;
      },
      /** @type {Record<string, Array<any>>} */ ({})
    );
  }, [grammarTopics]);

  // Ép bật AI khi dùng nguồn AI Tự Sinh hoặc chọn Khó + Hỏi Từ ở chế độ Thẻ cá nhân
  const isAiForced = hardMode && askMode === 'term' && sourceMode === 'card';
  const effectiveAiMode = sourceMode === 'ai_pure' ? true : isAiForced ? true : aiMode;

  const handleStart = () => {
    const baseConfig = {
      timerMode,
      listenMode,
      hardMode,
      aiMode: effectiveAiMode,
      isAiMode: effectiveAiMode,
      timeLimit: sanitizeTimeLimit(timeLimit),
      askMode,
      showPronun,
      autoReadAnswer,
      sourceMode,
      suddenDeath
    };

    // Bảo lưu effectiveGrammarFocus qua Utils.safeLocalStorageSet (R05 = 0)
    saveQuizConfig({
      ...baseConfig,
      grammarFocus: effectiveGrammarFocus
    });

    // Chỉ kích hoạt bẫy ngữ pháp ở payload chạy game khi dùng AI Tự Sinh + Chế độ Đảo ngược
    const startPayload = {
      ...baseConfig,
      grammarFocus:
        sourceMode === 'ai_pure' && askMode === 'def' ? effectiveGrammarFocus : 'random'
    };

    if (typeof onStart === 'function') {
      onStart('quiz', startPayload);
    }
  };

  /** @param {boolean} val */
  const handleHardModeChange = (val) => {
    setHardMode(val);
    if (!val) {
      setAiMode(false);
    } else if (askMode === 'term' && sourceMode === 'card') {
      setAiMode(true);
    }
  };

  /** @param {boolean} isDefMode */
  const handleAskModeToggle = (isDefMode) => {
    const nextAskMode = isDefMode ? 'def' : 'term';
    setAskMode(nextAskMode);
    if (hardMode && nextAskMode === 'term' && sourceMode === 'card') {
      setAiMode(true);
    }
  };

  // Chỉ hiển thị Dropdown Ngữ pháp khi dùng nguồn AI Tự sinh và có chuyên đề
  const showGrammarSection = sourceMode === 'ai_pure';
  const isGrammarDisabled = askMode !== 'def';

  let aiSubtitle = '';
  if (sourceMode === 'ai_pure') {
    aiSubtitle = '(Chế độ Tự sinh đã bao gồm AI)';
  } else if (!hardMode) {
    aiSubtitle = '(Yêu cầu bật Chế độ Khó)';
  } else if (isAiForced) {
    aiSubtitle = 'Bắt buộc dùng AI để chặn lỗi chính tả tiếng Việt';
  } else {
    aiSubtitle = effectiveAiMode ? 'AI tạo nhiễu thông minh' : 'Thuật toán nội bộ';
  }

  return (
    <div className="relative z-10 flex flex-col items-center w-full max-w-3xl h-full min-h-0 animate-in slide-in-from-right-8 px-0 sm:px-3">
      {/* HEADER GỌN NHẸ ĐA THIẾT BỊ */}
      <div className="w-full flex items-center justify-between mb-2.5 sm:mb-4 mt-0 sm:mt-1 shrink-0 gap-2">
        <button
          type="button"
          onClick={onBack}
          className="p-1.5 sm:p-2 rounded-full hover:bg-gray-100 text-gray-500 transition-colors shrink-0"
          title="Quay lại"
        >
          <Icons.ChevronLeft size={22} className="sm:w-6 sm:h-6" />
        </button>
        <h2 className="text-base sm:text-xl font-bold text-gray-800 truncate">
          Cấu hình Trắc Nghiệm
        </h2>
        {onOpenAiConfig ? (
          <button
            type="button"
            onClick={onOpenAiConfig}
            className={`p-1.5 sm:p-2 rounded-full transition-colors shadow-sm border shrink-0 ${theme.iconBtn}`}
            title="Cài đặt Lõi AI (Tốc độ, Băng đạn)"
          >
            <Icons.Sparkles size={18} className="sm:w-5 sm:h-5" />
          </button>
        ) : (
          <div className="w-9 sm:w-10 shrink-0"></div>
        )}
      </div>

      {/* VÙNG CUỘN CẤU HÌNH CHÍNH */}
      <div className="w-full space-y-3 sm:space-y-4 flex-1 min-h-0 overflow-y-auto custom-scrollbar px-0.5 sm:px-1 pb-3 sm:pb-4">
        {/* Bảng chọn Nguồn câu hỏi */}
        <div>
          <label className="block text-xs sm:text-sm font-bold text-gray-400 uppercase tracking-widest mb-1.5 sm:mb-2">
            Nguồn câu hỏi
          </label>
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={() => setSourceMode('card')}
              className={`p-2 sm:p-2.5 rounded-2xl border-2 flex flex-col items-center gap-1 transition-all ${
                sourceMode === 'card'
                  ? theme.cardActive
                  : 'border-gray-100 bg-white opacity-60 hover:opacity-100'
              } hover:scale-[1.02] active:scale-95`}
            >
              <Icons.Layers
                size={22}
                className={sourceMode === 'card' ? theme.iconActive : 'text-gray-400'}
              />
              <div className="text-center">
                <div className="font-bold text-gray-800 text-xs sm:text-sm">Thẻ của tôi</div>
                <div className="text-[10px] text-gray-500">Trắc nghiệm Flashcard</div>
              </div>
            </button>
            <button
              type="button"
              onClick={() => setSourceMode('ai_pure')}
              className={`p-2 sm:p-2.5 rounded-2xl border-2 flex flex-col items-center gap-1 transition-all ${
                sourceMode === 'ai_pure'
                  ? 'border-blue-500 bg-blue-50 shadow-sm'
                  : 'border-gray-100 bg-white opacity-60 hover:opacity-100'
              } hover:scale-[1.02] active:scale-95`}
            >
              <Icons.Sparkles
                size={22}
                className={sourceMode === 'ai_pure' ? 'text-blue-600' : 'text-gray-400'}
              />
              <div className="text-center">
                <div className="font-bold text-gray-800 text-xs sm:text-sm">AI Tự Sinh</div>
                <div className="text-[10px] text-gray-500">Tạo câu đố mới vô tận</div>
              </div>
            </button>
          </div>
        </div>

        {/* Bảng chọn Ngữ pháp */}
        {showGrammarSection && grammarTopics.length > 0 && (
          <div className="p-2.5 sm:p-3 bg-indigo-50 border border-indigo-100 rounded-2xl animate-in fade-in">
            <label className="flex items-center gap-1.5 text-xs sm:text-sm font-bold text-indigo-800 mb-1.5 sm:mb-2">
              <Icons.Target size={15} /> Chuyên đề Ngữ pháp (Bẫy AI)
            </label>
            <select
              value={effectiveGrammarFocus}
              onChange={(e) => setGrammarFocus(e.target.value)}
              disabled={isGrammarDisabled}
              className={`w-full p-2.5 sm:p-3 border rounded-xl text-xs sm:text-sm font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500 shadow-sm transition-all ${
                isGrammarDisabled
                  ? 'bg-gray-100 border-gray-200 text-gray-400 opacity-70 cursor-not-allowed'
                  : 'bg-white border-indigo-200 text-gray-700'
              }`}
            >
              <option value="random">🎲 Trộn ngẫu nhiên toàn bộ</option>
              {Object.keys(groupedTopics).map((group) => (
                <optgroup key={group} label={`--- ${group} ---`}>
                  {groupedTopics[group].map((topic) => (
                    <option key={topic.id} value={topic.id}>
                      {topic.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            {isGrammarDisabled ? (
              <p className="text-[10px] text-red-500 mt-1.5 italic font-bold">
                ⚠️ Bẫy ngữ pháp chỉ hoạt động khi bạn bật Chế độ Đảo ngược (Đáp án là ngoại ngữ).
              </p>
            ) : (
              <p className="text-[10px] text-indigo-500 mt-1.5 italic">
                * AI sẽ cố tình tạo đáp án sai xoay quanh ngữ pháp này.
              </p>
            )}
          </div>
        )}

        {/* Lưới công tắc: 1 cột trên Mobile dọc, 2 cột trên Tablet/Desktop & Phone Landscape */}
        <div className="grid grid-cols-1 md:grid-cols-2 [@media(orientation:landscape)_and_(max-height:500px)]:grid-cols-2 gap-2.5 sm:gap-3 w-full">
          <div className="space-y-2.5 sm:space-y-3">
            <MenuToggle
              active={askMode === 'def'}
              setActive={handleAskModeToggle}
              icon={Icons.RefreshCw}
              color="teal"
              title="Chế độ Đảo ngược"
              subtitle={askMode === 'def' ? 'Hỏi Nghĩa ➔ Chọn Từ' : 'Hỏi Từ ➔ Chọn Nghĩa'}
              disabled={false}
              extra={null}
            />
            <MenuToggle
              active={hardMode}
              setActive={handleHardModeChange}
              icon={Icons.Layers}
              color="red"
              title="Chế độ Khó (Hard Mode)"
              subtitle={hardMode ? 'Bẫy thông minh, bóp méo từ' : 'Bẫy cơ bản'}
              disabled={false}
              extra={null}
            />
            <MenuToggle
              active={effectiveAiMode}
              setActive={setAiMode}
              icon={Icons.Sparkles}
              color="purple"
              title="Thử thách AI"
              subtitle={aiSubtitle}
              disabled={!hardMode || sourceMode === 'ai_pure' || isAiForced}
              extra={null}
            />
            <MenuToggle
              active={suddenDeath}
              setActive={setSuddenDeath}
              icon={Icons.AlertCircle}
              color="slate"
              title="Chế độ Địa ngục"
              subtitle="Sai 1 lần là mất điểm ngay lập tức"
              disabled={false}
              extra={null}
            />
          </div>

          <div className="space-y-2.5 sm:space-y-3">
            <MenuToggle
              active={listenMode}
              setActive={setListenMode}
              icon={Icons.Headphones}
              color="blue"
              title="Luyện Nghe"
              subtitle="Nghe âm thanh chọn đáp án"
              disabled={false}
              extra={null}
            />
            <MenuToggle
              active={showPronun}
              setActive={setShowPronun}
              icon={Icons.Eye}
              color="indigo"
              title="Hiển thị phiên âm"
              subtitle="Gợi ý cách đọc (Tắt khi Luyện nghe)"
              disabled={askMode === 'def' || listenMode}
              extra={null}
            />
            <MenuToggle
              active={autoReadAnswer}
              setActive={setAutoReadAnswer}
              icon={Icons.Volume2}
              color="pink"
              title="Đọc lại đáp án"
              subtitle="Chờ đọc xong đáp án mới chuyển câu"
              disabled={false}
              extra={null}
            />
            <MenuToggle
              active={timerMode}
              setActive={setTimerMode}
              icon={Icons.Clock}
              color="orange"
              title="Giới hạn thời gian"
              subtitle={timerMode ? `${timeLimit} giây / câu` : 'Thoải mái thời gian'}
              disabled={false}
              extra={
                <div className="mt-2.5 pt-2 border-t border-orange-100 flex flex-wrap justify-between items-center gap-1.5 animate-in fade-in">
                  <span className="text-[10px] font-bold text-orange-400 uppercase">
                    Chọn thời gian:
                  </span>
                  <div className="flex gap-1">
                    {VALID_TIME_LIMITS.map((sec) => (
                      <button
                        type="button"
                        key={sec}
                        onClick={(e) => {
                          e.stopPropagation();
                          setTimeLimit(sec);
                        }}
                        className={`px-2.5 sm:px-3 py-1 text-xs font-bold rounded-lg border transition-all ${
                          timeLimit === sec
                            ? 'bg-orange-500 text-white border-orange-500 shadow-md'
                            : 'bg-white text-gray-500 border-gray-200 hover:bg-orange-50'
                        }`}
                      >
                        {sec}s
                      </button>
                    ))}
                  </div>
                </div>
              }
            />
          </div>
        </div>
      </div>

      {/* NÚT KHỞI CHẠY CỐ ĐỊNH ĐÁY — CO GỌN TRÊN MÀN THẤP & XOAY NGANG */}
      <div className="w-full mt-2 pt-2.5 sm:pt-3.5 border-t border-gray-100 bg-white pb-safe shrink-0 flex justify-center">
        <button
          type="button"
          onClick={handleStart}
          className={`game-play-footer-btn w-full max-w-sm py-3 sm:py-3.5 text-white rounded-xl font-bold text-sm sm:text-base shadow-lg flex items-center justify-center gap-2 active:scale-95 transition-transform ${theme.btn}`}
        >
          <Icons.Play size={20} className="sm:w-6 sm:h-6" /> BẮT ĐẦU CHƠI
        </button>
      </div>
    </div>
  );
};

// ============================================================================
// 2. MÀN HÌNH KẾT QUẢ (GAME RESULT — TỐI ƯU ĐA THIẾT BỊ)
// ============================================================================

/**
 * Màn hình tổng kết điểm sau khi hoàn thành ván Trắc Nghiệm.
 * @param {Object} props
 * @param {string} [props.mainColor='blue']
 * @param {(() => void) | undefined} [props.onBack=undefined]
 * @param {number} [props.correctCount=0]
 * @param {number} [props.wrongCount=0]
 */
export const GameResult = ({
  mainColor = 'blue',
  onBack = undefined,
  correctCount = 0,
  wrongCount = 0
}) => {
  const theme = getQuizThemeStyle(mainColor);

  useEffect(() => {
    try {
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // Bỏ qua an toàn
    }
  }, []);

  const safeCorrect = Math.max(0, Number(correctCount) || 0);
  const safeWrong = Math.max(0, Number(wrongCount) || 0);
  const totalPlayed = safeCorrect + safeWrong;
  const accuracy = totalPlayed > 0 ? Math.round((safeCorrect / totalPlayed) * 100) : 0;

  return (
    <div className="relative z-10 flex flex-col items-center justify-center w-full max-w-sm max-h-full overflow-y-auto custom-scrollbar py-2 text-center animate-in zoom-in">
      <div className="text-5xl sm:text-6xl mb-2.5 sm:mb-4">🎯</div>
      <h2 className="text-xl sm:text-2xl font-black text-gray-800 mb-4 sm:mb-6">Kết quả</h2>
      <div className="w-full p-3.5 sm:p-4 bg-gray-50 rounded-xl border border-gray-200 flex justify-around mb-5 sm:mb-8 shadow-sm">
        <div className="text-center">
          <div className="text-xs text-green-500 uppercase font-bold tracking-wider mb-1">
            Đúng
          </div>
          <div className="text-2xl sm:text-3xl font-black text-green-600 tabular-nums">
            {safeCorrect}
          </div>
        </div>
        <div className="text-center border-l border-gray-300 pl-4">
          <div className="text-xs text-red-500 uppercase font-bold tracking-wider mb-1">
            Sai
          </div>
          <div className="text-2xl sm:text-3xl font-black text-red-500 tabular-nums">
            {safeWrong}
          </div>
        </div>
        <div className="text-center border-l border-gray-300 pl-4">
          <div className="text-xs text-blue-500 uppercase font-bold tracking-wider mb-1">
            Tỷ lệ
          </div>
          <div className="text-2xl sm:text-3xl font-black text-blue-600 tabular-nums">
            {accuracy}%
          </div>
        </div>
      </div>
      <button
        type="button"
        onClick={onBack}
        className={`game-play-footer-btn w-full py-3.5 sm:py-4 rounded-xl font-bold text-white shadow-lg active:scale-95 transition-all ${theme.btn}`}
      >
        Hoàn tất
      </button>
    </div>
  );
};