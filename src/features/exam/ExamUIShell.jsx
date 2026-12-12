// ============================================================================
// FILE 73/120: src/features/exam/ExamUIShell.jsx
// NGUỒN GỐC: Tầng 5 - Sóng 4B-2 (Vỏ Facade Mỏng từ ExamUIShell.jsx Ver 1.2)
// PHIÊN BẢN: Ver 2.0
// NGÀY GIỜ NÂNG CẤP: 12/12/2026 - 22:41 (GMT+7)
// NHIỆM VỤ: Vỏ Facade mỏng điều phối Khung Phòng thi Khảo thí tổng hợp
//           (Mock Test):
//           - Điều phối 5 trạng thái phòng thi (`loading`, `error`, `completed`,
//             `intermission 20s`, `playing`).
//           - Hiển thị Thanh HUD đỉnh phòng thi (đồng hồ MM:SS, điểm số, đạn
//             dự trữ, tiến độ Mobile) và 2 Modal xác nhận Nộp bài / Thoát phòng.
//           - Lắp ráp cụm `src/features/exam/renderers/`:
//             `examShellUtils.jsx`, `PhaseIntermissionScreen`,
//             `AtomicQuestionRenderer` (và giữ nguyên `ExamReportUI.jsx`).
//           Nâng cấp Ver 2.0 (từ Ver 1.2 — 2.374 dòng -> ~370 dòng):
//           1. Tách trọn 9 Atomic Renderers và helpers JSX vào `renderers/`.
//           2. Bổ sung khiên IME `!e.isComposing` cho phím `Escape` đóng Modal.
//           3. Bảo toàn 100% 19 Dual-Props, `onComplete={undefined}` cho
//              `<GlobalLoadingScreen/>`, `8/8` Props cho `<ExamReportUI/>` và
//              exports `ExamUIShell` + `default` + cầu nối `window.*`.
// ============================================================================

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Icons } from '@/components/common/Icons';
import { GlobalLoadingScreen } from '@/components/common/GlobalLoadingScreen';
import { ExamReportUI } from './ExamReportUI';
import {
  EXAM_COLOR_THEMES,
  formatExamClock
} from './renderers/examShellUtils';
import { PhaseIntermissionScreen } from './renderers/MediaAndReadingRenderers';
import { AtomicQuestionRenderer } from './renderers/AtomicQuestionRenderer';

// ============================================================================
// COMPONENT CHÍNH: KHUNG GIAO DIỆN PHÒNG THI TỔNG HỢP (ExamUIShell)
// ============================================================================
/**
 * @param {{
 *   examLogic?: Record<string, any> | undefined,
 *   question?: any,
 *   currentIndex?: number | undefined,
 *   totalQuestions?: number | undefined,
 *   timeLeft?: number | undefined,
 *   onAnswerSubmit?: ((answerPayload: any, isCorrect: boolean) => void) | undefined,
 *   onSpeak?: ((text: string, rate?: any, forceVoiceName?: any, onEndCallback?: any) => void) | undefined,
 *   onPlay?: ((text: string, rate?: any, forceVoiceName?: any, onEndCallback?: any) => void) | undefined,
 *   speak?: ((text: string, rate?: any, forceVoiceName?: any, onEndCallback?: any) => void) | undefined,
 *   stopSpeaking?: (() => void) | undefined,
 *   onPause?: (() => void) | undefined,
 *   showToast?: ((msg: string, type?: string) => void) | undefined,
 *   onBookmark?: ((card: Record<string, any>) => void) | undefined,
 *   notebook?: any[] | undefined,
 *   onLogWrong?: ((card: Record<string, any>) => void) | undefined,
 *   onOpenIncorrect?: (() => void) | undefined,
 *   onExit?: (() => void) | undefined,
 *   lang?: string,
 *   mainColor?: string
 * }} props
 */
