// ============================================================================
// FILE: src/features/games/common/AiFarmControls.jsx
// NGUỒN GỐC: Tầng 5 (Features/Games/Common) — Giao diện Auto-Farm AI Dùng chung
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 02/01/2027 - 07:00 (GMT+7)
// NHIỆM VỤ: Bộ 3 thành phần UI dùng chung cho chế độ `Auto-Farm AI` trên toàn
//           hệ sinh thái 10/10 Mini-Games (Phase 2B — 3 named exports, 0 export
//           default thừa -> Knip = 0, bảng màu tĩnh JIT-safe, sạch tsc & Radar):
//           1. `AiFarmSetupToggle`: Công tắc nhỏ gọn cắm vào khe `aiPureSlot`
//              của `<SourceModeSelector />` (hợp lệ HTML5, không lồng button
//              trong button), tự kiểm tra API Key 4 tầng & cảnh báo chạm trần kho.
//           2. `AiFarmHudBanner`: Dải HUD gọn nhẹ hiển thị pha hoạt động, nhịp
//              chuyển câu ngẫu nhiên 5–10s, số câu thực sự vào Kho (`+X vào Kho`),
//              băng đạn `ammo/2`, đồng hồ `MM:SS` / `H:MM:SS`, trạng thái hồi phục
//              Adaptive Backoff và nút Hot-Toggle `Dừng Farm` / `Bật Auto-Farm`.
//           3. `AiFarmColdStartScreen`: Màn chờ riêng cho pha Cold-Start khi
//              `isFarmActive && !currentQuestion` (không rơi về Fallback, hiện
//              đếm ngược hồi sinh & tự lên sân ngay khi Viên #1 đúc xong).
// ============================================================================

import React from 'react';
import { Icons } from '../../../components/common/Icons';
import { resolveActiveApiKey } from './gameHelpers.js';
import { AI_FARM_DEFAULTS } from './useAiFarmController.js';

/**
 * @typedef {import('./useAiFarmController.js').AiFarmStats} AiFarmStats
 */

/**
 * Định dạng thời gian chạy Farm (`MM:SS`, tự mở rộng `H:MM:SS` khi treo máy >= 1 giờ).
 * @param {number} totalSec
 * @returns {string}
 */
