// ============================================================================
// FILE 3/5 (SÓNG 1 - AI SUBMODULE): src/hooks/ai/useAutoPlayEngine.js
// NGUỒN GỐC: Tách từ src/hooks/useAiLogic.js (Tầng 6 - Block 6.2)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 09/12/2026 - 22:38 (GMT+7)
// NHIỆM VỤ: Hook chuyên trách Động cơ Tự động phát (Auto-Play đa nền tảng
//           xuyên tắt màn hình & chuyển tab — Ver 2.0):
//           1. Vòng lặp `while` tự hành xuyên thẻ không chờ React `useEffect`
//              bị Safari iOS đóng băng khi khóa màn hình (`currentLoopIndexRef`
//              & `localFlipped`).
//           2. [VÁ TRIỆT ĐỂ LỖI NHẢY SỐ LẺ 1 -> 3 -> 5...]: Loại bỏ lỗi cộng
//              đúp chỉ số trước khi gọi `advanceCardForBackground(1, ...)`;
//              neo chính xác `latestStateRef.current.currentCardIndex = loopIndex`
//              và truyền tường minh `{ bumpSession: false, fromIndex: loopIndex }`
//              để mỗi bước chuyển thẻ nhảy đúng +1 (`1 -> 2 -> 3 -> 4 -> 5`).
//           3. Hỗ trợ trọn vẹn Phương án 1 (`bgVoice_en/zh` khóa cứng 1 giọng,
//              tách giọng Hệ thống `selectedVoice_en/zh`), Pre-fetch Blob RAM
//              0ms (`prefetchText`), đọc ví dụ mặt sau thuần ngoại ngữ
//              (`autoReadBackExample`), bỏ qua nhanh thẻ SRS chưa đến hạn và
//              nhánh cổ điển fallback khi tắt `backgroundAudioMode`.
//           4. StrictMode-safe, Radar 0/0/0/0 & 0 lỗi `tsc --noEmit`.
// ============================================================================

import { useEffect, useRef, useCallback } from 'react';
import { BackgroundAudioEngine } from '@/services/backgroundAudioEngine';
import {
  resolveBgVoiceIdFromSettings,
  resolveSystemVoiceNameFromSettings,
  resolveFallbackVoice,
  checkIsValidImage,
  getActiveCardsArray
} from './cardEnrichUtils';

/**
 * @typedef {Object} UseAutoPlayEngineParams
 * @property {import('react').MutableRefObject<Record<string, any>>} coreRef
 * @property {import('react').MutableRefObject<any>} latestStateRef
 * @property {import('react').MutableRefObject<Record<string, any>>} callbacksRef
 * @property {boolean} isAutoPlaying
 * @property {number} currentCardIndex
 * @property {(val: any) => void} setIsFlipped
 * @property {(val: any) => void} setIsContentHidden
 * @property {import('react').MutableRefObject<any>} autoPlayTimeoutRef
 * @property {import('react').MutableRefObject<boolean> | null} [isMountedRef]
 */

/**
 * Hook quản lý Auto-Play đa nền tảng xuyên tắt màn hình (Ver 2.0) & nhánh cổ điển
 * @param {UseAutoPlayEngineParams} params
 */
