// ============================================================================
// FILE: tests/unit/aiFarmMode.test.js
// NGUỒN GỐC: Tầng Kiểm thử (Unit Tests — $0 Token · Fake Timers)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 02/01/2027 - 07:22 (GMT+7)
// NHIỆM VỤ: Bộ 20 ca kiểm thử đơn vị ($0 Token thật, chạy 100% với Fake Timers)
//           khóa chặt trọn vẹn 14 chốt pháp y (F1 -> F14) của chế độ Auto-Farm AI:
//           1. QueueEngine (Ver 1.2): `maxSizeOverride: 2`, `earlyResolveOnFirstItem`,
//              Cổng Giãn Nhịp Chéo 5–10s, Hot-Toggle không mất đạn AI & hủy gap 0ms,
//              Adaptive Backoff lũy tiến 15s -> 30s, Fatal Key Circuit Breaker 1/1
//              và `strictAiOnly: true`.
//           2. useAiFarmController (Ver 1.0): Máy trạng thái 4 pha, Atomic `roundSeq`
//              & Human Override, Cold-Start Auto-Bootstrap (0% Fallback), đo thực
//              `+X vào Kho` qua `fc:qbank-updated`, Van Trần Kho 5.000 câu, Fatal Key
//              Auto-Stop và xả cứng `flushNow()` xuống IndexedDB.
//           3. fillBlankUtils (Ver 1.6): Chốt F8 (`farmMode` chỉ runtime cho `ai_pure`,
//              tuyệt đối không đọc từ `savedState`) & `resolveFillBlankFarmAnswer`
//              vượt qua `evaluateFillBlankAnswer` 100% cho EN/ZH.
//           4. fillBlankTaskFactory (Ver 1.6): Bỏ qua 100% nhánh `30% RetryBag` khi
//              Farm, tắt Toast lặp và Ring-Cap 300 FIFO chống phình RAM dài giờ.
//           5. useFillBlankInteractions (Ver 1.0): Chốt F1 (0 gọi `markPlayed` giữ
//              `playCount = 0`), Chốt F4 (0 gọi `resultTimer`), Chốt F12 (0 rác
//              `fc_game_sessions`, 0 ô nhiễm Lỗi sai, 0 phạt thoát ngang).
// ============================================================================

import React from 'react';
import { createRoot } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { QueueEngine } from '../../src/engines/queueEngine.js';
import { ExamEngine } from '../../src/engines/exam/index.js';
import { QuestionBankStore } from '../../src/engines/bank/questionBankStore.js';
import { InstantDedupLedger } from '../../src/engines/bank/instantDedupLedger.js';
import { CrossGameAdapter } from '../../src/engines/bank/crossGameAdapter.js';
import {
  AI_FARM_DEFAULTS,
  buildAiFarmQueueOptions,
  useAiFarmController
} from '../../src/features/games/common/useAiFarmController.js';
import {
  resolveFillBlankConfig,
  resolveFillBlankFarmAnswer,
  evaluateFillBlankAnswer
} from '../../src/features/games/fillblank/fillBlankUtils.js';
import { fetchFillBlankTask } from '../../src/features/games/fillblank/fillBlankTaskFactory.js';
import { useFillBlankInteractions } from '../../src/features/games/fillblank/useFillBlankInteractions.js';

// Kích hoạt môi trường React Act chuẩn cho Vitest + jsdom
/** @type {any} */ (globalThis).IS_REACT_ACT_ENVIRONMENT = true;

/** @type {((cb: () => any) => Promise<any>) | null} */
let cachedActFn = null;

/**
 * Tự động phát hiện `act` tương thích cả React 18.2 (`react-dom/test-utils`)
 * lẫn React 18.3+/19 (`React.act`) mà không gây lỗi biên dịch `tsc`.
 * @returns {Promise<((cb: () => any) => Promise<any>) | null>}
 */
const resolveActFn = async () => {
  if (cachedActFn) return cachedActFn;
  const reactAct = /** @type {any} */ (React).act;
  if (typeof reactAct === 'function') {
    cachedActFn = reactAct;
    return cachedActFn;
  }
  try {
    const modName = 'react-dom/test-utils';
    const testUtils = /** @type {any} */ (await import(/* @vite-ignore */ modName));
    if (typeof testUtils?.act === 'function') {
      cachedActFn = testUtils.act;
      return cachedActFn;
    }
  } catch {
    // Môi trường không có react-dom/test-utils
  }
  return null;
};

/**
 * Bọc cập nhật React trong `act(...)` chuẩn xác với Fake Timers.
 * @param {() => (void | Promise<void>)} fn
 */
const runAct = async (fn) => {
  const actFn = await resolveActFn();
  if (actFn) {
    await actFn(async () => {
      await fn();
    });
    return;
  }
  await fn();
};

/**
 * Tiện ích gắn thử React Hook trên `jsdom` không phụ thuộc `@testing-library/react`.
 * @template TProps, TResult
 * @param {(props: TProps) => TResult} hookFn
 * @param {TProps} initialProps
 */
