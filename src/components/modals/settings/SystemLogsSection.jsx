// ============================================================================
// FILE 37d/95: src/components/modals/settings/SystemLogsSection.jsx
// NGUỒN GỐC: Tầng 4 - SettingsModal Sub-Module (Sóng 3B — Token, Logs & Reset)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 10/12/2026 - 07:05 (GMT+7)
// NHIỆM VỤ: Chuyên trách 4 khu vực quản trị hệ thống của SettingsModal:
//           1. Thẻ thống kê API Key Pool (`KeyPoolStatsBanner`).
//           2. Bộ đếm Tổng Token đã dùng + nút đặt lại xác nhận 2 bước an toàn
//              (ghi qua `Utils.safeLocalStorageSet`, diệt Radar R05).
//           3. Hộp đen Nhật ký hệ thống (`systemLogs`) dạng accordion có tách
//              phần `Technical Detail` & nút Xóa nhật ký.
//           4. Nút Làm mới Ngân hàng đề AI (xác nhận 2 bước, hủy debounce RAM
//              `AiMemoryManager.clear()` trước khi xóa LocalStorage — diệt F20)
//              và nút Reset Cài đặt / Dữ liệu (`onResetData`).
//           Tự động dọn sạch mọi timer khi đóng Modal hoặc unmount, bảo toàn
//           100% chuẩn 0/0/0/0 Radar Audit & 0 lỗi tsc.
// ============================================================================

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Icons } from '../../common/Icons';
import { Utils } from '../../../utils/helpers';
import { AiMemoryManager } from '../../../utils/memoryManager';
import { getSettingsTheme, safeStorageRemove } from './settingsConstants';

/**
 * Thẻ hiển thị nhanh thống kê API Key Pool & API Key đang kích hoạt
 * @param {Object} props
 * @param {{ count?: number, active?: string }} [props.keyStats]
 */
export const KeyPoolStatsBanner = ({
  keyStats = { count: 0, active: 'Chưa có' }
}) => {
  const safeCount =
    Number.isFinite(Number(keyStats?.count)) && Number(keyStats?.count) > 0
      ? Math.floor(Number(keyStats?.count))
      : 0;
  const safeActive =
    typeof keyStats?.active === 'string' && keyStats.active.trim()
      ? keyStats.active
      : 'Chưa có';

  return (
    <div className="bg-purple-50 p-3 rounded-lg border border-purple-100 flex justify-between items-center text-xs">
      <div className="flex flex-col">
        <span className="font-bold text-purple-700">API Key Pool:</span>
        <span className="text-purple-600 font-mono">
          Đã nạp: {safeCount} keys
        </span>
      </div>
      <div className="flex flex-col text-right">
        <span className="font-bold text-purple-700">Key đang dùng:</span>
        <span className="text-green-600 font-mono font-bold bg-white px-2 rounded border border-purple-100">
          {safeActive}
        </span>
      </div>
    </div>
  );
};

/**
 * Khu vực Bộ đếm Token, Hộp đen Nhật ký hệ thống & Nút Làm mới/Reset
 * @param {Object} props
 * @param {boolean} [props.isOpen]
 * @param {number} [props.localTotalTokens]
 * @param {((val: number) => void) | undefined} [props.onTokensChange]
 * @param {((val?: number) => void) | undefined} [props.onResetTokens]
 * @param {any[]} [props.systemLogs]
 * @param {(() => void) | undefined} [props.onClearLogs]
 * @param {(() => void) | undefined} [props.onResetData]
 * @param {string} [props.mainColor]
 * @param {((key: string) => string) | undefined} [props.t]
 * @param {((msg: string, type?: string) => void) | undefined} [props.notify]
 */
