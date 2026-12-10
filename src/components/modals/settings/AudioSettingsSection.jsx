// ============================================================================
// FILE 37b/95: src/components/modals/settings/AudioSettingsSection.jsx
// NGUỒN GỐC: Tầng 4 - SettingsModal Sub-Module (Sóng 3B — Audio & BgAudio UI)
// PHIÊN BẢN: Ver 1.1
// NGÀY GIỜ NÂNG CẤP: 10/12/2026 - 22:25 (GMT+7)
// NHIỆM VỤ: Tách trọn cụm cấu hình Âm thanh & Tự động phát của SettingsModal:
//           1. Xuất 2 component điều khiển dùng chung (`SettingOption`,
//              `SettingSlider`) với bảng màu tĩnh 100% chống Tailwind JIT purge.
//           2. Giọng Hệ thống tách riêng EN/ZH (`selectedVoice_en`/`zh`) + nút
//              nghe thử + thanh trượt tốc độ đọc (`0.5x – 2.0x`).
//           3. Cụm Phát nền Xuyên Tắt Màn Hình Ver 2.0 (Phương án 1): chọn cố
//              định `bgVoice_en`/`zh`, tùy chọn `autoReadBackExample`, ô cấu
//              hình `bgTtsWorkerUrl` & Bộ Chẩn đoán Trực tiếp (`Diagnostic Probe`).
//           4. 4 thanh trượt nhịp Auto-Play (`delayAfterRead`, `delayFlip`,
//              `delayNext`, `repeatCount`) chống sai số float.
//           Nâng cấp Ver 1.1 (Phương án B — Hoàn thiện UX & Sạch Tầng 5 Knip):
//           - Siết điều kiện hiển thị hộp gợi ý Safari MP3 chặn nhánh
//             `bgProbeResult.mode === 'muted'` & hiển thị rõ trạng thái tắt tiếng.
//           - Gỡ `export default` thừa cuối file (chỉ giữ named exports đang dùng).
//           - Bảo toàn 100% chuẩn 0/0/0/0 Radar Audit & 0 lỗi tsc.
// ============================================================================

import React, { useState, useEffect, useRef } from 'react';
import { Icons } from '../../common/Icons';
import { BackgroundAudioEngine } from '../../../services/backgroundAudioEngine';
import {
  getSettingsTheme,
  isVoiceForForeignLang,
  formatProbeDurationLabel,
  getProbeModeLabel
} from './settingsConstants';

/**
 * @typedef {Object} BgVoicePresetItem
 * @property {string} id
 * @property {string} label
 * @property {string} [desc]
 */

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
 * Nhóm nút chọn cấu hình phân đoạn (Dùng chung cho Audio & PlaybackDisplay)
 * @param {Object} props
 * @param {string} props.label
 * @param {Array<{ val: any, label: string, style?: React.CSSProperties }>} props.options
 * @param {any} props.current
 * @param {((val: any) => void) | undefined} props.onChange
 * @param {string} props.mainColor
 */
