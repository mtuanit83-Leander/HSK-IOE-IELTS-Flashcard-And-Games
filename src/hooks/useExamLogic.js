// ============================================================================
// FILE 81/120: src/hooks/useExamLogic.js
// NGUỒN GỐC: Tầng 4 - Sóng 4B-3 (Vỏ Facade Mỏng tách từ useExamLogic.js Ver 1.1)
// PHIÊN BẢN: Ver 2.0
// NGÀY GIỜ NÂNG CẤP: 12/12/2026 - 22:54 (GMT+7)
// NHIỆM VỤ: Bộ Tổng Tham Mưu Bài Thi Khảo Thí (Mock Test Controller).
//           Điều phối vòng đời phiên thi (`startExam`, `resumeExam`,
//           `submitAnswer`, `forceSubmitExam`, `quitExam`), đồng hồ Zero Drift,
//           hàng rào ngữ cảnh mềm (Soft Phase Barrier), quét đạn trung thực
//           `500ms` và ủy thác toàn bộ tiện ích thuần/bất đồng bộ sang mô-đun
//           `./exam/examSessionHelpers.js`:
//           1. Quét API Key đủ 4 tầng (`fc_gemini_api_key` -> `fc_apikey` ->
//              `fc_paid_apikey` -> `fc_apikey_pool`).
//           2. Thuật toán Trộn Anti-Streak Phương án A (W=8, α=0.28, cấm X-X-X,
//              miễn TFNG & đáp án khóa cuối qua `hasPositionLockedOption` Tầng 2).
//           3. Hợp nhất vòng đua nạp khởi động `runPreloadRaceWithCountdown`
//              cho cả `startExam` & `resumeExam` (0 rò rỉ interval, bọc try/catch
//              riêng cho nhịp resume để rơi êm xuống JIT Fallback 0ms).
//           4. "Hút mỡ State" (`trimQuestionContentForHistory`) & xuất Excel
//              7 cột chuẩn (`exportExamAnswersToExcel`).
//           5. Bảo toàn 100% `12` trường trả về + `Block6_7_useExamLogic` +
//              `default` + `window.*` (Zero Breaking Changes).
// ============================================================================

import { useState, useEffect, useRef, useCallback } from 'react';
import { Utils } from '@/utils/helpers';
import { FcDB } from '@/services/db';
import { QueueEngine } from '@/engines/queueEngine';
import { ExamProfiles } from '@/engines/examProfiles';
import { ExamEngine } from '@/engines/exam';
import {
  ACTIVE_EXAM_KEY,
  notifyExamToast,
  readSafeStringStorage,
  normalizeSessionId,
  resolveExamApiKey,
  clearActiveExamSessionKey,
  clearExamAiMemory,
  getConfiguredLoadingSeconds,
  getConfiguredMockDelaySeconds,
  resumeHardwareAudioContext,
  createInitialExamState,
  applyExamOptionAntiStreak,
  trimQuestionContentForHistory,
  runPreloadRaceWithCountdown,
  exportExamAnswersToExcel
} from './exam/examSessionHelpers';

/**
 * Bộ Tổng Tham Mưu Điều Phối Phòng Thi Khảo Thí (Mock Test)
 * @param {string} [apiKey]
 * @param {((payload: any, targetLang: string, level: any, topic: string, type: string) => void) | undefined} [handleAutoHarvestToPool]
 */
