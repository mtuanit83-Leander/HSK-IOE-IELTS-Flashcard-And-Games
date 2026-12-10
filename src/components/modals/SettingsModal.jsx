// ============================================================================
// FILE 37/95: src/components/modals/SettingsModal.jsx
// NGUỒN GỐC: tang_4.js (Block 4.2) — Thin Facade (Sóng 3B)
// PHIÊN BẢN: Ver 2.1
// NGÀY GIỜ NÂNG CẤP: 10/12/2026 - 22:17 (GMT+7)
// NHIỆM VỤ: Vỏ Facade mỏng của Modal Cài đặt Toàn Hệ thống (`SettingsModal`).
//           Tái cấu trúc Sóng 3B lắp ráp 4 mô-đun chuyên biệt trong
//           `src/components/modals/settings/`:
//           - `settingsConstants.js`: Bảng màu tĩnh, hằng số & helper thuần.
//           - `AudioSettingsSection.jsx`: Giọng Hệ thống EN/ZH, Phát nền
//             Ver 2.0 Phương án 1, Diagnostic Probe & 4 thanh trượt Auto-Play.
//           - `PlaybackDisplaySection.jsx`: Ngôn ngữ UI, SRS, Phông & Cỡ chữ.
//           - `SystemLogsSection.jsx`: Thống kê API Key Pool, Token, Logs & Reset.
//           Nâng cấp Ver 2.1 (Chốt Phương án B — Sạch 0 lỗi tsc & StrictMode):
//           1. Truyền đủ 3 tham số cho `resolveActiveBgVoiceId` (diệt ts(2554))
//              và truyền khớp 17/17 Props xuống `AudioSettingsSection` (diệt
//              ts(2322)).
//           2. Áp dụng `localSettingsRef` đồng bộ 3 điểm (`useEffect`,
//              `handleCancel`, `applySettingsPatch`) và tách `onUpdate` ra ngoài
//              updater `setLocalSettings` để diệt lỗi React 18 StrictMode &
//              Lost Update; `handleSave` đọc trực tiếp từ `localSettingsRef`.
//           3. Khôi phục `handleSystemVoiceChange` (ghi kép `selectedVoice`
//              tương thích ngược) & `handleBgVoiceChange`.
//           Giữ nguyên 100% hợp đồng Props Ver 1.2, sạch 0/0/0/0 Radar Audit.
// ============================================================================

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Icons } from '../common/Icons';
import {
  getSettingsTheme,
  getPointerCoords,
  readKeyPoolStats,
  readSavedTotalTokens,
  getVoiceOptionsForLang,
  resolveActiveSystemVoiceName,
  getBgVoicePresetsForLang,
  resolveActiveBgVoiceId
} from './settings/settingsConstants';
import { AudioSettingsSection } from './settings/AudioSettingsSection';
import { PlaybackDisplaySection } from './settings/PlaybackDisplaySection';
import {
  KeyPoolStatsBanner,
  SystemLogsSection
} from './settings/SystemLogsSection';

/**
 * @typedef {Object} BgAudioProbeResult
 * @property {boolean} ok
 * @property {'worker' | 'mp3' | 'system' | 'failed' | 'muted'} mode
 * @property {string} providerLabel
 * @property {number} durationMs
 * @property {string} errorReason
 * @property {boolean} canRunLocked
 */

/**
 * Modal Cài đặt Toàn Hệ thống (SettingsModal — Thin Facade Ver 2.1)
 * @param {Object} props
 * @param {boolean} props.isOpen
 * @param {(() => void) | undefined} [props.onClose]
 * @param {((settings: Record<string, any>) => void) | undefined} [props.onApply]
 * @param {Record<string, any>} [props.initialSettings]
 * @param {any[]} [props.voices]
 * @param {((text: string, rate?: number, voice?: any) => void) | undefined} [props.testSpeak]
 * @param {((text?: string, rate?: number, workerUrl?: string, bgVoiceId?: string) => Promise<BgAudioProbeResult | void> | void) | undefined} [props.onTestBackgroundAudio]
 * @param {(() => void) | undefined} [props.onResetData]
 * @param {string} [props.currentLang]
 * @param {((key: string) => string) | undefined} [props.t]
 * @param {string} [props.uiLang]
 * @param {((lang: string) => void) | undefined} [props.setUiLang]
 * @param {string} [props.mainColor]
 * @param {(() => void) | undefined} [props.onDone]
 * @param {((settings: Record<string, any>) => void) | undefined} [props.onUpdate]
 * @param {number} [props.totalTokens]
 * @param {((val?: number) => void) | undefined} [props.onResetTokens]
 * @param {any[]} [props.systemLogs]
 * @param {(() => void) | undefined} [props.onClearLogs]
 * @param {((msg: string, type?: string) => void) | undefined} [props.showToast]
 */