const mountHookHarness = async (hookFn, initialProps) => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  /** @type {{ current: TResult | null }} */
  const result = { current: null };

  /** @param {{ hookProps: TProps }} p */
  const Harness = ({ hookProps }) => {
    result.current = hookFn(hookProps);
    return null;
  };

  await runAct(async () => {
    root.render(React.createElement(Harness, { hookProps: initialProps }));
    await Promise.resolve();
  });

  return {
    result,
    /** @param {TProps} nextProps */
    rerender: async (nextProps) => {
      await runAct(async () => {
        root.render(React.createElement(Harness, { hookProps: nextProps }));
        await Promise.resolve();
      });
    },
    unmount: async () => {
      await runAct(async () => {
        root.unmount();
        await Promise.resolve();
      });
      if (container.parentNode) {
        container.parentNode.removeChild(container);
      }
    }
  };
};

/** @type {Array<{ destroy: () => void }>} */
const activeCoordinators = [];

/**
 * Đăng ký Coordinator để luôn tự dọn sạch trong `afterEach`.
 * @template {{ destroy: () => void }} T
 * @param {T} coord
 * @returns {T}
 */
const trackCoord = (coord) => {
  activeCoordinators.push(coord);
  return coord;
};

beforeEach(() => {
  if (typeof localStorage !== 'undefined') {
    localStorage.clear();
  }
  QueueEngine._disarmZombieKiller();
});

