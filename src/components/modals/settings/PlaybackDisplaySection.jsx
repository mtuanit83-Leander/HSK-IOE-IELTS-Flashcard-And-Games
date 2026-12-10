// ============================================================================
// FILE 37c/95: src/components/modals/settings/PlaybackDisplaySection.jsx
// NGUỒN GỐC: Tầng 4 - SettingsModal Sub-Module (Sóng 3B — Display & SRS UI)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 10/12/2026 - 06:46 (GMT+7)
// NHIỆM VỤ: Tách trọn cụm cấu hình Hiển thị & Hệ thống SRS của SettingsModal:
//           1. Ngôn ngữ giao diện (`uiLang`: EN / CN).
//           2. Cấu hình Lặp lại Ngắt quãng SRS (`srsEnabled`, `srsHard`,
//              `srsGood`, `srsEasy`) với `NumberUnitInput` & `LevelConfigRow`
//              kẹp số nguyên an toàn (`0–365d`, `0–23h`, `0–59m`) & màu tĩnh.
//           3. Chế độ hiển thị mặt thẻ (`startSide`: Mặt từ / Mặt nghĩa).
//           4. Phông chữ (`fontFamily` 5 lựa chọn) & Độ đậm chữ (`fontWeight`).
//           5. Cỡ chữ Mặt trước/Mặt sau (`fontSize`, `backFontSize`) &
//              Kích thước thẻ (`cardSize`).
//           Tái sử dụng `SettingOption` & `SettingSlider` từ AudioSettingsSection,
//           bảo toàn 100% chuẩn 0/0/0/0 Radar Audit & 0 lỗi tsc.
// ============================================================================

import React from 'react';
import { SettingOption, SettingSlider } from './AudioSettingsSection';
import {
  SRS_ROW_THEMES,
  UI_LANG_OPTIONS,
  FONT_FAMILY_OPTIONS,
  clampInt,
  parseSrsDurationStr,
  formatSrsDurationObj
} from './settingsConstants';

/**
 * Ô nhập số có đơn vị thời gian cho cấu hình SRS (ngày / giờ / phút)
 * @param {Object} props
 * @param {number} props.value
 * @param {(val: string) => void} props.onChange
 * @param {string} props.label
 * @param {number} [props.min]
 * @param {number} [props.max]
 */
const NumberUnitInput = ({ value, onChange, label, min = 0, max = 365 }) => (
  <div className="flex items-center gap-1 bg-white border border-gray-300 rounded px-2 py-1 shadow-sm focus-within:ring-2 focus-within:ring-blue-200 focus-within:border-blue-400">
    <input
      type="number"
      min={min}
      max={max}
      value={value > 0 ? value : ''}
      onChange={(e) => onChange(e.target.value)}
      className="w-10 text-right font-mono font-bold text-gray-700 outline-none text-sm p-0 m-0"
      placeholder="0"
      aria-label={label}
    />
    <span className="text-[10px] text-gray-400 font-bold uppercase select-none">
      {label}
    </span>
  </div>
);

/**
 * Hàng cấu hình khoảng lặp lại SRS theo từng mức độ (Khó / Tốt / Dễ)
 * @param {Object} props
 * @param {string} props.levelLabel
 * @param {'orange' | 'blue' | 'green'} props.color
 * @param {string} props.valueStr
 * @param {(nextVal: string) => void} props.onChange
 */
const LevelConfigRow = ({ levelLabel, color, valueStr, onChange }) => {
  const rowTheme = SRS_ROW_THEMES[color] || SRS_ROW_THEMES.blue;
  const data = parseSrsDurationStr(valueStr);

  /**
   * Cập nhật an toàn từng thành phần thời gian SRS (d / h / m)
   * @param {'d' | 'h' | 'm'} field
   * @param {string} val
   */
  const handleFieldChange = (field, val) => {
    const maxLimit = field === 'd' ? 365 : field === 'h' ? 23 : 59;
    const num = clampInt(val, 0, maxLimit);
    const nextData = { ...data, [field]: num };
    onChange(formatSrsDurationObj(nextData));
  };

  return (
    <div
      className={`flex flex-col sm:flex-row sm:items-center justify-between p-2 rounded-lg border-l-4 bg-gray-50 ${rowTheme.border} shadow-sm mb-2`}
    >
      <div className="mb-2 sm:mb-0 flex items-center gap-2">
        <span
          className={`text-xs font-bold uppercase ${rowTheme.text} min-w-[60px]`}
        >
          {levelLabel}
        </span>
        <span className="text-[10px] text-gray-400 bg-white px-1 rounded border hidden sm:inline-block">
          {valueStr || '0m'}
        </span>
      </div>
      <div className="flex gap-2">
        <NumberUnitInput
          value={data.d}
          onChange={(v) => handleFieldChange('d', v)}
          label="d"
          min={0}
          max={365}
        />
        <NumberUnitInput
          value={data.h}
          onChange={(v) => handleFieldChange('h', v)}
          label="h"
          min={0}
          max={23}
        />
        <NumberUnitInput
          value={data.m}
          onChange={(v) => handleFieldChange('m', v)}
          label="m"
          min={0}
          max={59}
        />
      </div>
    </div>
  );
};