export const SettingsModal = ({
  isOpen,
  onClose = undefined,
  onApply = undefined,
  initialSettings = {},
  voices = [],
  testSpeak = undefined,
  onTestBackgroundAudio = undefined,
  onResetData = undefined,
  currentLang = 'en',
  t = (k) => k,
  uiLang = 'en',
  setUiLang = undefined,
  mainColor = 'sky',
  onDone = undefined,
  onUpdate = undefined,
  totalTokens = 0,
  onResetTokens = undefined,
  systemLogs = [],
  onClearLogs = undefined,
  showToast = undefined
}) => {
  const [localSettings, setLocalSettings] = useState(
    /** @type {Record<string, any>} */ ({ ...(initialSettings || {}) })
  );
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [keyStats, setKeyStats] = useState({ count: 0, active: 'Chưa có' });
  const [localTotalTokens, setLocalTotalTokens] = useState(
    Number.isFinite(Number(totalTokens)) && Number(totalTokens) > 0
      ? Math.floor(Number(totalTokens))
      : 0
  );

  // Ref giữ bản ghi cài đặt mới nhất đồng bộ tức thì (diệt lỗi React 18 StrictMode & Lost Update)
  const localSettingsRef = useRef(
    /** @type {Record<string, any>} */ ({ ...(initialSettings || {}) })
  );

  // Refs quản lý ảnh chụp gốc cho nút Cancel (Diệt F18 & S17) và kéo thả an toàn (Diệt F19 & S19)
  const prevIsOpenRef = useRef(false);
  const originalSettingsRef = useRef(
    /** @type {Record<string, any>} */ ({ ...(initialSettings || {}) })
  );
  const originalUiLangRef = useRef(uiLang);
  const modalBoxRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const backdropMouseDownRef = useRef(false);
  const dragRef = useRef({
    isDragging: false,
    startX: 0,
    startY: 0,
    initialX: 0,
    initialY: 0
  });
  const dragCleanupRef = useRef(/** @type {(() => void) | null} */ (null));
  const handleCancelRef = useRef(/** @type {() => void} */ (() => {}));

  const theme = getSettingsTheme(mainColor);
  const safeT = typeof t === 'function' ? t : (/** @type {string} */ k) => k;

  /** @type {'en' | 'zh'} */
  const targetLang = currentLang === 'zh' ? 'zh' : 'en';
  const langLabel = targetLang === 'zh' ? 'Tiếng Trung (ZH)' : 'Tiếng Anh (EN)';
  const sysVoiceKey =
    targetLang === 'zh' ? 'selectedVoice_zh' : 'selectedVoice_en';
  const bgVoiceKey = targetLang === 'zh' ? 'bgVoice_zh' : 'bgVoice_en';

  const safeVoices = Array.isArray(voices) ? voices : [];
  const voiceOptions = getVoiceOptionsForLang(safeVoices, targetLang);
  const activeSystemVoiceName = resolveActiveSystemVoiceName(
    localSettings,
    targetLang,
    voiceOptions
  );
  const bgVoicePresets = getBgVoicePresetsForLang(targetLang);
  const activeBgVoiceId = resolveActiveBgVoiceId(
    localSettings,
    targetLang,
    bgVoicePresets
  );
  const safeRate =
    Number.isFinite(Number(localSettings.rate)) &&
    Number(localSettings.rate) > 0
      ? Number(localSettings.rate)
      : 0.8;

  // Helper hiển thị Toast ưu tiên prop showToast -> fallback globalShowToast
  const notify = useCallback(
    (msg, type = 'warning') => {
      if (typeof showToast === 'function') {
        showToast(msg, type);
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
    [showToast]
  );

  // Dọn sạch toàn bộ Drag Listeners (Diệt F19)
  const cleanupDragListeners = useCallback(() => {
    if (dragCleanupRef.current) {
      dragCleanupRef.current();
      dragCleanupRef.current = null;
    }
    dragRef.current.isDragging = false;
  }, []);

  // Dọn tài nguyên tuyệt đối khi unmount
  useEffect(() => {
    return () => {
      cleanupDragListeners();
    };
  }, [cleanupDragListeners]);

  // Đồng bộ localSettings & localSettingsRef khi mở hoặc khi initialSettings đổi từ ngoài
  useEffect(() => {
    if (isOpen) {
      const nextInitial = { ...(initialSettings || {}) };
      localSettingsRef.current = nextInitial;
      setLocalSettings(nextInitial);
    }
  }, [isOpen, initialSettings]);

  // Đồng bộ bộ đếm Token theo prop cha
  useEffect(() => {
    const safePropTokens = Number(totalTokens);
    setLocalTotalTokens(
      Number.isFinite(safePropTokens) && safePropTokens > 0
        ? Math.floor(safePropTokens)
        : 0
    );
  }, [totalTokens]);

  // Chụp ảnh cấu hình gốc & nạp thống kê mỗi khi mở Modal (Diệt F18, S17, F21)
  useEffect(() => {
    const wasOpen = prevIsOpenRef.current;
    prevIsOpenRef.current = Boolean(isOpen);

    if (isOpen && !wasOpen) {
      const initialSnapshot = { ...(initialSettings || {}) };
      originalSettingsRef.current = initialSnapshot;
      localSettingsRef.current = initialSnapshot;
      originalUiLangRef.current = uiLang;
      backdropMouseDownRef.current = false;
      setPosition({ x: 0, y: 0 });
      setKeyStats(readKeyPoolStats());
      setLocalTotalTokens(readSavedTotalTokens(totalTokens));
    } else if (!isOpen && wasOpen) {
      backdropMouseDownRef.current = false;
      cleanupDragListeners();
    }
  }, [isOpen, initialSettings, uiLang, totalTokens, cleanupDragListeners]);

  /**
   * Cập nhật 1 hoặc nhiều thuộc tính cài đặt & phát ra cha bên ngoài state updater
   * (An toàn 100% React 18 StrictMode và chống Lost Update bằng localSettingsRef)
   * @param {Record<string, any>} patch
   */
  const applySettingsPatch = useCallback(
    (patch) => {
      const nextSettings = { ...localSettingsRef.current, ...patch };
      localSettingsRef.current = nextSettings;
      setLocalSettings(nextSettings);
      if (typeof onUpdate === 'function') onUpdate(nextSettings);
    },
    [onUpdate]
  );

  /**
   * Cập nhật 1 thuộc tính cài đặt & phát trực tiếp ra cha để xem trước
   * @param {string} key
   * @param {any} value
   */
  const handleChange = useCallback(
    (key, value) => {
      applySettingsPatch({ [key]: value });
    },
    [applySettingsPatch]
  );

  /**
   * Đổi Giọng Hệ thống riêng cho ngôn ngữ đang học (ghi kép `selectedVoice` tương thích ngược)
   * @param {string} voiceName
   */
  const handleSystemVoiceChange = useCallback(
    (voiceName) => {
      applySettingsPatch({
        [sysVoiceKey]: voiceName,
        selectedVoice: voiceName
      });
    },
    [applySettingsPatch, sysVoiceKey]
  );

  /**
   * Đổi Giọng Phát nền cố định cho ngôn ngữ đang học (Phương án 1)
   * @param {string} nextBgVoiceId
   */
  const handleBgVoiceChange = useCallback(
    (nextBgVoiceId) => {
      applySettingsPatch({ [bgVoiceKey]: nextBgVoiceId });
    },
    [applySettingsPatch, bgVoiceKey]
  );

  // Hoàn tác chính xác về ảnh chụp của phiên mở hiện tại (gồm cả uiLang) (Diệt F18 & S17)
  const handleCancel = useCallback(() => {
    cleanupDragListeners();
    const snapshot = { ...originalSettingsRef.current };
    localSettingsRef.current = snapshot;
    setLocalSettings(snapshot);
    if (typeof onUpdate === 'function') onUpdate(snapshot);
    if (
      typeof setUiLang === 'function' &&
      originalUiLangRef.current &&
      originalUiLangRef.current !== uiLang
    ) {
      setUiLang(originalUiLangRef.current);
    }
    if (typeof onClose === 'function') onClose();
  }, [cleanupDragListeners, onUpdate, setUiLang, uiLang, onClose]);

  handleCancelRef.current = handleCancel;

  /**
   * Lưu cấu hình chuẩn hóa từ bản mới nhất trong `localSettingsRef`
   * (trim URL Worker, bảo toàn giọng tách biệt EN/ZH & phát nền)
   */
  const handleSave = () => {
    cleanupDragListeners();
    const latestSettings = localSettingsRef.current;
    const cleanWorkerUrl =
      typeof latestSettings.bgTtsWorkerUrl === 'string'
        ? latestSettings.bgTtsWorkerUrl.trim()
        : '';
    const resolvedSysVoiceName = resolveActiveSystemVoiceName(
      latestSettings,
      targetLang,
      voiceOptions
    );
    const resolvedBgVoiceId = resolveActiveBgVoiceId(
      latestSettings,
      targetLang,
      bgVoicePresets
    );

    const finalizedSettings = {
      ...latestSettings,
      backgroundAudioMode: true,
      autoReadBackExample: Boolean(latestSettings.autoReadBackExample),
      bgTtsWorkerUrl: cleanWorkerUrl,
      [sysVoiceKey]: resolvedSysVoiceName,
      [bgVoiceKey]: resolvedBgVoiceId
    };

    localSettingsRef.current = finalizedSettings;
    setLocalSettings(finalizedSettings);
    if (typeof onUpdate === 'function') onUpdate(finalizedSettings);
    if (typeof onDone === 'function') onDone();
    else if (typeof onApply === 'function') onApply(finalizedSettings);
    else if (typeof onClose === 'function') onClose();
  };

  // Hỗ trợ đóng Modal bằng phím Escape (bảo vệ bộ gõ IME Tiếng Trung/Việt) (Diệt S20)
  useEffect(() => {
    if (!isOpen) return undefined;
    /** @param {KeyboardEvent} e */
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !e.isComposing) {
        e.stopPropagation();
        handleCancelRef.current();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  /**
   * Kéo thả hộp thoại có giới hạn khung nhìn & tự dọn sạch Listener (Diệt F19 & S19)
   * @param {React.MouseEvent<HTMLDivElement> | React.TouchEvent<HTMLDivElement>} e
   */
  const handleDragStart = (e) => {
    if (
      e.type === 'mousedown' &&
      /** @type {React.MouseEvent} */ (e).button !== 0
    ) {
      return;
    }
    const startCoords = getPointerCoords(e);
    if (!startCoords) return;

    if (dragCleanupRef.current) {
      dragCleanupRef.current();
      dragCleanupRef.current = null;
    }

    dragRef.current = {
      isDragging: true,
      startX: startCoords.x,
      startY: startCoords.y,
      initialX: position.x,
      initialY: position.y
    };

    /** @param {MouseEvent | TouchEvent} ev */
    const move = (ev) => {
      if (!dragRef.current.isDragging) return;
      if (ev.cancelable) ev.preventDefault();
      const coords = getPointerCoords(ev);
      if (!coords) return;

      const rawX =
        dragRef.current.initialX + (coords.x - dragRef.current.startX);
      const rawY =
        dragRef.current.initialY + (coords.y - dragRef.current.startY);

      const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
      const boxRect = modalBoxRef.current?.getBoundingClientRect();
      const boxW = boxRect?.width || Math.min(448, vw - 32);
      const boxH = boxRect?.height || Math.min(600, vh * 0.9);

      const maxX = Math.max(40, (vw + boxW) / 2 - 80);
      const minY = Math.min(0, -(vh - boxH) / 2 + 8);
      const maxY = Math.max(40, (vh + boxH) / 2 - 72);

      setPosition({
        x: Math.min(maxX, Math.max(-maxX, rawX)),
        y: Math.min(maxY, Math.max(minY, rawY))
      });
    };

    const up = () => {
      dragRef.current.isDragging = false;
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      document.removeEventListener('touchmove', move);
      document.removeEventListener('touchend', up);
      document.removeEventListener('touchcancel', up);
      dragCleanupRef.current = null;
    };

    dragCleanupRef.current = up;
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
    document.addEventListener('touchmove', move, { passive: false });
    document.addEventListener('touchend', up);
    document.addEventListener('touchcancel', up);
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      {/* Backdrop 2 nhịp chống đóng nhầm khi kéo thanh trượt hoặc bôi đen văn bản */}
      <div
        className="absolute inset-0 bg-black/30 backdrop-blur-[1px]"
        onMouseDown={(e) => {
          backdropMouseDownRef.current =
            e.button === 0 && e.target === e.currentTarget;
        }}
        onClick={(e) => {
          const shouldClose =
            backdropMouseDownRef.current && e.target === e.currentTarget;
          backdropMouseDownRef.current = false;
          if (shouldClose) handleCancel();
        }}
      ></div>

      <div
        ref={modalBoxRef}
        className="bg-white/95 backdrop-blur-md shadow-2xl w-full max-w-md max-h-[90vh] flex flex-col z-10 overflow-hidden rounded-xl border border-gray-200 transition-transform duration-75 ease-out"
        style={{ transform: `translate(${position.x}px, ${position.y}px)` }}
      >
        {/* Header kéo thả kèm nút đóng X chuẩn A11y (Diệt S20) */}
        <div
          className="flex justify-between items-center p-4 border-b bg-gray-50/80 cursor-move select-none active:bg-gray-100 transition-colors"
          onMouseDown={handleDragStart}
          onTouchStart={handleDragStart}
        >
          <h2
            id="settings-modal-title"
            className="text-xl font-bold flex items-center gap-2 pointer-events-none text-gray-700"
          >
            <Icons.Settings size={20} className="text-gray-500" />{' '}
            {safeT('settingsTitle')}
          </h2>
          <button
            type="button"
            onMouseDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onClick={handleCancel}
            aria-label="Đóng"
            className="text-gray-400 hover:text-gray-700 p-1 rounded transition-colors cursor-pointer"
          >
            <Icons.X size={20} />
          </button>
        </div>

        {/* Nội dung cuộn lắp ráp 4 mô-đun con */}
        <div className="p-6 space-y-6 overflow-y-auto custom-scrollbar flex-1">
          <KeyPoolStatsBanner keyStats={keyStats} />

          <PlaybackDisplaySection
            localSettings={localSettings}
            onChange={handleChange}
            uiLang={uiLang}
            setUiLang={setUiLang}
            mainColor={mainColor}
            t={safeT}
          />

          <AudioSettingsSection
            localSettings={localSettings}
            targetLang={targetLang}
            langLabel={langLabel}
            safeVoices={safeVoices}
            voiceOptions={voiceOptions}
            activeSystemVoiceName={activeSystemVoiceName}
            bgVoicePresets={bgVoicePresets}
            activeBgVoiceId={activeBgVoiceId}
            safeRate={safeRate}
            mainColor={mainColor}
            t={safeT}
            onChange={handleChange}
            onSystemVoiceChange={handleSystemVoiceChange}
            onBgVoiceChange={handleBgVoiceChange}
            testSpeak={testSpeak}
            onTestBackgroundAudio={onTestBackgroundAudio}
            notify={notify}
          />

          <SystemLogsSection
            isOpen={isOpen}
            localTotalTokens={localTotalTokens}
            onTokensChange={setLocalTotalTokens}
            onResetTokens={onResetTokens}
            systemLogs={systemLogs}
            onClearLogs={onClearLogs}
            onResetData={onResetData}
            mainColor={mainColor}
            t={safeT}
            notify={notify}
          />
        </div>

        {/* Footer */}
        <div className="p-4 border-t bg-gray-50 rounded-b-xl flex justify-end gap-3">
          <button
            type="button"
            onClick={handleCancel}
            className="px-5 py-2 rounded text-gray-600 font-bold hover:bg-gray-200 transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className={`px-5 py-2 rounded ${theme.primaryBtn} text-white font-bold flex items-center gap-2 transition-colors`}
          >
            <Icons.Check size={18} /> OK
          </button>
        </div>
      </div>
    </div>
  );
};

// Gắn vào window để tương thích ngược trong quá trình chuyển đổi
if (typeof window !== 'undefined') {
  /** @type {any} */ (window).SettingsModal = SettingsModal;
}

export default SettingsModal;