export const SettingOption = ({
  label,
  options,
  current,
  onChange,
  mainColor
}) => {
  const theme = getSettingsTheme(mainColor);
  return (
    <div className="space-y-2">
      <label className="text-sm font-bold">{label}</label>
      <div className="flex gap-2 bg-gray-100 p-1 rounded-lg">
        {options.map((opt) => {
          const isSelected = current === opt.val;
          return (
            <button
              key={String(opt.val)}
              type="button"
              aria-pressed={isSelected}
              onClick={() => {
                if (typeof onChange === 'function') onChange(opt.val);
              }}
              className={`flex-1 py-1 rounded text-xs font-bold transition-all ${
                isSelected
                  ? theme.optionActive
                  : 'text-gray-500 hover:text-gray-700'
              }`}
              style={opt.style}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
};

/**
 * Thanh trượt điều chỉnh thông số (Dùng chung cho Audio & PlaybackDisplay)
 * @param {Object} props
 * @param {string} props.label
 * @param {number} props.val
 * @param {number} props.min
 * @param {number} props.max
 * @param {number} props.step
 * @param {(val: number) => void} props.onChange
 * @param {string} [props.suffix]
 * @param {string} props.mainColor
 */
export const SettingSlider = ({
  label,
  val,
  min,
  max,
  step,
  onChange,
  suffix = '',
  mainColor
}) => {
  const theme = getSettingsTheme(mainColor);
  const safeVal = Number.isFinite(val) ? val : min;
  return (
    <div className="space-y-1">
      <div className="flex justify-between">
        <label className="text-xs text-gray-600">{label}</label>
        <span className="text-xs font-mono">
          {safeVal}
          {suffix}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={safeVal}
        onChange={(e) => {
          const parsed = parseFloat(e.target.value);
          if (Number.isFinite(parsed)) onChange(parsed);
        }}
        className={`w-full h-1 bg-gray-200 rounded-lg appearance-none cursor-pointer ${theme.accent}`}
      />
    </div>
  );
};

/**
 * Khu vực Cài đặt Âm thanh, Giọng Hệ thống EN/ZH, Phát nền Ver 2.0 & Auto-Play
 * @param {Object} props
 * @param {Record<string, any>} props.localSettings
 * @param {'en' | 'zh'} props.targetLang
 * @param {string} props.langLabel
 * @param {any[]} props.safeVoices
 * @param {any[]} props.voiceOptions
 * @param {string} props.activeSystemVoiceName
 * @param {BgVoicePresetItem[]} props.bgVoicePresets
 * @param {string} props.activeBgVoiceId
 * @param {number} props.safeRate
 * @param {string} props.mainColor
 * @param {(key: string) => string} props.t
 * @param {(key: string, value: any) => void} props.onChange
 * @param {(voiceName: string) => void} props.onSystemVoiceChange
 * @param {(bgVoiceId: string) => void} props.onBgVoiceChange
 * @param {((text: string, rate?: number, voice?: any) => void) | undefined} [props.testSpeak]
 * @param {((text?: string, rate?: number, workerUrl?: string, bgVoiceId?: string) => Promise<BgAudioProbeResult | void> | void) | undefined} [props.onTestBackgroundAudio]
 * @param {(msg: string, type?: string) => void} props.notify
 */
export const AudioSettingsSection = ({
  localSettings,
  targetLang,
  langLabel,
  safeVoices,
  voiceOptions,
  activeSystemVoiceName,
  bgVoicePresets,
  activeBgVoiceId,
  safeRate,
  mainColor,
  t,
  onChange,
  onSystemVoiceChange,
  onBgVoiceChange,
  testSpeak = undefined,
  onTestBackgroundAudio = undefined,
  notify
}) => {
  const [isTestingBgAudio, setIsTestingBgAudio] = useState(false);
  const [bgProbeResult, setBgProbeResult] = useState(
    /** @type {BgAudioProbeResult | null} */ (null)
  );

  const isMountedRef = useRef(true);
  const bgTestGuardTimerRef = useRef(
    /** @type {ReturnType<typeof setTimeout> | null} */ (null)
  );

  const theme = getSettingsTheme(mainColor);
  const HeadphonesIcon =
    /** @type {any} */ (Icons)?.Headphones || Icons.Volume2;

  // Dọn sạch timer chẩn đoán khi unmount (chống rò rỉ bộ nhớ & setState sau unmount)
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (bgTestGuardTimerRef.current) {
        clearTimeout(bgTestGuardTimerRef.current);
        bgTestGuardTimerRef.current = null;
      }
    };
  }, []);

  // Xóa thẻ kết quả chẩn đoán cũ khi đổi ngôn ngữ học
  useEffect(() => {
    setBgProbeResult(null);
  }, [targetLang]);

  const workerUrlValue =
    typeof localSettings?.bgTtsWorkerUrl === 'string'
      ? localSettings.bgTtsWorkerUrl
      : '';

  /**
   * Nghe thử & Chẩn đoán trực tiếp giọng phát nền đa nền tảng (thuần ngoại ngữ EN/ZH)
   */
  const handleTestBgVoice = async () => {
    if (isTestingBgAudio) return;

    const cleanWorkerUrl = workerUrlValue.trim();

    if (cleanWorkerUrl && !/^https?:\/\//i.test(cleanWorkerUrl)) {
      notify(
        'Link TTS Worker phải bắt đầu bằng https:// hoặc http://',
        'warning'
      );
      return;
    }

    const sampleText =
      targetLang === 'zh'
        ? '你好，后台语音播放正常。'
        : 'Hello, background audio playback is ready.';

    const selectedFallbackVoice =
      safeVoices.find(
        (v) =>
          v?.name === activeSystemVoiceName &&
          isVoiceForForeignLang(v, targetLang)
      ) || null;

    setIsTestingBgAudio(true);
    setBgProbeResult(null);

    if (bgTestGuardTimerRef.current) clearTimeout(bgTestGuardTimerRef.current);
    bgTestGuardTimerRef.current = setTimeout(() => {
      bgTestGuardTimerRef.current = null;
      if (isMountedRef.current) {
        setIsTestingBgAudio(false);
        setBgProbeResult((prev) =>
          prev
            ? prev
            : {
                ok: false,
                mode: 'failed',
                providerLabel: activeBgVoiceId,
                durationMs: 12000,
                errorReason: 'Quá thời gian chờ phản hồi âm thanh (>12s)',
                canRunLocked: false
              }
        );
      }
    }, 12000);

    try {
      /** @type {BgAudioProbeResult | null} */
      let probeRes = null;

      if (typeof onTestBackgroundAudio === 'function') {
        const res = await onTestBackgroundAudio(
          sampleText,
          safeRate,
          cleanWorkerUrl,
          activeBgVoiceId
        );
        if (res && typeof res === 'object' && 'ok' in res) {
          probeRes = /** @type {BgAudioProbeResult} */ (res);
        }
      } else if (
        typeof BackgroundAudioEngine.probeBackgroundAudio === 'function'
      ) {
        probeRes = await BackgroundAudioEngine.probeBackgroundAudio(
          sampleText,
          {
            lang: targetLang,
            rate: safeRate,
            voiceId: activeBgVoiceId,
            workerUrl: cleanWorkerUrl,
            fallbackVoice: selectedFallbackVoice
          }
        );
      } else {
        const startedAt = Date.now();
        BackgroundAudioEngine.unlockFromUserGesture();
        const ok = await BackgroundAudioEngine.speakText(sampleText, {
          lang: targetLang,
          rate: safeRate,
          voiceId: activeBgVoiceId,
          workerUrl: cleanWorkerUrl,
          fallbackVoice: selectedFallbackVoice
        });
        probeRes = {
          ok: Boolean(ok),
          mode: ok
            ? activeBgVoiceId === 'system'
              ? 'system'
              : 'mp3'
            : 'failed',
          providerLabel: activeBgVoiceId,
          durationMs: Date.now() - startedAt,
          errorReason: ok ? '' : 'Không phát được âm thanh thử',
          canRunLocked: Boolean(ok && activeBgVoiceId !== 'system')
        };
      }

      if (isMountedRef.current && probeRes) {
        setBgProbeResult(probeRes);
      }
    } catch (err) {
      const errMsg =
        err instanceof Error ? err.message : 'Không phát được giọng nền';
      if (isMountedRef.current) {
        setBgProbeResult({
          ok: false,
          mode: 'failed',
          providerLabel: activeBgVoiceId,
          durationMs: 0,
          errorReason: errMsg,
          canRunLocked: false
        });
      }
      notify(
        'Không phát được giọng nền, vui lòng kiểm tra kết nối mạng.',
        'warning'
      );
    } finally {
      if (bgTestGuardTimerRef.current) {
        clearTimeout(bgTestGuardTimerRef.current);
        bgTestGuardTimerRef.current = null;
      }
      if (isMountedRef.current) setIsTestingBgAudio(false);
    }
  };

  const probeDurationLabel = formatProbeDurationLabel(
    bgProbeResult?.durationMs
  );
  const probeModeText = getProbeModeLabel(bgProbeResult?.mode);
  const isProbeMuted = bgProbeResult?.mode === 'muted';
  const isProbeReadyLocked = Boolean(
    bgProbeResult?.ok && bgProbeResult?.canRunLocked
  );
  const isProbeWarning = Boolean(
    bgProbeResult && !isProbeReadyLocked && (bgProbeResult.ok || isProbeMuted)
  );
  const shouldShowSafariMp3Hint = Boolean(
    bgProbeResult &&
      !bgProbeResult.canRunLocked &&
      activeBgVoiceId !== 'system' &&
      !isProbeMuted
  );

  return (
    <div className="space-y-6">
      {/* Giọng đọc Hệ thống tách riêng EN/ZH & Tốc độ đọc (Diệt S22 & S23) */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="system-voice-select" className="text-sm font-bold">
            {t('voiceSpeed')} ({safeRate}x)
          </label>
          <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-gray-100 text-gray-500 border border-gray-200">
            {langLabel}
          </span>
        </div>
        <div className="flex gap-2">
          <select
            id="system-voice-select"
            value={activeSystemVoiceName}
            onChange={(e) => {
              setBgProbeResult(null);
              onSystemVoiceChange(e.target.value);
            }}
            className="w-full p-2 border rounded flex-1 text-sm bg-white"
          >
            <option value="">Mặc định trình duyệt</option>
            {voiceOptions.map((v, idx) => (
              <option
                key={`${v?.name || 'voice'}_${v?.lang || ''}_${idx}`}
                value={v?.name || ''}
              >
                {v?.name} ({v?.lang})
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => {
              const v = safeVoices.find(
                (voice) => voice?.name === activeSystemVoiceName
              );
              const text = targetLang === 'zh' ? '你好' : 'Hello';
              if (typeof testSpeak === 'function') {
                testSpeak(text, safeRate, v);
              }
            }}
            className={`p-2 rounded transition-colors ${theme.voiceBtn}`}
            title={t('ttTestVoice')}
            aria-label={t('ttTestVoice') || 'Nghe thử giọng đọc'}
          >
            <Icons.Volume2 size={20} />
          </button>
        </div>
        <p className="text-[11px] text-gray-500 leading-snug">
          Giọng Hệ thống (lưu riêng EN/ZH) dùng khi bấm loa trên thẻ, chơi
          Mini-Games hoặc khi chọn &ldquo;Theo giọng Hệ thống&rdquo; ở mục Phát
          nền.
        </p>
        <input
          type="range"
          min={0.5}
          max={2}
          step={0.1}
          value={safeRate}
          onChange={(e) => {
            const parsed = parseFloat(e.target.value);
            if (Number.isFinite(parsed)) onChange('rate', parsed);
          }}
          className={`w-full ${theme.accent}`}
        />
      </div>

      {/* Cấu hình Tự động phát (Auto-Play) & Nghe nền xuyên tắt màn hình */}
      <div className="pt-4 border-t space-y-4">
        <h3 className="text-sm font-bold uppercase text-gray-500">
          {t('autoConfig')}
        </h3>

        {/* Thẻ trạng thái Nghe nền đa nền tảng (luôn bật) */}
        <div className={`p-3 rounded-lg border space-y-3 ${theme.bgBox}`}>
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2">
              <HeadphonesIcon
                size={16}
                className={`mt-0.5 shrink-0 ${theme.bgTitle}`}
              />
              <div>
                <div
                  className={`text-xs font-bold flex items-center gap-1.5 ${theme.bgTitle}`}
                >
                  <span>Phát nền xuyên tắt màn hình</span>
                  <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase rounded bg-emerald-100 text-emerald-700 border border-emerald-200">
                    Luôn bật
                  </span>
                </div>
                <p className="text-[11px] text-gray-600 leading-snug mt-0.5">
                  Khóa cứng 1 giọng duy nhất (không nhảy giọng), hỗ trợ tắt màn
                  hình và điều khiển Màn hình khóa / AirPods.
                </p>
              </div>
            </div>
          </div>

          {/* Chọn cố định Giọng Phát nền theo ngôn ngữ (Phương án 1) */}
          <div className="bg-white/85 p-2.5 rounded-lg border border-white space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="bg-voice-preset-select"
                className="text-xs font-bold text-gray-700"
              >
                Giọng đọc Phát nền cố định
              </label>
              <span className="text-[10px] font-bold text-gray-500">
                {langLabel}
              </span>
            </div>
            <select
              id="bg-voice-preset-select"
              value={activeBgVoiceId}
              onChange={(e) => {
                setBgProbeResult(null);
                onBgVoiceChange(e.target.value);
              }}
              className="w-full p-2 border border-gray-300 rounded text-xs font-medium bg-white outline-none focus:ring-2 focus:ring-sky-200 focus:border-sky-400"
            >
              {bgVoicePresets.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.label}
                </option>
              ))}
            </select>
            {activeBgVoiceId === 'system' ? (
              <p className="text-[11px] text-amber-700 leading-snug">
                Đang dùng Giọng Hệ thống đã chọn ở trên (phù hợp PC hoặc khi mở
                màn hình; trên điện thoại khóa màn hình hãy chọn Google hoặc
                Baidu).
              </p>
            ) : (
              <p className="text-[11px] text-gray-500 leading-snug">
                Khóa cứng đúng nguồn giọng đã chọn cho mọi thẻ {langLabel},
                không tự nhảy sang giọng khác giữa chừng.
              </p>
            )}
          </div>

          {/* Tùy chọn Đọc câu ví dụ ngoại ngữ mặt sau (Mặc định Tắt) */}
          <div className="bg-white/85 p-2.5 rounded-lg border border-white space-y-1.5">
            <SettingOption
              label="Đọc thêm câu ví dụ ngoại ngữ ở mặt sau"
              options={[
                { val: false, label: 'Tắt (Nhịp nhanh)' },
                { val: true, label: 'Bật (Nghe ví dụ)' }
              ]}
              current={Boolean(localSettings?.autoReadBackExample)}
              onChange={(v) => onChange('autoReadBackExample', Boolean(v))}
              mainColor={mainColor}
            />
            <p className="text-[11px] text-gray-500 leading-snug">
              Khi lật mặt sau thẻ, hệ thống tự tách và đọc câu ví dụ bằng ngoại
              ngữ đang học (nếu thẻ có ví dụ).
            </p>
          </div>

          {/* Link TTS Worker tùy chọn + Nút Nghe thử & Chẩn đoán giọng nền */}
          <div className="space-y-1.5">
            <label
              htmlFor="bg-tts-worker-url"
              className="text-xs font-bold text-gray-700 block"
            >
              Link TTS Worker tùy chọn (Để trống dùng giọng Online đã chọn)
            </label>
            <div className="flex gap-2">
              <input
                id="bg-tts-worker-url"
                type="url"
                value={workerUrlValue}
                onChange={(e) => {
                  setBgProbeResult(null);
                  onChange('bgTtsWorkerUrl', e.target.value);
                }}
                placeholder="https://tts-worker.example.workers.dev"
                className="flex-1 px-2.5 py-1.5 text-xs bg-white border border-gray-300 rounded outline-none focus:ring-2 focus:ring-sky-200 focus:border-sky-400"
              />
              {workerUrlValue.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    setBgProbeResult(null);
                    onChange('bgTtsWorkerUrl', '');
                  }}
                  title="Xóa link Worker"
                  aria-label="Xóa link Worker"
                  className="px-2 py-1.5 rounded bg-white border border-gray-200 text-gray-400 hover:text-red-500 hover:border-red-200 transition-colors"
                >
                  <Icons.X size={14} />
                </button>
              )}
            </div>
            <button
              type="button"
              disabled={isTestingBgAudio}
              onClick={handleTestBgVoice}
              className={`w-full py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                isTestingBgAudio
                  ? 'bg-gray-200 text-gray-500 cursor-not-allowed'
                  : theme.voiceBtn
              }`}
            >
              <Icons.Volume2 size={15} />
              {isTestingBgAudio
                ? 'Đang phát thử & chẩn đoán...'
                : 'Nghe thử giọng phát nền'}
            </button>

            {/* Kết quả Chẩn đoán Trực tiếp (Diagnostic Probe) */}
            {bgProbeResult && (
              <div
                role="status"
                aria-live="polite"
                className={`p-2.5 rounded-lg border text-[11px] leading-snug space-y-1 ${
                  isProbeReadyLocked
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : isProbeWarning
                    ? 'bg-amber-50 border-amber-200 text-amber-800'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2 font-bold">
                  <span className="flex items-center gap-1.5">
                    {isProbeReadyLocked ? (
                      <Icons.CheckCircle
                        size={14}
                        className="text-emerald-600 shrink-0"
                      />
                    ) : (
                      <Icons.AlertCircle
                        size={14}
                        className={
                          isProbeWarning
                            ? 'text-amber-600 shrink-0'
                            : 'text-red-500 shrink-0'
                        }
                      />
                    )}
                    <span>
                      {isProbeReadyLocked
                        ? 'Sẵn sàng chạy khi tắt màn hình'
                        : isProbeMuted
                        ? 'Đang bật chế độ tắt tiếng (Mute)'
                        : bgProbeResult.ok
                        ? 'Chỉ chạy khi mở màn hình'
                        : 'Không phát được nguồn này'}
                    </span>
                  </span>
                  {probeDurationLabel && (
                    <span className="font-mono text-[10px] opacity-80">
                      {probeDurationLabel}
                    </span>
                  )}
                </div>
                <div>
                  <span className="font-semibold">Nguồn thực tế:</span>{' '}
                  {probeModeText} — {bgProbeResult.providerLabel}
                </div>
                {bgProbeResult.errorReason && (
                  <div className="opacity-90">
                    <span className="font-semibold">Chi tiết:</span>{' '}
                    {bgProbeResult.errorReason}
                  </div>
                )}
                {shouldShowSafariMp3Hint && (
                  <div className="pt-0.5 text-[10px] opacity-90">
                    Gợi ý: Nếu Safari iPhone chặn link MP3 trực tiếp, hãy thử
                    đổi giữa Google/Baidu hoặc dán link Cloudflare TTS Worker ở
                    ô trên.
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Các thanh trượt độ trễ Auto-Play — dùng Math.round chống sai số float (Diệt S22) */}
        <div className="space-y-4">
          <SettingSlider
            label={`${t('delayFlip')} (Đọc → Lật)`}
            val={(Number(localSettings?.delayAfterRead) || 2000) / 1000}
            min={0.5}
            max={20}
            step={0.5}
            onChange={(v) => onChange('delayAfterRead', Math.round(v * 1000))}
            suffix="s"
            mainColor={mainColor}
          />
          <SettingSlider
            label={`${t('delayReveal')} (Xem → Ẩn)`}
            val={(Number(localSettings?.delayFlip) || 2000) / 1000}
            min={0.5}
            max={20}
            step={0.5}
            onChange={(v) => onChange('delayFlip', Math.round(v * 1000))}
            suffix="s"
            mainColor={mainColor}
          />
          <SettingSlider
            label={`${t('delayNext')} (Ẩn → Mới)`}
            val={(Number(localSettings?.delayNext) || 1500) / 1000}
            min={0.5}
            max={20}
            step={0.5}
            onChange={(v) => onChange('delayNext', Math.round(v * 1000))}
            suffix="s"
            mainColor={mainColor}
          />
          <SettingSlider
            label={t('repeatCount')}
            val={Number(localSettings?.repeatCount) || 1}
            min={1}
            max={10}
            step={1}
            onChange={(v) => onChange('repeatCount', Math.round(v))}
            suffix=" lần"
            mainColor={mainColor}
          />
        </div>
      </div>
    </div>
  );
};