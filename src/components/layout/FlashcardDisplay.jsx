// ============================================================================
// FILE 32/85: src/components/layout/FlashcardDisplay.jsx
// NGUỒN GỐC: tang_3.js (Block 3.2 - Version 1.13)
// PHIÊN BẢN: Ver 1.2
// NGÀY GIỜ NÂNG CẤP: 29/11/2026 - 13:12 (GMT+7)
// NHIỆM VỤ: Thẻ lật 3D, ô gõ kiểm tra từ vựng (vá lỗi placeholder Scramble),
//           nhảy thẻ nhanh, hiển thị ảnh minh họa bổ trợ bằng React State
//           (tự ẩn khung & căn giữa chữ khi lỗi, referrerPolicy="no-referrer",
//           Thumbnail mặt sau tự nhường chỗ cho Analysis) và 4 nút SRS.
//           Nâng cấp Ver 1.2 (Chốt V6.0 — 2 Công tắc AI & Nhãn Worker Mini):
//           1. Tích hợp Công tắc 2 (`AiEnrichAllSwitch`) đặt gọn cạnh Công tắc 1
//              (`AiModeSwitch`) tại góc trên bên phải mặt trước thẻ học.
//           2. Bổ sung nhãn trạng thái siêu gọn (`enrichWorkerStatus`):
//              - Chế độ Ngầm Vô hạn: `✨ V1 · 12/85`, `⏳ 1.5s · 12/85`,
//                `⏸️ Nhường AI · 12/85`, `⏳ Thử lại 15s`, `✅ Đủ 85/85`.
//              - Chế độ Thông minh PA 1: `✨ Đang xử lý...`, `⏳ Nghỉ 1.5s`,
//                `⏸️ Nhường AI` (ẩn ở pha `dwell` chống nháy khi lướt thẻ).
//           3. Tách bạch hoàn toàn `isLoading` của nút AI mặt sau khỏi Worker
//              ngầm (F12): không bao giờ khóa nút Giải thích ngữ pháp khi Công
//              tắc 2 đang chạy; bảo vệ chống đè chữ trên Mobile (F15).
//           4. Kế thừa 100% Ver 1.1: 0/0/0/0 Radar, 0 lỗi tsc --noEmit, IME
//              Protection, Cached Broken Image & bảng màu tĩnh Tailwind JIT.
// ============================================================================

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Icons } from '../common/Icons';
import {
  AiModeSwitch as DefaultAiModeSwitch,
  AiEnrichAllSwitch as DefaultAiEnrichAllSwitch
} from '../common/Controls';
import {
  Utils,
  detectSentence,
  calculateSRS,
  getSrsTimeLabel,
  getFontFamily as utilGetFontFamily,
  isValidImageUrl,
  buildSmartImageUrl
} from '../../utils/helpers';

// Tập chuỗi rác không được phép dùng làm ảnh hoặc từ khóa tìm ảnh
const INVALID_IMAGE_VALUES = new Set([
  'null',
  'undefined',
  'none',
  'n/a',
  'na',
  'false',
  'true',
  'empty',
  'no image',
  '-'
]);

/**
 * Bảng màu tĩnh cho FlashcardDisplay (chống Tailwind JIT purge ở bản build Production).
 * @type {Record<string, { checkBtn: string, speakBtn: string, backFace: string, pronText: string }>}
 */
const FLASHCARD_COLOR_THEMES = {
  sky: {
    checkBtn: 'bg-sky-500 hover:bg-sky-600',
    speakBtn: 'text-sky-500 border-sky-100',
    backFace: 'bg-sky-50 border-sky-100',
    pronText: 'text-sky-600'
  },
  red: {
    checkBtn: 'bg-red-500 hover:bg-red-600',
    speakBtn: 'text-red-500 border-red-100',
    backFace: 'bg-red-50 border-red-100',
    pronText: 'text-red-600'
  },
  blue: {
    checkBtn: 'bg-blue-500 hover:bg-blue-600',
    speakBtn: 'text-blue-500 border-blue-100',
    backFace: 'bg-blue-50 border-blue-100',
    pronText: 'text-blue-600'
  },
  indigo: {
    checkBtn: 'bg-indigo-500 hover:bg-indigo-600',
    speakBtn: 'text-indigo-500 border-indigo-100',
    backFace: 'bg-indigo-50 border-indigo-100',
    pronText: 'text-indigo-600'
  },
  emerald: {
    checkBtn: 'bg-emerald-500 hover:bg-emerald-600',
    speakBtn: 'text-emerald-500 border-emerald-100',
    backFace: 'bg-emerald-50 border-emerald-100',
    pronText: 'text-emerald-600'
  },
  green: {
    checkBtn: 'bg-green-500 hover:bg-green-600',
    speakBtn: 'text-green-500 border-green-100',
    backFace: 'bg-green-50 border-green-100',
    pronText: 'text-green-600'
  },
  orange: {
    checkBtn: 'bg-orange-500 hover:bg-orange-600',
    speakBtn: 'text-orange-500 border-orange-100',
    backFace: 'bg-orange-50 border-orange-100',
    pronText: 'text-orange-600'
  },
  purple: {
    checkBtn: 'bg-purple-500 hover:bg-purple-600',
    speakBtn: 'text-purple-500 border-purple-100',
    backFace: 'bg-purple-50 border-purple-100',
    pronText: 'text-purple-600'
  },
  pink: {
    checkBtn: 'bg-pink-500 hover:bg-pink-600',
    speakBtn: 'text-pink-500 border-pink-100',
    backFace: 'bg-pink-50 border-pink-100',
    pronText: 'text-pink-600'
  },
  cyan: {
    checkBtn: 'bg-cyan-500 hover:bg-cyan-600',
    speakBtn: 'text-cyan-500 border-cyan-100',
    backFace: 'bg-cyan-50 border-cyan-100',
    pronText: 'text-cyan-600'
  },
  slate: {
    checkBtn: 'bg-slate-500 hover:bg-slate-600',
    speakBtn: 'text-slate-500 border-slate-100',
    backFace: 'bg-slate-50 border-slate-100',
    pronText: 'text-slate-600'
  }
};