afterEach(() => {
  while (activeCoordinators.length > 0) {
    const coord = activeCoordinators.pop();
    try {
      coord?.destroy();
    } catch {
      // Bỏ qua lỗi dọn dẹp
    }
  }
  QueueEngine._disarmZombieKiller();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

// ============================================================================
// NHÓM 1: QUEUE ENGINE (VER 1.2) — PACING KÉP, HOT-TOGGLE, BACKOFF & CIRCUIT BREAKER
// ============================================================================

describe('1. QueueEngine (Ver 1.2) — Pacing Kép, Hot-Toggle & Adaptive Backoff', () => {
  it('1.1 Khóa cứng băng đạn 2 viên qua maxSizeOverride bất chấp fc_ai_config.maxAmmo = 4 (F2)', async () => {
    vi.useFakeTimers();
    localStorage.setItem(
      'fc_ai_config',
      JSON.stringify({ maxAmmo: 4, delayMs: 50, loadingTime: 22 })
    );

    let callCount = 0;
    const fetchFn = vi.fn(async () => {
      callCount += 1;
      return { id: callCount, isAiGenerated: true, _isRescued: false };
    });

    const coord = trackCoord(
      QueueEngine.createQueueCoordinator(fetchFn, 4, {
        strictAiOnly: true,
        maxSizeOverride: 2,
        earlyResolveOnFirstItem: true
      })
    );

    expect(coord.maxSize).toBe(2);
    const p = coord.maintain(true, 22000, false);
    await vi.advanceTimersByTimeAsync(1000);
    await p;

    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(coord.length()).toBe(2);

    // Chờ thêm 10 giây cũng không bao giờ nạp viên thứ 3
    await vi.advanceTimersByTimeAsync(10000);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(coord.length()).toBe(2);
  });

  it('1.2 earlyResolveOnFirstItem nhả Viên #1 tức thì (0 chờ 22s) & giãn nhịp Viên #2 trong [5s, 10s] (F6)', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0.4); // 5000 + 0.4 * 5000 = 7000ms
    localStorage.setItem(
      'fc_ai_config',
      JSON.stringify({ maxAmmo: 4, delayMs: 2500, loadingTime: 22 })
    );

    let seq = 0;
    const fetchFn = vi.fn(
      () =>
        new Promise((resolve) => {
          setTimeout(() => {
            seq += 1;
            resolve({ id: seq, isAiGenerated: true, _isRescued: false });
          }, 100);
        })
    );

    const coord = trackCoord(
      QueueEngine.createQueueCoordinator(
        fetchFn,
        4,
        buildAiFarmQueueOptions(true)
      )
    );

    let initialResolved = false;
    const p = coord.maintain(true, 22000, false).then(() => {
      initialResolved = true;
    });

    // Sau 150ms Viên #1 đã lên sân ngay lập tức (không chờ oan 22s)
    await vi.advanceTimersByTimeAsync(150);
    await p;
    expect(initialResolved).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(coord.length()).toBe(1);

    // Trước mốc giãn nhịp 7000ms (t = 6650ms) tuyệt đối không bắn burst Viên #2
    await vi.advanceTimersByTimeAsync(6500);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(coord.length()).toBe(1);

    // Qua mốc 7000ms + 100ms fetch -> Viên #2 hoàn tất (không cộng dồn delayMs 2.5s)
    await vi.advanceTimersByTimeAsync(700);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(coord.length()).toBe(2);
  });

  it('1.3 Hot-Toggle bật Farm (updateRuntimeOptions) bảo toàn 100% đạn AI đang có trong băng', async () => {
    vi.useFakeTimers();
    localStorage.setItem(
      'fc_ai_config',
      JSON.stringify({ maxAmmo: 4, delayMs: 50, loadingTime: 22 })
    );

    let seq = 0;
    const fetchFn = vi.fn(async () => {
      seq += 1;
      return { id: seq, isAiGenerated: true, _isRescued: false };
    });

    const coord = trackCoord(
      QueueEngine.createQueueCoordinator(fetchFn, 4, { strictAiOnly: true })
    );

    await coord.maintain(false, 22000, false);
    await vi.advanceTimersByTimeAsync(500);
    expect(coord.length()).toBe(4);

    // Rút 1 viên còn 3 viên -> Hot-Toggle BẬT Farm (maxSize = 2)
    coord.pop({ skipMaintain: true });
    expect(coord.length()).toBe(3);

    coord.updateRuntimeOptions(buildAiFarmQueueOptions(true));
    expect(coord.maxSize).toBe(2);
    // Phải bảo toàn trọn 3 viên đạn AI đã nạp trước đó (0 lãng phí Token)
    expect(coord.length()).toBe(3);

    await vi.advanceTimersByTimeAsync(12000);
    expect(fetchFn).toHaveBeenCalledTimes(4);
  });

  it('1.4 Hot-Toggle tắt Farm hủy Cancellable Gap Sleep trong 0ms và nạp lại đủ maxAmmo = 4', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(1); // Gap 10000ms
    localStorage.setItem(
      'fc_ai_config',
      JSON.stringify({ maxAmmo: 4, delayMs: 50, loadingTime: 22 })
    );

    let seq = 0;
    const fetchFn = vi.fn(async () => {
      seq += 1;
      return { id: seq, isAiGenerated: true, _isRescued: false };
    });

    const coord = trackCoord(
      QueueEngine.createQueueCoordinator(
        fetchFn,
        4,
        buildAiFarmQueueOptions(true)
      )
    );

    await coord.maintain(true, 22000, false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetchFn).toHaveBeenCalledTimes(1); // Đang ngủ trong gap 10s

    // Hot-Toggle TẮT Farm -> hủy giấc ngủ 10s ngay lập tức và nạp đủ 4 viên
    coord.updateRuntimeOptions(
      buildAiFarmQueueOptions(false, { strictAiOnly: true })
    );
    expect(coord.maxSize).toBe(4);

    await vi.advanceTimersByTimeAsync(500);
    expect(fetchFn).toHaveBeenCalledTimes(4);
    expect(coord.length()).toBe(4);
  });

  it('1.5 Adaptive Backoff lũy tiến 15s -> 30s qua getBackoffRemainingSec & tự reset khi thành công', async () => {
    vi.useFakeTimers();
    let shouldFail = true;
    const fetchFn = vi.fn(async () => {
      if (shouldFail) {
        throw new Error('503 Service Unavailable');
      }
      return { id: 99, isAiGenerated: true, _isRescued: false };
    });

    const coord = trackCoord(
      QueueEngine.createQueueCoordinator(
        fetchFn,
        4,
        buildAiFarmQueueOptions(true)
      )
    );

    const p = coord.maintain(true, 22000, false);
    // 4 lỗi liên tiếp: 2.5s + 5s + 8s = 15.5s -> kích hồi phục Bậc 0 = 15s
    await vi.advanceTimersByTimeAsync(15500);
    await p;
    expect(fetchFn).toHaveBeenCalledTimes(4);
    expect(coord.getBackoffRemainingSec()).toBe(15);

    // Chờ hết 15s hồi phục + 15.5s cho 4 lỗi kế -> leo thang Bậc 1 = 30s
    await vi.advanceTimersByTimeAsync(15000 + 15500);
    expect(fetchFn).toHaveBeenCalledTimes(8);
    expect(coord.getBackoffRemainingSec()).toBe(30);

    // Khôi phục mạng/Key -> sau 30s tự gọi lại thành công & reset backoff về 0
    shouldFail = false;
    await vi.advanceTimersByTimeAsync(30100);
    expect(coord.length()).toBeGreaterThanOrEqual(1);
    expect(coord.getBackoffRemainingSec()).toBe(0);
  });

  it('1.6 Fatal API Key Circuit Breaker ngắt mạch ngay ở lần lỗi 1/1 (0 retry vô ích — F11)', async () => {
    vi.useFakeTimers();
    const fetchFn = vi.fn(async () => {
      throw new Error('API_KEY_INVALID: Key đã bị thu hồi');
    });

    const coord = trackCoord(
      QueueEngine.createQueueCoordinator(
        fetchFn,
        4,
        buildAiFarmQueueOptions(true)
      )
    );

    await coord.maintain(true, 22000, false);
    await vi.advanceTimersByTimeAsync(20000);

    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(coord.isBankrupt).toBe(true);
    expect(coord.getFatalError()).toContain('API_KEY_INVALID');
    expect(coord.getBackoffRemainingSec()).toBe(0);
  });

  it('1.7 strictAiOnly: true từ chối tuyệt đối đạn cứu hộ (_isRescued / isAiGenerated: false)', async () => {
    vi.useFakeTimers();
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce({ id: 1, _isRescued: true, isAiGenerated: false })
      .mockResolvedValueOnce({ id: 2, isAiGenerated: false, _isRescued: false })
      .mockResolvedValueOnce({ id: 3, isAiGenerated: true, _isRescued: false });

    const coord = trackCoord(
      QueueEngine.createQueueCoordinator(fetchFn, 4, {
        strictAiOnly: true,
        maxSizeOverride: 1,
        earlyResolveOnFirstItem: true
      })
    );

    const p = coord.maintain(true, 22000, false);
    // 2 lần bị từ chối ngủ 2.5s + 5s = 7.5s -> lần 3 hợp lệ
    await vi.advanceTimersByTimeAsync(8000);
    await p;

    expect(coord.length()).toBe(1);
    expect(coord.peek()?.id).toBe(3);
  });
});

// ============================================================================
// NHÓM 2: USE AI FARM CONTROLLER (VER 1.0) — MÁY TRẠNG THÁI 4 PHA & AN TOÀN KHO
// ============================================================================

