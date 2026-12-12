// ============================================================================
// FILE 73e/120: src/features/exam/renderers/AtomicQuestionRenderer.jsx
// NGUỒN GỐC: Tầng 5 - Sóng 4B-2 (Tách từ ExamUIShell.jsx Ver 1.2)
// PHIÊN BẢN: Ver 1.1
// NGÀY GIỜ NÂNG CẤP: 12/12/2026 - 22:38 (GMT+7)
// NHIỆM VỤ: Bộ render và chấm điểm nguyên tử cho từng câu hỏi trong Phòng thi
//           Khảo thí (dùng `key={questionKey}` ở tầng cha để reset sạch state).
//           - Quản lý state tương tác, đồng hồ đọc giải thích, Bookmark NFC,
//             phát băng Listening 4 tham số và ghi lỗi sai `onLogWrong`.
//           - Điều phối hiển thị tới 8 Question Bodies trong cụm `renderers/`.
//           - Bảo toàn 1:1 chữ ký `onSubmitAnswer(answerPayload, isCorrect)`
//             và schema `{ selectedWord, correction, text }` cho `spot_mistake`.
//           Nâng cấp Ver 1.1 (Vá 3 lỗi ts(2322) khớp 1:1 InputAndSentenceRenderers.jsx):
//           1. SpotMistakeQuestionBody: `onMistakeStepChange` -> `onBackToStep1`.
//           2. ScrambleQuestionBody: `onAddToken` -> `onSelectToken`.
//           3. MatchQuestionBody: `onMatchRightClick` -> `onClickRight`.
// ============================================================================

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Icons } from '@/components/common/Icons';
import { Utils } from '@/utils/helpers';
import {
  EXAM_COLOR_THEMES,
  QUESTION_TYPE_LABELS,
  CJK_REGEX,
  stripPhoneticStars,
  normalizeNfcKey,
  readSafeReviewDelay,
  resolveQuestionLang,
  resolveCanonicalQuestionType,
  buildScrambledTokens
} from './examShellUtils';
import {
  OddOneOutQuestionBody,
  DefaultMcqQuestionBody
} from './ChoiceRenderers';
import {
  FillBlankQuestionBody,
  SpotMistakeQuestionBody,
  ScrambleQuestionBody,
  MatchQuestionBody
} from './InputAndSentenceRenderers';
import {
  ReadingQuestionBody,
  ListeningQuestionBody,
  ImageQuizQuestionBody
} from './MediaAndReadingRenderers';

// ============================================================================
// COMPONENT: BỘ RENDER & CHẤM ĐIỂM NGUYÊN TỬ (ATOMIC QUESTION RENDERER)
// ============================================================================
/**
 * @param {{
 *   question: any,
 *   currentIndex: number,
 *   lang?: string,
 *   mainColor?: string,
 *   onPlay?: ((text: string, rate?: any, forceVoiceName?: any, onEndCallback?: any) => void) | undefined,
 *   stopAllSpeech?: (() => void) | undefined,
 *   notifyToast?: ((msg: string, type?: string) => void) | undefined,
 *   onBookmark?: ((card: Record<string, any>) => void) | undefined,
 *   notebook?: any[] | undefined,
 *   onLogWrong?: ((card: Record<string, any>) => void) | undefined,
 *   onSubmitAnswer?: ((answerPayload: any, isCorrect: boolean) => void) | undefined,
 *   setTransitionState?: ((isTrans: boolean) => void) | undefined,
 *   examCooldown?: number,
 *   isHydrating?: boolean
 * }} props
 */