const formatFarmClock = (totalSec) => {
  const safe = Math.max(0, Math.floor(Number(totalSec) || 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (/** @type {number} */ n) => (n < 10 ? '0' + n : String(n));
  if (hrs > 0) return `${hrs}:${pad(mins)}:${pad(secs)}`;
  return `${pad(mins)}:${pad(secs)}`;
};

/**
 * Tạo dòng trạng thái ngắn gọn cho HUD theo pha hiện hành của Máy Trạng thái Farm.
 * @param {{
 *   stats: AiFarmStats | null,
 *   ammoCount: number,
 *   maxAmmo: number,
 *   isQueueFetching: boolean
 * }} params
 * @returns {{ text: string, tone: 'amber' | 'indigo' | 'emerald' }}
 */
const resolveFarmPhaseBadge = ({
  stats,
  ammoCount,
  maxAmmo,
  isQueueFetching
}) => {
  const backoffSec = Math.max(0, Number(stats?.backoffSec) || 0);
  if (backoffSec > 0) {
    return {
      text: `Chờ hồi Key/Mạng (${backoffSec}s)...`,
      tone: 'amber'
    };
  }

  const phase = stats?.phase || 'off';
  const countdown = Math.max(0, Number(stats?.nextActionCountdownSec) || 0);

  if (phase === 'reading') {
    return {
      text: 'Đang tự điền đúng 100%...',
      tone: 'indigo'
    };
  }

  if (phase === 'waiting_delay') {
    return {
      text:
        countdown > 0
          ? `Chuyển câu sau ${countdown}s`
          : 'Đang chờ nhịp ngẫu nhiên...',
      tone: 'emerald'
    };
  }

  if (phase === 'waiting_ammo') {
    if (ammoCount > 0) {
      return {
        text: 'Đang kéo câu AI mới...',
        tone: 'emerald'
      };
    }
    return {
      text: isQueueFetching
        ? `Chờ đạn AI (${ammoCount}/${maxAmmo})...`
        : 'Đang kích nạp đạn AI...',
      tone: 'amber'
    };
  }

  return {
    text: 'Đang khởi chạy Auto-Farm...',
    tone: 'indigo'
  };
};

// ============================================================================
// 1. CÔNG TẮC NHỎ KÍCH HOẠT AUTO-FARM AI TẠI MÀN CÀI ĐẶT (KHE `aiPureSlot`)
// ============================================================================

/**
 * Nút gạt nhỏ gọn cắm vào khe `aiPureSlot` của `<SourceModeSelector />`
 * (chỉ trượt mở khi người dùng chọn `AI Tự Sinh`).
 *
 * @param {{
 *   enabled?: boolean,
 *   onChange?: (next: boolean) => void,
 *   apiKey?: string,
 *   onMissingKey?: () => void,
 *   disabled?: boolean,
 *   bankStats?: { total?: number, unplayed?: number } | null,
 *   bankCap?: number,
 *   compact?: boolean
 * }} props
 */
export const AiFarmSetupToggle = ({
  enabled = false,
  onChange = undefined,
  apiKey = '',
  onMissingKey = undefined,
  disabled = false,
  bankStats = null,
  bankCap = AI_FARM_DEFAULTS.BANK_CAPS.sentence,
  compact = false
}) => {
  const isEnabled = Boolean(enabled);
  const hasApiKey = Boolean(resolveActiveApiKey(apiKey));
  const safeCap = Math.max(100, Number(bankCap) || 5000);
  const bankTotal = Math.max(0, Math.floor(Number(bankStats?.total) || 0));
  const isBankFull = bankTotal >= safeCap;

  const handleToggleClick = () => {
    if (disabled) return;
    if (!isEnabled && !hasApiKey) {
      if (typeof onMissingKey === 'function') {
        onMissingKey();
      }
      return;
    }
    if (!isEnabled && isBankFull) {
      return;
    }
    if (typeof onChange === 'function') {
      onChange(!isEnabled);
    }
  };

  return (
    <div
      className={`w-full rounded-2xl border transition-all text-left ${
        compact ? 'px-3 py-2' : 'px-3.5 py-2.5'
      } ${
        isEnabled
          ? 'bg-amber-50 border-amber-300 shadow-sm'
          : 'bg-slate-50 border-slate-200 hover:border-blue-200'
      }`}
    >
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
              isEnabled
                ? 'bg-amber-500 text-white shadow-sm'
                : 'bg-white text-blue-600 border border-slate-200'
            }`}
          >
            <Icons.Zap size={15} />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs font-extrabold text-gray-800">
                Chế độ Farm AI tự động
              </span>
              {isEnabled && (
                <span className="text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-amber-500 text-white">
                  BẬT
                </span>
              )}
            </div>
            <p className="text-[10px] text-gray-500 leading-snug">
              Tự chơi &amp; gom đề AI vào Kho • Giãn nhịp 5–10s • Băng đạn 2 viên
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={isEnabled}
          aria-label="Bật hoặc tắt chế độ Auto-Farm AI"
          onClick={handleToggleClick}
          disabled={disabled || (!isEnabled && isBankFull)}
          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-amber-400 ${
            isEnabled
              ? 'bg-amber-500'
              : hasApiKey && !isBankFull
                ? 'bg-gray-300 hover:bg-gray-400'
                : 'bg-gray-200 opacity-60 cursor-not-allowed'
          }`}
        >
          <span
            className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
              isEnabled ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </button>
      </div>

      {/* Chi tiết cơ chế an toàn khi đã bật */}
      {isEnabled && (
        <div className="mt-2 pt-2 border-t border-amber-200/80 flex items-center gap-1.5 flex-wrap text-[10px] font-semibold text-amber-900">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white/80 border border-amber-200">
            <Icons.CheckCircle size={11} className="text-emerald-600 shrink-0" />
            Đúng 100% (0% ô nhiễm Lỗi sai)
          </span>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white/80 border border-amber-200">
            <Icons.Database size={11} className="text-indigo-600 shrink-0" />
            Giữ trạng thái Mới tinh
          </span>
        </div>
      )}

      {/* Cảnh báo rõ nếu chưa cấu hình API Key */}
      {!hasApiKey && (
        <div className="mt-1.5 flex items-center gap-1.5 text-[10px] font-semibold text-red-600">
          <Icons.AlertCircle size={12} className="shrink-0" />
          <span>Chưa có API Key — vui lòng nạp Key trước khi bật Farm AI.</span>
        </div>
      )}

      {/* Cảnh báo nếu Kho Đề đã chạm trần bảo vệ */}
      {hasApiKey && isBankFull && (
        <div className="mt-1.5 flex items-center gap-1.5 text-[10px] font-semibold text-amber-700">
          <Icons.AlertCircle size={12} className="shrink-0" />
          <span>
            Kho Đề đã đầy ({bankTotal.toLocaleString()}/{safeCap.toLocaleString()} câu). Hãy xuất hoặc dọn bớt trước khi Farm tiếp.
          </span>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 2. DẢI HUD ĐIỀU KHIỂN AUTO-FARM AI TRONG MÀN CHƠI (HỖ TRỢ HOT-TOGGLE)
// ============================================================================

/**
 * Dải HUD gọn nhẹ đặt trong màn chơi khi đang ở chế độ `AI Tự Sinh`:
 * - Khi `isFarmActive === true`: hiện nhịp trực tiếp, `+X vào Kho`, băng đạn `ammo/2`,
 *   đồng hồ chạy, đếm ngược hồi sinh khi Key dính RPM và nút **`Dừng Farm`** (Hot-Toggle).
 * - Khi `isFarmActive === false` và `showStartPillWhenOff === true`: hiện 1 thanh nút
 *   nhỏ cho phép Hot-Toggle bật Farm giữa ván mà không làm mất đạn AI đang có.
 *
 * @param {{
 *   isFarmActive?: boolean,
 *   farmStats?: AiFarmStats | null,
 *   ammoCount?: number,
 *   maxAmmo?: number,
 *   isQueueFetching?: boolean,
 *   onToggleFarm?: (next: boolean) => void,
 *   onStopFarm?: () => void,
 *   showStartPillWhenOff?: boolean,
 *   disabled?: boolean
 * }} props
 */
export const AiFarmHudBanner = ({
  isFarmActive = false,
  farmStats = null,
  ammoCount = 0,
  maxAmmo = AI_FARM_DEFAULTS.MAX_AMMO,
  isQueueFetching = false,
  onToggleFarm = undefined,
  onStopFarm = undefined,
  showStartPillWhenOff = false,
  disabled = false
}) => {
  const safeAmmo = Math.max(0, Math.floor(Number(ammoCount) || 0));
  const safeMaxAmmo = Math.max(1, Math.floor(Number(maxAmmo) || AI_FARM_DEFAULTS.MAX_AMMO));

  if (!isFarmActive) {
    if (!showStartPillWhenOff || typeof onToggleFarm !== 'function') {
      return null;
    }
    return (
      <div className="w-full px-2.5 sm:px-4 py-1.5 bg-slate-50 border-b border-gray-200 flex items-center justify-between gap-2 shrink-0">
        <span className="text-[11px] font-semibold text-gray-500 flex items-center gap-1.5 min-w-0 truncate">
          <Icons.Sparkles size={13} className="text-blue-500 shrink-0" />
          <span className="truncate">Đang chơi tay chế độ AI Tự Sinh</span>
        </span>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onToggleFarm(true)}
          className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-800 border border-amber-300 text-[11px] font-extrabold transition-all active:scale-95 disabled:opacity-50"
          title="Bật chế độ tự động cày & gom đề AI vào Kho (giữ nguyên băng đạn hiện có)"
        >
          <Icons.Zap size={12} className="shrink-0" />
          <span>Bật Farm AI</span>
        </button>
      </div>
    );
  }

  const phaseInfo = resolveFarmPhaseBadge({
    stats: farmStats,
    ammoCount: safeAmmo,
    maxAmmo: safeMaxAmmo,
    isQueueFetching: Boolean(isQueueFetching)
  });

  const vaultedCount = Math.max(0, Number(farmStats?.vaultedCount) || 0);
  const currentBankCount = Math.max(0, Number(farmStats?.currentBankCount) || 0);
  const bankCap = Math.max(
    1,
    Number(farmStats?.bankCap) || AI_FARM_DEFAULTS.BANK_CAPS.sentence
  );
  const elapsedSec = Math.max(0, Number(farmStats?.elapsedFarmSec) || 0);

  const phasePillClass =
    phaseInfo.tone === 'emerald'
      ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
      : phaseInfo.tone === 'indigo'
        ? 'bg-indigo-100 text-indigo-800 border-indigo-200'
        : 'bg-amber-100 text-amber-900 border-amber-300';

  const handleStopClick = () => {
    if (typeof onStopFarm === 'function') {
      onStopFarm();
    } else if (typeof onToggleFarm === 'function') {
      onToggleFarm(false);
    }
  };

  return (
    <div className="w-full px-2.5 sm:px-4 py-1.5 sm:py-2 bg-amber-50 border-b border-amber-200 flex items-center justify-between gap-2 flex-wrap shrink-0 z-10">
      {/* Trạng thái & pha máy trạng thái */}
      <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap min-w-0">
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-amber-500 text-white text-[10px] sm:text-[11px] font-black tracking-wide shrink-0 shadow-sm">
          <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
          AUTO-FARM AI
        </span>

        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] sm:text-[11px] font-bold tabular-nums whitespace-nowrap ${phasePillClass}`}
        >
          {phaseInfo.tone === 'amber' && (
            <span className="w-2.5 h-2.5 border-2 border-amber-600 border-t-transparent rounded-full animate-spin shrink-0" />
          )}
          <span>{phaseInfo.text}</span>
        </span>
      </div>

      {/* Chỉ số thực tế & Nút Dừng Farm tức thì */}
      <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap ml-auto">
        <span
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white border border-emerald-200 text-emerald-700 text-[10px] sm:text-[11px] font-extrabold tabular-nums whitespace-nowrap"
          title={`Tổng Kho Đề hiện tại: ${currentBankCount.toLocaleString()} / ${bankCap.toLocaleString()} câu`}
        >
          <Icons.Database size={11} className="shrink-0" />
          <span>+{vaultedCount} vào Kho</span>
        </span>

        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white border text-[10px] sm:text-[11px] font-bold tabular-nums whitespace-nowrap ${
            safeAmmo > 0
              ? 'border-blue-200 text-blue-700'
              : 'border-amber-300 text-amber-700'
          }`}
          title="Số viên đạn AI sẵn sàng trong băng (khóa tối đa 2 viên khi Farm)"
        >
          <Icons.Zap size={11} className="shrink-0" />
          <span>
            Đạn {safeAmmo}/{safeMaxAmmo}
          </span>
        </span>

        <span
          className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white border border-amber-200 text-amber-800 text-[11px] font-mono font-bold tabular-nums whitespace-nowrap"
          title="Thời gian chạy Auto-Farm AI trong phiên này"
        >
          <Icons.Clock size={11} className="shrink-0" />
          <span>{formatFarmClock(elapsedSec)}</span>
        </span>

        <button
          type="button"
          onClick={handleStopClick}
          className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[10px] sm:text-[11px] font-extrabold shadow-sm transition-all active:scale-95 whitespace-nowrap"
          title="Dừng Auto-Farm, xả cứng Kho Đề xuống đĩa và chuyển về chơi tay mượt mà"
        >
          <Icons.X size={12} className="shrink-0" />
          <span>Dừng Farm</span>
        </button>
      </div>
    </div>
  );
};

// ============================================================================
// 3. MÀN CHỜ COLD-START AUTO-BOOTSTRAP (KHÔNG RƠI SANG FALLBACK)
// ============================================================================

/**
 * Màn hình chờ chuyên dụng cho pha Cold-Start của `Auto-Farm AI` khi chưa có
 * câu hỏi đầu tiên trên sân (giữ an toàn tuyệt đối 0% Fallback và tự kéo Viên #1
 * lên sân ngay khoảnh khắc băng đạn có đạn).
 *
 * @param {{
 *   farmStats?: AiFarmStats | null,
 *   ammoCount?: number,
 *   maxAmmo?: number,
 *   isQueueFetching?: boolean,
 *   levelLabel?: string,
 *   onStopFarm?: () => void,
 *   onBack?: () => void
 * }} props
 */
export const AiFarmColdStartScreen = ({
  farmStats = null,
  ammoCount = 0,
  maxAmmo = AI_FARM_DEFAULTS.MAX_AMMO,
  isQueueFetching = true,
  levelLabel = '',
  onStopFarm = undefined,
  onBack = undefined
}) => {
  const backoffSec = Math.max(0, Number(farmStats?.backoffSec) || 0);
  const elapsedSec = Math.max(0, Number(farmStats?.elapsedFarmSec) || 0);
  const vaultedCount = Math.max(0, Number(farmStats?.vaultedCount) || 0);
  const safeAmmo = Math.max(0, Math.floor(Number(ammoCount) || 0));
  const safeMaxAmmo = Math.max(
    1,
    Math.floor(Number(maxAmmo) || AI_FARM_DEFAULTS.MAX_AMMO)
  );

  return (
    <div className="w-full h-full bg-gray-50 flex flex-col items-center justify-center p-4 sm:p-6 animate-in fade-in">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-xl border-2 border-amber-200 p-6 sm:p-7 flex flex-col items-center text-center gap-4">
        <div className="w-16 h-16 rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center shadow-inner relative">
          <Icons.Zap size={32} className="animate-pulse" />
          <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-white border-2 border-amber-400 flex items-center justify-center">
            <span className="w-2.5 h-2.5 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
          </span>
        </div>

        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-black uppercase tracking-wider">
            Auto-Farm AI {levelLabel ? `• ${levelLabel}` : ''}
          </div>
          <h3 className="text-lg sm:text-xl font-black text-gray-800 pt-1">
            {backoffSec > 0
              ? `Đang chờ hồi Key / Mạng (${backoffSec}s)...`
              : 'Đang đúc câu hỏi AI đầu tiên...'}
          </h3>
          <p className="text-xs sm:text-sm text-gray-500 leading-relaxed">
            {backoffSec > 0
              ? 'Free Key Pool tạm chạm hạn mức tốc độ. Hệ thống sẽ tự động thử lại và lên câu ngay khi có đạn mới.'
              : 'Viên #1 sẽ tự động lên màn hình ngay khi AI trả về (tuyệt đối không dùng dữ liệu dự phòng).'}
          </p>
        </div>

        <div className="w-full grid grid-cols-3 gap-2 text-center">
          <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-[10px] font-bold text-gray-400 uppercase">
              Băng đạn
            </div>
            <div className="text-sm font-black text-blue-700 tabular-nums mt-0.5">
              {safeAmmo}/{safeMaxAmmo}
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-[10px] font-bold text-gray-400 uppercase">
              Đã vào Kho
            </div>
            <div className="text-sm font-black text-emerald-700 tabular-nums mt-0.5">
              +{vaultedCount}
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-[10px] font-bold text-gray-400 uppercase">
              Thời gian
            </div>
            <div className="text-sm font-mono font-black text-amber-700 tabular-nums mt-0.5">
              {formatFarmClock(elapsedSec)}
            </div>
          </div>
        </div>

        {isQueueFetching && backoffSec === 0 && (
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-indigo-600 bg-indigo-50 border border-indigo-100 px-3 py-1.5 rounded-full">
            <span className="w-3 h-3 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
            <span>Đang kết nối Gemini AI...</span>
          </div>
        )}

        <div className="w-full flex gap-2.5 pt-2">
          {typeof onBack === 'function' && (
            <button
              type="button"
              onClick={onBack}
              className="flex-1 py-2.5 px-3 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs sm:text-sm font-bold transition-colors flex items-center justify-center gap-1"
            >
              <Icons.ChevronLeft size={16} /> Quay lại
            </button>
          )}
          {typeof onStopFarm === 'function' && (
            <button
              type="button"
              onClick={onStopFarm}
              className="flex-1 py-2.5 px-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs sm:text-sm font-bold shadow-md transition-colors flex items-center justify-center gap-1"
            >
              <Icons.X size={16} /> Dừng Farm
            </button>
          )}
        </div>
      </div>
    </div>
  );
};