/**
 * Khu vực Cài đặt Ngôn ngữ Giao diện, SRS, Mặt thẻ, Phông chữ & Kích thước Thẻ
 * @param {Object} props
 * @param {Record<string, any>} props.localSettings
 * @param {string} props.uiLang
 * @param {((lang: string) => void) | undefined} [props.setUiLang]
 * @param {string} props.mainColor
 * @param {(key: string) => string} props.t
 * @param {(key: string, value: any) => void} props.onChange
 */
export const PlaybackDisplaySection = ({
  localSettings,
  uiLang,
  setUiLang = undefined,
  mainColor,
  t,
  onChange
}) => {
  const isSrsEnabled = localSettings?.srsEnabled !== false;
  const frontFontSize = Number(localSettings?.fontSize) || 3;
  const backFontSize = Number(localSettings?.backFontSize) || 1.25;
  const cardScale = Number(localSettings?.cardSize) || 1;

  return (
    <div className="space-y-6">
      {/* Ngôn ngữ giao diện */}
      <SettingOption
        label={t('uiLanguage')}
        options={UI_LANG_OPTIONS}
        current={uiLang}
        onChange={(v) => {
          if (typeof setUiLang === 'function') setUiLang(v);
        }}
        mainColor={mainColor}
      />

      {/* Cấu hình SRS (Spaced Repetition System) */}
      <div className="space-y-2">
        <SettingOption
          label="Chế độ SRS (Lặp lại ngắt quãng)"
          options={[
            { val: true, label: 'Bật' },
            { val: false, label: 'Tắt' }
          ]}
          current={isSrsEnabled}
          onChange={(v) => onChange('srsEnabled', v)}
          mainColor={mainColor}
        />
        {isSrsEnabled && (
          <div className="animate-in fade-in slide-in-from-top-2 pt-2">
            <LevelConfigRow
              levelLabel={t('srsHard') || 'Khó'}
              color="orange"
              valueStr={localSettings?.srsHard || '2d'}
              onChange={(v) => onChange('srsHard', v)}
            />
            <LevelConfigRow
              levelLabel={t('srsGood') || 'Tốt'}
              color="blue"
              valueStr={localSettings?.srsGood || '4d'}
              onChange={(v) => onChange('srsGood', v)}
            />
            <LevelConfigRow
              levelLabel={t('srsEasy') || 'Dễ'}
              color="green"
              valueStr={localSettings?.srsEasy || '7d'}
              onChange={(v) => onChange('srsEasy', v)}
            />
          </div>
        )}
      </div>

      {/* Chế độ hiển thị mặt thẻ */}
      <SettingOption
        label={t('displayMode')}
        options={[
          { val: 'term', label: t('termFirst') },
          { val: 'def', label: t('defFirst') }
        ]}
        current={localSettings?.startSide || 'term'}
        onChange={(v) => onChange('startSide', v)}
        mainColor={mainColor}
      />

      {/* Phông chữ */}
      <SettingOption
        label={t('fontLabel')}
        options={FONT_FAMILY_OPTIONS}
        current={localSettings?.fontFamily || 'sans'}
        onChange={(v) => onChange('fontFamily', v)}
        mainColor={mainColor}
      />

      {/* Độ đậm chữ */}
      <SettingOption
        label={t('fontWeightLabel')}
        options={[
          { val: 'normal', label: t('textNormal') },
          { val: 'bold', label: t('textBold') }
        ]}
        current={localSettings?.fontWeight || 'bold'}
        onChange={(v) => onChange('fontWeight', v)}
        mainColor={mainColor}
      />

      {/* Cỡ chữ Mặt trước / Mặt sau & Kích thước thẻ */}
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-4">
          <SettingSlider
            label={`${t('fontSize')} (Trước)`}
            val={frontFontSize}
            min={1.5}
            max={5}
            step={0.2}
            onChange={(v) => onChange('fontSize', v)}
            suffix="rem"
            mainColor={mainColor}
          />
          <SettingSlider
            label={`${t('fontSize')} (Sau)`}
            val={backFontSize}
            min={0.7}
            max={2.5}
            step={0.1}
            onChange={(v) => onChange('backFontSize', v)}
            suffix="rem"
            mainColor={mainColor}
          />
        </div>
        <SettingSlider
          label={t('cardSize')}
          val={cardScale}
          min={0.8}
          max={2.0}
          step={0.1}
          onChange={(v) => onChange('cardSize', v)}
          suffix="x"
          mainColor={mainColor}
        />
      </div>
    </div>
  );
};

export default PlaybackDisplaySection;