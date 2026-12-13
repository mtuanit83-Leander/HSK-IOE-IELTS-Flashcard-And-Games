// ============================================================================
// FILE 55b/154: src/features/games/scramble/ScrambleSetup.jsx
// NGUỒN GỐC: Tầng 5 (Features/Games/Scramble) — Đợt 4C-3 (Sóng 4 — Sub-Module)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 22:58 (GMT+7)
// NHIỆM VỤ: Component Màn hình Cài đặt cho trò chơi Ghép Câu (`ScrambleSetup`
//           — 1/1 named export, 0 export default thừa, sạch 0/0/0 Radar ·
//           0 lỗi tsc · 0 cảnh báo Knip):
//           1. Tiêu thụ chuẩn 3 tiện ích từ `scrambleUiConstants.js`
//              (`VALID_TIME_LIMITS`, `getScrambleTheme`, `getSavedScrambleConfig`).
//           2. Lưu cấu hình an toàn qua `Utils.safeLocalStorageSet('fc_scramble_config', config)`
//              (R05 = 0) và bảo lưu 100% chữ ký 2 tham số `onStart('scramble', config)`
//              khớp với `GameView.jsx (Ver 1.5)`.
//           3. Được re-export tại `ScrambleUI.jsx (Ver 2.0)` để giữ nguyên 100%
//              hợp đồng import của `GameView.jsx` và tương thích ngược `window.*`.
// ============================================================================

import React, { useState } from 'react';
import { Icons } from '../../../components/common/Icons';
import { MenuToggle } from '../../../components/common/Controls';
import { Utils } from '../../../utils/helpers.js';
import {
  VALID_TIME_LIMITS,
  getScrambleTheme,
  getSavedScrambleConfig
} from './scrambleUiConstants.js';

/**
 * @typedef {{
 *   t?: (key: string) => string,
 *   mainColor?: string,
 *   onStart?: (gameType: string, config: Record<string, any>) => void,
 *   onBack?: () => void
 * }} ScrambleSetupProps
 */

/**
 * Màn hình Cài đặt trước ván chơi Ghép Câu (`ScrambleSetup`).
 *
 * @param {ScrambleSetupProps} props
 */