export const useExamLogic = function (apiKey, handleAutoHarvestToPool) {
  const [examState, setExamState] = useState(createInitialExamState);
  const [currentQuestion, setCurrentQuestion] = useState(/** @type {any} */ (null));
  const [isHydrating, setIsHydrating] = useState(false);
  const [cachedCount, setCachedCount] = useState(0); // Biến đếm đạn AI trung thực
  const [examCooldown, setExamCooldown] = useState(0);

  // ==========================================================================
  // KIẾN TRÚC QUEUE ENGINE, BLUEPRINT POINTER & KHÓA PHIÊN ĐƠN ĐIỆU
  // ==========================================================================
  /** @type {import('react').MutableRefObject<any>} */
  const coordinatorRef = useRef(null);
  /** @type {import('react').MutableRefObject<any[]>} */
  const currentBlueprintRef = useRef([]);
  const blueprintIndexRef = useRef(0);
  const uiIndexRef = useRef(0); // [PHASE-GATED] Đồng bộ tức thời Index của UI để FetchTask dò đường
  /** @type {import('react').MutableRefObject<number[]>} */
  const streakTrackerRef = useRef([]); // [ANTI-STREAK PHƯƠNG ÁN A] Cửa sổ trượt 8 câu gần nhất
  /** @type {import('react').MutableRefObject<ReturnType<typeof setInterval> | null>} */
  const timerRef = useRef(null);
  const isExamActiveRef = useRef(false); // Cờ trạng thái sinh tồn của bài thi
  const isTransitioningRef = useRef(false); // Khóa luồng submit chống Rage-click
  const examRunSeqRef = useRef(0); // Khóa phiên đơn điệu chống Ghost Session Hijack
  const examStateRef = useRef(examState);

  useEffect(() => {
    examStateRef.current = examState;
  }, [examState]);

  // Hủy Worker AI an toàn và giải phóng tham chiếu
  const destroyCoordinatorSafely = useCallback(() => {
    if (coordinatorRef.current) {
      try {
        if (typeof coordinatorRef.current.destroy === 'function') {
          coordinatorRef.current.destroy();
        }
      } catch (e) {
        console.warn('[useExamLogic] Coordinator destroy error:', e);
      }
      coordinatorRef.current = null;
    }
  }, []);

  // Trung tâm chốt phiên thi (đặt 100% side-effect NGOÀI mọi React state updater)
  const finalizeExamSession = useCallback(
    (
      finalState,
      options = /** @type {{ persist?: boolean, clearActiveKey?: boolean }} */ ({})
    ) => {
      const { persist = true, clearActiveKey = true } = options;

      examRunSeqRef.current += 1;
      isExamActiveRef.current = false;
      isTransitioningRef.current = false;

      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }

      destroyCoordinatorSafely();
      setCachedCount(0);
      setExamCooldown(0);
      setIsHydrating(false);

      if (clearActiveKey) {
        clearActiveExamSessionKey();
      }

      clearExamAiMemory();

      if (persist && FcDB && finalState && finalState.sessionId) {
        FcDB.set(finalState.sessionId, finalState, 'exam_sessions').catch((e) =>
          console.warn('[useExamLogic] Finalize session autosave failed:', e)
        );
      }
    },
    [destroyCoordinatorSafely]
  );

  // Dọn dẹp triệt để khi unmount
  useEffect(() => {
    return () => {
      examRunSeqRef.current += 1;
      isExamActiveRef.current = false;
      isTransitioningRef.current = false;
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      destroyCoordinatorSafely();
    };
  }, [destroyCoordinatorSafely]);

  // --------------------------------------------------------------------------
  // 1. HỆ THỐNG ĐẾM NGƯỢC BÀI THI (COUNTDOWN TIMER — ZERO TIMER DRIFT)
  // --------------------------------------------------------------------------
  const hasTimeRemaining = examState.timeRemaining > 0;

  useEffect(() => {
    const isTimerAllowedToRun =
      examState.status === 'playing' &&
      !isHydrating &&
      currentQuestion !== null &&
      !examState.isTransitioning &&
      examCooldown === 0 &&
      hasTimeRemaining;

    if (isTimerAllowedToRun) {
      timerRef.current = setInterval(() => {
        setExamState((prev) => {
          if (prev.status !== 'playing' || prev.timeRemaining <= 0) {
            return prev;
          }
          return { ...prev, timeRemaining: Math.max(0, prev.timeRemaining - 1) };
        });
      }, 1000);
    } else if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [
    examState.status,
    examState.isTransitioning,
    hasTimeRemaining,
    isHydrating,
    currentQuestion,
    examCooldown
  ]);

  // Hiệu ứng chốt bài khi đồng hồ chạm 0 (tách riêng 100% khỏi state updater)
  useEffect(() => {
    if (
      examState.status === 'playing' &&
      examState.timeRemaining <= 0 &&
      isExamActiveRef.current
    ) {
      const completedState = {
        ...examStateRef.current,
        timeRemaining: 0,
        status: 'completed',
        isTransitioning: false
      };
      finalizeExamSession(completedState, {
        persist: true,
        clearActiveKey: true
      });
      setExamState(completedState);
    }
  }, [examState.status, examState.timeRemaining, finalizeExamSession]);

  // --------------------------------------------------------------------------
  // 1.5. ĐỒNG HỒ QUÉT ĐẠN NGẦM (HONEST AMMO SCANNER 500ms)
  // --------------------------------------------------------------------------
  useEffect(() => {
    const queueScanner = setInterval(() => {
      if (coordinatorRef.current && Array.isArray(coordinatorRef.current.queue)) {
        let aiCount = 0;
        // Lọc đạn trung thực: CHỈ đếm nếu viên đạn thực sự do AI đúc ra (không phải đồ cứu hộ)
        coordinatorRef.current.queue.forEach((item) => {
          if (item && item.content && item.content.isAiGenerated) {
            aiCount += 1;
          }
        });
        setCachedCount(aiCount);
      } else {
        setCachedCount(0);
      }
    }, 500);
    return () => clearInterval(queueScanner);
  }, []);

  // --------------------------------------------------------------------------
  // 2. HÀM TÌM NẠP CẤP TẤP (FETCH TASK FOR QUEUE ENGINE)
  // --------------------------------------------------------------------------
  const fetchTask = useCallback(async () => {
    const taskRunSeq = examRunSeqRef.current;
    if (!isExamActiveRef.current) return null;
    if (blueprintIndexRef.current >= currentBlueprintRef.current.length) {
      return null;
    }

    // HÀNG RÀO NGỮ CẢNH MỀM (Soft Phase Barrier)
    const currentUiIndex = uiIndexRef.current;
    const currentUiPhase = currentBlueprintRef.current[currentUiIndex]?.phase;
    const targetFetchPhase =
      currentBlueprintRef.current[blueprintIndexRef.current]?.phase;

    if (currentUiPhase && targetFetchPhase && currentUiPhase !== targetFetchPhase) {
      // Chỉ cho phép nạp đạn của Phase tiếp theo nếu UI đang ở câu cuối của Phase hiện tại
      const nextUiPhase = currentBlueprintRef.current[currentUiIndex + 1]?.phase;
      if (nextUiPhase !== targetFetchPhase) {
        return null; // Tạm ngủ để tránh ô nhiễm băng đạn
      }
    }

    // Tịnh tiến Pointer ĐỒNG BỘ để chống Race Condition khi Worker đa luồng gọi hàm
    const targetIndex = blueprintIndexRef.current;
    blueprintIndexRef.current += 1;
    const meta = currentBlueprintRef.current[targetIndex];
    if (!meta) return null;

    try {
      // Khử Thundering Herd bằng Staggered Delay ngẫu nhiên (200ms - 800ms)
      const staggerDelay = Math.floor(Math.random() * 600) + 200;
      await new Promise((r) => setTimeout(() => r(undefined), staggerDelay));

      if (!isExamActiveRef.current || taskRunSeq !== examRunSeqRef.current) {
        return null;
      }

      // Trích xuất RAM mới nhất trước MỖI VIÊN ĐẠN để cập nhật trí nhớ AI (Định tuyến ngôn ngữ)
      const trackLang = meta.track === 'hsk' ? 'zh' : 'en';
      const freshHistory = Utils
        ? Utils.safeJsonParse(`fc_ai_memory_${trackLang}`, [])
        : [];
      const effectiveApiKey = resolveExamApiKey(apiKey);
      const qData = await ExamEngine.hydrateQuestion(
        meta,
        effectiveApiKey,
        freshHistory
      );

      if (isExamActiveRef.current && taskRunSeq === examRunSeqRef.current && qData) {
        // Gửi hàng vào Kho thu hoạch AI (giữ nguyên chữ ký 5 tham số)
        if (qData.isNewHarvest && typeof handleAutoHarvestToPool === 'function') {
          try {
            const targetLang = meta.track === 'hsk' ? 'zh' : 'en';
            const contentToHarvest =
              qData.content?._fullPassageData || qData.content;
            const typeToHarvest = qData.content?._fullPassageData
              ? String(meta.type || '').includes('reading')
                ? 'ielts_reading_passage'
                : meta.type
              : meta.type;
            const safeTopic = meta.topic || 'General';
            const payloadToHarvest = {
              id: qData.harvestId || qData.id,
              content: contentToHarvest
            };
            handleAutoHarvestToPool(
              payloadToHarvest,
              targetLang,
              meta.level,
              safeTopic,
              typeToHarvest
            );
          } catch (harvestErr) {
            console.error('[useExamLogic] Harvest delegation failed:', harvestErr);
          }
        }
        return qData;
      }
    } catch (e) {
      const errMsg =
        e && typeof e === 'object' && 'message' in e
          ? /** @type {any} */ (e).message
          : String(e);
      console.warn(
        `[useExamLogic] Fetch task failed for index ${targetIndex}. Bỏ qua câu này để nạp câu tiếp theo. Lỗi:`,
        errMsg
      );
      // Ném thẳng lỗi ra ngoài để QueueEngine đếm Bankrupt. Cấm tạo phao cứu sinh tại đây.
      throw e;
    }
    return null;
  }, [apiKey, handleAutoHarvestToPool]);

  // --------------------------------------------------------------------------
  // 3. LOGIC NẠP CÂU HỎI HIỆN TẠI VÀO UI (EXTRACT BEST BULLET + PHƯƠNG ÁN A)
  // --------------------------------------------------------------------------
  const loadQuestion = useCallback(
    async (index, currentState) => {
      const targetState = currentState || examStateRef.current;
      const blueprint = Array.isArray(targetState?.blueprint)
        ? targetState.blueprint
        : [];

      if (blueprint.length === 0 || index >= blueprint.length) {
        const completedState = {
          ...targetState,
          status: 'completed',
          isTransitioning: false
        };
        finalizeExamSession(completedState, {
          persist: Boolean(completedState.sessionId),
          clearActiveKey: true
        });
        setExamState(completedState);
        return false;
      }

      setIsHydrating(true);
      const meta = blueprint[index];

      // --- THUẬT TOÁN MÀNG LỌC ĐẠN (EXTRACT BEST BULLET) ---
      const extractBestBullet = () => {
        if (!coordinatorRef.current || !Array.isArray(coordinatorRef.current.queue)) {
          return null;
        }
        const queue = coordinatorRef.current.queue;

        // Kẻ dọn xác: Tiêu diệt đạn AI đến muộn (index cũ) để giải phóng Băng đạn
        for (let i = queue.length - 1; i >= 0; i--) {
          const itemMeta = queue[i]?.metadata;
          if (itemMeta && itemMeta.index < meta.index) {
            queue.splice(i, 1);
          }
        }

        // 1. TÌM KIẾM CHÍNH XÁC (STRICT EXTRACTION) - LUẬT CẤM CƯỚP ĐẠN
        const validBullets = queue.filter(
          (item) => item && item.metadata && item.metadata.index === meta.index
        );
        if (validBullets.length === 0) return null;

        // 2. Băng đạn chỉ chứa đạn AI -> bốc thẳng viên đầu tiên
        const selectedBullet = validBullets[0];
        const actualIdx = queue.indexOf(selectedBullet);
        if (actualIdx !== -1) {
          queue.splice(actualIdx, 1);
          return selectedBullet;
        }
        return null;
      };

      let qData = extractBestBullet();

      // JIT FALLBACK TỨC THỜI (ZERO-LATENCY 0ms)
      if (!qData) {
        if (index > 0) {
          notifyExamToast(
            'Máy chủ bận, đã kích hoạt dữ liệu dự phòng!',
            'warning'
          );
        }
        if (
          coordinatorRef.current &&
          typeof coordinatorRef.current.maintain === 'function'
        ) {
          coordinatorRef.current.maintain(false, 30000);
        }

        const localLang = readSafeStringStorage('fc_lang') || 'en';
        const targetLang =
          meta.lang ||
          meta.language ||
          (meta.track === 'hsk' || String(meta.level || '').startsWith('zh')
            ? 'zh'
            : localLang === 'zh'
            ? 'zh'
            : 'en');
        const localDeck = Utils
          ? Utils.safeJsonParse('fc_data_' + targetLang, [])
          : [];

        if (ExamEngine && typeof ExamEngine.getEmergencyFallback === 'function') {
          qData = ExamEngine.getEmergencyFallback(meta, localDeck, index);
        }

        // Cứu cánh cuối cùng nếu getEmergencyFallback không trả về dữ liệu
        if (!qData) {
          const fbData =
            ExamEngine && typeof ExamEngine._generateFallbackData === 'function'
              ? ExamEngine._generateFallbackData(
                  meta.type,
                  meta.level,
                  meta.track,
                  index
                )
              : { term: 'Lỗi mạng', definition: 'Vui lòng kiểm tra kết nối' };
          qData = {
            id: meta.id,
            metadata: meta,
            content: { ...fbData, isAiGenerated: false, _isRescued: true },
            timestamp: Date.now()
          };
        }
      } else {
        // Ghi đè bất biến id và metadata để đồng bộ hoàn hảo với index hiện tại
        qData = {
          ...qData,
          id: meta.id,
          metadata: meta
        };
      }

      // Áp dụng thuật toán Trộn Cân Bằng Anti-Streak chuẩn Phương án A (Bất biến)
      qData = applyExamOptionAntiStreak(qData, streakTrackerRef);

      setCurrentQuestion(qData);
      setIsHydrating(false);
      return true;
    },
    [finalizeExamSession]
  );

  // --------------------------------------------------------------------------
  // 4. ĐIỀU KHIỂN VÒNG ĐỜI BÀI THI (START, RESUME, SUBMIT, FORCE SUBMIT, QUIT)
  // --------------------------------------------------------------------------
  const setTransitionState = useCallback((isTrans) => {
    setExamState((prev) => ({ ...prev, isTransitioning: Boolean(isTrans) }));
  }, []);

  // BẮT ĐẦU BÀI THI MỚI
  const startExam = useCallback(
    async (profileId, level, topic) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        notifyExamToast(
          'Không có kết nối mạng. Vui lòng kiểm tra Internet.',
          'error'
        );
        setExamState((prev) => ({ ...prev, status: 'error' }));
        return;
      }

      const effectiveApiKey = resolveExamApiKey(apiKey);
      if (!effectiveApiKey) {
        notifyExamToast(
          'Thiếu API Key. Vui lòng cấu hình trong Cài đặt.',
          'error'
        );
        setExamState((prev) => ({ ...prev, status: 'error' }));
        return;
      }

      const profile = ExamProfiles?.PROFILES?.[profileId];
      if (!profile) {
        notifyExamToast(
          'Lỗi dữ liệu: Cấu hình bài thi không tồn tại.',
          'error'
        );
        setExamState((prev) => ({ ...prev, status: 'error' }));
        return;
      }

      const rawBlueprint = ExamProfiles.generateBlueprint(
        profileId,
        level,
        topic
      );
      const blueprint = Array.isArray(rawBlueprint) ? rawBlueprint : [];
      if (blueprint.length === 0) {
        notifyExamToast(
          'Lỗi dữ liệu: Không thể tạo danh sách câu hỏi cho bài thi.',
          'error'
        );
        setExamState((prev) => ({ ...prev, status: 'error' }));
        return;
      }

      // Ép thuộc tính 'phase' = 'chapter' để kích hoạt trạm gác & màn hình nghỉ 20s
      blueprint.forEach((item) => {
        if (item && item.chapter) item.phase = item.chapter;
      });

      const runSeq = ++examRunSeqRef.current;
      isExamActiveRef.current = true;
      isTransitioningRef.current = false;

      // Mở khóa loa cho iOS/Safari/Edge ngay khi bắt đầu bài thi
      resumeHardwareAudioContext();

      setCurrentQuestion(null);
      setCachedCount(0);
      setExamCooldown(0);
      streakTrackerRef.current = []; // Reset trí nhớ Anti-Streak

      // Tẩy não AI triệt để ngay khi bắt đầu bài thi mới
      clearExamAiMemory();

      const sessionId = `exam_${profileId}_${Date.now()}`;
      const loadingSeconds = getConfiguredLoadingSeconds();
      const loadingState = {
        status: 'loading',
        sessionId,
        profile,
        blueprint,
        currentIndex: 0,
        answers: [],
        timeRemaining: profile.timeLimit,
        score: 0,
        isTransitioning: false,
        preloadCountdown: loadingSeconds
      };
      setExamState(loadingState);

      // Khởi tạo Blueprint Pointer & QueueEngine
      currentBlueprintRef.current = blueprint;
      blueprintIndexRef.current = 0;
      uiIndexRef.current = 0;

      destroyCoordinatorSafely();
      if (QueueEngine && typeof QueueEngine.createQueueCoordinator === 'function') {
        coordinatorRef.current = QueueEngine.createQueueCoordinator(fetchTask, 4);
      } else {
        notifyExamToast('Lỗi hệ thống: Không tìm thấy QueueEngine', 'error');
        setExamState((prev) => ({ ...prev, status: 'error' }));
        isExamActiveRef.current = false;
        return;
      }

      try {
        await runPreloadRaceWithCountdown({
          coordinator: coordinatorRef.current,
          loadingSeconds,
          isActiveFn: () =>
            isExamActiveRef.current && runSeq === examRunSeqRef.current,
          onCountdownTick: (secondsLeft) => {
            setExamState((prev) => ({ ...prev, preloadCountdown: secondsLeft }));
          }
        });
      } catch (e) {
        console.error('[useExamLogic] Initial preload failed:', e);
      }

      if (!isExamActiveRef.current || runSeq !== examRunSeqRef.current) return;

      // Rút phát đạn đầu tiên
      const isLoaded = await loadQuestion(0, loadingState);
      if (!isExamActiveRef.current || runSeq !== examRunSeqRef.current) return;

      if (isLoaded) {
        const playingState = { ...loadingState, status: 'playing' };
        setExamState(playingState);
        if (Utils && typeof Utils.safeLocalStorageSet === 'function') {
          Utils.safeLocalStorageSet(ACTIVE_EXAM_KEY, sessionId);
        }
        if (FcDB) {
          await FcDB.set(sessionId, playingState, 'exam_sessions').catch((e) =>
            console.warn('[useExamLogic] Initial session save failed:', e)
          );
        }
      }
    },
    [apiKey, destroyCoordinatorSafely, fetchTask, loadQuestion]
  );

  // NỘP ĐÁP ÁN TỪNG CÂU (CHỐNG NỘP NHẦM TRÊN MÀN HÌNH CHUYỂN CHẶNG ẢO OPTIMISTIC_*)
  const submitAnswer = useCallback(
    async (answerObj, isCorrect) => {
      if (
        isTransitioningRef.current ||
        !isExamActiveRef.current ||
        !currentQuestion ||
        !currentQuestion.content ||
        String(currentQuestion.id || '').startsWith('optimistic_')
      ) {
        return;
      }

      isTransitioningRef.current = true;
      const submitRunSeq = examRunSeqRef.current;

      try {
        const activeMeta = currentQuestion.metadata;
        const activeContent = currentQuestion.content;
        const prev = examStateRef.current;

        // Ghi nhận Sổ luân hồi (User Exam History)
        if (currentQuestion.harvestId && FcDB) {
          FcDB.get('fc_user_exam_history')
            .then((hist) => {
              const currentHist = Array.isArray(hist) ? hist : [];
              if (!currentHist.includes(currentQuestion.harvestId)) {
                currentHist.push(currentQuestion.harvestId);
                if (currentHist.length > 5000) currentHist.shift();
                FcDB.set('fc_user_exam_history', currentHist).catch(() => {});
              }
            })
            .catch((e) =>
              console.warn('[useExamLogic] Sổ luân hồi lưu thất bại', e)
            );
        }

        // Cắt tỉa Payload ("Hút mỡ State") giảm dung lượng lưu trữ
        const contentToSave = trimQuestionContentForHistory(
          activeContent,
          Boolean(isCorrect)
        );

        const prevAnswers = Array.isArray(prev.answers) ? prev.answers : [];
        const prevBlueprint = Array.isArray(prev.blueprint) ? prev.blueprint : [];

        const newAnswers = [
          ...prevAnswers,
          {
            index: prev.currentIndex,
            answer: answerObj,
            isCorrect: Boolean(isCorrect),
            questionMetadata: activeMeta,
            questionContent: contentToSave
          }
        ];
        const newScore = isCorrect ? prev.score + 1 : prev.score;
        const nextIndex = prev.currentIndex + 1;
        const isFinished = nextIndex >= prevBlueprint.length;
        const updatedState = {
          ...prev,
          answers: newAnswers,
          score: newScore,
          currentIndex: nextIndex
        };

        uiIndexRef.current = nextIndex; // Đồng bộ tức thời Pointer UI cho FetchTask

        if (isFinished) {
          const completedState = {
            ...updatedState,
            status: 'completed',
            isTransitioning: false
          };
          finalizeExamSession(completedState, {
            persist: Boolean(completedState.sessionId),
            clearActiveKey: true
          });
          setExamState(completedState);
          return;
        }

        // KIỂM TRA RANH GIỚI CHUYỂN CHẶNG (PHASE TRANSITION)
        const currentPhase = prevBlueprint[prev.currentIndex]?.phase;
        const nextPhase = prevBlueprint[nextIndex]?.phase;
        const isPhaseTransition = Boolean(
          currentPhase && nextPhase && currentPhase !== nextPhase
        );

        if (isPhaseTransition) {
          console.log(
            `[Phase Transition] Chuyển từ Phase ${currentPhase} sang Phase ${nextPhase}. Đang tiến hành tẩy não AI...`
          );

          // 1. Tẩy não AI trên Ổ cứng và RAM
          clearExamAiMemory();

          // 2. Bảo tồn Pre-fetch: Xóa rác của Phase cũ, giữ lại đạn của Phase mới
          if (coordinatorRef.current && Array.isArray(coordinatorRef.current.queue)) {
            coordinatorRef.current.queue = coordinatorRef.current.queue.filter(
              (item) => item && item.metadata && item.metadata.phase === nextPhase
            );
          }

          // 3. Ép Pointer FetchTask chỉ định vào câu đầu tiên của Chặng mới
          blueprintIndexRef.current = Math.max(
            blueprintIndexRef.current,
            nextIndex
          );

          setExamState(updatedState);
          if (FcDB && updatedState.sessionId) {
            FcDB.set(updatedState.sessionId, updatedState, 'exam_sessions').catch(
              (e) => console.warn('[useExamLogic] Autosave failed:', e)
            );
          }

          // Gắn câu hỏi ảo để kích hoạt màn hình Intermission 20s của Tầng 5
          const nextMeta = prevBlueprint[nextIndex];
          setCurrentQuestion({
            id: `optimistic_${nextMeta.id}`,
            metadata: nextMeta,
            content: null
          });

          // Mở khe cửa 20s cho AI nạp đạn của chặng mới
          if (
            coordinatorRef.current &&
            typeof coordinatorRef.current.maintain === 'function'
          ) {
            /** @type {ReturnType<typeof setTimeout> | null} */
            let emergencyTimeoutId = null;
            try {
              const maintainPromise = coordinatorRef.current.maintain(true, 20000);
              const emergencyTimeout = new Promise((resolve) => {
                emergencyTimeoutId = setTimeout(() => resolve('TIMEOUT'), 20000);
              });
              await Promise.race([maintainPromise, emergencyTimeout]);
            } finally {
              if (emergencyTimeoutId !== null) {
                clearTimeout(emergencyTimeoutId);
                emergencyTimeoutId = null;
              }
            }
          }

          if (!isExamActiveRef.current || submitRunSeq !== examRunSeqRef.current) {
            return;
          }

          await loadQuestion(nextIndex, updatedState);
        } else {
          // Lưu State trước khi chạy Cooldown
          setExamState(updatedState);
          if (FcDB && updatedState.sessionId) {
            FcDB.set(updatedState.sessionId, updatedState, 'exam_sessions').catch(
              () => {}
            );
          }

          // Cooldown Lock (Thời gian chờ chuyển câu thông thường)
          const delaySec = getConfiguredMockDelaySeconds();
          if (delaySec > 0) {
            setExamCooldown(delaySec);
            for (let i = delaySec; i > 0; i--) {
              if (
                !isExamActiveRef.current ||
                submitRunSeq !== examRunSeqRef.current
              ) {
                setExamCooldown(0);
                return;
              }
              await new Promise((r) => setTimeout(() => r(undefined), 1000));
              if (
                !isExamActiveRef.current ||
                submitRunSeq !== examRunSeqRef.current
              ) {
                setExamCooldown(0);
                return;
              }
              setExamCooldown((prevCd) => Math.max(0, prevCd - 1));
            }
            setExamCooldown(0);
          }

          if (!isExamActiveRef.current || submitRunSeq !== examRunSeqRef.current) {
            return;
          }

          // Bốc đạn cho câu tiếp theo
          await loadQuestion(nextIndex, updatedState);
        }
      } catch (err) {
        console.error('[useExamLogic] submitAnswer failed:', err);
      } finally {
        if (submitRunSeq === examRunSeqRef.current) {
          isTransitioningRef.current = false;
        }
      }
    },
    [currentQuestion, finalizeExamSession, loadQuestion]
  );

  // NỘP BÀI SỚM (HOÀN TOÀN THUẦN KHIẾT STRICTMODE + HỦY WORKER)
  const forceSubmitExam = useCallback(() => {
    const prev = examStateRef.current;
    if (!prev || prev.status === 'idle' || prev.status === 'completed') return;
    const completedState = {
      ...prev,
      status: 'completed',
      isTransitioning: false
    };
    finalizeExamSession(completedState, {
      persist: Boolean(prev.sessionId),
      clearActiveKey: true
    });
    setExamState(completedState);
  }, [finalizeExamSession]);

  // KHÔI PHỤC PHIÊN THI ĐANG DỞ
  const resumeExam = useCallback(
    async (rawSessionId) => {
      const normalizedId = normalizeSessionId(rawSessionId);
      if (!normalizedId) {
        clearActiveExamSessionKey();
        notifyExamToast(
          'Không thể khôi phục phiên thi. Phiên đã bị lỗi hoặc hết hạn.',
          'error'
        );
        setExamState((prev) => ({ ...prev, status: 'error' }));
        return false;
      }

      const runSeq = ++examRunSeqRef.current;
      isExamActiveRef.current = true;
      isTransitioningRef.current = false;

      // Mở khóa loa khi tiếp tục bài thi
      resumeHardwareAudioContext();

      // Dọn bộ nhớ tạm có chọn lọc (GIỮ nguyên fc_ai_memory_en/zh nửa đầu bài thi)
      if (ExamEngine && typeof ExamEngine.clearVolatileMemory === 'function') {
        ExamEngine.clearVolatileMemory();
      }

      const loadingSeconds = getConfiguredLoadingSeconds();
      setExamState((prev) => ({
        ...prev,
        status: 'loading',
        preloadCountdown: loadingSeconds
      }));
      setCurrentQuestion(null);
      setCachedCount(0);
      setExamCooldown(0);
      streakTrackerRef.current = []; // Reset trí nhớ Anti-Streak

      try {
        if (FcDB) {
          let savedState = await FcDB.get(normalizedId, 'exam_sessions');
          if (!savedState && rawSessionId !== normalizedId) {
            savedState = await FcDB.get(rawSessionId, 'exam_sessions');
          }

          if (!isExamActiveRef.current || runSeq !== examRunSeqRef.current) {
            return false;
          }

          if (savedState && savedState.status !== 'completed') {
            const savedBlueprint = Array.isArray(savedState.blueprint)
              ? savedState.blueprint
              : [];
            const rawResumeIndex = Number(savedState.currentIndex);
            const resumeIndex =
              Number.isFinite(rawResumeIndex) && rawResumeIndex >= 0
                ? Math.floor(rawResumeIndex)
                : 0;

            // Chốt chặn sớm Blueprint rỗng hoặc chỉ mục vượt biên
            if (
              savedBlueprint.length === 0 ||
              resumeIndex >= savedBlueprint.length
            ) {
              clearActiveExamSessionKey();
              isExamActiveRef.current = false;
              notifyExamToast(
                'Phiên thi đã hoàn tất hoặc dữ liệu câu hỏi không hợp lệ.',
                'error'
              );
              setExamState((prev) => ({ ...prev, status: 'error' }));
              return false;
            }

            // Đồng bộ an toàn nhãn phase nếu phiên cũ chưa kịp gắn
            savedBlueprint.forEach((item) => {
              if (item && item.chapter && !item.phase) {
                item.phase = item.chapter;
              }
            });

            const loadingState = {
              ...savedState,
              sessionId: savedState.sessionId || normalizedId,
              blueprint: savedBlueprint,
              currentIndex: resumeIndex,
              status: 'loading',
              isTransitioning: false,
              preloadCountdown: loadingSeconds
            };
            setExamState(loadingState);

            // Phục hồi Con trỏ Blueprint
            currentBlueprintRef.current = savedBlueprint;
            blueprintIndexRef.current = resumeIndex;
            uiIndexRef.current = resumeIndex;

            destroyCoordinatorSafely();
            if (
              QueueEngine &&
              typeof QueueEngine.createQueueCoordinator === 'function'
            ) {
              coordinatorRef.current = QueueEngine.createQueueCoordinator(
                fetchTask,
                4
              );
            } else {
              notifyExamToast(
                'Lỗi hệ thống: Không tìm thấy QueueEngine',
                'error'
              );
              setExamState((prev) => ({ ...prev, status: 'error' }));
              isExamActiveRef.current = false;
              return false;
            }

            // Bọc riêng preload để mạng chập chờn vẫn rơi êm xuống JIT Fallback 0ms
            try {
              await runPreloadRaceWithCountdown({
                coordinator: coordinatorRef.current,
                loadingSeconds,
                isActiveFn: () =>
                  isExamActiveRef.current && runSeq === examRunSeqRef.current,
                onCountdownTick: (secondsLeft) => {
                  setExamState((prev) => ({
                    ...prev,
                    preloadCountdown: secondsLeft
                  }));
                }
              });
            } catch (preloadErr) {
              console.warn('[useExamLogic] Resume preload failed:', preloadErr);
            }

            if (!isExamActiveRef.current || runSeq !== examRunSeqRef.current) {
              return false;
            }

            const isLoaded = await loadQuestion(resumeIndex, loadingState);
            if (!isExamActiveRef.current || runSeq !== examRunSeqRef.current) {
              return false;
            }
            if (isLoaded) {
              setExamState({ ...loadingState, status: 'playing' });
              if (Utils && typeof Utils.safeLocalStorageSet === 'function') {
                Utils.safeLocalStorageSet(ACTIVE_EXAM_KEY, loadingState.sessionId);
              }
            }
            return isLoaded;
          }
        }
      } catch (e) {
        console.error('[useExamLogic] Resume Exam failed:', e);
      }

      if (runSeq === examRunSeqRef.current) {
        clearActiveExamSessionKey();
        notifyExamToast(
          'Không thể khôi phục phiên thi. Phiên đã bị lỗi hoặc hết hạn.',
          'error'
        );
        setExamState((prev) => ({ ...prev, status: 'error' }));
        isExamActiveRef.current = false;
      }
      return false;
    },
    [destroyCoordinatorSafely, fetchTask, loadQuestion]
  );

  // THOÁT NGANG PHÒNG THI
  const quitExam = useCallback(() => {
    const initialState = createInitialExamState();
    finalizeExamSession(initialState, { persist: false, clearActiveKey: true });
    streakTrackerRef.current = [];
    setCurrentQuestion(null);
    setExamState(initialState);
  }, [finalizeExamSession]);

  // --------------------------------------------------------------------------
  // 5. ĐỘNG CƠ XUẤT BÁO CÁO EXCEL (ỦY THÁC SANG examSessionHelpers)
  // --------------------------------------------------------------------------
  const exportExamToExcel = useCallback(() => {
    exportExamAnswersToExcel(examState.answers);
  }, [examState.answers]);

  return {
    examState,
    currentQuestion,
    isHydrating,
    cachedCount,
    examCooldown,
    startExam,
    resumeExam,
    submitAnswer,
    forceSubmitExam,
    quitExam,
    setTransitionState,
    exportExamToExcel
  };
};

export const Block6_7_useExamLogic = useExamLogic;

if (typeof window !== 'undefined') {
  const win = /** @type {any} */ (window);
  win.Block6_7_useExamLogic = useExamLogic;
  win.useExamLogic = useExamLogic;
}

export default useExamLogic;