export const useAutoPlayEngine = ({
  coreRef,
  latestStateRef,
  callbacksRef,
  isAutoPlaying,
  currentCardIndex,
  setIsFlipped,
  setIsContentHidden,
  autoPlayTimeoutRef,
  isMountedRef: externalMountedRef = null
}) => {
  // Quản lý vòng đời mount dự phòng để Hook chạy độc lập an toàn cả trong Unit Test
  const internalMountedRef = useRef(true);

  const isHookMounted = useCallback(
    () =>
      externalMountedRef
        ? Boolean(externalMountedRef.current)
        : Boolean(internalMountedRef.current),
    [externalMountedRef]
  );

  // Ref giải phóng Promise treo của wait() & speak() khi dừng/chuyển thẻ nhánh cổ điển
  /** @type {import('react').MutableRefObject<(() => void) | null>} */
  const autoPlayWaitResolveRef = useRef(null);
  /** @type {import('react').MutableRefObject<(() => void) | null>} */
  const autoPlaySpeakResolveRef = useRef(null);

  // Cờ Auto-Play & đồng bộ vòng lặp tự hành Ver 2.0 (không chờ React useEffect khi khóa màn hình)
  const isLoopRunning = useRef(false);
  const autoPlaySessionRef = useRef(0);
  const bgLoopActiveRef = useRef(false);
  const currentLoopIndexRef = useRef(-1);

  // Hủy toàn bộ timer & giải phóng tức thì mọi Promise đang chờ của Auto-Play nhánh cổ điển
  const cancelPendingAutoPlayWait = useCallback(() => {
    if (autoPlayTimeoutRef?.current) {
      clearTimeout(autoPlayTimeoutRef.current);
      autoPlayTimeoutRef.current = null;
    }
    if (autoPlayWaitResolveRef.current) {
      const resolveWait = autoPlayWaitResolveRef.current;
      autoPlayWaitResolveRef.current = null;
      resolveWait();
    }
    if (autoPlaySpeakResolveRef.current) {
      const resolveSpeak = autoPlaySpeakResolveRef.current;
      autoPlaySpeakResolveRef.current = null;
      resolveSpeak();
    }
  }, [autoPlayTimeoutRef]);

  // Dọn dẹp toàn bộ timer, Audio nền & Promise đang chờ khi unmount (StrictMode-safe)
  useEffect(() => {
    internalMountedRef.current = true;
    return () => {
      internalMountedRef.current = false;
      autoPlaySessionRef.current += 1;
      isLoopRunning.current = false;
      bgLoopActiveRef.current = false;
      currentLoopIndexRef.current = -1;
      cancelPendingAutoPlayWait();
      BackgroundAudioEngine.stop();
    };
  }, [cancelPendingAutoPlayWait]);

  // ==========================================================================
  // 1. HÀM ĐỢI AN TOÀN CHO AUTO-PLAY NHÁNH CỔ ĐIỂN (CHỐNG RÒ RỈ PROMISE TREO)
  // ==========================================================================
  const wait = useCallback(
    /**
     * Hàm đợi an toàn dùng cho AutoPlay nhánh cổ điển (có thể bị ngắt & resolve tức thì)
     * @param {number} ms
     * @returns {Promise<void>}
     */
    (ms) =>
      /** @type {Promise<void>} */ (
        new Promise((resolve) => {
          if (autoPlayTimeoutRef?.current) {
            clearTimeout(autoPlayTimeoutRef.current);
            autoPlayTimeoutRef.current = null;
          }
          if (autoPlayWaitResolveRef.current) {
            const prevResolve = autoPlayWaitResolveRef.current;
            autoPlayWaitResolveRef.current = null;
            prevResolve();
          }

          let settled = false;
          const done = () => {
            if (settled) return;
            settled = true;
            if (autoPlayWaitResolveRef.current === done) {
              autoPlayWaitResolveRef.current = null;
            }
            if (autoPlayTimeoutRef?.current) {
              clearTimeout(autoPlayTimeoutRef.current);
              autoPlayTimeoutRef.current = null;
            }
            resolve(undefined);
          };

          autoPlayWaitResolveRef.current = done;
          const timerId = setTimeout(done, ms);
          if (autoPlayTimeoutRef) {
            autoPlayTimeoutRef.current = timerId;
          }
        })
      ),
    [autoPlayTimeoutRef]
  );

  // ==========================================================================
  // 2. LOGIC AUTO-PLAY ĐA NỀN TẢNG VER 2.0 (VÒNG LẶP `while` TỰ HÀNH + STICKY VOICE)
  // ==========================================================================
  const runAutoPlay = useCallback(async () => {
    if (isLoopRunning.current) return;
    if (!latestStateRef?.current?.isAutoPlaying) return;

    isLoopRunning.current = true;
    const sessionId = ++autoPlaySessionRef.current;

    const liveAtStart = latestStateRef.current;
    const useBackgroundEngine = Boolean(
      liveAtStart?.settings?.backgroundAudioMode !== false &&
        BackgroundAudioEngine.isSupported()
    );
    bgLoopActiveRef.current = useBackgroundEngine;

    const bgToken = useBackgroundEngine
      ? BackgroundAudioEngine.bumpSession()
      : 0;

    const isSessionValid = () =>
      Boolean(
        isHookMounted() &&
          latestStateRef?.current?.isAutoPlaying &&
          autoPlaySessionRef.current === sessionId &&
          (!useBackgroundEngine ||
            BackgroundAudioEngine.getSessionToken() === bgToken)
      );

    /**
     * Đồng hồ chờ thông minh:
     * - Khi bật Nghe nền: dùng 1 file WAV 60s duy nhất (180Hz, loop=true) chạy bằng timeupdate phần cứng
     * - Khi tắt Nghe nền: dùng wait() cổ điển
     * @param {number} ms
     * @returns {Promise<boolean>}
     */
    const smartWait = async (ms) => {
      if (!isSessionValid()) return false;
      const safeMs = Math.max(0, Number(ms) || 0);
      if (safeMs <= 0) return true;
      if (useBackgroundEngine) {
        const ok = await BackgroundAudioEngine.waitMs(safeMs, bgToken);
        return Boolean(ok && isSessionValid());
      }
      await wait(safeMs);
      return isSessionValid();
    };

    /**
     * Đọc văn bản ngoại ngữ ('en' | 'zh') xuyên tắt màn hình bằng Sticky Single-Voice
     * hoặc qua TTS cổ điển (tuyệt đối KHÔNG đọc tiếng Việt ở mặt sau).
     * @param {string} text
     * @param {'en' | 'zh'} activeLang
     * @param {Record<string, any>} settingsObj
     * @returns {Promise<boolean>}
     */
    const smartSpeakForeign = async (text, activeLang, settingsObj) => {
      if (!isSessionValid()) return false;
      const cleanText = typeof text === 'string' ? text.trim() : '';
      if (!cleanText) return true;

      const safeRate =
        typeof settingsObj?.rate === 'number' &&
        Number.isFinite(settingsObj.rate)
          ? settingsObj.rate
          : 0.9;

      if (useBackgroundEngine) {
        const availableVoices = Array.isArray(coreRef?.current?.voices)
          ? coreRef.current.voices
          : [];
        const activeBgVoiceId = resolveBgVoiceIdFromSettings(
          settingsObj,
          activeLang
        );
        const selectedSysVoiceName = resolveSystemVoiceNameFromSettings(
          settingsObj,
          activeLang
        );
        const fallbackVoice = resolveFallbackVoice(
          availableVoices,
          activeLang,
          selectedSysVoiceName
        );
        const startTs = Date.now();
        const ok = await BackgroundAudioEngine.speakText(cleanText, {
          lang: activeLang,
          rate: safeRate,
          voiceId: activeBgVoiceId,
          workerUrl: settingsObj?.bgTtsWorkerUrl || '',
          isMuted: Boolean(latestStateRef.current?.isMuted),
          sessionToken: bgToken,
          fallbackVoice,
          keepSessionAlive: true
        });
        if (!ok || !isSessionValid()) return false;

        // Giữ nhịp tối thiểu 1100ms cho các từ rất ngắn để người học kịp nghe rõ
        const elapsed = Date.now() - startTs;
        if (elapsed < 1100) {
          return await smartWait(1100 - elapsed);
        }
        return isSessionValid();
      }

      // Nhánh cổ điển (khi người dùng chủ động tắt backgroundAudioMode)
      const minTimePromise = wait(1500);
      const speakPromise = new Promise((resolve) => {
        let settled = false;
        const finishSpeak = () => {
          if (settled) return;
          settled = true;
          if (autoPlaySpeakResolveRef.current === finishSpeak) {
            autoPlaySpeakResolveRef.current = null;
          }
          resolve('done');
        };
        autoPlaySpeakResolveRef.current = finishSpeak;

        if (typeof callbacksRef?.current?.speak === 'function') {
          callbacksRef.current.speak(cleanText, null, null, finishSpeak);
        } else {
          finishSpeak();
        }
      });

      const dynamicTimeoutMs = Math.max(10000, cleanText.length * 150);
      /** @type {ReturnType<typeof setTimeout> | null} */
      let speakTimeoutId = null;
      const timeoutPromise = new Promise((resolve) => {
        speakTimeoutId = setTimeout(() => resolve('timeout'), dynamicTimeoutMs);
      });

      try {
        await Promise.all([
          Promise.race([speakPromise, timeoutPromise]),
          minTimePromise
        ]);
      } finally {
        if (speakTimeoutId) clearTimeout(speakTimeoutId);
        autoPlaySpeakResolveRef.current = null;
      }

      return isSessionValid();
    };

    try {
      let loopIndex =
        typeof liveAtStart?.currentCardIndex === 'number' &&
        Number.isInteger(liveAtStart.currentCardIndex) &&
        liveAtStart.currentCardIndex >= 0
          ? liveAtStart.currentCardIndex
          : 0;
      let localFlipped = Boolean(liveAtStart?.isFlipped);

      /** @param {boolean} nextFlipped */
      const syncFlipState = (nextFlipped) => {
        localFlipped = Boolean(nextFlipped);
        if (latestStateRef?.current) {
          latestStateRef.current.isFlipped = localFlipped;
        }
        if (typeof setIsFlipped === 'function') {
          setIsFlipped(localFlipped);
        }
      };

      // Vòng lặp tự hành cho nhánh phát nền (KHÔNG chờ React useEffect khi Safari khóa màn hình!)
      // Nhánh cổ điển chạy đúng 1 vòng rồi thoát để nhường useEffect như cũ.
      while (isSessionValid()) {
        const live = latestStateRef.current;
        const settings = live.settings || {};
        const activeDeck = getActiveCardsArray(live);
        const totalCards = activeDeck.length;

        if (totalCards === 0) {
          break;
        }

        if (loopIndex < 0 || loopIndex >= totalCards) {
          loopIndex = 0;
        }
        currentLoopIndexRef.current = loopIndex;

        const card = activeDeck[loopIndex];
        if (!card) break;

        const activeLang = BackgroundAudioEngine.resolveForeignAudioLang(
          live.lang ?? coreRef?.current?.lang,
          card.term || ''
        );
        const activeBgVoiceId = resolveBgVoiceIdFromSettings(
          settings,
          activeLang
        );
        const cleanWorkerUrl =
          typeof settings?.bgTtsWorkerUrl === 'string'
            ? settings.bgTtsWorkerUrl.trim()
            : '';

        // Cập nhật thông tin Màn hình khóa / Notification / Tai nghe Bluetooth
        if (useBackgroundEngine) {
          const artistParts = [];
          if (card.pronunciation) artistParts.push(String(card.pronunciation));
          if (card.definition) artistParts.push(String(card.definition));
          const sourceLabel = live.studySourceName
            ? String(live.studySourceName)
            : activeLang === 'zh'
            ? 'Tiếng Trung'
            : 'Tiếng Anh';

          BackgroundAudioEngine.updateMediaMetadata({
            title: String(card.term || 'Flashcard 3D'),
            artist: artistParts.join(' • ') || sourceLabel,
            album: `Thẻ ${loopIndex + 1}/${totalCards} • ${sourceLabel}`,
            artworkUrl: checkIsValidImage(card.image) ? String(card.image) : '',
            lang: activeLang
          });
        }

        // [VÁ TRIỆT ĐỂ LỖI NHẢY SỐ LẺ 1 -> 3 -> 5]:
        // Tuyệt đối KHÔNG tự cộng trước `latestStateRef.current.currentCardIndex = loopIndex + 1`
        // trước khi gọi `advanceCardForBackground(1)`. Giữ neo đúng `loopIndex` vừa phát xong để
        // `advanceCardForBackground` cộng ĐÚNG 1 bước duy nhất -> `1 -> 2 -> 3 -> 4 -> 5`!
        const advanceToNextCard = () => {
          if (useBackgroundEngine) {
            if (
              typeof callbacksRef?.current?.advanceCardForBackground ===
              'function'
            ) {
              if (latestStateRef?.current) {
                latestStateRef.current.currentCardIndex = loopIndex;
              }
              const returnedIdx =
                callbacksRef.current.advanceCardForBackground(1, {
                  bumpSession: false,
                  fromIndex: loopIndex
                });
              const resolvedNextIdx =
                typeof returnedIdx === 'number' &&
                Number.isInteger(returnedIdx) &&
                returnedIdx >= 0
                  ? returnedIdx
                  : totalCards > 0
                  ? (loopIndex + 1) % totalCards
                  : 0;
              currentLoopIndexRef.current = resolvedNextIdx;
              if (latestStateRef?.current) {
                latestStateRef.current.currentCardIndex = resolvedNextIdx;
              }
              loopIndex = resolvedNextIdx;
              return;
            }

            // Fallback khi không truyền callback `advanceCardForBackground`
            const nextIdx = totalCards > 0 ? (loopIndex + 1) % totalCards : 0;
            currentLoopIndexRef.current = nextIdx;
            if (latestStateRef?.current) {
              latestStateRef.current.currentCardIndex = nextIdx;
            }
            if (typeof coreRef?.current?.setCurrentCardIndex === 'function') {
              coreRef.current.setCurrentCardIndex(nextIdx);
            }
            loopIndex = nextIdx;
          } else {
            isLoopRunning.current = false;
            if (typeof callbacksRef?.current?.handleNext === 'function') {
              callbacksRef.current.handleNext();
            }
          }
        };

        // --- KIỂM TRA SRS ---
        if (
          settings?.srsEnabled !== false &&
          card.srs_due &&
          card.srs_due > Date.now()
        ) {
          const nowTs = Date.now();
          const hasAnyDueCard = activeDeck.some(
            (c) => !c?.srs_due || c.srs_due <= nowTs
          );
          const skipDelayMs =
            useBackgroundEngine && hasAnyDueCard ? 200 : 2000;
          const waited = await smartWait(skipDelayMs);
          if (!waited || !isSessionValid()) break;

          advanceToNextCard();
          if (!useBackgroundEngine) return;
          continue;
        }

        const textToSpeak = String(card.term || '').trim();
        const repeatCount = Math.max(1, Number(settings?.repeatCount) || 1);
        const isDefFirst = settings?.startSide === 'def';
        const shouldReadBackExample = Boolean(settings?.autoReadBackExample);
        const foreignExampleText = shouldReadBackExample
          ? BackgroundAudioEngine.extractForeignExampleText(
              card.example,
              activeLang,
              textToSpeak
            )
          : '';

        // Pre-fetch Blob RAM 0ms cho câu ví dụ mặt sau & thẻ kế tiếp (khi có Worker CORS)
        if (
          useBackgroundEngine &&
          cleanWorkerUrl &&
          activeBgVoiceId !== 'system'
        ) {
          if (foreignExampleText) {
            BackgroundAudioEngine.prefetchText(foreignExampleText, {
              lang: activeLang,
              voiceId: activeBgVoiceId,
              workerUrl: cleanWorkerUrl
            }).catch(() => {});
          }
          if (totalCards > 1) {
            const upcomingCard = activeDeck[(loopIndex + 1) % totalCards];
            if (upcomingCard?.term) {
              const nextLang = BackgroundAudioEngine.resolveForeignAudioLang(
                live.lang ?? coreRef?.current?.lang,
                upcomingCard.term
              );
              const nextBgVoiceId = resolveBgVoiceIdFromSettings(
                settings,
                nextLang
              );
              if (nextBgVoiceId !== 'system') {
                BackgroundAudioEngine.prefetchText(String(upcomingCard.term), {
                  lang: nextLang,
                  voiceId: nextBgVoiceId,
                  workerUrl: cleanWorkerUrl
                }).catch(() => {});
              }
            }
          }
        }

        // --- VÒNG LẶP LẠI CỦA 1 THẺ ---
        for (let i = 0; i < repeatCount; i++) {
          if (!isSessionValid()) break;

          // 1. Reset về mặt trước
          if (typeof setIsContentHidden === 'function') {
            setIsContentHidden(false);
          }
          if (localFlipped || latestStateRef.current.isFlipped) {
            syncFlipState(false);
            if (!(await smartWait(600))) break;
          }

          if (!isSessionValid()) break;

          if (isDefFirst) {
            // Chế độ "Nghĩa trước -> Từ sau" (KHÔNG đọc tiếng Việt)
            if (!(await smartWait(settings?.delayAfterRead || 1000))) break;

            if (!latestStateRef.current.isFlipLocked) {
              syncFlipState(true);
              if (!(await smartWait(600))) break;
            }

            if (!(await smartSpeakForeign(textToSpeak, activeLang, settings))) {
              break;
            }

            if (foreignExampleText) {
              if (!(await smartWait(350))) break;
              if (
                !(await smartSpeakForeign(
                  foreignExampleText,
                  activeLang,
                  settings
                ))
              ) {
                break;
              }
            }

            if (!(await smartWait(settings?.delayFlip || 2000))) break;
          } else {
            // Chế độ mặc định "Từ trước -> Nghĩa sau"
            if (!(await smartSpeakForeign(textToSpeak, activeLang, settings))) {
              break;
            }

            if (!(await smartWait(settings?.delayAfterRead || 1000))) break;

            if (!latestStateRef.current.isFlipLocked) {
              syncFlipState(true);
              if (!(await smartWait(600))) break;

              if (foreignExampleText) {
                if (
                  !(await smartSpeakForeign(
                    foreignExampleText,
                    activeLang,
                    settings
                  ))
                ) {
                  break;
                }
              }

              if (!(await smartWait(settings?.delayFlip || 2000))) break;
            } else {
              if (foreignExampleText) {
                if (
                  !(await smartSpeakForeign(
                    foreignExampleText,
                    activeLang,
                    settings
                  ))
                ) {
                  break;
                }
              }
              if (!(await smartWait(settings?.delayFlip || 2000))) break;
            }
          }

          // 4. Nghỉ giữa các lần lặp
          if (i < repeatCount - 1) {
            if (!isSessionValid()) break;
            if (!latestStateRef.current.isFlipLocked) {
              syncFlipState(false);
              if (!(await smartWait(600))) break;
            }
            if (!(await smartWait(800))) break;
          }
        }

        // --- CHUYỂN THẺ ---
        if (!isSessionValid()) break;

        if (localFlipped || latestStateRef.current.isFlipped) {
          syncFlipState(false);
          if (!(await smartWait(600))) break;
        }
        if (!(await smartWait(settings?.delayNext || 1500))) break;
        if (!isSessionValid()) break;

        advanceToNextCard();
        if (!useBackgroundEngine) {
          return;
        }
      }
    } catch (e) {
      console.error('AutoPlay Error:', e);
    } finally {
      if (autoPlaySessionRef.current === sessionId) {
        isLoopRunning.current = false;
        bgLoopActiveRef.current = false;
      }
    }
  }, [
    callbacksRef,
    coreRef,
    isHookMounted,
    latestStateRef,
    setIsContentHidden,
    setIsFlipped,
    wait
  ]);

  // [EFFECT MASTER] - Đồng bộ chuẩn với vòng lặp tự hành Ver 2.0 (không cắt phiên khi tự chuyển thẻ)
  useEffect(() => {
    if (isAutoPlaying) {
      // Nếu vòng lặp nền tự hành ĐANG CHẠY và React vừa commit đúng chỉ số thẻ nội bộ -> GIỮ NGUYÊN PHIÊN!
      if (
        isLoopRunning.current &&
        bgLoopActiveRef.current &&
        currentCardIndex === currentLoopIndexRef.current
      ) {
        return undefined;
      }

      // Người dùng vừa bấm Play hoặc chủ động bấm Next/Prev/Jump/Màn hình khóa -> chuyển ngay sang thẻ mới
      cancelPendingAutoPlayWait();
      autoPlaySessionRef.current += 1;
      isLoopRunning.current = false;
      bgLoopActiveRef.current = false;
      currentLoopIndexRef.current = currentCardIndex;
      runAutoPlay();
      return undefined;
    }

    cancelPendingAutoPlayWait();
    autoPlaySessionRef.current += 1;
    isLoopRunning.current = false;
    bgLoopActiveRef.current = false;
    currentLoopIndexRef.current = -1;
    if (typeof setIsContentHidden === 'function') {
      setIsContentHidden(false);
    }
    BackgroundAudioEngine.stop();
    if (typeof callbacksRef?.current?.stopSpeaking === 'function') {
      callbacksRef.current.stopSpeaking();
    }

    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAutoPlaying, currentCardIndex]);

  return { runAutoPlay };
};

export default useAutoPlayEngine;