export const AtomicQuestionRenderer = ({
  question,
  currentIndex,
  lang = 'en',
  mainColor = 'indigo',
  onPlay = undefined,
  stopAllSpeech = undefined,
  notifyToast = undefined,
  onBookmark = undefined,
  notebook = undefined,
  onLogWrong = undefined,
  onSubmitAnswer = undefined,
  setTransitionState = undefined,
  examCooldown = 0,
  isHydrating = false
}) => {
  // Bóc chuẩn 2 lớp { id, metadata, content } (tương thích ngược nếu nhận object phẳng)
  const meta = useMemo(
    () =>
      question?.metadata && typeof question.metadata === 'object'
        ? question.metadata
        : {},
    [question]
  );
  const content = useMemo(
    () =>
      question?.content && typeof question.content === 'object'
        ? question.content
        : question && typeof question === 'object'
        ? question
        : {},
    [question]
  );

  const effectiveLang = useMemo(
    () => resolveQuestionLang(meta, lang),
    [meta, lang]
  );
  const qType = useMemo(
    () => resolveCanonicalQuestionType(meta, content, question),
    [meta, content, question]
  );
  const theme = EXAM_COLOR_THEMES[mainColor] || EXAM_COLOR_THEMES.indigo;

  // State chấm điểm cục bộ trước khi đẩy kết quả lên useExamLogic
  const [localStatus, setLocalStatus] = useState('idle'); // 'idle' | 'correct' | 'wrong'
  const [answerPayloadRecord, setAnswerPayloadRecord] = useState(
    /** @type {any} */ ('')
  );
  const [earnedPoints, setEarnedPoints] = useState(0);
  const [isCommitted, setIsCommitted] = useState(false);

  // State riêng cho các dạng câu hỏi tương tác
  const [selectedIdx, setSelectedIdx] = useState(
    /** @type {number | null} */ (null)
  );
  const [textInput, setTextInput] = useState('');
  const [selectedChunks, setSelectedChunks] = useState(
    /** @type {number[]} */ ([])
  );
  const [mistakeStep, setMistakeStep] = useState(1); // 1: Chọn từ sai, 2: Gõ từ sửa
  const [scrambleSelected, setScrambleSelected] = useState(
    /** @type {Array<{ id: string, text: string }>} */ ([])
  );
  const [listenPlays, setListenPlays] = useState(0);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [failedImgIndices, setFailedImgIndices] = useState(
    /** @type {Record<number, boolean>} */ ({})
  );

  // State riêng cho dạng bài Nối từ (Match dạng 2 cột)
  const [matchLeftSelected, setMatchLeftSelected] = useState(
    /** @type {{ id: string, text: string, pairId: string } | null} */ (null)
  );
  const [matchedPairIds, setMatchedPairIds] = useState(
    /** @type {string[]} */ ([])
  );
  const [matchMistakes, setMatchMistakes] = useState(0);

  // Bộ đếm đọc lời giải thích trước khi đẩy sang useExamLogic
  const [postDelay, setPostDelay] = useState(() => readSafeReviewDelay());
  const [isPaused, setIsPaused] = useState(false);

  const hasSubmittedRef = useRef(false);
  const audioTimerRef = useRef(
    /** @type {ReturnType<typeof setTimeout> | null} */ (null)
  );
  const isMountedRef = useRef(true);

  // Khóa cứng ref cho hàm cleanup để unmount effect không chạy oan giữa câu
  const stopAllSpeechRef = useRef(stopAllSpeech);
  const setTransitionStateRef = useRef(setTransitionState);

  useEffect(() => {
    stopAllSpeechRef.current = stopAllSpeech;
  }, [stopAllSpeech]);

  useEffect(() => {
    setTransitionStateRef.current = setTransitionState;
  }, [setTransitionState]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (audioTimerRef.current) {
        clearTimeout(audioTimerRef.current);
        audioTimerRef.current = null;
      }
      if (typeof stopAllSpeechRef.current === 'function') {
        stopAllSpeechRef.current();
      }
      if (typeof setTransitionStateRef.current === 'function') {
        setTransitionStateRef.current(false);
      }
    };
  }, []);

  // Đóng băng đồng hồ phòng thi (timeRemaining) khi thí sinh đang đọc giải thích
  useEffect(() => {
    if (
      localStatus !== 'idle' &&
      typeof setTransitionStateRef.current === 'function'
    ) {
      setTransitionStateRef.current(true);
    }
  }, [localStatus]);

  // Khởi tạo danh sách từ xáo trộn cho dạng bài Ghép câu (Scramble)
  const scramblePool = useMemo(() => {
    if (qType !== 'scramble') return [];
    return buildScrambledTokens(content, effectiveLang);
  }, [qType, content, effectiveLang]);

  // Khởi tạo 2 cột Trái/Phải cho dạng bài Nối ô (Match)
  const matchColumns = useMemo(() => {
    if (qType !== 'match') return { left: [], right: [] };
    const pairs = Array.isArray(content?.pairs) ? content.pairs : [];
    const traps = Array.isArray(content?.traps) ? content.traps : [];

    const left = pairs.map((p, idx) => ({
      id: p.id || 'pair_' + idx,
      text: p.term || p.question || '',
      pairId: p.id || 'pair_' + idx
    }));

    const rightItems = [
      ...pairs.map((p, idx) => ({
        id: 'r_' + (p.id || idx),
        text: p.definition || p.meaning || p.answer || '',
        pairId: p.id || 'pair_' + idx,
        isTrap: false
      })),
      ...traps.map((t, idx) => ({
        id: 'trap_' + idx,
        text:
          typeof t === 'object' && t !== null
            ? t.definition || t.meaning || t.text || ''
            : String(t || ''),
        pairId: 'TRAP_' + idx,
        isTrap: true
      }))
    ];

    return {
      left:
        typeof Utils?.shuffleArray === 'function'
          ? Utils.shuffleArray([...left])
          : left,
      right:
        typeof Utils?.shuffleArray === 'function'
          ? Utils.shuffleArray([...rightItems])
          : rightItems
    };
  }, [qType, content]);

  // Tách câu thành các mảnh tương tác cho dạng bài Tìm lỗi sai (Shadow Chunking)
  const mistakeChunks = useMemo(() => {
    if (qType !== 'spot_mistake') return [];
    const sentence = String(
      content?.wrongSentence || content?.question?.term || content?.term || ''
    ).trim();
    if (!sentence) return [];

    const hasChinese = CJK_REGEX.test(sentence);
    if (effectiveLang === 'zh' || hasChinese) {
      return Array.from(sentence).filter((ch) => ch.trim().length > 0);
    }
    return sentence.split(/\s+/).filter(Boolean);
  }, [qType, content, effectiveLang]);

  // Trích xuất cấu trúc câu hỏi con khi đang ở dạng Đọc hiểu (Reading)
  const readingDescriptor = useMemo(() => {
    if (qType !== 'reading') return null;
    const passageText = String(
      content?.passage || content?.passageData?.passage || ''
    ).trim();
    const subQ =
      content?.currentSubQuestion ||
      (Array.isArray(content?.passageData?.questions)
        ? content.passageData.questions[0]
        : null) ||
      null;

    const metaType = String(meta?.type || '').toLowerCase();
    const rawSubType = String(
      meta?._subType || subQ?.type || subQ?.subType || ''
    )
      .toLowerCase()
      .trim();

    let subType = 'mcq';
    if (rawSubType === 'fill_blank' || metaType.includes('fill_blank')) {
      subType = 'fill_blank';
    } else if (rawSubType === 'tfng') {
      subType = 'tfng';
    }

    const questionText =
      subType === 'fill_blank'
        ? content?.displaySentence || subQ?.questionText || content?.term || ''
        : content?.term || subQ?.questionText || content?.question?.term || '';

    const correctAnswer =
      subType === 'fill_blank'
        ? content?.targetWord || subQ?.correctAnswer || ''
        : subQ?.correctAnswer || '';

    let options = [];
    if (Array.isArray(content?.options) && content.options.length > 0) {
      options = content.options;
    } else if (Array.isArray(subQ?.options) && subQ.options.length > 0) {
      options = subQ.options;
    } else if (subType === 'tfng') {
      options = ['True', 'False', 'Not Given'];
    }

    return {
      passageText,
      subType,
      questionText,
      correctAnswer,
      options
    };
  }, [qType, content, meta]);

  // Lấy lời giải thích / đáp án chuẩn để hiển thị sau khi chốt câu trả lời
  const explanationInfo = useMemo(() => {
    let rightAns =
      content?.targetWord ||
      content?.oddWord ||
      content?.correction ||
      content?.correctAnswer ||
      readingDescriptor?.correctAnswer ||
      '';

    if (!rightAns && qType === 'scramble') {
      rightAns =
        content?.term || content?.origin?.term || content?.targetSentence || '';
    }

    if (!rightAns && Array.isArray(content?.options)) {
      const found = content.options.find(
        (o) =>
          o &&
          (o.isCorrect === true || String(o.isCorrect).toLowerCase() === 'true')
      );
      if (found) rightAns = stripPhoneticStars(found.text || found.term || '');
    }

    if (!rightAns && content?.origin?.term) {
      rightAns = content.origin.term;
    }

    const explain =
      content?.explanation ||
      content?.analysis ||
      content?.hint ||
      content?.definition ||
      content?.origin?.definition ||
      content?.origin?.meaning ||
      content?.question?.meaning ||
      '';

    return {
      rightAns: stripPhoneticStars(rightAns),
      explain: String(explain || '')
    };
  }, [content, qType, readingDescriptor]);

  // Trích xuất thẻ chuẩn 12 cột để kiểm tra Bookmark & lưu Sổ tay / Lỗi sai
  const bookmarkTarget = useMemo(() => {
    if (!content || typeof content !== 'object') return null;

    if (content.origin && content.origin.term) {
      const orig = content.origin;
      const def = orig.definition || orig.meaning || explanationInfo.explain || '';
      return {
        ...orig,
        term: String(orig.term).trim(),
        definition: def,
        meaning: def,
        language: orig.language || effectiveLang
      };
    }

    if (qType === 'spot_mistake') {
      const term = String(
        content.correction || content.wrongSentence || content.term || ''
      ).trim();
      if (!term) return null;
      const def =
        content.definition ||
        content.explanation ||
        'Sửa "' +
          (content.wrongWord || content.errorWord || '') +
          '" ➔ "' +
          (content.correction || '') +
          '"';
      return {
        term,
        definition: def,
        meaning: def,
        example: content.wrongSentence || '',
        analysis: content.explanation || '',
        language: effectiveLang
      };
    }

    if (qType === 'fill_blank' || readingDescriptor?.subType === 'fill_blank') {
      const term = String(
        content.targetWord || readingDescriptor?.correctAnswer || ''
      ).trim();
      if (!term) return null;
      const def = content.hint || content.definition || content.explanation || '';
      return {
        term,
        definition: def,
        meaning: def,
        example: content.displaySentence || readingDescriptor?.questionText || '',
        analysis: content.explanation || '',
        language: effectiveLang
      };
    }

    if (qType === 'odd_one_out' && content.oddWord) {
      const def = content.explanation || 'Từ khác loại';
      return {
        term: String(content.oddWord).trim(),
        definition: def,
        meaning: def,
        example: Array.isArray(content.words) ? content.words.join(', ') : '',
        analysis: content.explanation || '',
        language: effectiveLang
      };
    }

    const fallbackTerm = stripPhoneticStars(
      content.term || content.question?.term || explanationInfo.rightAns || ''
    ).trim();
    if (!fallbackTerm) return null;

    const fallbackDef =
      content.definition ||
      content.question?.meaning ||
      explanationInfo.explain ||
      explanationInfo.rightAns ||
      '';
    return {
      term: fallbackTerm,
      pronunciation: content.pronunciation || content.question?.phonetic || '',
      definition: fallbackDef,
      meaning: fallbackDef,
      example: content.example || content.displaySentence || '',
      analysis: content.explanation || content.analysis || '',
      language: effectiveLang
    };
  }, [content, qType, readingDescriptor, explanationInfo, effectiveLang]);

  const isBookmarked = useMemo(() => {
    if (!bookmarkTarget?.term || !Array.isArray(notebook)) return false;
    const targetKey = normalizeNfcKey(bookmarkTarget.term);
    if (!targetKey) return false;
    return notebook.some((item) => normalizeNfcKey(item?.term) === targetKey);
  }, [bookmarkTarget, notebook]);

  // Chốt kết quả câu hỏi cục bộ và mở bảng Giải thích
  const finalizeQuestion = useCallback(
    (isCorrect, answerPayload, basePoints = 10) => {
      if (hasSubmittedRef.current || localStatus !== 'idle') return;
      if (typeof stopAllSpeechRef.current === 'function') {
        stopAllSpeechRef.current();
      }

      const pts = isCorrect ? basePoints : 0;
      setLocalStatus(isCorrect ? 'correct' : 'wrong');
      setAnswerPayloadRecord(answerPayload);
      setEarnedPoints(pts);

      if (!isCorrect && typeof onLogWrong === 'function' && bookmarkTarget?.term) {
        const safeDef =
          bookmarkTarget.definition ||
          bookmarkTarget.meaning ||
          explanationInfo.explain ||
          'Câu sai trong kỳ thi Khảo thí';
        onLogWrong({
          id: 'exam_err_' + Date.now() + '_' + currentIndex,
          term: bookmarkTarget.term,
          pronunciation: bookmarkTarget.pronunciation || '',
          definition: safeDef,
          meaning: safeDef,
          example: bookmarkTarget.example || '',
          analysis: bookmarkTarget.analysis || explanationInfo.explain || '',
          language: effectiveLang
        });
      }
    },
    [
      localStatus,
      onLogWrong,
      bookmarkTarget,
      explanationInfo.explain,
      currentIndex,
      effectiveLang
    ]
  );

  // Đẩy kết quả chính thức lên useExamLogic theo ĐÚNG chữ ký submitAnswer(answerObj, isCorrect)
  const commitToExamEngine = useCallback(() => {
    if (hasSubmittedRef.current) return;
    hasSubmittedRef.current = true;
    setIsCommitted(true);
    if (typeof stopAllSpeechRef.current === 'function') {
      stopAllSpeechRef.current();
    }
    if (typeof setTransitionStateRef.current === 'function') {
      setTransitionStateRef.current(false);
    }

    if (typeof onSubmitAnswer === 'function') {
      onSubmitAnswer(answerPayloadRecord, localStatus === 'correct');
    }
  }, [onSubmitAnswer, answerPayloadRecord, localStatus]);

  // Đồng hồ tự động chuyển câu sau khi đã hiện giải thích
  useEffect(() => {
    if (localStatus === 'idle' || isPaused || isCommitted) return undefined;
    if (postDelay <= 0) {
      commitToExamEngine();
      return undefined;
    }
    const timer = setTimeout(() => {
      setPostDelay((prev) => prev - 1);
    }, 1000);
    return () => clearTimeout(timer);
  }, [localStatus, isPaused, isCommitted, postDelay, commitToExamEngine]);

  // Helper kiểm tra 1 option MCQ có phải đáp án đúng không (làm sạch dấu * trước khi so sánh)
  const isOptionCorrect = useCallback(
    (opt, fallbackCorrectAnswer = '') => {
      if (typeof opt === 'object' && opt !== null && opt.isCorrect !== undefined) {
        return (
          opt.isCorrect === true ||
          String(opt.isCorrect).toLowerCase() === 'true'
        );
      }
      const rawOptText =
        typeof opt === 'object' && opt !== null
          ? opt.text || opt.term || ''
          : String(opt || '');
      const rawExpected =
        fallbackCorrectAnswer ||
        content?.correctAnswer ||
        readingDescriptor?.correctAnswer ||
        '';
      const cleanExpected = stripPhoneticStars(rawExpected).trim();
      if (!cleanExpected) return false;

      const cleanOptText = stripPhoneticStars(rawOptText);
      return (
        Utils.advancedNormalize(cleanOptText, effectiveLang) ===
        Utils.advancedNormalize(cleanExpected, effectiveLang)
      );
    },
    [content, readingDescriptor, effectiveLang]
  );

  // ==========================================================================
  // CÁC HÀM XỬ LÝ SỰ KIỆN CHO TỪNG DẠNG BÀI THI
  // ==========================================================================

  // 1. Chọn đáp án Trắc nghiệm / Ngữ âm / Đoán hình / Nghe hiểu / Đọc hiểu MCQ & TFNG
  const handleSelectOption = (opt, idx, fallbackCorrectAnswer = '') => {
    if (localStatus !== 'idle') return;
    setSelectedIdx(idx);

    const rawText =
      typeof opt === 'object' && opt !== null
        ? opt.text || opt.term || ''
        : String(opt || '');
    const cleanDisplayText = stripPhoneticStars(rawText).trim();
    const isRight = isOptionCorrect(opt, fallbackCorrectAnswer);

    finalizeQuestion(isRight, cleanDisplayText || rawText, 10);
  };

  // 2. Chọn Từ khác loại (Odd One Out)
  const handleSelectOddWord = (word, idx) => {
    if (localStatus !== 'idle') return;
    setSelectedIdx(idx);
    const isRight =
      Utils.advancedNormalize(word, effectiveLang) ===
      Utils.advancedNormalize(content?.oddWord || '', effectiveLang);
    finalizeQuestion(isRight, word, 10);
  };

  // 3. Kiểm tra Điền từ (Fill Blank & Reading Fill Blank)
  const handleCheckFillBlank = (customVal = null) => {
    if (localStatus !== 'idle') return;
    const rawAns = customVal !== null ? customVal : textInput;
    if (!String(rawAns).trim()) return;

    const target =
      content?.targetWord ||
      readingDescriptor?.correctAnswer ||
      content?.correctAnswer ||
      content?.origin?.term ||
      '';
    const isRight =
      Boolean(String(target).trim()) &&
      Utils.advancedNormalize(rawAns, effectiveLang) ===
        Utils.advancedNormalize(target, effectiveLang);

    setTextInput(String(rawAns));
    finalizeQuestion(isRight, String(rawAns).trim(), 15);
  };

  // 4. Kiểm tra Tìm lỗi sai (Spot Mistake)
  const handleToggleMistakeChunk = (idx) => {
    setSelectedChunks((prev) =>
      prev.includes(idx)
        ? prev.filter((i) => i !== idx)
        : [...prev, idx].sort((a, b) => a - b)
    );
  };

  const handleVerifyMistakeChunk = () => {
    if (selectedChunks.length === 0 || localStatus !== 'idle') return;
    setMistakeStep(2);
  };

  const handleBackToMistakeStep1 = () => {
    setMistakeStep(1);
  };

  const handleCheckMistakeCorrection = () => {
    if (!textInput.trim() || localStatus !== 'idle') return;
    const selectedText = selectedChunks
      .map((i) => mistakeChunks[i])
      .join(effectiveLang === 'zh' ? '' : ' ');

    const expectedError = String(
      content?.wrongWord || content?.errorWord || ''
    ).trim();
    const expectedCorrection = String(content?.correction || '').trim();

    const normSelected = Utils.advancedNormalize(selectedText, effectiveLang);
    const normExpectedError = Utils.advancedNormalize(
      expectedError,
      effectiveLang
    );
    const normInput = Utils.advancedNormalize(textInput, effectiveLang);
    const normExpectedCorrection = Utils.advancedNormalize(
      expectedCorrection,
      effectiveLang
    );

    const hitError =
      Boolean(normExpectedError) &&
      (normSelected === normExpectedError ||
        normSelected.includes(normExpectedError) ||
        normExpectedError.includes(normSelected));

    const hitCorrection =
      (Boolean(normExpectedCorrection) && normInput === normExpectedCorrection) ||
      (Boolean(content?.origin?.term) &&
        normInput ===
          Utils.advancedNormalize(content.origin.term, effectiveLang));

    const isRight = Boolean(hitError && hitCorrection);
    // Đúng schema { selectedWord, correction } của useExamLogic.exportExamToExcel
    finalizeQuestion(
      isRight,
      {
        selectedWord: selectedText,
        correction: textInput.trim(),
        text: 'Chọn: "' + selectedText + '" ➔ Sửa: "' + textInput.trim() + '"'
      },
      15
    );
  };

  // 5. Kiểm tra Ghép câu (Scramble)
  const handleAddScrambleToken = (item) => {
    setScrambleSelected((prev) => [...prev, item]);
  };

  const handleRemoveScrambleToken = (itemId) => {
    setScrambleSelected((prev) => prev.filter((s) => s.id !== itemId));
  };

  const handleCheckScramble = () => {
    if (localStatus !== 'idle' || scrambleSelected.length === 0) return;
    const joined = scrambleSelected
      .map((item) => item.text)
      .join(effectiveLang === 'zh' ? '' : ' ')
      .trim();

    if (!joined) return;
    const targetSentence =
      content?.term ||
      content?.origin?.term ||
      content?.targetSentence ||
      content?.correctAnswer ||
      '';
    const isRight =
      Boolean(String(targetSentence).trim()) &&
      Utils.advancedNormalize(joined, effectiveLang) ===
        Utils.advancedNormalize(targetSentence, effectiveLang);

    finalizeQuestion(isRight, joined, 15);
  };

  // 6. Xử lý Nối từ (Match dạng 2 cột — hiển thị rõ lượt sai & báo Toast lần sai 1)
  const handleMatchRightClick = (rightItem) => {
    if (localStatus !== 'idle' || !matchLeftSelected) return;
    if (matchedPairIds.includes(rightItem.pairId)) return;

    if (matchLeftSelected.pairId === rightItem.pairId && !rightItem.isTrap) {
      const nextMatched = [...matchedPairIds, rightItem.pairId];
      setMatchedPairIds(nextMatched);
      setMatchLeftSelected(null);

      if (nextMatched.length >= matchColumns.left.length) {
        finalizeQuestion(
          matchMistakes === 0,
          'Hoàn thành nối ' +
            nextMatched.length +
            ' cặp (Sai ' +
            matchMistakes +
            ' lần)',
          15
        );
      }
    } else {
      const nextMistakes = matchMistakes + 1;
      setMatchMistakes(nextMistakes);
      setMatchLeftSelected(null);
      if (nextMistakes >= 2) {
        finalizeQuestion(false, 'Nối sai quá số lượt quy định', 0);
      } else if (typeof notifyToast === 'function') {
        notifyToast('Nối chưa khớp! Bạn còn 1 lượt thử.', 'warning');
      }
    }
  };

  // 7. Phát âm thanh Kịch bản Nghe (Listening) theo chuẩn 4 tham số useAppLogic
  const handlePlayListeningScript = () => {
    if (isPlayingAudio) return;
    const maxPlays = content?.maxPlays || 2;
    if (listenPlays >= maxPlays) {
      if (typeof notifyToast === 'function') {
        notifyToast(
          'Bạn đã dùng hết ' +
            maxPlays +
            '/' +
            maxPlays +
            ' lượt nghe cho câu này.',
          'warning'
        );
      }
      return;
    }

    const scriptText = String(
      content?.audioScript ||
        content?.transcript ||
        content?.question?.term ||
        ''
    ).trim();
    if (!scriptText) {
      if (typeof notifyToast === 'function') {
        notifyToast('Câu hỏi này chưa có kịch bản âm thanh.', 'warning');
      }
      return;
    }
    if (typeof onPlay !== 'function') {
      if (typeof notifyToast === 'function') {
        notifyToast('Bộ phát âm thanh hiện chưa sẵn sàng.', 'error');
      }
      return;
    }

    setListenPlays((p) => p + 1);
    setIsPlayingAudio(true);

    const finishPlayback = () => {
      if (audioTimerRef.current) {
        clearTimeout(audioTimerRef.current);
        audioTimerRef.current = null;
      }
      if (isMountedRef.current) {
        setIsPlayingAudio(false);
      }
    };

    // Truyền chuẩn 4 tham số: speak(text, rate=null, forceVoiceName=null, onEndCallback)
    onPlay(scriptText, null, null, finishPlayback);

    // Timer dự phòng chống kẹt trạng thái nút loa nếu trình duyệt không kích hoạt onend
    const estDuration = Math.min(
      30000,
      Math.max(4000, scriptText.split(/\s+/).length * 520)
    );
    if (audioTimerRef.current) clearTimeout(audioTimerRef.current);
    audioTimerRef.current = setTimeout(finishPlayback, estDuration);
  };

  // 8. Đánh dấu ảnh lỗi thuần React State cho ImageQuiz
  const handleImageError = (idx) => {
    setFailedImgIndices((prev) => ({ ...prev, [idx]: true }));
  };

  // 9. Bỏ qua câu hỏi
  const handleSkipQuestion = () => {
    if (localStatus !== 'idle') return;
    if (qType === 'spot_mistake') {
      finalizeQuestion(
        false,
        { selectedWord: '[Bỏ qua]', correction: '', text: '[Bỏ qua]' },
        0
      );
      return;
    }
    finalizeQuestion(false, '[Bỏ qua]', 0);
  };

  // ==========================================================================
  // ĐIỀU PHỐI RENDER NỘI DUNG CHI TIẾT THEO 9 DẠNG CÂU HỎI KHẢO THÍ
  // ==========================================================================
  const renderQuestionBody = () => {
    if (qType === 'reading' && readingDescriptor) {
      return (
        <ReadingQuestionBody
          readingDescriptor={readingDescriptor}
          localStatus={localStatus}
          selectedIdx={selectedIdx}
          textInput={textInput}
          isOptionCorrect={isOptionCorrect}
          onTextInputChange={setTextInput}
          onCheckFillBlank={handleCheckFillBlank}
          onSelectOption={handleSelectOption}
        />
      );
    }

    if (qType === 'listening') {
      return (
        <ListeningQuestionBody
          content={content}
          listenPlays={listenPlays}
          isPlayingAudio={isPlayingAudio}
          localStatus={localStatus}
          selectedIdx={selectedIdx}
          isOptionCorrect={isOptionCorrect}
          onPlayListeningScript={handlePlayListeningScript}
          onSelectOption={handleSelectOption}
        />
      );
    }

    if (qType === 'image_quiz') {
      return (
        <ImageQuizQuestionBody
          content={content}
          localStatus={localStatus}
          selectedIdx={selectedIdx}
          failedImgIndices={failedImgIndices}
          isOptionCorrect={isOptionCorrect}
          onSelectOption={handleSelectOption}
          onImageError={handleImageError}
        />
      );
    }

    if (qType === 'odd_one_out') {
      return (
        <OddOneOutQuestionBody
          content={content}
          effectiveLang={effectiveLang}
          localStatus={localStatus}
          selectedIdx={selectedIdx}
          onSelectOddWord={handleSelectOddWord}
        />
      );
    }

    if (qType === 'fill_blank') {
      return (
        <FillBlankQuestionBody
          content={content}
          textInput={textInput}
          localStatus={localStatus}
          onTextInputChange={setTextInput}
          onCheckFillBlank={handleCheckFillBlank}
        />
      );
    }

    if (qType === 'spot_mistake') {
      return (
        <SpotMistakeQuestionBody
          content={content}
          mistakeChunks={mistakeChunks}
          selectedChunks={selectedChunks}
          mistakeStep={mistakeStep}
          textInput={textInput}
          localStatus={localStatus}
          onToggleChunk={handleToggleMistakeChunk}
          onVerifyMistakeChunk={handleVerifyMistakeChunk}
          onBackToStep1={handleBackToMistakeStep1}
          onTextInputChange={setTextInput}
          onCheckMistakeCorrection={handleCheckMistakeCorrection}
        />
      );
    }

    if (qType === 'scramble') {
      return (
        <ScrambleQuestionBody
          content={content}
          scramblePool={scramblePool}
          scrambleSelected={scrambleSelected}
          localStatus={localStatus}
          onSelectToken={handleAddScrambleToken}
          onRemoveToken={handleRemoveScrambleToken}
          onCheckScramble={handleCheckScramble}
        />
      );
    }

    if (qType === 'match') {
      return (
        <MatchQuestionBody
          matchColumns={matchColumns}
          matchLeftSelected={matchLeftSelected}
          matchedPairIds={matchedPairIds}
          matchMistakes={matchMistakes}
          localStatus={localStatus}
          onSelectLeft={setMatchLeftSelected}
          onClickRight={handleMatchRightClick}
        />
      );
    }

    return (
      <DefaultMcqQuestionBody
        qType={qType}
        content={content}
        effectiveLang={effectiveLang}
        localStatus={localStatus}
        selectedIdx={selectedIdx}
        isOptionCorrect={isOptionCorrect}
        onSelectOption={handleSelectOption}
      />
    );
  };

  const isRescuedQuestion = Boolean(content?._isRescued || content?._isFallback);
  const displayTypeLabel = QUESTION_TYPE_LABELS[qType] || qType;

  return (
    <div className="w-full flex flex-col justify-between flex-1">
      {/* Thanh công cụ phụ của Câu hỏi (Loa đọc mẫu & Lưu Sổ tay) */}
      <div className="flex items-center justify-between mb-4 pb-2 border-b border-gray-100">
        <div className="flex items-center gap-2 flex-wrap">
          <span
            className={`px-3 py-1 rounded-lg border font-black text-xs uppercase tracking-wider ${theme.badge}`}
          >
            Dạng bài: {displayTypeLabel}
          </span>
          {isRescuedQuestion && (
            <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-700 text-[10px] font-bold">
              Kho dự phòng
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {typeof onPlay === 'function' &&
            bookmarkTarget?.term &&
            qType !== 'listening' && (
              <button
                type="button"
                onClick={() => onPlay(bookmarkTarget.term, null, null, null)}
                className="p-2 rounded-xl bg-gray-100 hover:bg-indigo-50 text-gray-600 hover:text-indigo-600 transition-colors"
                title="Nghe phát âm"
                aria-label="Nghe phát âm"
              >
                <Icons.Volume2 size={18} />
              </button>
            )}
          {typeof onBookmark === 'function' && bookmarkTarget && (
            <button
              type="button"
              onClick={() => onBookmark(bookmarkTarget)}
              className={`p-2 rounded-xl border transition-colors ${
                isBookmarked
                  ? 'bg-yellow-50 border-yellow-300 text-yellow-600'
                  : 'bg-gray-50 border-gray-200 text-gray-400 hover:text-yellow-600'
              }`}
              title={isBookmarked ? 'Đã lưu trong Sổ tay' : 'Lưu vào Sổ tay'}
              aria-label="Lưu vào Sổ tay"
            >
              <Icons.Bookmark
                size={18}
                fill={isBookmarked ? 'currentColor' : 'none'}
              />
            </button>
          )}
        </div>
      </div>

      {/* Nội dung tương tác chính */}
      <div className="my-auto py-2">{renderQuestionBody()}</div>

      {/* Bảng Giải thích & Điều khiển Chuyển câu sau khi trả lời */}
      {localStatus !== 'idle' && (
        <div
          className={`mt-5 p-4 rounded-2xl border-2 animate-in slide-in-from-bottom-2 ${
            localStatus === 'correct'
              ? 'bg-green-50/90 border-green-200 text-green-900'
              : 'bg-red-50/90 border-red-200 text-red-900'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-left space-y-1">
              <div className="font-black text-sm sm:text-base flex items-center gap-1.5">
                {localStatus === 'correct' ? (
                  <>
                    <Icons.Check size={18} className="text-green-600" /> Chính
                    xác! (+{earnedPoints} điểm)
                  </>
                ) : (
                  <>
                    <Icons.X size={18} className="text-red-600" /> Chưa chính
                    xác!
                  </>
                )}
              </div>
              {explanationInfo.rightAns && (
                <p className="text-xs sm:text-sm font-bold">
                  Đáp án đúng:{' '}
                  <span className="underline">{explanationInfo.rightAns}</span>
                </p>
              )}
              {explanationInfo.explain && (
                <p className="text-xs text-gray-700 leading-relaxed">
                  💡 {explanationInfo.explain}
                </p>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {!isCommitted && (
                <button
                  type="button"
                  onClick={() => setIsPaused((p) => !p)}
                  className="px-3 py-2.5 rounded-xl bg-white border border-gray-300 text-gray-700 font-bold text-xs hover:bg-gray-100"
                >
                  {isPaused
                    ? '▶️ Tiếp tục đếm'
                    : '⏸️ Dừng (' + postDelay + 's)'}
                </button>
              )}
              <button
                type="button"
                disabled={isCommitted}
                onClick={commitToExamEngine}
                className={`px-5 py-2.5 rounded-xl text-white font-bold text-xs sm:text-sm shadow-md flex items-center gap-1.5 transition-all ${
                  isCommitted
                    ? 'bg-indigo-400 cursor-not-allowed'
                    : theme.accentBtn
                }`}
              >
                {isCommitted ? (
                  <>
                    <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>
                      {examCooldown > 0
                        ? 'Đang chuyển câu (' + examCooldown + 's)...'
                        : isHydrating
                        ? 'Đang nạp câu kế tiếp...'
                        : 'Đang chuyển câu...'}
                    </span>
                  </>
                ) : (
                  <>
                    <span>Câu tiếp</span>
                    <Icons.ChevronRight size={16} />
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Nút Bỏ qua câu hỏi nếu học sinh không biết làm */}
      {localStatus === 'idle' && (
        <div className="mt-6 pt-3 border-t border-gray-100 flex justify-end">
          <button
            type="button"
            onClick={handleSkipQuestion}
            className="text-xs font-bold text-gray-400 hover:text-red-500 transition-colors flex items-center gap-1"
          >
            Bỏ qua câu này <Icons.ChevronRight size={14} />
          </button>
        </div>
      )}
    </div>
  );
};