/**
 * Bảng màu tĩnh cho nhãn trạng thái Worker AI mini (chống Tailwind JIT purge)
 * @type {Record<string, string>}
 */
const WORKER_BADGE_THEMES = {
  allEnriching: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  allCooldown: 'bg-emerald-50/80 text-emerald-600 border-emerald-200',
  allStandby: 'bg-green-50 text-green-700 border-green-200',
  allBackoff: 'bg-orange-50 text-orange-700 border-orange-200',
  paused: 'bg-amber-50 text-amber-700 border-amber-200',
  smartEnriching: 'bg-purple-50 text-purple-700 border-purple-200',
  smartCooldown: 'bg-purple-50/80 text-purple-600 border-purple-200'
};

/**
 * Kiểm tra đường dẫn ảnh hợp lệ (hỗ trợ http/https/data:image)
 * @param {any} val
 * @returns {boolean}
 */
const checkIsValidImage = (val) => {
  if (typeof isValidImageUrl === 'function') return isValidImageUrl(val);
  if (typeof Utils?.isValidImageUrl === 'function') {
    return Utils.isValidImageUrl(val);
  }
  if (!val || typeof val !== 'string') return false;
  const trimmed = val.trim();
  return (
    /^https?:\/\/.+/i.test(trimmed) ||
    /^data:image\/[a-zA-Z0-9.+-]+;base64,/i.test(trimmed)
  );
};

/**
 * Lọc sạch ứng viên từ khóa ảnh Tiếng Anh (chặn rác, đường dẫn file gãy, chữ Hán)
 * @param {any} raw
 * @returns {string}
 */