export const SystemLogsSection = ({
  isOpen = true,
  localTotalTokens = 0,
  onTokensChange = undefined,
  onResetTokens = undefined,
  systemLogs = [],
  onClearLogs = undefined,
  onResetData = undefined,
  mainColor = 'sky',
  t = (k) => k,
  notify = undefined
}) => {
  const [showLogs, setShowLogs] = useState(false);
  const [confirmAiReset, setConfirmAiReset] = useState(false);
  const [confirmTokenReset, setConfirmTokenReset] = useState(false);

  const aiResetTimerRef = useRef(
    /** @type {ReturnType<typeof setTimeout> | null} */ (null)
  );
  const tokenResetTimerRef = useRef(
    /** @type {ReturnType<typeof setTimeout> | null} */ (null)
  );
  const reloadTimerRef = useRef(
    /** @type {ReturnType<typeof setTimeout> | null} */ (null)
  );

  const theme = getSettingsTheme(mainColor);
  const safeSystemLogs = Array.isArray(systemLogs) ? systemLogs : [];
  const safeTokens =
    Number.isFinite(Number(localTotalTokens)) && Number(localTotalTokens) > 0
      ? Math.floor(Number(localTotalTokens))
      : 0;

  /**
   * Hiển thị thông báo an toàn ưu tiên prop `notify` -> fallback `globalShowToast`
   * @param {string} msg
   * @param {string} [type]
   */
  const safeNotify = useCallback(
    (msg, type = 'warning') => {
      if (typeof notify === 'function') {
        notify(msg, type);
        return;
      }
      if (
        typeof window !== 'undefined' &&
        typeof /** @type {any} */ (window).globalShowToast === 'function'
      ) {
        /** @type {any} */ (window).globalShowToast(msg, type);
      } else {
        console.warn(`[Toast - ${type}]:`, msg);
      }
    },
    [notify]
  );

  /**
   * Dọn sạch toàn bộ bộ hẹn giờ xác nhận & tải lại trang
   */
  const cleanupTimers = useCallback(() => {
    if (aiResetTimerRef.current) {
      clearTimeout(aiResetTimerRef.current);
      aiResetTimerRef.current = null;
    }
    if (tokenResetTimerRef.current) {
      clearTimeout(tokenResetTimerRef.current);
      tokenResetTimerRef.current = null;
    }
    if (reloadTimerRef.current) {
      clearTimeout(reloadTimerRef.current);
      reloadTimerRef.current = null;
    }
  }, []);

  // Dọn tài nguyên khi đóng Modal hoặc khi unmount
  useEffect(() => {
    if (!isOpen) {
      cleanupTimers();
      setConfirmAiReset(false);
      setConfirmTokenReset(false);
    }
  }, [isOpen, cleanupTimers]);

  useEffect(() => {
    return () => {
      cleanupTimers();
    };
  }, [cleanupTimers]);

  /**
   * Đặt lại bộ đếm Token theo cơ chế xác nhận 2 bước an toàn
   */
  const handleResetTokens = () => {
    if (!confirmTokenReset) {
      setConfirmTokenReset(true);
      if (tokenResetTimerRef.current) clearTimeout(tokenResetTimerRef.current);
      tokenResetTimerRef.current = setTimeout(() => {
        setConfirmTokenReset(false);
        tokenResetTimerRef.current = null;
      }, 3500);
      return;
    }

    if (tokenResetTimerRef.current) {
      clearTimeout(tokenResetTimerRef.current);
      tokenResetTimerRef.current = null;
    }

    // Diệt 1/1 HIGH Radar (R05): Ghi an toàn qua Utils.safeLocalStorageSet
    Utils?.safeLocalStorageSet?.('fc_total_tokens', '0');
    if (typeof onTokensChange === 'function') onTokensChange(0);
    setConfirmTokenReset(false);
    if (typeof onResetTokens === 'function') onResetTokens(0);
    safeNotify('Đã đặt lại bộ đếm Token', 'success');
  };

  /**
   * Làm mới Ngân hàng đề AI (xác nhận 2 bước, dọn RAM AiMemoryManager trước Storage)
   */
  const handleResetAIBank = () => {
    if (!confirmAiReset) {
      setConfirmAiReset(true);
      safeNotify('Nhấn lần nữa để xác nhận làm mới Ngân hàng đề AI!', 'warning');
      if (aiResetTimerRef.current) clearTimeout(aiResetTimerRef.current);
      aiResetTimerRef.current = setTimeout(() => {
        setConfirmAiReset(false);
        aiResetTimerRef.current = null;
      }, 4000);
      return;
    }

    if (aiResetTimerRef.current) {
      clearTimeout(aiResetTimerRef.current);
      aiResetTimerRef.current = null;
    }

    // Diệt F20 & S21: Hủy timer debounce 3s & xóa RAM buffer của AiMemoryManager trước
    try {
      if (AiMemoryManager && typeof AiMemoryManager.clear === 'function') {
        AiMemoryManager.clear();
      }
    } catch {
      // Tiếp tục dọn sạch localStorage
    }

    safeStorageRemove('fc_ai_memory_en');
    safeStorageRemove('fc_ai_memory_zh');
    safeStorageRemove('fc_ai_memory');
    safeStorageRemove('fc_match_history');
    setConfirmAiReset(false);

    safeNotify('Đã làm mới! Hệ thống đang tải lại...', 'success');
    if (reloadTimerRef.current) clearTimeout(reloadTimerRef.current);
    reloadTimerRef.current = setTimeout(() => {
      reloadTimerRef.current = null;
      if (typeof window !== 'undefined') {
        window.location.reload();
      }
    }, 500);
  };

  return (
    <div className="space-y-4">
      {/* Bộ đếm Token */}
      <div className="bg-gray-100 p-3 rounded-lg flex justify-between items-center text-xs text-gray-500 font-mono mt-4">
        <span>Tổng Token đã dùng:</span>
        <div className="flex items-center gap-2">
          <span className={`font-bold ${theme.tokenText}`}>
            {safeTokens.toLocaleString()}
          </span>
          <button
            type="button"
            onClick={handleResetTokens}
            className={`px-2 py-1 rounded transition-colors flex items-center gap-1 ${
              confirmTokenReset
                ? 'bg-red-500 text-white font-bold animate-pulse'
                : 'text-gray-400 hover:text-red-500 hover:bg-gray-200'
            }`}
            title="Đặt lại bộ đếm Token"
            aria-label="Đặt lại bộ đếm Token"
          >
            <Icons.RotateCcw size={14} />
            {confirmTokenReset && (
              <span className="text-[10px]">Xác nhận?</span>
            )}
          </button>
        </div>
      </div>

      {/* Hộp đen sự kiện (System Logs) */}
      <div className="mt-4 border border-gray-200 rounded-lg overflow-hidden">
        <button
          type="button"
          aria-expanded={showLogs}
          onClick={() => setShowLogs((prev) => !prev)}
          className="w-full bg-gray-50 p-3 flex justify-between items-center hover:bg-gray-100 transition-colors"
        >
          <div className="flex items-center gap-2 text-gray-700 font-bold text-sm">
            <Icons.AlertCircle size={16} className="text-gray-500" /> Nhật ký hệ
            thống ({safeSystemLogs.length})
          </div>
          <Icons.ChevronDown
            size={16}
            className={`text-gray-400 transition-transform ${
              showLogs ? 'rotate-180' : ''
            }`}
          />
        </button>
        {showLogs && (
          <div className="p-3 bg-white border-t border-gray-200">
            {safeSystemLogs.length > 0 ? (
              <div>
                <div className="max-h-60 overflow-y-auto custom-scrollbar space-y-2 mb-3 pr-1">
                  {safeSystemLogs.map((log, idx) => {
                    const rawMsg =
                      typeof log?.message === 'string' && log.message
                        ? log.message
                        : 'Unknown Error';
                    const parts = rawMsg.split(' | Detail: ');
                    const mainMsg = parts[0];
                    const detailMsg = parts.slice(1).join(' | Detail: ');
                    return (
                      <div
                        key={log?.id ?? `log_${idx}`}
                        className={`p-2.5 rounded-lg border text-xs flex gap-2 items-start ${
                          log?.type === 'error'
                            ? 'bg-red-50 border-red-100 text-red-700'
                            : 'bg-orange-50 border-orange-100 text-orange-700'
                        }`}
                      >
                        <div className="mt-0.5 shrink-0">
                          {log?.type === 'error' ? (
                            <Icons.X size={14} className="text-red-500" />
                          ) : (
                            <Icons.AlertCircle
                              size={14}
                              className="text-orange-500"
                            />
                          )}
                        </div>
                        <div className="flex flex-col gap-1 w-full overflow-hidden">
                          <span className="font-mono text-[9px] opacity-70 tracking-widest">
                            {log?.timeStr || ''}
                          </span>
                          <span className="font-bold break-words leading-tight">
                            {mainMsg}
                          </span>
                          {detailMsg && (
                            <div className="mt-1 p-2 bg-white/60 rounded border border-red-200/50 text-[10px] font-mono break-all text-red-900/80 shadow-inner">
                              <span className="font-bold text-red-600 mb-0.5 block uppercase tracking-wider">
                                Technical Detail:
                              </span>
                              {detailMsg}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (typeof onClearLogs === 'function') onClearLogs();
                  }}
                  className="w-full py-2.5 bg-gray-100 text-gray-600 hover:bg-red-50 hover:text-red-600 rounded-lg text-xs font-bold transition-colors flex items-center justify-center gap-1.5 active:scale-95 shadow-sm"
                >
                  <Icons.Trash2 size={16} /> Xóa nhật ký
                </button>
              </div>
            ) : (
              <div className="text-center py-6 text-xs text-gray-400 italic">
                Nhật ký trống. Hệ thống đang hoạt động ổn định.
              </div>
            )}
          </div>
        )}
      </div>

      {/* Nút Làm mới Ngân hàng AI & Reset Cài đặt */}
      <div className="mt-4 space-y-2">
        <button
          type="button"
          onClick={handleResetAIBank}
          className={`w-full p-3 rounded flex items-center justify-center gap-2 transition-colors font-bold ${
            confirmAiReset
              ? 'bg-orange-500 text-white border border-orange-600 animate-pulse'
              : theme.aiResetBtn
          }`}
          title="Xóa bộ nhớ đệm để AI ra đề lại từ đầu"
        >
          <Icons.RefreshCw size={16} />{' '}
          {confirmAiReset
            ? 'Nhấn lần nữa để xác nhận xóa trí nhớ AI!'
            : 'Làm mới Ngân hàng đề AI'}
        </button>
        <button
          type="button"
          onClick={() => {
            if (typeof onResetData === 'function') onResetData();
          }}
          className="w-full p-3 text-red-600 border border-red-200 rounded flex items-center justify-center gap-2 hover:bg-red-50 transition-colors"
        >
          <Icons.Trash2 size={16} /> {t('resetData')}
        </button>
      </div>
    </div>
  );
};

export default SystemLogsSection;