export const ExamUIShell = ({
  examLogic = undefined,
  question: directQuestion = undefined,
  currentIndex: directIndex = undefined,
  totalQuestions: directTotal = undefined,
  timeLeft: directTimeLeft = undefined,
  onAnswerSubmit: directSubmit = undefined,
  onSpeak = undefined,
  onPlay = undefined,
  speak = undefined,
  stopSpeaking = undefined,
  onPause = undefined,
  showToast = undefined,
  onBookmark = undefined,
  notebook = undefined,
  onLogWrong = undefined,
  onOpenIncorrect = undefined,
  onExit = undefined,
  lang = 'en',
  mainColor = 'indigo'
}) => {
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [showSubmitConfirm, setShowSubmitConfirm] = useState(false);

  const examState = examLogic?.examState || {
    status: 'playing',
    currentIndex: directIndex || 0,
    timeRemaining: directTimeLeft || 0,
    blueprint: new Array(directTotal || 1).fill({}),
    score: 0
  };

  const activeQuestion = examLogic?.currentQuestion ?? directQuestion ?? null;
  const activeIndex = examState.currentIndex ?? directIndex ?? 0;
  const totalQuestions = examState.blueprint?.length || directTotal || 1;
  const timeRemaining = examState.timeRemaining ?? directTimeLeft ?? 0;
  const cachedCount = examLogic?.cachedCount ?? 0;
  const examCooldown = examLogic?.examCooldown ?? 0;
  const isHydrating = Boolean(examLogic?.isHydrating);
  const speakFn = onPlay || speak || onSpeak;
  const theme = EXAM_COLOR_THEMES[mainColor] || EXAM_COLOR_THEMES.indigo;

  // Thông báo Toast tương thích kép (hỗ trợ prop showToast từ GameView & fallback global)
  const notifyToast = useCallback(
    (msg, type = 'info') => {
      const text = String(msg || '').trim();
      if (!text) return;
      if (typeof showToast === 'function') {
        showToast(text, type);
      } else if (
        typeof window !== 'undefined' &&
        typeof window.globalShowToast === 'function'
      ) {
        window.globalShowToast(text, type);
      }
    },
    [showToast]
  );

  // Ngắt hoàn toàn giọng đọc TTS khi chuyển câu / thoát phòng thi / unmount
  const stopAllSpeech = useCallback(() => {
    try {
      if (typeof stopSpeaking === 'function') {
        stopSpeaking();
      } else if (typeof onPause === 'function') {
        onPause();
      }
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    } catch (e) {
      console.warn('[ExamUIShell] Stop speech warning:', e);
    }
  }, [stopSpeaking, onPause]);

  // Khóa ref để cleanup unmount của ExamUIShell chỉ chạy khi thực sự rời phòng thi
  const stopAllSpeechRef = useRef(stopAllSpeech);
  useEffect(() => {
    stopAllSpeechRef.current = stopAllSpeech;
  }, [stopAllSpeech]);

  useEffect(() => {
    return () => {
      if (typeof stopAllSpeechRef.current === 'function') {
        stopAllSpeechRef.current();
      }
    };
  }, []);

  // Thoát phòng thi an toàn (tránh gọi đúp quitExam vì GameView.onExit đã gọi tập trung)
  const handleExitRoom = useCallback(() => {
    stopAllSpeech();
    if (typeof onExit === 'function') {
      onExit();
    } else if (typeof examLogic?.quitExam === 'function') {
      examLogic.quitExam();
    }
  }, [stopAllSpeech, onExit, examLogic]);

  // Nộp bài thi sớm
  const handleForceSubmit = useCallback(() => {
    stopAllSpeech();
    if (typeof examLogic?.setTransitionState === 'function') {
      examLogic.setTransitionState(false);
    }
    if (typeof examLogic?.forceSubmitExam === 'function') {
      examLogic.forceSubmitExam();
    }
  }, [stopAllSpeech, examLogic]);

  // Đóng Modal xác nhận bằng phím Escape (A11y + Khiên bảo vệ bộ gõ IME)
  useEffect(() => {
    if (!showExitConfirm && !showSubmitConfirm) return undefined;
    /** @param {KeyboardEvent} e */
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !e.isComposing) {
        setShowExitConfirm(false);
        setShowSubmitConfirm(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showExitConfirm, showSubmitConfirm]);

  // 1. TRẠNG THÁI ĐANG KHỞI TẠO ĐỀ THI (PRELOADING)
  if (examState.status === 'loading') {
    return (
      <GlobalLoadingScreen
        duration={examState.preloadCountdown || 30}
        queueLength={cachedCount}
        text="Phòng Thi Đang Khởi Tạo..."
        subText="Đang nạp ngân hàng đề và phân bổ tổ kén câu hỏi"
        mainColor={mainColor}
        onComplete={undefined}
        onCancel={handleExitRoom}
      />
    );
  }

  // 2. TRẠNG THÁI LỖI KHỞI TẠO KỲ THI
  if (examState.status === 'error') {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-red-50 rounded-2xl border-2 border-red-200 p-6 text-center animate-in fade-in">
        <div className="w-16 h-16 rounded-full bg-red-100 text-red-600 flex items-center justify-center mb-4">
          <Icons.AlertCircle size={32} />
        </div>
        <h2 className="text-xl font-black text-red-700 mb-2">
          Không thể khởi tạo Phòng thi
        </h2>
        <p className="text-sm text-red-600 mb-6 max-w-md">
          Kết nối mạng bị gián đoạn hoặc chưa cấu hình API Key hợp lệ. Vui lòng
          kiểm tra lại và thử lại.
        </p>
        <button
          type="button"
          onClick={handleExitRoom}
          className="px-6 py-3 bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl shadow-md transition-all"
        >
          Quay lại Menu
        </button>
      </div>
    );
  }

  // 3. TRẠNG THÁI HOÀN THÀNH BÀI THI -> HIỂN THỊ BÁO CÁO GRAND REPORT
  if (examState.status === 'completed') {
    return (
      <ExamReportUI
        examState={examState}
        mainColor={mainColor}
        onExit={handleExitRoom}
        onBackToMenu={handleExitRoom}
        exportExamToExcel={examLogic?.exportExamToExcel}
        onExportExcel={examLogic?.exportExamToExcel}
        onBookmark={onBookmark}
        notebook={notebook}
      />
    );
  }

  // 4. MÀN HÌNH NGHỈ CHUYỂN CHẶNG 20 GIÂY (OPTIMISTIC_* HOẶC LEGACY PHASE INTERMISSION)
  const isOptimisticIntermission = Boolean(
    activeQuestion &&
      (String(activeQuestion.id || '').startsWith('optimistic_') ||
        (activeQuestion.metadata && activeQuestion.content === null))
  );
  const isLegacyIntermission = Boolean(examState.phaseIntermission?.isActive);

  if (isOptimisticIntermission || isLegacyIntermission) {
    const nextPhaseName =
      examState.phaseIntermission?.nextPhaseName ||
      activeQuestion?.metadata?.chapter ||
      activeQuestion?.metadata?.phase ||
      examState.blueprint?.[activeIndex]?.chapter ||
      'Chặng tiếp theo';
    const initialSecs = examState.phaseIntermission?.countdown ?? 20;

    return (
      <PhaseIntermissionScreen
        key={
          'intermission_' +
          (activeQuestion?.id || activeIndex) +
          '_' +
          nextPhaseName
        }
        phaseName={nextPhaseName}
        initialSeconds={initialSecs}
        cachedCount={cachedCount}
        isHydrating={isHydrating}
        setTransitionState={examLogic?.setTransitionState}
        onSkip={
          typeof examLogic?.skipPhaseIntermission === 'function'
            ? examLogic.skipPhaseIntermission
            : undefined
        }
      />
    );
  }

  // 5. GIAO DIỆN PHÒNG THI ĐANG DIỄN RA (PLAYING)
  const progressPercent = Math.min(
    100,
    Math.round(((activeIndex + 1) / Math.max(1, totalQuestions)) * 100)
  );
  const currentPhaseLabel =
    activeQuestion?.metadata?.chapter ||
    activeQuestion?.metadata?.phase ||
    activeQuestion?.phaseName ||
    examState.blueprint?.[activeIndex]?.chapter ||
    examState.blueprint?.[activeIndex]?.phaseName ||
    examState.profile?.name ||
    'Khảo thí Tổng hợp';

  return (
    <div className="w-full h-full flex flex-col bg-white rounded-2xl sm:rounded-3xl shadow-xl border border-gray-200 overflow-hidden relative">
      {/* THANH HUD ĐỈNH PHÒNG THI */}
      <div className="w-full bg-slate-900 text-white px-3 sm:px-5 py-3 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowExitConfirm(true)}
            className="p-2 rounded-xl bg-white/10 hover:bg-red-500/80 text-white transition-colors"
            title="Rời phòng thi"
            aria-label="Rời phòng thi"
          >
            <Icons.X size={18} />
          </button>

          <button
            type="button"
            onClick={() => setShowSubmitConfirm(true)}
            className="px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold text-xs shadow-sm transition-all active:scale-95"
          >
            Nộp bài
          </button>

          <div className="hidden md:flex flex-col text-left ml-2">
            <span className="text-[10px] font-bold text-indigo-300 uppercase tracking-wider">
              {currentPhaseLabel}
            </span>
            <span className="text-xs font-extrabold text-white">
              Câu {activeIndex + 1} / {totalQuestions} • Điểm:{' '}
              {examState.score || 0}
            </span>
          </div>
        </div>

        {/* Đồng hồ đếm ngược trung tâm */}
        <div
          className={`px-3.5 py-1.5 rounded-xl font-mono font-black text-sm sm:text-base flex items-center gap-1.5 border ${
            timeRemaining <= 60
              ? 'bg-red-600 text-white border-red-400 animate-pulse'
              : 'bg-white/10 text-yellow-300 border-white/20'
          }`}
        >
          <Icons.Clock size={16} />
          <span>{formatExamClock(timeRemaining)}</span>
        </div>

        {/* Huy hiệu Đạn dự trữ & Sổ tay lỗi sai */}
        <div className="flex items-center gap-2">
          <div
            className="px-2.5 py-1 rounded-lg bg-indigo-500/20 border border-indigo-400/30 text-indigo-200 text-[11px] font-bold flex items-center gap-1"
            title="Số câu hỏi đã nạp sẵn trong bộ đệm"
          >
            <Icons.Zap size={13} className="text-yellow-400" />
            <span>Đạn: {cachedCount}</span>
          </div>

          {typeof onOpenIncorrect === 'function' && (
            <button
              type="button"
              onClick={onOpenIncorrect}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-orange-300 transition-colors"
              title="Xem Sổ tay Lỗi sai"
              aria-label="Xem Sổ tay Lỗi sai"
            >
              <Icons.AlertCircle size={18} />
            </button>
          )}
        </div>
      </div>

      {/* THANH SUB-BAR TIẾN ĐỘ & ĐIỂM CHUYÊN BIỆT CHO MOBILE (< 768px) */}
      <div className="flex md:hidden items-center justify-between gap-2 px-3 py-1.5 bg-slate-800 text-slate-100 text-[11px] font-bold border-t border-slate-700/70 shrink-0">
        <span className="truncate text-indigo-200 uppercase tracking-wide">
          {currentPhaseLabel}
        </span>
        <span className="shrink-0 text-white">
          Câu {activeIndex + 1}/{totalQuestions} • {examState.score || 0}đ
        </span>
      </div>

      {/* THANH TIẾN ĐỘ BÀI THI */}
      <div className="w-full h-1.5 bg-gray-100 shrink-0">
        <div
          className={`h-full bg-gradient-to-r ${theme.progress} transition-all duration-300`}
          style={{ width: progressPercent + '%' }}
        />
      </div>

      {/* KHU VỰC HIỂN THỊ CÂU HỎI NGUYÊN TỬ */}
      <div className="flex-1 overflow-y-auto custom-scrollbar p-4 sm:p-6 flex flex-col">
        {!activeQuestion ? (
          <div className="m-auto flex flex-col items-center justify-center text-center p-6">
            <div className="w-10 h-10 border-4 border-indigo-200 border-t-indigo-600 rounded-full animate-spin mb-3" />
            <p className="text-sm font-bold text-indigo-700 animate-pulse">
              {examCooldown > 0
                ? 'Đang chuẩn bị câu ' +
                  (activeIndex + 1) +
                  ' (' +
                  examCooldown +
                  's)...'
                : 'Đang nạp câu hỏi số ' + (activeIndex + 1) + '...'}
            </p>
          </div>
        ) : (
          <AtomicQuestionRenderer
            key={'exam_q_' + activeIndex + '_' + (activeQuestion.id || '')}
            question={activeQuestion}
            currentIndex={activeIndex}
            lang={lang}
            mainColor={mainColor}
            onPlay={speakFn}
            stopAllSpeech={stopAllSpeech}
            notifyToast={notifyToast}
            onBookmark={onBookmark}
            notebook={notebook}
            onLogWrong={onLogWrong}
            onSubmitAnswer={examLogic?.submitAnswer || directSubmit}
            setTransitionState={examLogic?.setTransitionState}
            examCooldown={examCooldown}
            isHydrating={isHydrating}
          />
        )}
      </div>

      {/* MODAL XÁC NHẬN NỘP BÀI SỚM */}
      {showSubmitConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="exam-submit-modal-title"
          className="fixed inset-0 z-[250] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in"
          onClick={() => setShowSubmitConfirm(false)}
        >
          <div
            className="bg-white p-6 rounded-2xl shadow-2xl max-w-sm w-full text-center border border-gray-100 flex flex-col items-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-14 h-14 bg-indigo-100 text-indigo-600 rounded-full flex items-center justify-center mb-4">
              <Icons.Award size={28} />
            </div>
            <h3
              id="exam-submit-modal-title"
              className="text-lg font-black text-gray-800 mb-2"
            >
              Nộp bài thi ngay?
            </h3>
            <p className="text-xs sm:text-sm text-gray-600 mb-6 leading-relaxed">
              Bạn đang ở câu <b>{activeIndex + 1}/{totalQuestions}</b>. Các câu
              chưa làm sẽ được tính là 0 điểm để tổng kết báo cáo năng lực.
            </p>
            <div className="flex gap-3 w-full">
              <button
                type="button"
                onClick={() => setShowSubmitConfirm(false)}
                className="flex-1 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-xl text-sm"
              >
                Làm tiếp
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowSubmitConfirm(false);
                  handleForceSubmit();
                }}
                className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-sm shadow-md"
              >
                Chốt nộp bài
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL XÁC NHẬN THOÁT PHÒNG THI */}
      {showExitConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="exam-exit-modal-title"
          className="fixed inset-0 z-[250] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in"
          onClick={() => setShowExitConfirm(false)}
        >
          <div
            className="bg-white p-6 rounded-2xl shadow-2xl max-w-sm w-full text-center border border-gray-100 flex flex-col items-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-14 h-14 bg-red-100 text-red-600 rounded-full flex items-center justify-center mb-4">
              <Icons.AlertCircle size={28} />
            </div>
            <h3
              id="exam-exit-modal-title"
              className="text-lg font-black text-gray-800 mb-2"
            >
              Rời khỏi phòng thi?
            </h3>
            <p className="text-xs sm:text-sm text-gray-600 mb-6 leading-relaxed">
              Nếu thoát lúc này, bài thi hiện tại sẽ bị hủy. Bạn có muốn nộp bài
              để xem báo cáo trước khi thoát không?
            </p>
            <div className="flex flex-col gap-2 w-full">
              <button
                type="button"
                onClick={() => {
                  setShowExitConfirm(false);
                  handleForceSubmit();
                }}
                className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-sm shadow-md"
              >
                Nộp bài & Xem kết quả
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowExitConfirm(false);
                  handleExitRoom();
                }}
                className="w-full py-2.5 bg-red-50 hover:bg-red-100 text-red-600 font-bold rounded-xl text-sm"
              >
                Hủy bài thi & Thoát
              </button>
              <button
                type="button"
                onClick={() => setShowExitConfirm(false)}
                className="w-full py-2 text-gray-400 hover:text-gray-600 font-bold text-xs mt-1"
              >
                Quay lại làm tiếp
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// Gắn vào window để tương thích ngược trong quá trình chuyển đổi
if (typeof window !== 'undefined') {
  const win = /** @type {any} */ (window);
  win.Block5_14_ExamUIShell = ExamUIShell;
  win.ExamUIShell = ExamUIShell;
}

export default ExamUIShell;