const sanitizeImageKeywordCandidate = (raw) => {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';

  if (INVALID_IMAGE_VALUES.has(trimmed.toLowerCase())) return '';
  if (/[\u4e00-\u9fa5]/.test(trimmed)) return '';
  if (/(^\/|^\.\.?\/|:\\|:\/\/|\bwww\.)/i.test(trimmed)) return '';
  if (/\.(png|jpe?g|gif|webp|svg|bmp|ico|avif)(\?.*|#.*)?$/i.test(trimmed)) {
    return '';
  }
  if (!/[a-zA-Z]{2,}/.test(trimmed)) return '';

  return trimmed;
};

/**
 * Chuẩn hóa URL ảnh an toàn cho thẻ học:
 * - Giữ nguyên URL hợp lệ (http/https/data:image)
 * - Chuyển từ khóa Tiếng Anh sạch (VD từ file Excel cũ) sang URL chuẩn qua buildSmartImageUrl
 * - Trả về chuỗi rỗng nếu là giá trị rác hoặc không hợp lệ
 * @param {any} rawImage
 * @param {boolean} isSentence
 * @returns {string}
 */
const resolveCardImageUrl = (rawImage, isSentence) => {
  if (!rawImage || typeof rawImage !== 'string') return '';
  const trimmed = rawImage.trim();
  if (!trimmed) return '';

  if (checkIsValidImage(trimmed)) {
    return trimmed;
  }

  // Với câu văn, chỉ hiển thị nếu đã là URL ảnh hợp lệ
  if (isSentence) return '';

  const cleanKeyword = sanitizeImageKeywordCandidate(trimmed);
  if (!cleanKeyword) return '';

  const smartBuilder =
    typeof buildSmartImageUrl === 'function'
      ? buildSmartImageUrl
      : typeof Utils?.buildSmartImageUrl === 'function'
      ? Utils.buildSmartImageUrl
      : null;

  return smartBuilder ? smartBuilder(cleanKeyword, '', 'vocab') || '' : '';
};

/**
 * Tính toán nhãn trạng thái siêu gọn cho Worker làm giàu tự động (V6.0)
 * @param {boolean} isAiMode
 * @param {boolean} isAiEnrichAll
 * @param {Record<string, any> | null} workerStatus
 * @returns {{ text: string, title: string, className: string } | null}
 */
const buildWorkerBadge = (isAiMode, isAiEnrichAll, workerStatus) => {
  if ((!isAiMode && !isAiEnrichAll) || !workerStatus) return null;

  const mode = String(workerStatus.mode || 'idle');
  const status = String(workerStatus.status || 'idle');
  if (status === 'idle' || status === 'dwell') return null;

  const passNum = Number(workerStatus.passNumber) || 1;
  const doneCnt = Number(workerStatus.completedCount) || 0;
  const totalCnt = Number(workerStatus.totalCount) || 0;
  const skippedCnt = Number(workerStatus.skippedInPassCount) || 0;
  const currentTerm = String(workerStatus.currentTerm || '').trim();
  const waitSec = Number(workerStatus.waitSec) || 0;
  const waitLabel = waitSec > 0 ? `${waitSec}s` : '1.5s';

  // Nhánh 1: Công tắc 2 (Làm giàu ngầm vòng lặp vô hạn)
  if (isAiEnrichAll && mode === 'all') {
    if (status === 'enriching') {
      return {
        text: `✨ V${passNum} · ${doneCnt}/${totalCnt}`,
        title: currentTerm
          ? `Vòng ${passNum} (${doneCnt}/${totalCnt}${
              skippedCnt > 0 ? `, tạm bỏ qua ${skippedCnt}` : ''
            }): Đang làm giàu "${currentTerm}"`
          : `Vòng ${passNum}: Đang làm giàu (${doneCnt}/${totalCnt})`,
        className: WORKER_BADGE_THEMES.allEnriching
      };
    }
    if (status === 'cooldown') {
      return {
        text: `⏳ ${waitLabel} · ${doneCnt}/${totalCnt}`,
        title: `Nghỉ làm nguội ${waitLabel} trước thẻ kế tiếp (Vòng ${passNum}, ${doneCnt}/${totalCnt})`,
        className: WORKER_BADGE_THEMES.allCooldown
      };
    }
    if (status === 'paused') {
      return {
        text: `⏸️ Nhường AI · ${doneCnt}/${totalCnt}`,
        title:
          'Đang tạm dừng mềm nhường AI tương tác / Hộp thoại (tự chạy tiếp khi hoàn tất)',
        className: WORKER_BADGE_THEMES.paused
      };
    }
    if (status === 'standby') {
      return {
        text: `✅ Đủ ${doneCnt}/${totalCnt}`,
        title: `Đã làm giàu đủ ${doneCnt}/${totalCnt} thẻ — Đang chờ thẻ mới (0% CPU)`,
        className: WORKER_BADGE_THEMES.allStandby
      };
    }
    if (status === 'backoff') {
      return {
        text: `⏳ Thử lại ${waitLabel}`,
        title: `Giãn nhịp chờ ${waitLabel} trước khi bắt đầu Vòng ${passNum} thử lại các thẻ nghẽn (${doneCnt}/${totalCnt})`,
        className: WORKER_BADGE_THEMES.allBackoff
      };
    }
    return null;
  }

  // Nhánh 2: Chỉ Công tắc 1 (Làm giàu thông minh PA 1)
  if (isAiMode && !isAiEnrichAll && mode === 'smart') {
    if (status === 'enriching') {
      return {
        text: '✨ Đang xử lý...',
        title: currentTerm
          ? `AI thông minh đang bổ sung cho "${currentTerm}"`
          : 'AI thông minh đang bổ sung thẻ...',
        className: WORKER_BADGE_THEMES.smartEnriching
      };
    }
    if (status === 'cooldown') {
      return {
        text: `⏳ Nghỉ ${waitLabel}`,
        title: `Nghỉ làm nguội ${waitLabel} trước thẻ kế tiếp`,
        className: WORKER_BADGE_THEMES.smartCooldown
      };
    }
    if (status === 'paused') {
      return {
        text: '⏸️ Nhường AI',
        title: 'Đang tạm dừng mềm nhường AI tương tác / Hộp thoại',
        className: WORKER_BADGE_THEMES.paused
      };
    }
  }

  return null;
};

/**
 * Component hiển thị Thẻ học 3D trung tâm (FlashcardDisplay)
 * @param {Record<string, any>} props
 */
export const FlashcardDisplay = ({
  isFlipped = false,
  setIsFlipped = undefined,
  isAutoPlaying = false,
  currentCardIndex = 0,
  cards = [],
  settings = {},
  mainColor = 'sky',
  speak = undefined,
  getCardStyle = undefined,
  isAiMode = false,
  setAiMode = undefined,
  isAiEnrichAll = false,
  setIsAiEnrichAll = undefined,
  enrichWorkerStatus = null,
  t = (/** @type {string} */ k) => k,
  onMissingKey = undefined,
  isLoading = false,
  AiModeSwitch = DefaultAiModeSwitch,
  AiEnrichAllSwitch = DefaultAiEnrichAllSwitch,
  onEnrichCard = undefined,
  onNext = undefined,
  onPrev = undefined,
  onExplainGrammar = undefined,
  onSrsGrade = undefined,
  onResetSrs = undefined,
  isContentHidden = false,
  isMuted = false,
  onToggleMute = undefined,
  lang = 'en',
  onOpenHanzi = undefined,
  onJumpToCard = undefined
}) => {
  /** @type {Array<Record<string, any>>} */
  const safeCards = Array.isArray(cards) ? cards : [];
  /** @type {Record<string, any>} */
  const safeSettings = settings && typeof settings === 'object' ? settings : {};
  const theme = FLASHCARD_COLOR_THEMES[mainColor] || FLASHCARD_COLOR_THEMES.sky;

  const currentCard = safeCards[currentCardIndex] || null;
  const isDefFirst = safeSettings.startSide === 'def';
  const parsedScale = Number(safeSettings.cardSize);
  const scale = Number.isFinite(parsedScale) && parsedScale > 0 ? parsedScale : 1;

  const detectSentenceFn =
    typeof detectSentence === 'function'
      ? detectSentence
      : typeof Utils?.detectSentence === 'function'
      ? Utils.detectSentence
      : null;
  const isSentence = Boolean(
    currentCard && detectSentenceFn ? detectSentenceFn(currentCard.term) : false
  );

  // Chuẩn hóa đường dẫn ảnh an toàn (lọc rác & hỗ trợ từ khóa sạch ở dữ liệu cũ)
  const resolvedImageUrl = useMemo(
    () => resolveCardImageUrl(currentCard?.image, isSentence),
    [currentCard?.image, isSentence]
  );

  // Nhãn trạng thái siêu gọn cho Worker AI (V6.0)
  const workerBadge = useMemo(
    () => buildWorkerBadge(Boolean(isAiMode), Boolean(isAiEnrichAll), enrichWorkerStatus),
    [isAiMode, isAiEnrichAll, enrichWorkerStatus]
  );

  // Icon quay riêng cho Công tắc 1 (không bị kích hoạt khi Công tắc 2 đang chạy)
  const isSmartSwitchLoading = Boolean(
    isLoading ||
      (isAiMode &&
        !isAiEnrichAll &&
        enrichWorkerStatus?.mode === 'smart' &&
        enrichWorkerStatus?.status === 'enriching')
  );

  // Quản lý vòng đời tải ảnh bằng React State (xóa sổ lỗi khung trắng & lệch chữ)
  const [imgError, setImgError] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);
  const frontImgRef = useRef(/** @type {HTMLImageElement | null} */ (null));

  // Tự động khôi phục trạng thái ảnh mỗi khi đổi thẻ hoặc AI vừa bổ sung URL ảnh mới
  useEffect(() => {
    setImgError(false);
    setImgLoaded(false);
  }, [currentCardIndex, resolvedImageUrl]);

  // Kiểm tra trạng thái ảnh có sẵn từ bộ nhớ đệm trình duyệt (cả tải thành công lẫn lỗi từ cache)
  useEffect(() => {
    if (!resolvedImageUrl) return;
    const imgEl = frontImgRef.current;
    if (!imgEl || !imgEl.complete) return;
    if (imgEl.naturalWidth > 0) {
      setImgLoaded(true);
    } else {
      setImgError(true);
    }
  }, [currentCardIndex, resolvedImageUrl]);

  // Chỉ hiển thị khung ảnh và chừa lề md:pr-40 khi thực sự có ảnh hợp lệ chưa bị lỗi
  const showValidImage = Boolean(resolvedImageUrl && !imgError);

  // Kiểm tra xem thẻ hiện tại có đang bị khuyết các trường cốt lõi hay không
  const isMissingCoreFields = Boolean(
    currentCard &&
      (!currentCard.pronunciation ||
        String(currentCard.pronunciation).trim() === '' ||
        !currentCard.definition ||
        String(currentCard.definition).trim() === '' ||
        !currentCard.example ||
        String(currentCard.example).trim() === '' ||
        (!isSentence && !resolvedImageUrl))
  );

  const [typingInput, setTypingInput] = useState('');
  const [typingStatus, setTypingStatus] = useState('idle');
  const typingInputRef = useRef(/** @type {HTMLInputElement | null} */ (null));
  const focusTimerRef = useRef(
    /** @type {ReturnType<typeof setTimeout> | null} */ (null)
  );
  const [jumpInput, setJumpInput] = useState('');

  // [V1.09] State ẩn/hiện trường Analysis (Progressive Disclosure)
  const [showAnalysis, setShowAnalysis] = useState(false);

  // Reset các trạng thái cục bộ khi chuyển sang thẻ khác
  useEffect(() => {
    setTypingInput('');
    setTypingStatus('idle');
    setJumpInput('');
    setShowAnalysis(false);
  }, [currentCardIndex]);

  // Tự động ẩn phần phân tích khi lật thẻ về mặt trước
  useEffect(() => {
    if (!isFlipped) {
      setShowAnalysis(false);
    }
  }, [isFlipped]);

  // Phím tắt toàn cục Delete: Xóa nhanh ô gõ từ vựng và tự động Focus
  useEffect(() => {
    /** @param {KeyboardEvent} e */
    const handleGlobalKeyDown = (e) => {
      if (e.key === 'Delete') {
        const targetEl = /** @type {HTMLElement | null} */ (e.target);
        if (
          targetEl?.tagName === 'TEXTAREA' ||
          targetEl?.isContentEditable ||
          (targetEl?.tagName === 'INPUT' && targetEl !== typingInputRef.current)
        ) {
          return;
        }
        e.preventDefault();
        setTypingInput('');
        setTypingStatus('idle');
        if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
        focusTimerRef.current = setTimeout(() => {
          typingInputRef.current?.focus();
          focusTimerRef.current = null;
        }, 10);
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown);
      if (focusTimerRef.current) {
        clearTimeout(focusTimerRef.current);
        focusTimerRef.current = null;
      }
    };
  }, []);

  // Trễ hiển thị mặt chữ khi bật chế độ Kiểm tra trí nhớ (isContentHidden)
  const [delayedHidden, setDelayedHidden] = useState(Boolean(isContentHidden));
  useEffect(() => {
    if (isContentHidden) {
      setDelayedHidden(true);
    } else {
      const timer = setTimeout(() => {
        setDelayedHidden(false);
      }, 200);
      return () => clearTimeout(timer);
    }
  }, [isContentHidden, currentCardIndex]);

  // Xử lý thao tác vuốt (Swipe) trên màn hình cảm ứng
  const [touchStart, setTouchStart] = useState(
    /** @type {{ x: number, y: number } | null} */ (null)
  );
  const [touchEnd, setTouchEnd] = useState(
    /** @type {{ x: number, y: number } | null} */ (null)
  );
  const minSwipeDistance = 50;

  /** @param {React.TouchEvent} e */
  const onTouchStart = (e) => {
    if (!e.targetTouches || !e.targetTouches[0]) return;
    setTouchEnd(null);
    setTouchStart({
      x: e.targetTouches[0].clientX,
      y: e.targetTouches[0].clientY
    });
  };

  /** @param {React.TouchEvent} e */
  const onTouchMove = (e) => {
    if (!e.targetTouches || !e.targetTouches[0]) return;
    setTouchEnd({
      x: e.targetTouches[0].clientX,
      y: e.targetTouches[0].clientY
    });
  };

  const onTouchEnd = () => {
    if (!touchStart || !touchEnd) return;
    const distanceX = touchStart.x - touchEnd.x;
    const distanceY = touchStart.y - touchEnd.y;
    if (Math.abs(distanceY) > Math.abs(distanceX)) return;
    if (distanceX > minSwipeDistance && typeof onNext === 'function') onNext();
    if (distanceX < -minSwipeDistance && typeof onPrev === 'function') onPrev();
  };

  // Tính toán nhãn thời gian ôn tập tiếp theo cho 4 nút SRS
  const srsLabelFn =
    typeof getSrsTimeLabel === 'function'
      ? getSrsTimeLabel
      : typeof Utils?.getSrsTimeLabel === 'function'
      ? Utils.getSrsTimeLabel
      : null;

  /**
   * @param {string} grade
   * @returns {string}
   */
  const getSrsLabel = (grade) => {
    if (!currentCard) return '';
    const calcFn =
      typeof calculateSRS === 'function'
        ? calculateSRS
        : typeof Utils?.calculateSRS === 'function'
        ? Utils.calculateSRS
        : null;
    if (!calcFn || !srsLabelFn) return '';
    const result = calcFn(currentCard, grade, safeSettings);
    return srsLabelFn(result?.srs_interval);
  };

  // Lấy font-family theo cài đặt người dùng
  const getFontFamily = () => {
    if (typeof utilGetFontFamily === 'function') {
      return utilGetFontFamily(safeSettings);
    }
    const font = safeSettings.fontFamily || 'sans';
    switch (font) {
      case 'serif':
        return '"Noto Serif SC", serif';
      case 'kaiti':
        return '"KaiTi", "STKaiti", "楷体", "LXGW WenKai Lite", serif';
      case 'callig':
        return '"Long Cang", cursive';
      case 'cn_kaiti':
        return '"KaiTi", "STKaiti", "楷体", serif';
      default:
        return 'ui-sans-serif, system-ui, sans-serif';
    }
  };

  // Kiểm tra kết quả gõ từ vựng (chuẩn hóa NFC, loại bỏ ký tự gạch chân \u0332 & dấu câu)
  const handleCheckTyping = () => {
    if (!currentCard) return;
    /** @param {any} str */
    const clean = (str) =>
      String(str || '')
        .normalize('NFC')
        .replace(/\u0332/g, '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]/gu, '')
        .trim();
    const inputClean = clean(typingInput);
    if (!inputClean) {
      setTypingStatus('idle');
      return;
    }
    const targetClean = clean(currentCard.term);
    if (inputClean === targetClean) {
      setTypingStatus('correct');
      if (typeof speak === 'function' && !isAutoPlaying) {
        speak(currentCard.term);
      }
    } else {
      setTypingStatus('wrong');
    }
  };

  // Xử lý nhảy nhanh đến số thứ tự thẻ (Quick Jump)
  const handleJumpSubmit = () => {
    if (!jumpInput || safeCards.length === 0) {
      setJumpInput('');
      return;
    }
    let target = parseInt(String(jumpInput), 10);
    if (Number.isNaN(target)) {
      setJumpInput('');
      return;
    }
    if (target < 1) target = 1;
    if (target > safeCards.length) target = safeCards.length;
    if (typeof onJumpToCard === 'function' && target !== currentCardIndex + 1) {
      onJumpToCard(target);
    }
    setJumpInput('');
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  };

  // Kích hoạt làm giàu hoặc phân tích ngữ pháp thông minh ở mặt sau thẻ
  // Truyền silent = false khi bấm thủ công để bật loading (priority: 'high'), hiển thị Toast & không rò rỉ Rejection
  /** @param {React.MouseEvent} e */
  const handleSmartBackAiAction = (e) => {
    e.stopPropagation();
    if (isLoading) return;
    if (isMissingCoreFields && typeof onEnrichCard === 'function') {
      Promise.resolve(onEnrichCard(currentCardIndex, false)).catch(() => {});
    } else if (typeof onExplainGrammar === 'function') {
      Promise.resolve(onExplainGrammar(currentCardIndex)).catch(() => {});
    } else if (typeof onEnrichCard === 'function') {
      Promise.resolve(onEnrichCard(currentCardIndex, false)).catch(() => {});
    }
  };

  const isSrsEnabled = safeSettings.srsEnabled !== false;
  const sinoVietLabel = mainColor === 'sky' ? 'Dịch chi tiết' : t('sinoVietLabel');
  const typingPlaceholder = isSentence
    ? 'Gõ lại câu văn... (Phím Delete để xóa nhanh)'
    : 'Gõ lại từ vựng... (Phím Delete để xóa nhanh)';
  /** @type {React.CSSProperties} */
  const cardStyle = /** @type {React.CSSProperties} */ ({
    '--fc-scale': scale,
    transform: isFlipped ? 'rotateY(180deg)' : 'rotateY(0deg)'
  });
  /** @type {React.CSSProperties} */
  const inputGroupStyle = /** @type {React.CSSProperties} */ ({
    '--fc-scale': scale
  });
  const safeGetCardStyle =
    typeof getCardStyle === 'function' ? getCardStyle : () => ({});
  const formattedExample =
    typeof currentCard?.example === 'string'
      ? currentCard.example.includes('- ')
        ? currentCard.example
            .split('- ')
            .filter((p) => p.trim() !== '')
            .map((p) => '- ' + p.trim())
            .join('\n')
        : currentCard.example
      : currentCard?.example != null
      ? String(currentCard.example)
      : '';

  return (
    <div className="w-full flex flex-col items-center shrink-0 my-auto py-2">
      <style>{`
        /* [VÁ LỖI GIẬT MÀN HÌNH] Giữ chỗ thanh cuộn cho khung App chính, chống layout shift khi lật thẻ 3D */
        div.max-w-7xl.custom-scrollbar {
          scrollbar-gutter: stable;
        }
        .fc-card {
          display: grid;
          width: calc(100% * var(--fc-scale));
          max-width: 100%;
          margin: 0 auto;
          height: calc(360px * var(--fc-scale));
          will-change: transform;
          transform-style: preserve-3d;
          transition: transform 0.7s;
        }
        .fc-face {
          grid-area: 1 / 1;
          backface-visibility: hidden;
          -webkit-backface-visibility: hidden;
          border-radius: 1rem;
          box-shadow: 0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1);
          background-color: white;
          width: 100%;
          height: 100%;
          overflow: hidden;
        }
        .fc-back {
          transform: rotateY(180deg);
        }
        .fc-input-group {
          display: flex;
          gap: 0.5rem;
          margin-bottom: 1rem;
          width: calc(100% * var(--fc-scale));
          max-width: 100%;
          margin-left: auto;
          margin-right: auto;
          box-sizing: border-box;
        }
        .fc-card-image {
          position: relative;
          height: calc(120px * var(--fc-scale));
          width: auto;
          aspect-ratio: 1 / 1;
          flex-shrink: 0;
          margin-bottom: 0.5rem;
          transition: transform 0.25s ease;
        }
        @media (min-width: 768px) {
          .fc-card { width: calc(600px * var(--fc-scale)); }
          .fc-input-group { width: calc(600px * var(--fc-scale)); }
          .fc-card-image {
            position: absolute;
            right: 1rem;
            top: 50%;
            transform: translateY(-50%) rotate(6deg);
            height: 8rem;
            width: 8rem;
            margin-bottom: 0;
          }
          .fc-card-image:hover {
            transform: translateY(-50%) rotate(0deg) scale(1.1);
            z-index: 50;
          }
        }
      `}</style>

      {/* Ô gõ kiểm tra từ vựng */}
      <div className="fc-input-group" style={inputGroupStyle}>
        <input
          ref={typingInputRef}
          value={typingInput}
          onChange={(e) => {
            setTypingInput(e.target.value);
            setTypingStatus('idle');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent?.isComposing) {
              handleCheckTyping();
              e.currentTarget.blur();
            }
          }}
          className={`flex-1 min-w-0 p-3 rounded-xl border-2 outline-none transition-all font-medium shadow-sm ${
            typingStatus === 'correct'
              ? 'border-green-500 bg-green-50 text-green-700'
              : typingStatus === 'wrong'
              ? 'border-red-500 bg-red-50 text-red-700'
              : 'border-white focus:border-blue-400 focus:ring-2 focus:ring-blue-100'
          }`}
          placeholder={typingPlaceholder}
          style={{ fontFamily: getFontFamily() }}
          autoComplete="off"
          autoCapitalize="off"
        />
        <button
          type="button"
          onClick={handleCheckTyping}
          aria-label="Kiểm tra gõ từ vựng"
          className={`px-4 rounded-xl font-bold text-white shadow transition-all active:scale-95 flex items-center justify-center flex-shrink-0 ${
            typingStatus === 'correct'
              ? 'bg-green-500'
              : typingStatus === 'wrong'
              ? 'bg-red-500'
              : theme.checkBtn
          }`}
        >
          {typingStatus === 'correct' ? (
            <Icons.Check size={20} />
          ) : typingStatus === 'wrong' ? (
            <Icons.X size={20} />
          ) : (
            <Icons.CheckCircle size={20} />
          )}
        </button>
      </div>

      {/* Khung Thẻ Lật 3D */}
      <div
        className="w-full flex justify-center perspective-1000"
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
      >
        <div
          key={currentCardIndex}
          className="fc-card cursor-pointer"
          style={cardStyle}
          onClick={() => {
            if (!isAutoPlaying && typeof setIsFlipped === 'function') {
              setIsFlipped(!isFlipped);
            }
          }}
        >
          {/* ================= MẶT TRƯỚC (FRONT FACE) ================= */}
          <div className="fc-face fc-front relative flex flex-col items-center justify-between p-5 sm:p-6 border-2 border-gray-100">
            {/* Cụm 2 Công tắc AI & Nhãn trạng thái Worker siêu gọn (Góc trên bên phải) */}
            {!isFlipped && (AiModeSwitch || AiEnrichAllSwitch) && (
              <div
                data-testid="ai-switches-group"
                className="absolute top-2.5 right-2.5 z-50 flex flex-col items-end gap-1 max-w-[70%]"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center gap-0.5 sm:gap-1">
                  {AiModeSwitch && (
                    <AiModeSwitch
                      isAiMode={isAiMode}
                      setAiMode={setAiMode}
                      t={t}
                      onMissingKey={onMissingKey}
                      isLoading={isSmartSwitchLoading}
                    />
                  )}
                  {AiEnrichAllSwitch && typeof setIsAiEnrichAll === 'function' && (
                    <AiEnrichAllSwitch
                      isEnrichAll={isAiEnrichAll}
                      setIsEnrichAll={setIsAiEnrichAll}
                      onMissingKey={onMissingKey}
                      workerStatus={enrichWorkerStatus}
                    />
                  )}
                </div>

                {workerBadge && (
                  <div
                    data-testid="ai-worker-badge"
                    title={workerBadge.title}
                    className={`px-2 py-0.5 rounded-full border text-[10px] font-bold leading-tight shadow-sm truncate max-w-[170px] sm:max-w-[230px] select-none transition-colors ${workerBadge.className}`}
                  >
                    {workerBadge.text}
                  </div>
                )}
              </div>
            )}

            {/* Tính năng nhảy thẻ nhanh (Quick Jump) */}
            <div
              className="self-start flex items-center text-xs text-gray-400 relative z-[60]"
              onClick={(e) => e.stopPropagation()}
            >
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                value={
                  jumpInput !== ''
                    ? jumpInput
                    : safeCards.length > 0
                    ? currentCardIndex + 1
                    : 0
                }
                onChange={(e) => setJumpInput(e.target.value.replace(/\D/g, ''))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent?.isComposing) {
                    handleJumpSubmit();
                  }
                }}
                disabled={isAutoPlaying || safeCards.length === 0}
                className={`w-8 sm:w-10 text-center bg-transparent outline-none transition-all py-0.5 rounded font-bold ${
                  isAutoPlaying || safeCards.length === 0
                    ? 'cursor-default'
                    : 'hover:bg-gray-100 focus:bg-blue-50 focus:text-blue-600 focus:ring-1 focus:ring-blue-300 cursor-text'
                }`}
                title={isAutoPlaying ? 'Đang chạy tự động' : 'Nhập số để chuyển thẻ'}
              />
              <span className="mx-0.5">/</span>
              <span>{safeCards.length}</span>
              {jumpInput !== '' &&
                parseInt(jumpInput, 10) !== currentCardIndex + 1 && (
                  <button
                    type="button"
                    onClick={handleJumpSubmit}
                    aria-label="Chuyển tới thẻ"
                    className="ml-1.5 p-1 bg-blue-100 text-blue-600 rounded hover:bg-blue-200 transition-colors flex items-center justify-center shadow-sm"
                  >
                    <Icons.Check size={12} strokeWidth={3} />
                  </button>
                )}
            </div>

            {/* Nội dung chính mặt trước (chừa khoảng đệm an toàn phía trên chống che chữ trên Mobile) */}
            <div className="flex-1 flex flex-col md:flex-row items-center justify-center w-full relative min-h-[150px] mt-4 sm:mt-2">
              {!delayedHidden ? (
                <>
                  <div
                    className={`text-center break-words w-full order-2 md:order-1 ${
                      showValidImage ? 'md:pr-40' : 'px-4'
                    } flex-1 flex flex-col justify-center overflow-y-auto custom-scrollbar transition-all`}
                    style={{
                      ...safeGetCardStyle(false),
                      fontWeight: safeSettings.fontWeight || 'bold',
                      fontFamily: isDefFirst ? 'inherit' : getFontFamily()
                    }}
                  >
                    {isDefFirst ? currentCard?.definition : currentCard?.term}
                  </div>
                  {showValidImage && (
                    <div
                      className={`fc-card-image order-1 md:order-2 p-1 bg-white rounded-xl shadow-md border border-gray-100 overflow-hidden ${
                        !imgLoaded ? 'animate-pulse bg-gray-100' : ''
                      }`}
                    >
                      <img
                        ref={frontImgRef}
                        src={resolvedImageUrl}
                        alt={currentCard?.term || 'minh họa'}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        decoding="async"
                        onLoad={() => setImgLoaded(true)}
                        onError={() => setImgError(true)}
                        className={`w-full h-full object-contain rounded-lg transition-opacity duration-300 ${
                          imgLoaded ? 'opacity-100' : 'opacity-0'
                        }`}
                      />
                    </div>
                  )}
                </>
              ) : (
                <div className="flex flex-col items-center gap-3 animate-pulse text-gray-300 w-full justify-center">
                  <Icons.Eye size={64} className="opacity-20" />
                  <div className="flex flex-col items-center">
                    <span className="text-xs font-bold uppercase tracking-[0.2em] opacity-40">
                      Kiểm tra trí nhớ
                    </span>
                    <span className="text-[10px] italic opacity-30 mt-1">
                      Vui lòng tự nhớ mặt chữ...
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Hàng nút chức năng mặt trước (Loa, Tập viết Hán tự, Mute) */}
            <div className="flex justify-center mt-2 gap-3 shrink-0">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (typeof speak === 'function') {
                    speak(currentCard?.term);
                  }
                }}
                aria-label="Nghe phát âm"
                className={`p-3 rounded-full bg-white shadow border-2 hover:scale-105 disabled:opacity-20 ${theme.speakBtn}`}
                disabled={isContentHidden}
              >
                <Icons.Volume2 size={24} />
              </button>

              {lang === 'zh' && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (typeof onOpenHanzi === 'function') {
                      onOpenHanzi(currentCard?.term);
                    }
                  }}
                  className="p-3 rounded-full bg-white text-red-600 shadow border-2 border-red-100 hover:scale-105 transition-transform"
                  disabled={isContentHidden}
                  title="Tập viết chữ Hán"
                  aria-label="Tập viết chữ Hán"
                >
                  <Icons.Brush size={24} />
                </button>
              )}

              {isAutoPlaying && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (typeof onToggleMute === 'function') onToggleMute();
                  }}
                  className={`p-3 rounded-full shadow border-2 hover:scale-105 transition-all ${
                    isMuted
                      ? 'bg-red-50 text-red-500 border-red-100'
                      : 'bg-white text-gray-400 border-gray-200'
                  }`}
                  title={isMuted ? 'Bật tiếng' : 'Tắt tiếng (Giữ thời gian đọc)'}
                  aria-label={isMuted ? 'Bật tiếng' : 'Tắt tiếng'}
                >
                  {isMuted ? (
                    <Icons.VolumeX size={24} />
                  ) : (
                    <Icons.Volume2 size={24} className="opacity-50" />
                  )}
                </button>
              )}
            </div>
          </div>

          {/* ================= MẶT SAU (BACK FACE) ================= */}
          <div
            className={`fc-face fc-back relative ${theme.backFace} flex flex-col items-center justify-between pt-6 px-6 pb-2 border-2`}
          >
            {/* Huy hiệu chu kỳ SRS ở góc trên bên trái */}
            {isSrsEnabled && (
              <div className="absolute top-4 left-4 z-10 flex items-center gap-2">
                {currentCard?.srs_interval ? (
                  <>
                    <span
                      className={`text-[10px] font-bold px-2 py-1 rounded-full border bg-white shadow-sm ${
                        currentCard.srs_interval > 3
                          ? 'text-green-600 border-green-200'
                          : 'text-orange-600 border-orange-200'
                      }`}
                    >
                      Ôn tập:{' '}
                      {srsLabelFn
                        ? srsLabelFn(currentCard.srs_interval)
                        : `${currentCard.srs_interval}d`}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (typeof onResetSrs === 'function') onResetSrs();
                      }}
                      className="p-1 bg-white text-gray-400 rounded-full border border-gray-200 hover:text-red-500 hover:border-red-200 hover:bg-red-50 hover:rotate-180 transition-all shadow-sm"
                      title="Reset về trạng thái Mới"
                      aria-label="Reset về trạng thái Mới"
                    >
                      <Icons.RotateCcw size={14} />
                    </button>
                  </>
                ) : (
                  <span className="text-[10px] font-bold px-2 py-1 rounded-full border bg-gray-100 text-gray-500 border-gray-200">
                    Mới
                  </span>
                )}
              </div>
            )}

            {/* Thumbnail ảnh minh họa bổ trợ ở góc trên bên phải Mặt sau (tự ẩn khi mở khung Giải thích chi tiết) */}
            {!isSentence && showValidImage && !showAnalysis && (
              <div
                className="absolute top-3 right-3 z-10 w-11 h-11 sm:w-12 sm:h-12 p-0.5 bg-white/95 rounded-lg shadow-sm border border-gray-200/80 overflow-hidden pointer-events-none"
                aria-hidden="true"
              >
                <img
                  src={resolvedImageUrl}
                  alt=""
                  referrerPolicy="no-referrer"
                  loading="lazy"
                  decoding="async"
                  onError={() => setImgError(true)}
                  className={`w-full h-full object-contain rounded-md transition-opacity duration-300 ${
                    imgLoaded ? 'opacity-100' : 'opacity-0'
                  }`}
                />
              </div>
            )}

            {/* Nội dung chi tiết mặt sau */}
            <div
              className="flex flex-col items-center gap-2 overflow-y-auto custom-scrollbar w-full flex-1 justify-start mt-6 min-h-[150px]"
              style={{ ...safeGetCardStyle(true), fontFamily: 'inherit' }}
            >
              {/* [V1.12] Phiên âm + Từ loại kiểu từ điển (Dictionary Style + Parentheses) */}
              <div
                className={`${theme.pronText} font-medium flex items-center justify-center flex-wrap gap-3`}
                style={{ fontSize: '1.1em' }}
              >
                <span>{currentCard?.pronunciation}</span>
                {currentCard?.partOfSpeech && !isSentence && (
                  <span className="italic text-[0.75em] opacity-80 lowercase">
                    ({currentCard.partOfSpeech})
                  </span>
                )}
              </div>

              {/* Định nghĩa (hoặc Từ vựng nếu đang ở chế độ Nghĩa trước) */}
              <div
                className="text-gray-800 text-center my-1"
                style={{
                  fontSize: '1em',
                  marginTop: '8px',
                  fontWeight: safeSettings.fontWeight || 'bold',
                  fontFamily: isDefFirst ? getFontFamily() : 'inherit'
                }}
              >
                {isDefFirst ? currentCard?.term : currentCard?.definition}
              </div>

              {/* [V1.09] Tiết lộ Lũy tiến (Progressive Disclosure) cho trường Analysis */}
              {currentCard?.analysis && (
                <div className="w-full flex flex-col items-center mt-2 mb-1 animate-in fade-in">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowAnalysis(!showAnalysis);
                    }}
                    className={`px-3 py-1.5 rounded-full border shadow-sm transition-colors flex items-center gap-1 font-bold ${
                      showAnalysis
                        ? 'bg-purple-100 text-purple-700 border-purple-300'
                        : 'bg-purple-50 text-purple-600 border-purple-200 hover:bg-purple-100'
                    }`}
                    style={{ fontSize: '0.75em' }}
                  >
                    <Icons.Sparkles size={12} />{' '}
                    {showAnalysis
                      ? 'Ẩn giải thích'
                      : isSentence
                      ? 'Xem phân tích ngữ pháp'
                      : 'Xem phân tích chi tiết'}
                  </button>
                  {showAnalysis && (
                    <div
                      className="w-full text-left bg-white p-3 rounded-xl border border-purple-100 shadow-inner mt-2 text-gray-700 leading-relaxed overflow-y-auto custom-scrollbar animate-in slide-in-from-top-2"
                      style={{ fontSize: '0.85em', maxHeight: '150px' }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="whitespace-pre-wrap">{currentCard.analysis}</div>
                    </div>
                  )}
                </div>
              )}

              {/* Âm Hán Việt / Dịch chi tiết */}
              {currentCard?.sinoViet && (
                <div
                  className="text-gray-500 italic bg-white/50 px-2 py-1 rounded text-center mt-1"
                  style={{ fontSize: '0.85em' }}
                >
                  <span
                    className="font-bold uppercase opacity-70 mr-1"
                    style={{ fontSize: '0.9em' }}
                  >
                    {sinoVietLabel}:
                  </span>
                  {currentCard.sinoViet}
                </div>
              )}

              {/* [V1.13 DEFENSIVE RENDERING] Câu ví dụ kèm thuật toán bẻ dòng thông minh nhận diện marker "- " */}
              {formattedExample && (
                <div
                  className="text-gray-600 text-left italic w-full border-t border-gray-200 pt-2 whitespace-pre-wrap mt-2"
                  style={{ fontSize: '0.85em' }}
                >
                  {formattedExample}
                </div>
              )}

              {/* Nút gọi AI tạo phân tích hoặc làm giàu toàn diện nếu thẻ còn thiếu thông tin */}
              {(!currentCard?.analysis || (isMissingCoreFields && onEnrichCard)) && (
                <button
                  type="button"
                  onClick={handleSmartBackAiAction}
                  disabled={isLoading}
                  className={`mt-2 px-3 py-1.5 bg-purple-50 text-purple-600 font-bold border border-purple-200 rounded-full shadow-sm hover:bg-purple-100 transition-colors flex items-center gap-1 shrink-0 disabled:opacity-50 ${
                    isLoading ? 'animate-pulse cursor-wait' : ''
                  }`}
                  style={{ fontSize: '0.75em' }}
                >
                  <Icons.Sparkles size={12} />{' '}
                  {isLoading
                    ? 'Đang xử lý AI...'
                    : isMissingCoreFields && onEnrichCard
                    ? 'Làm giàu thẻ & Phân tích AI'
                    : isSentence
                    ? 'Tạo phân tích ngữ pháp'
                    : 'Tạo phân tích chi tiết'}
                </button>
              )}
            </div>

            {/* 4 Nút chấm điểm SRS (Again / Hard / Good / Easy) */}
            {typeof onSrsGrade === 'function' && isSrsEnabled && (
              <div className="w-full mt-2 pt-2 border-t border-gray-200/30 grid grid-cols-4 gap-1.5 z-20 shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSrsGrade('again');
                  }}
                  className="flex flex-row items-center justify-center gap-1 py-2 px-0.5 bg-red-100 text-red-700 rounded-lg hover:bg-red-200 active:scale-95 transition-all"
                >
                  <span className="text-[10px] font-bold uppercase">{t('srsAgain')}</span>
                  <span className="text-[9px] opacity-70 font-mono">
                    {getSrsLabel('again')}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSrsGrade('hard');
                  }}
                  className="flex flex-row items-center justify-center gap-1 py-2 px-0.5 bg-orange-100 text-orange-700 rounded-lg hover:bg-orange-200 active:scale-95 transition-all"
                >
                  <span className="text-[10px] font-bold uppercase">{t('srsHard')}</span>
                  <span className="text-[9px] opacity-70 font-mono">
                    {getSrsLabel('hard')}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSrsGrade('good');
                  }}
                  className="flex flex-row items-center justify-center gap-1 py-2 px-0.5 bg-blue-100 text-blue-700 rounded-lg hover:bg-blue-200 active:scale-95 transition-all"
                >
                  <span className="text-[10px] font-bold uppercase">{t('srsGood')}</span>
                  <span className="text-[9px] opacity-70 font-mono">
                    {getSrsLabel('good')}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSrsGrade('easy');
                  }}
                  className="flex flex-row items-center justify-center gap-1 py-2 px-0.5 bg-green-100 text-green-700 rounded-lg hover:bg-green-200 active:scale-95 transition-all"
                >
                  <span className="text-[10px] font-bold uppercase">{t('srsEasy')}</span>
                  <span className="text-[9px] opacity-70 font-mono">
                    {getSrsLabel('easy')}
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

// Gắn vào window để tương thích ngược
if (typeof window !== 'undefined') {
  /** @type {any} */ (window).FlashcardDisplay = FlashcardDisplay;
}

export default FlashcardDisplay;