describe('2. useAiFarmController (Ver 1.0) — 4 Pha, Atomic roundSeq & An toàn Kho', () => {
  it('2.1 AI_FARM_DEFAULTS & buildAiFarmQueueOptions trả cấu hình chuẩn và tách bản sao mảng', () => {
    expect(AI_FARM_DEFAULTS.MAX_AMMO).toBe(2);
    expect(AI_FARM_DEFAULTS.BANK_CAPS.sentence).toBe(5000);

    const onOpts = buildAiFarmQueueOptions(true);
    expect(onOpts.strictAiOnly).toBe(true);
    expect(onOpts.maxSizeOverride).toBe(2);
    expect(onOpts.interFetchGapRangeMs).toEqual([5000, 10000]);
    expect(onOpts.earlyResolveOnFirstItem).toBe(true);
    expect(onOpts.adaptiveRecoveryStepsMs).toEqual([15000, 30000, 60000, 120000]);

    // Biến đổi mảng trả về không được làm hỏng AI_FARM_DEFAULTS
    onOpts.interFetchGapRangeMs?.push(99999);
    expect(AI_FARM_DEFAULTS.INTER_FETCH_GAP_RANGE_MS).toEqual([5000, 10000]);

    const offOpts = buildAiFarmQueueOptions(false, { strictAiOnly: false });
    expect(offOpts).toEqual({
      strictAiOnly: false,
      maxSizeOverride: null,
      interFetchGapRangeMs: null,
      earlyResolveOnFirstItem: false,
      adaptiveRecoveryStepsMs: null
    });
  });

  it('2.2 Chu trình 4 pha: đọc -> giải 1 lần -> chờ 5–10s -> khóa khi ammo=0 -> chuyển câu khi có đạn', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0.5); // read=1150ms, delay=7500ms
    vi.spyOn(QuestionBankStore, 'ensureHydrated').mockResolvedValue([]);
    vi.spyOn(QuestionBankStore, 'getStats').mockReturnValue(
      /** @type {any} */ ({ byType: { sentence: 10, vocab: 0, cocoon: 0 } })
    );
    vi.spyOn(QuestionBankStore, 'flushNow').mockResolvedValue();
    vi.spyOn(InstantDedupLedger, 'flushNow').mockResolvedValue();

    const onAutoSolveCurrent = vi.fn(() => true);
    const onAdvanceNext = vi.fn();

    const baseProps = {
      enabled: true,
      lang: 'en',
      bankType: /** @type {'sentence'} */ ('sentence'),
      roundSeq: 1,
      hasQuestion: true,
      isAnswered: false,
      isGenerating: false,
      isPaused: false,
      ammoCount: 0,
      queueBackoffSec: 0,
      queueFatalError: null,
      onAutoSolveCurrent,
      onAdvanceNext
    };

    const h = await mountHookHarness(useAiFarmController, baseProps);
    expect(h.result.current?.phase).toBe('reading');

    // Chưa đủ 1150ms -> chưa giải
    await runAct(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(onAutoSolveCurrent).toHaveBeenCalledTimes(0);

    // Đủ 1150ms -> tự giải ĐÚNG 1 lần duy nhất
    await runAct(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(onAutoSolveCurrent).toHaveBeenCalledTimes(1);
    expect(h.result.current?.farmStats.farmedRounds).toBe(1);

    // Chuyển sang đã chốt (isAnswered: true), băng đạn vẫn = 0
    await h.rerender({ ...baseProps, isAnswered: true, ammoCount: 0 });
    expect(h.result.current?.phase).toBe('waiting_delay');
    expect(h.result.current?.farmStats.nextActionCountdownSec).toBe(8);

    // Hết 7500ms nhưng ammo = 0 -> tuyệt đối KHÔNG chuyển câu, giữ ở waiting_ammo
    await runAct(async () => {
      await vi.advanceTimersByTimeAsync(7600);
    });
    expect(onAdvanceNext).toHaveBeenCalledTimes(0);
    expect(h.result.current?.phase).toBe('waiting_ammo');

    // Đạn AI nạp về 1 viên -> đệm 300ms rồi gọi onAdvanceNext đúng 1 lần
    await h.rerender({ ...baseProps, isAnswered: true, ammoCount: 1 });
    await runAct(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    expect(onAdvanceNext).toHaveBeenCalledTimes(1);

    // Atomic roundSeq: dù chờ thêm 10s cùng roundSeq=1 cũng không bao giờ gọi lần 2
    await runAct(async () => {
      await vi.advanceTimersByTimeAsync(10000);
    });
    expect(onAdvanceNext).toHaveBeenCalledTimes(1);

    await h.unmount();
  });

  it('2.3 Human Override: người chơi tự trả lời trước 800ms sẽ hủy pha reading mượt mà', async () => {
    vi.useFakeTimers();
    vi.spyOn(QuestionBankStore, 'ensureHydrated').mockResolvedValue([]);
    vi.spyOn(QuestionBankStore, 'getStats').mockReturnValue(
      /** @type {any} */ ({ byType: { sentence: 5 } })
    );
    vi.spyOn(QuestionBankStore, 'flushNow').mockResolvedValue();
    vi.spyOn(InstantDedupLedger, 'flushNow').mockResolvedValue();

    const onAutoSolveCurrent = vi.fn(() => true);
    const onAdvanceNext = vi.fn();

    const baseProps = {
      enabled: true,
      lang: 'en',
      bankType: /** @type {'sentence'} */ ('sentence'),
      roundSeq: 1,
      hasQuestion: true,
      isAnswered: false,
      ammoCount: 1,
      onAutoSolveCurrent,
      onAdvanceNext
    };

    const h = await mountHookHarness(useAiFarmController, baseProps);
    await runAct(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });

    // Người chơi tự bấm trả lời tay tại t = 300ms
    await h.rerender({ ...baseProps, isAnswered: true });
    await runAct(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });

    expect(onAutoSolveCurrent).toHaveBeenCalledTimes(0);
    expect(h.result.current?.phase).toBe('waiting_delay');

    await h.unmount();
  });

  it('2.4 Cold-Start Auto-Bootstrap (F14): tự kéo Viên #1 đúng 1 lần khi băng đạn có đạn', async () => {
    vi.useFakeTimers();
    vi.spyOn(QuestionBankStore, 'ensureHydrated').mockResolvedValue([]);
    vi.spyOn(QuestionBankStore, 'getStats').mockReturnValue(
      /** @type {any} */ ({ byType: { sentence: 0 } })
    );
    vi.spyOn(QuestionBankStore, 'flushNow').mockResolvedValue();
    vi.spyOn(InstantDedupLedger, 'flushNow').mockResolvedValue();

    const onColdStartReady = vi.fn();
    const baseProps = {
      enabled: true,
      lang: 'en',
      bankType: /** @type {'sentence'} */ ('sentence'),
      roundSeq: 0,
      hasQuestion: false,
      isAnswered: false,
      ammoCount: 0,
      onAutoSolveCurrent: vi.fn(),
      onAdvanceNext: vi.fn(),
      onColdStartReady
    };

    const h = await mountHookHarness(useAiFarmController, baseProps);
    expect(h.result.current?.phase).toBe('waiting_ammo');

    await runAct(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(onColdStartReady).toHaveBeenCalledTimes(0);

    // Viên #1 vừa đúc xong -> sau 300ms tự kéo lên sân đúng 1 lần
    await h.rerender({ ...baseProps, ammoCount: 1 });
    await runAct(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    expect(onColdStartReady).toHaveBeenCalledTimes(1);

    await h.unmount();
  });

  it('2.5 Đo thực +X vào Kho qua fc:qbank-updated & tự dừng khi chạm trần 5.000 câu', async () => {
    vi.useFakeTimers();
    let mockCount = 100;
    vi.spyOn(QuestionBankStore, 'ensureHydrated').mockResolvedValue([]);
    vi.spyOn(QuestionBankStore, 'getStats').mockImplementation(() =>
      /** @type {any} */ ({ byType: { sentence: mockCount } })
    );
    const bankFlushSpy = vi.spyOn(QuestionBankStore, 'flushNow').mockResolvedValue();
    const ledgerFlushSpy = vi
      .spyOn(InstantDedupLedger, 'flushNow')
      .mockResolvedValue();

    const onDisableFarm = vi.fn();
    const onNotify = vi.fn();

    const h = await mountHookHarness(useAiFarmController, {
      enabled: true,
      lang: 'en',
      bankType: /** @type {'sentence'} */ ('sentence'),
      roundSeq: 1,
      hasQuestion: true,
      isAnswered: false,
      ammoCount: 1,
      onAutoSolveCurrent: vi.fn(() => true),
      onAdvanceNext: vi.fn(),
      onDisableFarm,
      onNotify
    });

    // AI Auto-Vault thành công 3 câu -> +3 vào Kho
    await runAct(async () => {
      mockCount = 103;
      window.dispatchEvent(new CustomEvent('fc:qbank-updated'));
    });
    expect(h.result.current?.farmStats.vaultedCount).toBe(3);
    expect(h.result.current?.farmStats.currentBankCount).toBe(103);
    expect(onDisableFarm).not.toHaveBeenCalled();

    // Chạm trần 5.000 câu -> tự dừng + xả cứng IndexedDB
    await runAct(async () => {
      mockCount = 5000;
      window.dispatchEvent(new CustomEvent('fc:qbank-updated'));
    });
    expect(onDisableFarm).toHaveBeenCalledWith('bank_cap_reached');
    expect(onNotify).toHaveBeenCalled();
    expect(bankFlushSpy).toHaveBeenCalledWith('en', 'sentence');
    expect(ledgerFlushSpy).toHaveBeenCalledWith('en');

    await h.unmount();
  });

  it('2.6 Tự dừng tức thì (fatal_api_key) & xả cứng IDB khi nhận queueFatalError (F11)', async () => {
    vi.useFakeTimers();
    vi.spyOn(QuestionBankStore, 'ensureHydrated').mockResolvedValue([]);
    vi.spyOn(QuestionBankStore, 'getStats').mockReturnValue(
      /** @type {any} */ ({ byType: { sentence: 20 } })
    );
    const bankFlushSpy = vi.spyOn(QuestionBankStore, 'flushNow').mockResolvedValue();
    const ledgerFlushSpy = vi
      .spyOn(InstantDedupLedger, 'flushNow')
      .mockResolvedValue();

    const onDisableFarm = vi.fn();
    const onNotify = vi.fn();

    const baseProps = {
      enabled: true,
      lang: 'zh',
      bankType: /** @type {'sentence'} */ ('sentence'),
      roundSeq: 1,
      hasQuestion: true,
      isAnswered: false,
      ammoCount: 0,
      queueFatalError: /** @type {string | null} */ (null),
      onAutoSolveCurrent: vi.fn(),
      onAdvanceNext: vi.fn(),
      onDisableFarm,
      onNotify
    };

    const h = await mountHookHarness(useAiFarmController, baseProps);
    await h.rerender({
      ...baseProps,
      queueFatalError: 'API_KEY_INVALID'
    });

    expect(onDisableFarm).toHaveBeenCalledWith('fatal_api_key');
    expect(onNotify).toHaveBeenCalledWith(
      expect.stringContaining('API_KEY_INVALID'),
      'error'
    );
    expect(bankFlushSpy).toHaveBeenCalledWith('zh', 'sentence');
    expect(ledgerFlushSpy).toHaveBeenCalledWith('zh');

    await h.unmount();
  });

  it('2.7 stopFarm(user_stopped) dọn timer, đặt phase off và xả cứng cả Kho lẫn Sổ tay', async () => {
    vi.useFakeTimers();
    vi.spyOn(QuestionBankStore, 'ensureHydrated').mockResolvedValue([]);
    vi.spyOn(QuestionBankStore, 'getStats').mockReturnValue(
      /** @type {any} */ ({ byType: { sentence: 12 } })
    );
    const bankFlushSpy = vi.spyOn(QuestionBankStore, 'flushNow').mockResolvedValue();
    const ledgerFlushSpy = vi
      .spyOn(InstantDedupLedger, 'flushNow')
      .mockResolvedValue();

    const onDisableFarm = vi.fn();
    const h = await mountHookHarness(useAiFarmController, {
      enabled: true,
      lang: 'en',
      bankType: /** @type {'sentence'} */ ('sentence'),
      roundSeq: 1,
      hasQuestion: true,
      isAnswered: false,
      ammoCount: 2,
      onAutoSolveCurrent: vi.fn(),
      onAdvanceNext: vi.fn(),
      onDisableFarm
    });

    await runAct(async () => {
      h.result.current?.stopFarm('user_stopped');
    });

    expect(h.result.current?.phase).toBe('off');
    expect(onDisableFarm).toHaveBeenCalledWith('user_stopped');
    expect(bankFlushSpy).toHaveBeenCalledWith('en', 'sentence');
    expect(ledgerFlushSpy).toHaveBeenCalledWith('en');

    await h.unmount();
  });
});

// ============================================================================
// NHÓM 3: FILL BLANK UTILS (VER 1.6) — CHỐT F8 RUNTIME-ONLY & ĐÁP ÁN 100%
// ============================================================================

describe('3. fillBlankUtils (Ver 1.6) — Chốt F8 & Giải đáp án Đúng 100%', () => {
  it('3.1 resolveFillBlankConfig chỉ bật farmMode ở ván mới + ai_pure và luôn tắt khi Resume (F8)', () => {
    const freshAiFarm = resolveFillBlankConfig({
      config: { sourceMode: 'ai_pure', farmMode: true },
      safeLang: 'en'
    });
    expect(freshAiFarm.farmMode).toBe(true);

    // Chế độ khác ai_pure luôn ép false
    expect(
      resolveFillBlankConfig({
        config: { sourceMode: 'card', farmMode: true },
        safeLang: 'en'
      }).farmMode
    ).toBe(false);
    expect(
      resolveFillBlankConfig({
        config: { sourceMode: 'bank_only', farmMode: true },
        safeLang: 'en'
      }).farmMode
    ).toBe(false);
    expect(
      resolveFillBlankConfig({
        config: { sourceMode: 'bank_hybrid', farmMode: true },
        safeLang: 'en'
      }).farmMode
    ).toBe(false);

    // Resume từ savedState tuyệt đối KHÔNG bật lại farmMode (dù savedState bị tiêm farmMode: true)
    const resumed = resolveFillBlankConfig({
      savedState: {
        config: { sourceMode: 'ai_pure', farmMode: true },
        fillBlankState: { playedCount: 3 }
      },
      config: { sourceMode: 'ai_pure', farmMode: true },
      safeLang: 'en'
    });
    expect(resumed.farmMode).toBe(false);
  });

  it('3.2 resolveFillBlankFarmAnswer luôn khớp 100% với evaluateFillBlankAnswer (EN dấu nháy đơn & ZH)', () => {
    const qEn = {
      targetWord: "Tom's",
      displaySentence: "That is [__________] favorite bicycle.",
      distractors: ['Toms', 'Tom', 'his'],
      hint: 'Đó là chiếc xe đạp yêu thích của Tom.',
      explanation: 'Sở hữu cách.',
      targetPinyin: '',
      origin: null,
      isAiGenerated: true,
      _isRescued: false
    };
    const ansEn = resolveFillBlankFarmAnswer(qEn);
    expect(ansEn).toBe("Tom's");
    expect(evaluateFillBlankAnswer(ansEn, qEn, 'en').isCorrect).toBe(true);

    const qZh = {
      targetWord: '学习',
      displaySentence: '我每天都[__________]汉语。',
      distractors: ['吃', '住', '走'],
      hint: 'Tôi học tiếng Trung mỗi ngày.',
      explanation: 'Động từ học tập.',
      targetPinyin: 'xuéxí',
      origin: null,
      isAiGenerated: true,
      _isRescued: false
    };
    const ansZh = resolveFillBlankFarmAnswer(qZh);
    expect(ansZh).toBe('学习');
    expect(evaluateFillBlankAnswer(ansZh, qZh, 'zh').isCorrect).toBe(true);

    expect(resolveFillBlankFarmAnswer(null)).toBe('');
  });
});

// ============================================================================
// NHÓM 4: FILL BLANK TASK FACTORY (VER 1.6) — TẮT RETRYBAG & RING-CAP 300
// ============================================================================

describe('4. fillBlankTaskFactory (Ver 1.6) — Cô lập RetryBag 30% & Ring-Cap 300', () => {
  it('4.1 farmMode: true bỏ qua 100% nhánh 30% RetryBag và không spam Toast khởi tạo (F12)', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.01); // Bình thường 0.01 < 0.30 sẽ bốc RetryBag
    const hydrateSpy = vi.spyOn(ExamEngine, 'hydrateQuestion').mockResolvedValue(
      /** @type {any} */ ({
        content: {
          targetWord: 'visited',
          displaySentence: 'We [__________] Hanoi last summer.',
          distractors: ['visit', 'visiting', 'visits'],
          hint: 'Chúng tôi đã thăm Hà Nội mùa hè năm ngoái.',
          explanation: 'Quá khứ đơn.',
          level: 'en_level_4',
          contentTier: 'middle',
          isAiGenerated: true
        }
      })
    );
    vi.spyOn(CrossGameAdapter, 'findBankItemByHash').mockReturnValue(null);

    const showToast = vi.fn();
    const ctx = {
      configRef: {
        current: {
          sourceMode: 'ai_pure',
          farmMode: true,
          lang: 'en',
          safeLang: 'en',
          level: ['en_level_4'],
          topic: '',
          difficulty: 'easy',
          contentTiers: ['middle'],
          grammarFocusId: 'auto',
          apiKey: 'AIzaSyFakeTestKeyForUnitTest0001'
        }
      },
      enrichedCardsRef: { current: [] },
      deckRef: { current: [] },
      globalRetryBagRef: {
        current: {
          fillblank: {
            en: [
              {
                term: 'old_retry_term',
                targetWord: 'oldRetry',
                displaySentence: 'This is [__________] retry sentence.',
                level: 'en_level_4',
                contentTier: 'middle',
                isAiGenerated: true,
                _isRescued: false
              }
            ]
          }
        }
      },
      sessionBankServedIdsRef: { current: new Set() },
      sessionBankServedHashesRef: { current: new Set() },
      isInitializingRef: { current: true },
      showToast
    };

    const result = await fetchFillBlankTask(ctx);
    expect(result.targetWord).toBe('visited');
    expect(hydrateSpy).toHaveBeenCalledTimes(1);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('4.2 Ring-Cap 300 FIFO giữ RAM phẳng trên sessionBankServedIdsRef & HashesRef (F7)', async () => {
    vi.spyOn(ExamEngine, 'hydrateQuestion').mockResolvedValue(
      /** @type {any} */ ({
        content: {
          targetWord: 'bright',
          displaySentence: 'The morning sun is very [__________] today.',
          distractors: ['brightly', 'brightness', 'brighten'],
          hint: 'Ánh nắng buổi sáng hôm nay rất rực rỡ.',
          explanation: 'Tính từ sau to be.',
          level: 'en_level_4',
          contentTier: 'middle',
          isAiGenerated: true
        }
      })
    );
    vi.spyOn(CrossGameAdapter, 'findBankItemByHash').mockReturnValue(
      /** @type {any} */ ({ id: 'id_new_301', source: 'ai' })
    );

    const idsSet = new Set();
    const hashesSet = new Set();
    for (let i = 0; i < 300; i += 1) {
      idsSet.add('id_' + i);
      hashesSet.add('hash_' + i);
    }

    await fetchFillBlankTask({
      configRef: {
        current: {
          sourceMode: 'ai_pure',
          farmMode: true,
          lang: 'en',
          safeLang: 'en',
          level: ['en_level_4'],
          topic: '',
          difficulty: 'easy',
          contentTiers: ['middle'],
          grammarFocusId: 'auto',
          apiKey: 'AIzaSyFakeTestKeyForUnitTest0002'
        }
      },
      enrichedCardsRef: { current: [] },
      deckRef: { current: [] },
      globalRetryBagRef: { current: null },
      sessionBankServedIdsRef: { current: idsSet },
      sessionBankServedHashesRef: { current: hashesSet },
      isInitializingRef: { current: false }
    });

    expect(idsSet.size).toBe(300);
    expect(idsSet.has('id_0')).toBe(false);
    expect(idsSet.has('id_new_301')).toBe(true);

    expect(hashesSet.size).toBe(300);
    expect(hashesSet.has('hash_0')).toBe(false);
  });
});

// ============================================================================
// NHÓM 5: USE FILL BLANK INTERACTIONS (VER 1.0) — CHỐT F1, F4 & F12
// ============================================================================

describe('5. useFillBlankInteractions (Ver 1.0) — Cô lập markPlayed, Timer & Thoát Farm', () => {
  /** Tạo bộ dependencies chuẩn tối thiểu cho `useFillBlankInteractions`. */
  const createMockDeps = () => {
    const sampleQ = {
      targetWord: 'quickly',
      displaySentence: 'He ran very [__________] to catch the bus.',
      distractors: ['quick', 'quicker', 'quickness'],
      hint: 'Cậu ấy chạy rất nhanh.',
      explanation: 'Trạng từ.',
      targetPinyin: '',
      origin: null,
      isAiGenerated: true,
      _isRescued: false,
      _bankItemId: 'bank_item_999',
      _bankLang: 'en',
      _bankType: 'sentence'
    };

    const onBack = vi.fn();
    const onLogWrong = vi.fn();
    const removeFromRetryBag = vi.fn();
    const flushFarmNow = vi.fn();

    return {
      sampleQ,
      onBack,
      onLogWrong,
      removeFromRetryBag,
      flushFarmNow,
      deps: {
        configRef: {
          current: {
            safeLang: 'en',
            safeLevelString: 'en_level_4',
            sourceMode: 'ai_pure',
            isHellMode: false,
            maxAttempts: 2
          }
        },
        callbacksRef: {
          current: {
            onBack,
            onLogWrong,
            removeFromRetryBag,
            onEndGame: vi.fn()
          }
        },
        sessionBankServedIdsRef: { current: new Set() },
        sessionBankServedHashesRef: { current: new Set() },
        isGeneratingRef: { current: false },
        isPausedRef: { current: false },
        isCurrentBlacklistedRef: { current: false },
        isFarmModeRef: { current: true },
        latestStateRef: {
          current: {
            currentQuestion: sampleQ,
            inputBuffer: '',
            checkStatus: 'idle',
            attempts: 0,
            score: 0,
            combo: 1,
            correctCount: 0,
            wrongCount: 0
          }
        },
        isMountedRef: { current: true },
        hasExitedRef: { current: false },
        retryResetTimerRef: { current: null },
        buildSnapshotRef: { current: vi.fn(() => ({ fake: true })) },
        nextRoundRef: { current: vi.fn() },
        handleTimeoutRef: { current: vi.fn() },
        flushFarmNowRef: { current: flushFarmNow },
        elapsedTimeRef: { current: 42 },
        aiWaitTimeRef: { current: 0 },
        aiCooldownUntilRef: { current: 0 },
        setInputBuffer: vi.fn(),
        setCheckStatus: vi.fn(),
        setAttempts: vi.fn(),
        setScore: vi.fn(),
        setCombo: vi.fn(),
        setCorrectCount: vi.fn(),
        setWrongCount: vi.fn(),
        setIsCurrentBlacklisted: vi.fn(),
        isAiCooldownLocked: vi.fn(() => false),
        safeAddToRetryBag: vi.fn(),
        safeShowToast: vi.fn(),
        clearRetryResetTimer: vi.fn(),
        startResultCountdown: vi.fn(),
        rawToggleResultPause: vi.fn(),
        cleanupTimers: vi.fn(),
        markExited: vi.fn(),
        persistNow: vi.fn(),
        scheduleAutoSave: vi.fn(),
        cancelScheduledAutoSave: vi.fn(),
        applyExitPenalty: vi.fn(() => ({ penalized: true })),
        destroyCoordinator: vi.fn()
      }
    };
  };

  it('5.1 handleAutoSolveForFarm điền đúng 100%, 0 gọi markPlayed (F1), 0 resultTimer (F4), 0 rác (F12)', async () => {
    const markPlayedSpy = vi
      .spyOn(CrossGameAdapter, 'markPlayed')
      .mockReturnValue(1);
    const { deps, sampleQ, onLogWrong, removeFromRetryBag } = createMockDeps();

    const h = await mountHookHarness(useFillBlankInteractions, deps);

    /** @type {boolean | undefined} */
    let solvedOk = false;
    await runAct(async () => {
      solvedOk = h.result.current?.handleAutoSolveForFarm();
    });

    expect(solvedOk).toBe(true);
    expect(deps.setInputBuffer).toHaveBeenCalledWith('quickly');
    expect(deps.setCheckStatus).toHaveBeenCalledWith('correct');
    expect(deps.setCorrectCount).toHaveBeenCalledWith(1);
    expect(sampleQ._bankPlayedMarked).toBeUndefined();

    // Bảo chứng F1 + F4 + F12
    expect(markPlayedSpy).not.toHaveBeenCalled();
    expect(deps.startResultCountdown).not.toHaveBeenCalled();
    expect(deps.persistNow).not.toHaveBeenCalled();
    expect(deps.safeShowToast).not.toHaveBeenCalled();
    expect(deps.safeAddToRetryBag).not.toHaveBeenCalled();
    expect(onLogWrong).not.toHaveBeenCalled();
    expect(removeFromRetryBag).not.toHaveBeenCalled();

    await h.unmount();
  });

  it('5.2 handleSaveAndBack khi đang Farm xả cứng IDB, miễn phạt thoát ngang & trả null (F9/F12)', async () => {
    const { deps, onBack, flushFarmNow } = createMockDeps();

    const h = await mountHookHarness(useFillBlankInteractions, deps);

    await runAct(async () => {
      h.result.current?.handleSaveAndBack();
    });

    expect(flushFarmNow).toHaveBeenCalledTimes(1);
    expect(deps.applyExitPenalty).not.toHaveBeenCalled();
    expect(deps.destroyCoordinator).toHaveBeenCalledWith({ silent: true });
    expect(onBack).toHaveBeenCalledWith(null);

    await h.unmount();
  });
});