export const ScrambleSetup = ({
  t = undefined,
  mainColor = 'orange',
  onStart = undefined,
  onBack = undefined
}) => {
  const theme = getScrambleTheme(mainColor);
  const [initialConfig] = useState(() => getSavedScrambleConfig());

  const [sourceMode, setSourceMode] = useState(
    /** @type {() => 'card' | 'ai_pure'} */ (() => initialConfig.sourceMode)
  );
  const [timerMode, setTimerMode] = useState(() => initialConfig.timerMode);
  const [hardMode, setHardMode] = useState(() => initialConfig.hardMode);
  const [aiMode, setAiMode] = useState(() => initialConfig.aiMode);
  const [timeLimit, setTimeLimit] = useState(() => initialConfig.timeLimit);
  const [inputMethod, setInputMethod] = useState(
    /** @type {() => 'tap' | 'type' | 'voice'} */ (() => initialConfig.inputMethod)
  );
  const [autoReadAnswer, setAutoReadAnswer] = useState(
    () => initialConfig.autoReadAnswer
  );
  const [suddenDeath, setSuddenDeath] = useState(
    () => initialConfig.suddenDeath
  );

  /**
   * Lưu cấu hình whitelist và phát sự kiện bắt đầu ván chơi (giữ nguyên hợp đồng 2 tham số).
   */
  const handleStart = () => {
    const config = {
      timerMode,
      hardMode,
      aiMode:
        sourceMode === 'card' && hardMode && inputMethod === 'tap'
          ? aiMode
          : false,
      timeLimit,
      inputMethod,
      autoReadAnswer,
      sourceMode,
      suddenDeath
    };

    if (Utils && typeof Utils.safeLocalStorageSet === 'function') {
      Utils.safeLocalStorageSet('fc_scramble_config', config);
    }

    // Bảo lưu 100% hợp đồng 2 tham số với GameView.jsx (Ver 1.5)
    if (typeof onStart === 'function') {
      onStart('scramble', config);
    }
  };

  /**
   * Đồng bộ tắt `aiMode` khi người dùng tắt Chế độ Khó (`hardMode`).
   *
   * @param {boolean} val
   */
  const handleHardModeChange = (val) => {
    setHardMode(val);
    if (!val) setAiMode(false);
  };

  const isAiChallengeDisabled =
    !hardMode || inputMethod !== 'tap' || sourceMode === 'ai_pure';

  return (
    <div className="relative z-10 flex flex-col items-center w-full max-w-sm h-full animate-in slide-in-from-right-8">
      {/* Header màn hình Cài đặt */}
      <div className="w-full flex items-center justify-between mb-6 shrink-0 mt-2">
        <button
          type="button"
          onClick={() => {
            if (typeof onBack === 'function') onBack();
          }}
          className="p-2 rounded-full hover:bg-gray-100 text-gray-500 transition-colors"
          title={typeof t === 'function' ? t('backMenu') : 'Quay lại'}
          aria-label="Quay lại"
        >
          <Icons.ChevronLeft size={24} />
        </button>
        <h2 className="text-xl font-bold text-gray-800">Cấu hình Ghép Câu</h2>
        <div className="w-10" />
      </div>

      {/* Khu vực tùy chọn cuộn độc lập */}
      <div className="w-full space-y-3 flex-1 overflow-y-auto custom-scrollbar p-1 pb-4">
        {/* Bảng chọn Nguồn dữ liệu */}
        <div className="mb-2">
          <label className="block text-sm font-semibold text-gray-700 mb-2">
            Nguồn câu hỏi
          </label>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setSourceMode('card')}
              className={
                'p-2 rounded-2xl border-2 flex flex-col items-center gap-1 transition-all hover:scale-105 ' +
                (sourceMode === 'card'
                  ? theme.activeCard
                  : 'border-gray-100 bg-white opacity-60 hover:opacity-100')
              }
            >
              <Icons.Layers
                size={24}
                className={
                  sourceMode === 'card' ? theme.activeIcon : 'text-gray-400'
                }
              />
              <div className="text-center">
                <div className="font-bold text-gray-800 text-sm">
                  Thẻ của tôi
                </div>
                <div className="text-[10px] text-gray-500">
                  Ghép câu/từ có sẵn
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setSourceMode('ai_pure');
                setInputMethod('tap');
                setAiMode(false);
              }}
              className={
                'p-2 rounded-2xl border-2 flex flex-col items-center gap-1 transition-all hover:scale-105 ' +
                (sourceMode === 'ai_pure'
                  ? 'border-blue-500 bg-blue-50 shadow-sm'
                  : 'border-gray-100 bg-white opacity-60 hover:opacity-100')
              }
            >
              <Icons.Sparkles
                size={24}
                className={
                  sourceMode === 'ai_pure' ? 'text-blue-600' : 'text-gray-400'
                }
              />
              <div className="text-center">
                <div className="font-bold text-gray-800 text-sm">
                  AI Tự Sinh
                </div>
                <div className="text-[10px] text-gray-500">
                  Tạo câu đố mới vô tận
                </div>
              </div>
            </button>
          </div>
        </div>

        {/* Phương thức trả lời */}
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-2 mt-2">
            Cách trả lời (Chốt khi bắt đầu)
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-2">
            <button
              type="button"
              onClick={() => setInputMethod('tap')}
              className={
                'p-3 rounded-xl border-2 flex flex-col items-center justify-center text-center transition-all ' +
                (inputMethod === 'tap'
                  ? 'border-blue-500 bg-blue-50 text-blue-700 ring-2 ring-blue-200'
                  : 'border-gray-200 hover:border-blue-300 bg-white text-gray-500')
              }
            >
              <span className="text-2xl mb-1" aria-hidden="true">
                🖱️
              </span>
              <span className="font-bold text-xs">Chạm thẻ</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setInputMethod('type');
                setAiMode(false);
              }}
              className={
                'p-3 rounded-xl border-2 flex flex-col items-center justify-center text-center transition-all ' +
                (inputMethod === 'type'
                  ? 'border-green-500 bg-green-50 text-green-700 ring-2 ring-green-200'
                  : 'border-gray-200 hover:border-green-300 bg-white text-gray-500')
              }
            >
              <span className="text-2xl mb-1" aria-hidden="true">
                ⌨️
              </span>
              <span className="font-bold text-xs">Gõ phím</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setInputMethod('voice');
                setAiMode(false);
              }}
              className={
                'p-3 rounded-xl border-2 flex flex-col items-center justify-center text-center transition-all ' +
                (inputMethod === 'voice'
                  ? 'border-purple-500 bg-purple-50 text-purple-700 ring-2 ring-purple-200'
                  : 'border-gray-200 hover:border-purple-300 bg-white text-gray-500')
              }
            >
              <span className="text-2xl mb-1" aria-hidden="true">
                🎙️
              </span>
              <span className="font-bold text-xs">Giọng nói</span>
            </button>
          </div>
        </div>

        {/* Các công tắc chế độ chơi */}
        <MenuToggle
          active={autoReadAnswer}
          setActive={setAutoReadAnswer}
          icon={Icons.Volume2}
          color="pink"
          title="Đọc lại đáp án"
          subtitle="Tự động đọc to khi ghép đúng"
          disabled={false}
          extra={null}
        />

        <MenuToggle
          active={hardMode}
          setActive={handleHardModeChange}
          icon={Icons.Layers}
          color="red"
          title="Chế độ Khó (Hard Mode)"
          subtitle={
            hardMode
              ? inputMethod === 'tap'
                ? 'Có từ nhiễu & Khóa trợ giúp'
                : 'Khóa trợ giúp (Không tự đọc)'
              : inputMethod === 'tap'
                ? 'Chỉ gồm từ trong câu'
                : 'Cơ bản (Có hỗ trợ âm thanh)'
          }
          disabled={false}
          extra={null}
        />

        <MenuToggle
          active={aiMode}
          setActive={setAiMode}
          icon={Icons.Sparkles}
          color="purple"
          title="Thử thách AI"
          subtitle={
            sourceMode === 'ai_pure'
              ? '(AI Tự Sinh đã bao gồm bẫy AI)'
              : !hardMode
                ? '(Yêu cầu bật Chế độ Khó)'
                : inputMethod !== 'tap'
                  ? '(Chỉ hỗ trợ Chạm thẻ)'
                  : 'AI tạo bẫy ngữ pháp (cho câu văn)'
          }
          disabled={isAiChallengeDisabled}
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

        <MenuToggle
          active={timerMode}
          setActive={setTimerMode}
          icon={Icons.Clock}
          color="orange"
          title="Giới hạn thời gian"
          subtitle={
            timerMode
              ? String(timeLimit) + ' giây / câu'
              : 'Thoải mái thời gian'
          }
          disabled={false}
          extra={
            <div className="mt-3 pt-2 border-t border-orange-100 flex justify-between items-center animate-in fade-in">
              <span className="text-[10px] font-bold text-orange-400 uppercase">
                Chọn thời gian:
              </span>
              <div className="flex gap-1">
                {VALID_TIME_LIMITS.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setTimeLimit(sec);
                    }}
                    className={
                      'px-3 py-1 text-xs font-bold rounded-lg border transition-all ' +
                      (timeLimit === sec
                        ? 'bg-orange-500 text-white border-orange-500 shadow-md'
                        : 'bg-white text-gray-500 border-gray-200 hover:bg-orange-50')
                    }
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            </div>
          }
        />
      </div>

      {/* Nút Bắt đầu cố định dưới đáy */}
      <div className="w-full mt-2 pt-4 border-t border-gray-100 space-y-3 bg-white pb-safe shrink-0">
        <button
          type="button"
          onClick={handleStart}
          className={
            'w-full py-4 text-white rounded-xl font-bold shadow-lg flex items-center justify-center gap-2 active:scale-95 transition-transform ' +
            theme.primaryBtn
          }
        >
          <Icons.Play size={24} /> BẮT ĐẦU NGAY
        </button>
      </div>
    </div>
  );
};