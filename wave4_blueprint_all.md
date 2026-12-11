# 🩻 BẢN ĐỒ KHUNG XƯƠNG MÃ NGUỒN SÓNG 4 (`blueprint:all`)

- **Thời điểm quét:** 21:30:34 11/12/2026
- **Tổng số tệp quét được:** **25/25** tệp | **40,111** dòng | **1430.1 KB** gốc

## 1. MA TRẬN ĐỐI CHIẾU 14 DẤU VÂN TAY HẠ TẦNG (SO KHỚP 10 MINI-GAMES & PHÒNG THI)

| Tệp | Dòng | Boot 50ms | hasExitedRef | QueueEngine | ExitDiscipline | game_sessions | AntiStreak | RetryBag | Harvest | Timer/Interval | beforeunload | Audio/TTS | Storage | Ai/ExamEng | onStart/Finish |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `QuizGame.jsx` | 2973 | 2 | 16 | 7 | 3 | 36 | 17 | 16 | 4 | 15 | 2 | 5 | 3 | 30 | 14 |
| `gameHelpers.js` | 1004 | · | · | 2 | 2 | · | 23 | 5 | · | 6 | · | · | 3 | · | 6 |
| `queueEngine.js` | 889 | · | · | 27 | · | · | · | · | · | · | · | · | · | 5 | · |
| `QuizUI.jsx` | 1610 | · | · | · | · | · | · | · | · | 3 | · | 4 | 3 | · | 13 |
| `GameView.jsx` | 1253 | · | · | · | · | 8 | · | 15 | 4 | 1 | · | 27 | · | · | 36 |
| `GameSharedUI.jsx` | 715 | · | · | · | · | · | · | · | · | 4 | · | · | 3 | · | 2 |
| `index.js` | 2823 | · | · | · | · | · | · | · | · | · | · | · | 6 | 37 | · |
| `examMemory.js` | 486 | · | · | · | · | · | · | · | · | · | · | · | 4 | 4 | · |
| `examFallback.js` | 659 | · | · | · | · | · | · | · | · | · | · | · | · | 3 | · |
| `examNormalizer.js` | 250 | · | · | · | · | · | · | · | · | · | · | · | · | · | · |
| `examProfiles.js` | 725 | · | · | · | · | · | · | · | · | · | · | · | · | · | · |
| `ExamUIShell.jsx` | 2374 | · | · | · | · | · | · | · | · | 1 | · | 21 | 1 | · | 7 |
| `useExamLogic.js` | 1383 | · | · | 15 | · | 10 | 6 | · | · | 8 | · | · | 11 | 16 | · |
| `ExamReportUI.jsx` | 801 | · | · | · | · | · | · | · | · | · | · | · | · | · | · |
| `ScrambleGame.jsx` | 2517 | 3 | 11 | 13 | · | 23 | · | 18 | 7 | 15 | · | 9 | 9 | 11 | 15 |
| `SpotMistakeGame.jsx` | 2362 | 3 | · | 6 | · | 11 | · | 16 | 5 | 13 | · | · | 5 | 16 | 19 |
| `PronunciationGame.jsx` | 2300 | 2 | 21 | 11 | · | 6 | 15 | 18 | 4 | 15 | · | 11 | 7 | 17 | 14 |
| `ImageQuizGame.jsx` | 2294 | 4 | 16 | 12 | · | 7 | 16 | 20 | 6 | 13 | · | 5 | 7 | 18 | 15 |
| `OddOneOutGame.jsx` | 2029 | 3 | 15 | 7 | · | 7 | 11 | 22 | 9 | 10 | · | 13 | 8 | 18 | 17 |
| `MatchGame.jsx` | 1958 | 3 | · | 6 | · | 23 | · | 12 | 4 | 12 | · | 3 | 5 | 20 | 7 |
| `ListeningGame.jsx` | 1908 | 4 | 11 | 9 | · | 7 | 8 | 17 | 4 | 14 | · | 11 | 4 | 6 | 12 |
| `FillBlankGame.jsx` | 1891 | 3 | 16 | 15 | · | 7 | · | 20 | 6 | 11 | · | 5 | 5 | 11 | 17 |
| `ReadingGame.jsx` | 1354 | · | · | 6 | · | 11 | · | 15 | 8 | 17 | · | · | 1 | 20 | 19 |
| `NotebookModal.jsx` | 1797 | · | · | · | · | · | · | · | · | · | · | · | 4 | · | · |
| `ScrambleUI.jsx` | 1756 | · | · | · | · | · | · | · | · | 8 | · | · | 4 | · | 15 |

## 2. CHI TIẾT KHUNG XƯƠNG TỪNG TỆP

### [1/25] `src/features/games/QuizGame.jsx` (2973 dòng · 113.5 KB · Ver 1.6)

**Exports:**
- `L519: export const QuizGame = ({`

**Imports:**
- `import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';`
- `import { Utils } from '@/utils/helpers';`
- `import { AiMemoryManager } from '@/utils/memoryManager';`
- `import { pullRetryCardWithLock } from '@/services/db';`
- `import { fillCardWithAi } from '@/services/geminiApi';`
- `import { GameAlgoEngine } from '@/engines/gameOfflineEngine';`
- `import { FallbackDataEngine } from '@/engines/fallbackData';`
- `import { QueueEngine } from '@/engines/queueEngine';`
- `import { ExamEngine } from '@/engines/exam';`
- `import { GamePlayScreen } from './QuizUI';`
- `import { normalizeGameTermKey, normalizeLevelAndTopic, applyAntiStreak, createMistakePayload, handleExitDiscipline, mergePendingAmmoToDeck, avoidImmediateTermInDeck, playGameSFX, getConfiguredUiCooldown, resolveActiveApiKey } from './common/gameHelpers';`

**States & Refs (59):**
```text
L689: state [gameMode, setGameMode] = (()
L690: state [isAudioPlaying, setIsAudioPlaying] = (false)
L691: state [hasStartedListening, setHasStartedListening] = (()
L699: state [isChecking, setIsChecking] = (false)
L713: state [feedbackType, setFeedbackType] = (/** @type {string | null} */ (null)
L714: state [showChanceToast, setShowChanceToast] = (false)
L719: state [timeLeft, setTimeLeft] = (()
L724: state [isRoundStarted, setIsRoundStarted] = (()
L725: state [isPaused, setIsPaused] = (false)
L727: state [resultTimer, setResultTimer] = (0)
L728: state [isResultPaused, setIsResultPaused] = (false)
L729: state [isSkipGuardActive, setIsSkipGuardActive] = (false)
L730: state [aiWaitTime, setAiWaitTime] = (0)
L731: state [aiAmmoCount, setAiAmmoCount] = (0)
L734: ref isMountedRef = (true)
L735: ref hasExitedRef = (false)
L739: ref configRef = (resolvedConfig)
L740: ref cardsRef = (cards)
L741: ref globalRetryBagRef = (globalRetryBag)
L742: ref effectivePlayFnRef = (effectivePlayFn)
L743: ref stopSpeakingRef = (stopSpeaking)
L744: ref onPauseRef = (onPause)
L745: ref onAutoSaveRef = (onAutoSave)
L746: ref deckRef = (/** @type {any[]} */ ([])
L747: ref coordinatorRef = (/** @type {any} */ (null)
L760: ref fallbackIndexRef = (0)
L761: ref isNextTransitioningRef = (false)
L764: ref historyQueueRef = (readInitialAiMemory()
L767: ref currentQuestionDataRef = (currentQuestionData)
L768: ref isCheckingRef = (isChecking)
L769: ref isGeneratingRef = (isGenerating)
L770: ref isRoundStartedRef = (isRoundStarted)
L771: ref isPausedRef = (isPaused)
L772: ref isResultPausedRef = (isResultPaused)
L773: ref isOptionSpeakingRef = (false)
L774: ref skipGuardRef = (false)
L775: ref correctCountRef = (correctCount)
L776: ref wrongCountRef = (wrongCount)
L777: ref streakRef = (streak)
L778: ref timeLeftRef = (timeLeft)
L779: ref resultTimerTenthsRef = (0)
L780: ref resultTimerValRef = (0)
L781: ref aiWaitTimeRef = (0)
L782: ref aiCooldownUntilRef = (0)
L783: ref listenPlayCountRef = (listenPlayCount)
L784: ref clickedWrongIndicesRef = (clickedWrongIndices)
L785: ref singleOptionPlaysRef = (0)
L788: ref timerRef = (/** @type {ReturnType<typeof setInterval)
L789: ref resultTimerRef = (/** @type {ReturnType<typeof setInterval)
L790: ref aiWaitTimerRef = (/** @type {ReturnType<typeof setInterval)
L791: ref skipGuardTimerRef = (/** @type {ReturnType<typeof setTimeout>)
L792: ref safetyFallbackRef = (/** @type {ReturnType<typeof setTimeout>)
L793: ref chanceToastTimerRef = (/** @type {ReturnType<typeof setTimeout>)
L794: ref audioStepTimerRef = (/** @type {ReturnType<typeof setTimeout>)
L795: ref audioStepResolveRef = (/** @type {(()
L799: ref activeSpeakResolversRef = (/** @type {Set<()
L800: ref audioSessionIdRef = (0)
L1111: ref handleNextRef = (/** @type {(()
L2146: ref fetchNextQuizQuestionRef = (fetchNextQuizQuestion)
```

**Functions / Hooks / Effects (62):**
```text
L93: const normalizeKey = (val) => normalizeGameTermKey(val);
L100: const isSentenceText = (text) => {
L116: const hasEnglishMorphology = (text) => {
L137: const isNormalModeWrongLanguage = (options, question, safeLang, isSentenceMode) => {
L206: const getQuestionForeignSpeechText = (questionData, dataMode) => {
L223: const buildNormalizedMistakeTarget = (questionData, dataMode) => {
L250: const toCanonicalHarvestLevelKey = (rawLevel, safeLang) => {
L275: const looksLikeForeignOption = (text, targetLang) => {
L287: const readStoredQuizConfig = () => {
L300: const getAiCoreConfig = () => {
L316: const readInitialAiMemory = () => {
L340: const pushTermToAiMemory = (term, historyRef) => {
L384: const buildRetryBagPayload = (questionData, cfg = {}) => {
L410: const matchesSkippedTerm = (candidate, skipKeyNormalized, dataMode) => {
L429: const normalizeExamQuizPayload = (rawPayload, { isReverse = false, isRescued = false } = {}) => {
L563: const resolvedConfig = useMemo(() => {
L837: const prepareQuestionForDisplay = useCallback(
L861: const isCurrentQuestionExposed = useCallback(() => {
L875: const buildSessionSnapshot = useCallback(
L941: const persistLiveSnapshot = useCallback(
L961: const applyExitPenaltyIfNeeded = useCallback(
L1010: const bumpAudioSession = useCallback(() => {
L1034: const stopAllAudio = useCallback(() => {
L1050: const waitAudioStep = useCallback((ms) => {
L1061: const clearSkipGuard = useCallback(() => {
L1072: const clearAiWaitTimer = useCallback(() => {
L1084: const cleanupTimers = useCallback(
L1114: const startAiWaitCooldown = useCallback((cooldownSec) => {
L1147: const startOfflineSkipGuard = useCallback(() => {
L1161: const startResultCountdown = useCallback(
L1247: const speakOnce = useCallback((textToSpeak, sessionId) => {
L1258: const finish = () => {
L1292: const triggerAudio = useCallback(
L1353: const handlePlayOption = useCallback(
L1409: const lookupCardMetadata = useCallback(
L1465: const buildQuestionFromCard = useCallback(
L1620: const pushCandidateDistractor = (textVal, explicitMeaning = '') => {
L1713: const repairAndNormalizeExamQuizPayload = useCallback(
L1860: const getEmergencyQuizFallback = useCallback(async () => {
L1974: const fetchNextQuizQuestion = useCallback(async () => {
L1981: const finalizeAndClearSkipGuard = (builtQuestion) => {
L2152: const syncAmmoCount = useCallback(() => {
L2162: const handleNext = useCallback(
L2278: const recordMistake = useCallback(
L2309: const handleAnswer = useCallback(
L2406: const proceedNext = () => {
L2420: const beginCountdown = () => {
L2461: const handleToggleResultPause = useCallback(() => {
L2474: useEffect(() => {
L2476: const handleSpaceKeyDown = (e) => {
L2524: useEffect(() => {
L2584: useEffect(() => {
L2589: const initGameSession = async () => {
L2727: useEffect(() => {
L2739: useEffect(() => {
L2740: const handleBeforeUnload = () => {
L2775: const handleSaveAndBack = useCallback(() => {
L2800: const handleEndGameInternal = useCallback(
L2835: const handleStartRound = useCallback(() => {
L2844: const handleTogglePause = useCallback(() => {
L2860: const handleSkip = useCallback(() => {
L2898: const isCurrentQuestionInNotebook = useMemo(() => {
```

**Lời gọi Hợp đồng Trọng yếu (6):**
```text
L841: return applyAntiStreak(questionData, streakTrackerRef, {
L846: return applyAntiStreak(questionData, streakTrackerRef);
L974: const penalized = handleExitDiscipline({
L1995: const retryItem = pullRetryCardWithLock('quiz', latestRetryBag, safeLang);
L2100: onSaveToHarvest(harvestLevelKey, harvestData);
L2627: ? QueueEngine.createQueueCoordinator(() => fetchNextQuizQuestionRef.current(), maxAmmo)
```

### [2/25] `src/features/games/common/gameHelpers.js` (1004 dòng · 37.3 KB · Ver 1.2)

**Exports:**
- `L39: export const normalizeGameTermKey = (val) => {`
- `L68: export const resolveActiveApiKey = (preferredKey = '') => {`
- `L119: export const getSafeLevelString = (level, defaultLevel = 'level_4_discovery_basic') => {`
- `L138: export const normalizeLevelAndTopic = (currentLevel, currentTopic, lang = 'en') => {`
- `L219: export const hasPositionLockedOption = (items) => {`
- `L284: export const applyAntiStreakShuffle = (`
- `L409: export const applyAntiStreak = (data, streakTrackerRef, options = {}) => {`
- `L463: export const createMistakePayload = (question, gameType = 'quiz', extraTags = []) => {`
- `L637: export const handleExitDiscipline = ({`
- `L680: export const extractPendingCardsFromQueue = (coordinator) => {`
- `L717: export const extractPendingCardsFromCoordinator = extractPendingCardsFromQueue;`
- `L727: export const mergePendingDeckFromCoordinator = (coordinator, currentDeck = []) => {`
- `L759: export const mergePendingAmmoToDeck = mergePendingDeckFromCoordinator;`
- `L771: export const avoidImmediateTermInDeck = (deck, termToAvoid = '') => {`
- `L812: export const calculateGameScore = (`
- `L838: export const playGameSFX = (type = 'correct', isMuted = false) => {`
- `L931: export const formatGameTime = (seconds = 0) => {`
- `L945: export const getTimerColor = (timeLeft = 0, totalTime = 30) => {`
- `L958: export const getConfiguredUiCooldown = (defaultSec = 9) => {`
- `L978: export const GameHelpers = {`

**Imports:**
- `import { STORAGE_KEYS } from '@/config/constants';`
- `import { Utils } from '@/utils/helpers';`

**Functions / Hooks / Effects (19):**
```text
L39: export const normalizeGameTermKey = (val) => {
L51: const sanitizeStoredApiKey = (raw) => {
L68: export const resolveActiveApiKey = (preferredKey = '') => {
L119: export const getSafeLevelString = (level, defaultLevel = 'level_4_discovery_basic') => {
L138: export const normalizeLevelAndTopic = (currentLevel, currentTopic, lang = 'en') => {
L204: const extractOptionText = (item) => {
L219: export const hasPositionLockedOption = (items) => {
L236: const safeFisherYatesShuffle = (arr) => {
L258: const findCorrectOptionIndex = (list, oddWord = null) => {
L409: export const applyAntiStreak = (data, streakTrackerRef, options = {}) => {
L463: export const createMistakePayload = (question, gameType = 'quiz', extraTags = []) => {
L680: export const extractPendingCardsFromQueue = (coordinator) => {
L727: export const mergePendingDeckFromCoordinator = (coordinator, currentDeck = []) => {
L771: export const avoidImmediateTermInDeck = (deck, termToAvoid = '') => {
L780: const isSameTerm = (item) => {
L838: export const playGameSFX = (type = 'correct', isMuted = false) => {
L931: export const formatGameTime = (seconds = 0) => {
L945: export const getTimerColor = (timeLeft = 0, totalTime = 30) => {
L958: export const getConfiguredUiCooldown = (defaultSec = 9) => {
```

### [3/25] `src/engines/queueEngine.js` (889 dòng · 29.7 KB · Ver 1.0)

**Exports:**
- `L264: export const QueueEngine = {`
- `L864: export const createQueueCoordinator = (fetchDataFn, defaultMaxConcurrent = 4) =>`
- `L871: export const createBatchQueueCoordinator = (fetchDataFn, defaultMaxConcurrent = 2) =>`
- `L879: export const createMockTestCoordinator = (`

**Imports:**
- `import { safeJsonParse } from '../utils/helpers.js';`
- `import { AiFactoryEngine } from './aiFactory.js';`

**Functions / Hooks / Effects (21):**
```text
L39: const readQueueAiConfig = (defaultMaxConcurrent) => {
L76: const getErrorMessage = (err) => {
L89: const isAbortLikeError = (err) => {
L104: const createZombieAbortError = () => {
L118: const registerActiveAbortController = (reason) => {
L143: const releaseOwnedAbortController = (ownAbortCtrl, onTriggerKiller) => {
L180: const createTimerRegistry = () => {
L191: const schedule = (fn, ms) => {
L204: const cancel = (id) => {
L216: const sleep = (ms) => {
L222: const done = () => {
L237: const clearAll = () => {
L311: const killSwitch = async () => {
L411: const runBackground = async () => {
L469: const checkAmmo = () => {
L626: const runBackground = async () => {
L679: const checkAmmo = () => {
L781: const finish = () => {
L789: const runBackground = async () => {
L864: export const createQueueCoordinator = (fetchDataFn, defaultMaxConcurrent = 4) =>
L871: export const createBatchQueueCoordinator = (fetchDataFn, defaultMaxConcurrent = 2) =>
```

**Lời gọi Hợp đồng Trọng yếu (2):**
```text
L865: QueueEngine.createQueueCoordinator(fetchDataFn, defaultMaxConcurrent);
L872: QueueEngine.createBatchQueueCoordinator(fetchDataFn, defaultMaxConcurrent);
```

### [4/25] `src/features/games/QuizUI.jsx` (1610 dòng · 69.7 KB · Ver 1.4)

**Exports:**
- `L231: export const QuizSetup = ({`
- `L605: export const GameResult = ({`
- `L666: export const GamePlayScreen = ({`

**Imports:**
- `import React, { useState, useEffect, useMemo } from 'react';`
- `import { Icons } from '@/components/common/Icons';`
- `import { MenuToggle } from '@/components/common/Controls';`
- `import { GlobalLoadingScreen } from '@/components/common/GlobalLoadingScreen';`
- `import { Utils } from '@/utils/helpers';`
- `import { getGrammarTopics } from '@/engines/microPrompts';`
- `import { getSafeLevelString, getTimerColor } from './common/gameHelpers';`

**States & Refs (12):**
```text
L242: state [sourceMode, setSourceMode] = (()
L243: state [timerMode, setTimerMode] = (()
L244: state [listenMode, setListenMode] = (()
L245: state [hardMode, setHardMode] = (()
L246: state [aiMode, setAiMode] = (()
L247: state [timeLimit, setTimeLimit] = (()
L248: state [askMode, setAskMode] = (()
L249: state [showPronun, setShowPronun] = (()
L250: state [autoReadAnswer, setAutoReadAnswer] = (()
L253: state [suddenDeath, setSuddenDeath] = (()
L254: state [grammarFocus, setGrammarFocus] = (()
L718: state [showConfirmEnd, setShowConfirmEnd] = (false)
```

**Functions / Hooks / Effects (27):**
```text
L128: const getThemeStyle = (color) => MAIN_COLOR_STYLES[color] || MAIN_COLOR_STYLES.blue;
L135: const normalizeNotebookKey = (val) => {
L146: const formatResultCountdown = (val) => {
L158: const hasWrongIndex = (wrongCollection, idx) => {
L177: const sanitizeTimeLimit = (val) => {
L186: const getSavedQuizConfig = () => {
L200: const saveQuizConfig = (config) => {
L213: const formatLevelBadge = (rawLevel) => {
L240: const initialCfg = useMemo(() => getSavedQuizConfig(), []);
L257: const grammarTopics = useMemo(() => {
L270: const effectiveGrammarFocus = useMemo(() => {
L276: useEffect(() => {
L282: const groupedTopics = useMemo(() => {
L299: const handleStart = () => {
L332: const handleHardModeChange = (val) => {
L341: const handleAskModeToggle = (isDefMode) => {
L613: useEffect(() => {
L721: useEffect(() => {
L724: const handleEscape = (e) => {
L737: const notebookKeySet = useMemo(() => {
L749: const stopBrowserSpeech = () => {
L761: const handleExitOrAbort = () => {
L774: const handleConfirmExit = () => {
L862: const getOptionClass = (opt, i) => {
L885: const getLabelClass = (opt, i) => {
L920: const handleOptionSpeak = (e, textToSpeak, optIndex) => {
L934: const handleGiveUpListen = (e) => {
```

**Lời gọi Hợp đồng Trọng yếu (1):**
```text
L328: onStart('quiz', startPayload);
```

### [5/25] `src/features/games/GameView.jsx` (1253 dòng · 44.2 KB · Ver 1.5)

**Exports:**
- `L172: export const GameView = (props) => {`

**Imports:**
- `import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';`
- `import { resolveActiveApiKey } from './common/gameHelpers';`
- `import { GameMenu } from './GameMenu';`
- `import { MatchSetup } from './MatchUI';`
- `import { ScrambleSetup } from './ScrambleUI';`
- `import { QuizSetup, GameResult } from './QuizUI';`
- `import { FillBlankSetup } from './FillBlankUI';`
- `import { SpotMistakeSetup } from './SpotMistakeUI';`
- `import { OddOneOutSetup } from './OddOneOutUI';`
- `import { ImageQuizSetup } from './ImageQuizUI';`
- `import { PronunciationSetup } from './PronunciationUI';`
- `import { ListeningSetup } from './ListeningUI';`
- `import { ReadingSetup } from './ReadingUI';`
- `import { MatchGame } from './MatchGame';`
- `import { ScrambleGame } from './ScrambleGame';`
- `import { QuizGame } from './QuizGame';`
- `import { FillBlankGame } from './FillBlankGame';`
- `import { SpotMistakeGame } from './SpotMistakeGame';`
- `import { OddOneOutGame } from './OddOneOutGame';`
- `import { ImageQuizGame } from './ImageQuizGame';`
- `import { PronunciationGame } from './PronunciationGame';`
- `import { ListeningGame } from './ListeningGame';`
- `import { ReadingGame } from './ReadingGame';`
- `import { ExamUIShell } from '../exam/ExamUIShell';`

**States & Refs (9):**
```text
L334: state [gameState, setGameState] = (()
L348: state [gameType, setGameType] = (/** @type {string | null} */ (null)
L355: state [gameSessionId, setGameSessionId] = (()
L356: state [finalStats, setFinalStats] = ({ score: 0, wrong: 0, total: 0 })
L357: state [matchAiPreset, setMatchAiPreset] = (false)
L359: ref sessionSeqRef = (0)
L360: ref activeSessionIdRef = (/** @type {string | null} */ (null)
L361: ref gameTypeRef = (/** @type {string | null} */ (null)
L362: ref gameConfigRef = (/** @type {Record<string, any>} */ ({})
```

**Functions / Hooks / Effects (48):**
```text
L83: const resolveSetupStartArgs = (defaultType, arg1, arg2 = undefined) => {
L101: const isPureAiSource = (config = undefined) => {
L112: const resolveConfigAiMode = (config = undefined, fallbackAiMode = false) => {
L127: const getMinRequiredCards = (type, config = {}) => {
L148: const unlockMobileAudio = () => {
L172: export const GameView = (props) => {
L227: const stopAllSpeech = useCallback(() => {
L241: const onBookmark = useCallback(
L274: const onUpdateCards = useCallback(
L286: const hasValidId = (val) =>
L296: const normalizeKey = (val) => String(val || '').trim().toLowerCase();
L364: const nextSessionKey = useCallback(() => {
L374: const activeExamLogic = useMemo(
L394: const notifyToast = useCallback(
L426: useEffect(() => {
L429: const bridgedToast = (msg, type = 'success') => {
L449: const consumePendingRoute = useCallback(() => {
L467: useEffect(() => {
L476: useEffect(() => {
L485: useEffect(() => {
L491: useEffect(() => {
L496: useEffect(() => {
L510: useEffect(() => {
L516: useEffect(() => {
L523: useEffect(() => {
L534: const handleClearSession = useCallback(
L547: const handleSelectQuiz = () => setGameState('quiz_setup');
L548: const handleStartMatch = (aiModeFlag = false) => {
L552: const handleStartScramble = () => setGameState('scramble_setup');
L553: const handleStartFillBlank = () => setGameState('fillblank_setup');
L554: const handleStartSpotMistake = () => setGameState('spotmistake_setup');
L555: const handleStartOddOneOut = () => setGameState('oddoneout_setup');
L556: const handleStartImageQuiz = () => setGameState('imagequiz_setup');
L557: const handleStartPronunciation = () => setGameState('pronunciation_setup');
L558: const handleStartListening = () => setGameState('listening_setup');
L559: const handleStartReading = () => setGameState('reading_setup');
L562: const handleStartMockTest = (profileId) => {
L579: const handleResumeMockTest = (sessionId) => {
L600: const handleStartGame = (type, config = {}) => {
L659: const handleBack = useCallback(
L694: const handleAutoSave = useCallback(
L717: const handleResumeSession = useCallback(
L772: const handleEndGame = useCallback(
L814: const handleFinishGame = useCallback(
L831: const handleQuitGame = useCallback(() => {
L836: const handleExitExam = useCallback(() => {
L860: const sharedGameProps = useMemo(
L929: const handleReturnToMenu = useCallback(() => {
```

### [6/25] `src/features/games/common/GameSharedUI.jsx` (715 dòng · 27.7 KB · N/A)

**Exports:**
- `L21: export const ConfirmExitModal = ({`
- `L70: export const SourceAndAmmoBadges = ({`
- `L130: export const GameResultFooter = ({`
- `L240: export const GameSummaryScreen = ({`
- `L327: export const ResumeSessionBanner = ({`
- `L384: export const GrammarTrapSelector = ({`
- `L455: export const SourceModeSelector = ({`
- `L599: export const GameTopHUD = ({`
- `L700: export const GameSharedUI = {`

**Imports:**
- `import React, { useMemo } from 'react';`
- `import { Icons } from '../../../components/common/Icons';`
- `import { LevelSelector, TopicSelectorDropdown } from '../../../components/common/Controls';`
- `import { getGrammarTopics } from '../../../engines/microPrompts';`

**Functions / Hooks / Effects (3):**
```text
L392: const topics = useMemo(() => {
L397: const groupedTopics = useMemo(() => {
L477: const handleSelectAiSource = () => {
```

### [7/25] `src/engines/exam/index.js` (2823 dòng · 103.8 KB · Ver 1.4)

**Exports:**
- `L1361: export const ExamEngine = {`
- `L2790: export const hydrateQuestion = (...args) =>`
- `L2796: export const getEmergencyFallback = (...args) =>`
- `L2802: export const clearVolatileMemory = (...args) =>`
- `L2808: export const _generateFallbackData = (...args) =>`
- `L2814: export const _normalizeForMinigame = (...args) =>`

**Imports:**
- `import { FcDB } from '../../services/db.js';`
- `import { AiMemoryManager } from '../../utils/memoryManager.js';`
- `import { safeJsonParse, safeLocalStorageSet, shuffleArray, buildSmartImageUrl, detectSentence } from '../../utils/helpers.js';`
- `import { OfflineDistractorEngine } from '../../utils/offlineDistractor.js';`
- `import { IoeDataEngine } from '../pedagogyEngine.js';`
- `import { MICRO_PROMPTS } from '../microPrompts.js';`
- `import { AiFactoryEngine } from '../aiFactory.js';`
- `import { GameAlgoEngine } from '../gameOfflineEngine.js';`
- `import { FallbackDataEngine } from '../fallbackData.js';`
- `import { ExamMemory } from './examMemory.js';`
- `import { ExamFallback } from './examFallback.js';`
- `import { ExamNormalizer } from './examNormalizer.js';`

**Functions / Hooks / Effects (40):**
```text
L221: const getErrorMessage = (err) => {
L235: const normalizeCompare = (val) =>
L246: const stripOptionLabelPrefix = (val) =>
L255: const escapeRegExp = (str) => String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
L262: const hasPositionLockedOption = (items) => {
L282: const isTfngOptionSet = (options) => {
L299: const shuffleChoicesByQuestionType = (data, rawType, { isTfng = false } = {}) => {
L357: const isVietnameseText = (text) => {
L369: const hasEnglishMorphologyFingerprint = (text) => {
L399: const resolveTargetLang = (metadata = {}) => {
L438: const normalizeLevelList = (level, targetLang) => {
L453: const normalizeTopicList = (topic) => {
L455: const isWildcard = (t) => {
L474: const resolveTopicForAi = (topic) => {
L491: const getMergedHistory = (passedHistory = []) => {
L500: const pushUnique = (arr) => {
L524: const safeAddTotalTokens = (tokenUsage) => {
L544: const buildOptionImageUrl = (opt, data, targetLang) => {
L550: const pickCleanKeyword = (raw) => {
L588: const applyClozeBlank = (rawSentence, rawTargetWord) => {
L646: const ensureFillBlankDistractors = (rawDistractors, targetWord, targetLang, localDeck = []) => {
L655: const pushCandidate = (cand) => {
L714: const resolvePassageMcqCorrectIndex = (rawOptions, rawCorrectAnswer) => {
L777: const selectUpToFourPreservingCorrect = (normalizedOptions, correctIdx) => {
L877: const isForeignOptionText = (optText) => {
L927: const isOptionLangCompatible = (optText) => {
L1131: const validateRawQuestionData = (data, rawType, isMinigame) => {
L1311: const buildSafeOfflineDistortion = (term, targetLang) => {
L1448: const extractGrammarPrompt = (metaId) => {
L1500: const fetchFromOfflinePool = (targetType) => {
L1531: const autoHarvest = (itemType) =>
L1549: const loadOrForgePassage = async () => {
L2301: const pullStaticFallback = () => {
L2302: const resolveFbMinigameType = () => {
L2653: const cleanToken = (p) => {
L2790: export const hydrateQuestion = (...args) =>
L2796: export const getEmergencyFallback = (...args) =>
L2802: export const clearVolatileMemory = (...args) =>
L2808: export const _generateFallbackData = (...args) =>
L2814: export const _normalizeForMinigame = (...args) =>
```

### [8/25] `src/engines/exam/examMemory.js` (486 dòng · 17.8 KB · Ver 1.0)

**Exports:**
- `L100: export const ExamMemory = {`
- `L480: export const clearVolatileMemory = ExamMemory.clearVolatileMemory.bind(ExamMemory);`
- `L481: export const _syncMemory = ExamMemory._syncMemory.bind(ExamMemory);`
- `L482: export const _extractTermsToCheck = ExamMemory._extractTermsToCheck.bind(ExamMemory);`
- `L483: export const _isDuplicate = ExamMemory._isDuplicate.bind(ExamMemory);`
- `L484: export const _sanitizeAiItem = ExamMemory._sanitizeAiItem.bind(ExamMemory);`

**Imports:**
- `import { calculateSimilarity, safeJsonParse, safeLocalStorageSet } from '../../utils/helpers.js';`
- `import { AiMemoryManager } from '../../utils/memoryManager.js';`

**Functions / Hooks / Effects (5):**
```text
L46: const normalizeMemoryText = (raw) => {
L67: const isSentenceLike = (cleanText) => {
L80: const escapeRegExp = (str) =>
L88: const isOptionMarkedCorrect = (opt) => {
L417: const hasViLeak = (val) => {
```

### [9/25] `src/engines/exam/examFallback.js` (659 dòng · 26.7 KB · Ver 1.0)

**Exports:**
- `L90: export const ExamFallback = {`
- `L656: export const _generateFallbackData =`

**Imports:**
- `import { shuffleArray, buildSmartImageUrl, isValidImageUrl } from '../../utils/helpers.js';`
- `import { IoeDataEngine } from '../pedagogyEngine.js';`
- `import { FallbackDataEngine } from '../fallbackData.js';`

**Functions / Hooks / Effects (2):**
```text
L36: const safeShuffle = (arr) => {
L84: const normalizeIndex = (index) => {
```

### [10/25] `src/engines/exam/examNormalizer.js` (250 dòng · 8.5 KB · N/A)

**Exports:**
- `L4: export const ExamNormalizer = {`
- `L248: export const _normalizeForMinigame = ExamNormalizer._normalizeForMinigame.bind(ExamNormalizer);`

**Imports:**
- `import { detectSentence, shuffleArray, safeJsonParse } from '../../utils/helpers.js';`
- `import { GameAlgoEngine } from '../gameOfflineEngine.js';`

**Functions / Hooks / Effects (2):**
```text
L31: const cleanAndLower = (textArr) =>
L212: const shuffleNoAdjacent = (arr) => {
```

### [11/25] `src/engines/examProfiles.js` (725 dòng · 24.3 KB · Ver 1.0)

**Exports:**
- `L23: export const ExamProfiles = {`

**Imports:**
- `import { shuffleArray } from '../utils/helpers.js';`
- `import { IoeDataEngine } from './pedagogyEngine.js';`
- `import { MICRO_PROMPTS } from './microPrompts.js';`

**Functions / Hooks / Effects (1):**
```text
L191: const getRandomGrammarId = (qType, levelStr, track) => {
```

### [12/25] `src/features/exam/ExamUIShell.jsx` (2374 dòng · 93.7 KB · Ver 1.2)

**Exports:**
- `L1917: export const ExamUIShell = ({`

**Imports:**
- `import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';`
- `import { Icons } from '@/components/common/Icons';`
- `import { GlobalLoadingScreen } from '@/components/common/GlobalLoadingScreen';`
- `import { Utils } from '@/utils/helpers';`
- `import { ExamReportUI } from './ExamReportUI';`

**States & Refs (24):**
```text
L251: state [countdown, setCountdown] = (()
L256: ref setTransitionStateRef = (setTransitionState)
L366: state [localStatus, setLocalStatus] = ('idle')
L367: state [answerPayloadRecord, setAnswerPayloadRecord] = (/** @type {any} */ ('')
L368: state [earnedPoints, setEarnedPoints] = (0)
L369: state [isCommitted, setIsCommitted] = (false)
L372: state [selectedIdx, setSelectedIdx] = (/** @type {number | null} */ (null)
L373: state [textInput, setTextInput] = ('')
L374: state [selectedChunks, setSelectedChunks] = (/** @type {number[]} */ ([])
L375: state [mistakeStep, setMistakeStep] = (1)
L379: state [listenPlays, setListenPlays] = (0)
L380: state [isPlayingAudio, setIsPlayingAudio] = (false)
L389: state [matchedPairIds, setMatchedPairIds] = (/** @type {string[]} */ ([])
L390: state [matchMistakes, setMatchMistakes] = (0)
L393: state [postDelay, setPostDelay] = (()
L394: state [isPaused, setIsPaused] = (false)
L396: ref hasSubmittedRef = (false)
L397: ref audioTimerRef = (/** @type {ReturnType<typeof setTimeout>)
L398: ref isMountedRef = (true)
L401: ref stopAllSpeechRef = (stopAllSpeech)
L402: ref setTransitionStateRef = (setTransitionState)
L1938: state [showExitConfirm, setShowExitConfirm] = (false)
L1939: state [showSubmitConfirm, setShowSubmitConfirm] = (false)
L1990: ref stopAllSpeechRef = (stopAllSpeech)
```

**Functions / Hooks / Effects (50):**
```text
L74: const stripPhoneticStars = (val) => String(val || '').replace(/\*/g, '');
L77: const normalizeNfcKey = (val) =>
L85: const formatExamClock = (seconds) => {
L93: const readSafeReviewDelay = () => {
L112: const resolveQuestionLang = (meta, fallbackLang = 'en') => {
L130: const resolveCanonicalQuestionType = (meta, content, rawQuestion) => {
L159: const renderHighlightedPhoneticText = (rawText) => {
L179: const renderClozeSentence = (rawSentence) => {
L194: const buildScrambledTokens = (content, effectiveLang) => {
L257: useEffect(() => {
L262: useEffect(() => {
L273: useEffect(() => {
L341: const meta = useMemo(
L345: const content = useMemo(
L355: const effectiveLang = useMemo(
L359: const qType = useMemo(
L404: useEffect(() => {
L408: useEffect(() => {
L412: useEffect(() => {
L430: useEffect(() => {
L437: const scramblePool = useMemo(() => {
L443: const matchColumns = useMemo(() => {
L482: const mistakeChunks = useMemo(() => {
L497: const readingDescriptor = useMemo(() => {
L552: const explanationInfo = useMemo(() => {
L592: const bookmarkTarget = useMemo(() => {
L683: const isBookmarked = useMemo(() => {
L691: const finalizeQuestion = useCallback(
L732: const commitToExamEngine = useCallback(() => {
L749: useEffect(() => {
L762: const isOptionCorrect = useCallback(
L791: const handleSelectOption = (opt, idx, fallbackCorrectAnswer = '') => {
L804: const handleSelectOddWord = (word, idx) => {
L814: const handleCheckFillBlank = (customVal = null) => {
L835: const handleVerifyMistakeChunk = () => {
L840: const handleCheckMistakeCorrection = () => {
L884: const handleCheckScramble = () => {
L907: const handleMatchRightClick = (rightItem) => {
L936: const handlePlayListeningScript = () => {
L971: const finishPlayback = () => {
L994: const handleSkipQuestion = () => {
L1010: const renderQuestionBody = () => {
L1960: const notifyToast = useCallback(
L1974: const stopAllSpeech = useCallback(() => {
L1991: useEffect(() => {
L1995: useEffect(() => {
L2004: const handleExitRoom = useCallback(() => {
L2014: const handleForceSubmit = useCallback(() => {
L2025: useEffect(() => {
L2027: const onKeyDown = (e) => {
```

### [13/25] `src/hooks/useExamLogic.js` (1383 dòng · 52.9 KB · Ver 1.1)

**Exports:**
- `L202: export const useExamLogic = function (apiKey, handleAutoHarvestToPool) {`
- `L1376: export const Block6_7_useExamLogic = useExamLogic;`

**Imports:**
- `import { useState, useEffect, useRef, useCallback } from 'react';`
- `import * as XLSX from 'xlsx';`
- `import { STORAGE_KEYS } from '@/config/constants';`
- `import { Utils } from '@/utils/helpers';`
- `import { AiMemoryManager } from '@/utils/memoryManager';`
- `import { FcDB } from '@/services/db';`
- `import { QueueEngine } from '@/engines/queueEngine';`
- `import { ExamProfiles } from '@/engines/examProfiles';`
- `import { ExamEngine } from '@/engines/exam';`

**States & Refs (15):**
```text
L203: state [examState, setExamState] = (createInitialExamState)
L204: state [currentQuestion, setCurrentQuestion] = (/** @type {any} */ (null)
L205: state [isHydrating, setIsHydrating] = (false)
L206: state [cachedCount, setCachedCount] = (0)
L207: state [examCooldown, setExamCooldown] = (0)
L213: ref coordinatorRef = (null)
L215: ref currentBlueprintRef = ([])
L216: ref blueprintIndexRef = (0)
L217: ref uiIndexRef = (0)
L219: ref streakTrackerRef = ([])
L221: ref timerRef = (null)
L222: ref isExamActiveRef = (false)
L223: ref isTransitioningRef = (false)
L224: ref examRunSeqRef = (0)
L225: ref examStateRef = (examState)
```

**Functions / Hooks / Effects (28):**
```text
L36: const getXlsx = () => {
L43: const notifyToast = (msg, type = 'info') => {
L50: const readSafeStringStorage = (key) => {
L76: const normalizeSessionId = (rawId) => {
L92: const resolveExamApiKey = (preferredKey = '') => {
L117: const clearActiveExamSessionKey = () => {
L127: const clearExamAiMemory = () => {
L147: const getConfiguredLoadingSeconds = () => {
L154: const getConfiguredMockDelaySeconds = () => {
L177: const resumeHardwareAudioContext = () => {
L189: const createInitialExamState = () => ({
L227: useEffect(() => {
L232: const destroyCoordinatorSafely = useCallback(() => {
L246: const finalizeExamSession = useCallback(
L280: useEffect(() => {
L298: useEffect(() => {
L337: useEffect(() => {
L357: useEffect(() => {
L378: const fetchTask = useCallback(async () => {
L464: const loadQuestion = useCallback(
L487: const extractBestBullet = () => {
L639: const setTransitionState = useCallback((isTrans) => {
L644: const startExam = useCallback(
L790: const submitAnswer = useCallback(
L1016: const forceSubmitExam = useCallback(() => {
L1032: const resumeExam = useCallback(
L1208: const quitExam = useCallback(() => {
L1219: const exportExamToExcel = useCallback(() => {
```

**Lời gọi Hợp đồng Trọng yếu (2):**
```text
L717: coordinatorRef.current = QueueEngine.createQueueCoordinator(fetchTask, 4);
L1119: coordinatorRef.current = QueueEngine.createQueueCoordinator(fetchTask, 4);
```

### [14/25] `src/features/exam/ExamReportUI.jsx` (801 dòng · 31.5 KB · Ver 1.0)

**Exports:**
- `L156: export const SkillRadarChart = ({ data = [], mainColor = 'blue' }) => {`
- `L326: export const ExamReportUI = ({`

**Imports:**
- `import React, { useState, useEffect, useMemo, useRef } from 'react';`
- `import { Icons } from '@/components/common/Icons';`
- `import { ExamReviewModal } from './ExamReviewModal';`

**States & Refs (2):**
```text
L336: state [isReviewModalOpen, setIsReviewModalOpen] = (false)
L351: ref effectiveOnExitRef = (effectiveOnExit)
```

**Functions / Hooks / Effects (7):**
```text
L129: const truncateSkillLabel = (rawLabel, maxLen = 26) => {
L140: const formatDurationVi = (sec) => {
L156: export const SkillRadarChart = ({ data = [], mainColor = 'blue' }) => {
L178: const getPoint = (val, index, customRadius = radius) => {
L355: useEffect(() => {
L358: const handleKeyDown = (e) => {
L373: const reportStats = useMemo(() => {
```

### [15/25] `src/features/games/ScrambleGame.jsx` (2517 dòng · 80.7 KB · Ver 1.0)

**Exports:**
- `L453: export const ScrambleGame = ({`

**Imports:**
- `import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';`
- `import { Utils } from '@/utils/helpers';`
- `import { AiMemoryManager } from '@/utils/memoryManager';`
- `import { pullRetryCardWithLock } from '@/services/db';`
- `import { fillCardWithAi, explainSentenceGrammar } from '@/services/geminiApi';`
- `import { GameAlgoEngine } from '@/engines/gameOfflineEngine';`
- `import { FallbackDataEngine } from '@/engines/fallbackData';`
- `import { QueueEngine } from '@/engines/queueEngine';`
- `import { ExamEngine } from '@/engines/exam';`
- `import { ScramblePlayScreen } from './ScrambleUI';`
- `import { resolveActiveApiKey, getSafeLevelString, getConfiguredUiCooldown } from './common/gameHelpers';`

**States & Refs (41):**
```text
L497: state [resolvedConfig] = (()
L579: ref showToastRef = (showToast)
L601: state [gameState, setGameState] = (()
L626: state [stats, setStats] = (()
L631: state [time, setTime] = (()
L632: state [inputBuffer, setInputBuffer] = ('')
L633: state [isListening, setIsListening] = (false)
L634: state [showExplainModal, setShowExplainModal] = (false)
L638: state [isAiExplaining, setIsAiExplaining] = (false)
L639: state [timeLeft, setTimeLeft] = (()
L645: state [isGenerating, setIsGenerating] = (()
L652: state [resultTimer, setResultTimer] = (0)
L653: state [isResultPaused, setIsResultPaused] = (false)
L654: state [queueLength, setQueueLength] = (0)
L655: state [aiWaitTime, setAiWaitTime] = (()
L660: ref cardsRef = (Array.isArray(cards)
L670: ref coordinatorRef = (null)
L672: ref dragItemRef = (null)
L674: ref dragOverItemRef = (null)
L676: ref timerRef = (null)
L678: ref retryResetTimerRef = (null)
L680: ref saveDebounceTimerRef = (null)
L682: ref focusTimerRef = (null)
L683: ref touchStartPosRef = ({ x: 0, y: 0 })
L685: ref activeDragElementRef = (null)
L687: ref recognitionRef = (null)
L689: ref typeInputRef = (null)
L691: ref silenceTimerRef = (null)
L693: ref hardTimerRef = (null)
L694: ref roundSeqRef = (1)
L695: ref explainRunIdRef = (0)
L696: ref latestStateRef = (/** @type {Record<string, any>} */ ({})
L697: ref isGameActiveRef = (true)
L698: ref hasExitedRef = (false)
L699: ref globalRetryBagRef = (globalRetryBag)
L700: ref onUpdateCardsRef = (onUpdateCards)
L701: ref onSaveToHarvestRef = (onSaveToHarvest)
L702: ref onAutoSaveRef = (onAutoSave)
L703: ref onEndGameRef = (onEndGame)
L704: ref onFinishRef = (onFinish)
L705: ref stopSpeakingRef = (stopSpeaking)
```

**Functions / Hooks / Effects (59):**
```text
L60: const safeStorageRead = (key, fallback = '') => {
L75: const normalizeTermKey = (text) => {
L84: const safeAddTotalTokens = (tokenUsage) => {
L100: const recordTermToAiMemory = (historyRef, rawTerm) => {
L127: const getSavedScrambleConfig = () => {
L139: const getDynamicAiTimeoutMs = () => {
L157: const toCanonicalHarvestLevelKey = (rawLevel, activeLang) => {
L174: const getSafeTopicString = (rawTopic) => {
L194: const isWordLevelSplit = (term, activeLang, mode) => {
L207: const cleanPartsArray = (textArr, activeLang) => {
L228: const splitTermIntoParts = (term, activeLang, mode) => {
L253: const normalizeScrambleTask = (rawTask, activeLang, mode, method) => {
L294: const buildShuffledChunks = (parts, roundSeq) => {
L310: const sanitizeCardDeck = (rawDeck) => {
L337: const extractCleanBaseCardsFromQueue = (coordinator) => {
L580: useEffect(() => {
L584: const safeShowToast = useCallback((msg, type = 'success') => {
L707: useEffect(() => {
L711: useEffect(() => {
L715: useEffect(() => {
L731: useEffect(() => {
L746: const stopRecognitionSafely = useCallback((shouldAbort = true) => {
L778: const triggerAutoSave = useCallback(() => {
L807: const scheduleAutoSave = useCallback(() => {
L818: const handleEndGameInternal = useCallback(
L859: useEffect(() => {
L867: useEffect(() => {
L887: useEffect(() => {
L900: const localPushToRetryBag = useCallback(
L909: const localRemoveFromRetryBag = useCallback(
L918: const logMistake = useCallback(
L940: const fetchTask = useCallback(async () => {
L1274: const applyRoundData = useCallback(
L1317: const startNewGame = useCallback(
L1446: useEffect(() => {
L1535: useEffect(() => {
L1545: const proceedToNext = useCallback(
L1558: const handleSkip = useCallback(
L1596: useEffect(() => {
L1630: useEffect(() => {
L1642: const nextRound = useCallback(() => {
L1748: useEffect(() => {
L1773: const toggleResultPause = useCallback(() => {
L1778: const handleSaveAndBack = useCallback(() => {
L1851: const handlePickChunk = useCallback(
L1876: const handleUnpickChunk = useCallback(
L1908: const checkAnswer = useCallback(() => {
L2060: const toggleMic = useCallback(() => {
L2090: const resetSilenceTimer = () => {
L2175: const onDragStart = useCallback(
L2188: const onDragEnter = useCallback(
L2199: const onDragEnd = useCallback(
L2244: const onTouchStart = useCallback(
L2277: const onTouchMove = useCallback(
L2315: const onTouchEnd = useCallback(
L2340: const handleExplain = useCallback(async () => {
L2388: const notebookKeySet = useMemo(() => {
L2399: const isBookmarked = useMemo(() => {
L2407: const handleAddPunctuation = useCallback(
```

**Lời gọi Hợp đồng Trọng yếu (4):**
```text
L953: const pulled = pullRetryCardWithLock(
L1397: const coord = QueueEngine.createQueueCoordinator(fetchTask, 4);
L1460: const coord = QueueEngine.createQueueCoordinator(fetchTask, 4);
L1684: ? (coordinatorRef.current = QueueEngine.createQueueCoordinator(
```

### [16/25] `src/features/games/SpotMistakeGame.jsx` (2362 dòng · 82.7 KB · Ver 1.1)

**Exports:**
- `L739: export const useSpotMistakeLogic = (`
- `L2137: export const SpotMistakeGame = ({`

**Imports:**
- `import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';`
- `import { Utils } from '@/utils/helpers';`
- `import { AiMemoryManager } from '@/utils/memoryManager';`
- `import { pullRetryCardWithLock } from '@/services/db';`
- `import { callGeminiApi, explainSentenceGrammar } from '@/services/geminiApi';`
- `import { GameAlgoEngine } from '@/engines/gameOfflineEngine';`
- `import { FallbackDataEngine } from '@/engines/fallbackData';`
- `import { QueueEngine } from '@/engines/queueEngine';`
- `import { ExamEngine } from '@/engines/exam';`
- `import { SpotMistakePlayScreen } from './SpotMistakeUI';`
- `import { normalizeLevelAndTopic, getConfiguredUiCooldown, mergePendingAmmoToDeck, resolveActiveApiKey, playGameSFX } from './common/gameHelpers';`

**States & Refs (38):**
```text
L793: state [stage, setStage] = (()
L802: state [inputBuffer, setInputBuffer] = (()
L805: state [checkStatus, setCheckStatus] = (()
L808: state [attempts, setAttempts] = (()
L811: state [score, setScore] = (()
L812: state [combo, setCombo] = (()
L813: state [playedCount, setPlayedCount] = (()
L814: state [time, setTime] = (()
L815: state [isFinished] = (false)
L816: state [correctCount, setCorrectCount] = (()
L817: state [wrongCount, setWrongCount] = (()
L818: state [isGenerating, setIsGenerating] = (()
L820: state [isTranslating, setIsTranslating] = (false)
L821: state [isAiExplaining, setIsAiExplaining] = (false)
L823: state [resultTimer, setResultTimer] = (0)
L824: state [isResultPaused, setIsResultPaused] = (false)
L826: state [timeLeft, setTimeLeft] = (()
L834: state [queueLength, setQueueLength] = (0)
L835: state [aiWaitTime, setAiWaitTime] = (()
L860: ref configRef = (resolvedHookConfig)
L863: ref callbacksRef = (callbacks)
L866: ref enrichedCardsRef = (cards)
L869: ref globalRetryBagRef = (config?.globalRetryBag || {})
L872: ref isMutedRef = (Boolean(config?.isMuted)
L875: ref deckRef = (/** @type {any[]} */ ([])
L876: ref coordinatorRef = (/** @type {any} */ (null)
L877: ref isGameActiveRef = (true)
L878: ref isInitializingRef = (false)
L879: ref isTransitioningRoundRef = (false)
L880: ref isTimeoutHandledRef = (false)
L882: ref gameTimerRef = (/** @type {ReturnType<typeof setInterval)
L886: ref autoSaveTimerRef = (/** @type {ReturnType<typeof setTimeout>)
L887: ref feedbackTimerRef = (/** @type {ReturnType<typeof setTimeout>)
L889: ref timeLeftRef = (timeLeft)
L890: ref aiWaitTimeRef = (aiWaitTime)
L893: ref latestStateRef = (/** @type {Record<string, any>} */ ({})
L1355: ref fetchTaskRef = (fetchTask)
L1976: ref handleQuestionTimeUpRef = (handleQuestionTimeUp)
```

**Functions / Hooks / Effects (55):**
```text
L64: const nextSpotUid = (prefix) => {
L173: const normalizeCompareKey = (val) => {
L188: const normalizeForGrading = (str) => {
L214: const escapeRegex = (str) =>
L221: const readStoredSpotConfig = () => {
L234: const readAiCoreConfig = () => {
L250: const safeAddTotalTokens = (delta) => {
L268: const readFreshAiMemory = () => {
L285: const pushTermToAiMemory = (term) => {
L319: const toCanonicalHarvestLevelKey = (rawLevel, safeLang) => {
L344: const findFirstDiffIndex = (sentence, originTerm) => {
L362: const findEnglishWrongSpan = (sentence, wrong, originTerm) => {
L374: const collectBoundaryMatches = (flags) => {
L451: const buildQuestionChunks = (data) => {
L560: const reconstructCorrectText = (question, chunks, underlineCorrection = false) => {
L721: const buildSpotRetryPayload = (question, chunks) => {
L914: const safeShowToast = useCallback((msg, type = 'success') => {
L923: const cleanupTransientTimers = useCallback(() => {
L938: const cleanupAllResources = useCallback(() => {
L950: const syncQueueLength = useCallback(() => {
L962: const buildSessionSnapshot = useCallback((overrides = /** @type {Record<string, any>} */ ({})) => {
L999: const triggerAutoSave = useCallback(() => {
L1011: const scheduleAutoSave = useCallback(() => {
L1019: useEffect(() => {
L1026: useEffect(() => {
L1032: useEffect(() => {
L1047: const localPushToRetryBag = useCallback((questionData, currentChunks = []) => {
L1060: const localRemoveFromRetryBag = useCallback((termToCheck) => {
L1070: const logMistake = useCallback((question, currentChunks = []) => {
L1101: const buildHardFallbackSpotData = useCallback(() => {
L1165: const fetchTask = useCallback(async () => {
L1361: const setupQuestion = useCallback(
L1412: const proceedToNext = useCallback((defaultDelaySec) => {
L1422: const handleEndGameInternal = useCallback(
L1440: const nextRound = useCallback(async () => {
L1506: useEffect(() => {
L1510: const initGame = async () => {
L1646: const handleSpotClick = useCallback(
L1659: const handleCheckSpot = useCallback(() => {
L1727: const handleRequestHint = useCallback(async () => {
L1777: const handleExplain = useCallback(async () => {
L1819: const handleCorrectionSubmit = useCallback(() => {
L1923: const handleSkip = useCallback(() => {
L1946: const handleQuestionTimeUp = useCallback(() => {
L1980: useEffect(() => {
L2022: useEffect(() => {
L2040: const toggleResultPause = useCallback(() => {
L2045: const handleSaveAndBack = useCallback(() => {
L2177: const finalConfig = useMemo(() => {
L2244: const handleEndGameCallback = useCallback(
L2261: const hookCallbacks = useMemo(
L2291: const hookConfig = useMemo(
L2306: const handleSaveToNotebook = useCallback(
L2318: const notebookKeySet = useMemo(() => {
L2329: const isBookmarked = useMemo(() => {
```

**Lời gọi Hợp đồng Trọng yếu (3):**
```text
L1182: const pulledCard = pullRetryCardWithLock(
L1569: ? QueueEngine.createQueueCoordinator(() => fetchTaskRef.current(), maxAmmo)
L2248: onFinish(safeStats.correct, safeStats.time, safeStats.wrong);
```

### [17/25] `src/features/games/PronunciationGame.jsx` (2300 dòng · 74.1 KB · Ver 1.1)

**Exports:**
- `L615: export const usePronunciationLogic = (cards, config, callbacks) => {`
- `L2087: export const PronunciationGame = ({`

**Imports:**
- `import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';`
- `import { Utils } from '@/utils/helpers';`
- `import { AiMemoryManager } from '@/utils/memoryManager';`
- `import { pullRetryCardWithLock } from '@/services/db';`
- `import { QueueEngine } from '@/engines/queueEngine';`
- `import { AiFactoryEngine } from '@/engines/aiFactory';`
- `import { FallbackDataEngine } from '@/engines/fallbackData';`
- `import { ExamEngine } from '@/engines/exam';`
- `import { resolveActiveApiKey, getSafeLevelString, normalizeLevelAndTopic, getConfiguredUiCooldown } from './common/gameHelpers';`
- `import { PronunciationPlayScreen } from './PronunciationUI';`

**States & Refs (30):**
```text
L647: state [currentQuestion, setCurrentQuestion] = (()
L658: state [selectedIndex, setSelectedIndex] = (()
L663: state [checkStatus, setCheckStatus] = (()
L668: state [attempts, setAttempts] = (()
L671: state [score, setScore] = (()
L672: state [combo, setCombo] = (()
L678: state [time, setTime] = (()
L679: state [isFinished] = (false)
L686: state [isGenerating, setIsGenerating] = (()
L691: state [resultTimer, setResultTimer] = (0)
L692: state [isResultPaused, setIsResultPaused] = (false)
L693: state [timeLeft, setTimeLeft] = (()
L702: state [queueLength, setQueueLength] = (0)
L703: state [aiWaitTime, setAiWaitTime] = (()
L717: ref coordinatorRef = (null)
L718: ref isGameActiveRef = (false)
L719: ref hasExitedRef = (false)
L720: ref isGeneratingRef = (isGenerating)
L722: ref gameTimerRef = (null)
L724: ref retryResetTimerRef = (null)
L726: ref autoSaveTimerRef = (null)
L727: ref isInitializingRef = (false)
L728: ref aiGeneratedCountRef = (0)
L736: ref cardsRef = (Array.isArray(cards)
L738: ref streakTrackerRef = ([])
L739: ref fallbackCursorRef = (0)
L740: ref missingKeyNotifiedRef = (false)
L743: ref configRef = (safeCfg)
L745: ref callbacksRef = (safeCallbacks)
L747: ref globalRetryBagRef = (safeCfg.globalRetryBag)
```

**Functions / Hooks / Effects (57):**
```text
L43: const safeStorageGet = (key, fallback = '') => {
L57: const safeAddTotalTokens = (usedTokens) => {
L74: const getConfiguredAiTimeoutMs = (defaultMs = 22000) => {
L96: const stripPronunciationMarkers = (rawText) => {
L113: const normalizeCompareKey = (text) => {
L129: const toCanonicalHarvestLevelKey = (levelStr, safeLang) => {
L148: const runWithTimeout = (promise, timeoutMs, label) => {
L169: const syncPronunciationMemory = (rawTerms, historyQueueRef) => {
L213: const isCleanFlashcard = (item) => {
L226: const sanitizeCardDeck = (list) => {
L248: const extractCleanBaseCardsFromQueue = (coordinator) => {
L402: const applyPronunciationAntiStreak = (questionData, streakTrackerRef) => {
L615: export const usePronunciationLogic = (cards, config, callbacks) => {
L624: const normalizedMeta = useMemo(
L749: useEffect(() => {
L753: useEffect(() => {
L757: useEffect(() => {
L761: useEffect(() => {
L765: useEffect(() => {
L770: const safeShowToast = useCallback((msg, type = 'success') => {
L793: const stopAudioSafely = useCallback(() => {
L806: const clearTransientTimers = useCallback(() => {
L835: useEffect(() => {
L870: const triggerAutoSave = useCallback(() => {
L899: const scheduleAutoSave = useCallback(() => {
L910: useEffect(() => {
L935: useEffect(() => {
L951: const applyAntiStreak = useCallback(
L956: const localPushToRetryBag = useCallback((questionData) => {
L965: const localRemoveFromRetryBag = useCallback((questionData) => {
L988: const logMistake = useCallback(
L1032: const harvestAiQuestion = useCallback(
L1090: const handleEndGameInternal = useCallback(
L1139: const handleSaveAndBack = useCallback(() => {
L1210: const getPronunciationFallback = useCallback(() => {
L1279: const getSeedCardsForCardMode = useCallback(() => {
L1303: const fetchTask = useCallback(async () => {
L1503: useEffect(() => {
L1514: useEffect(() => {
L1520: const startGameTimer = () => {
L1533: const boot = async () => {
L1745: const proceedToNext = useCallback(
L1759: const nextRound = useCallback(() => {
L1850: const handleOptionClick = useCallback(
L1930: const handleSkip = useCallback(() => {
L1966: useEffect(() => {
L1987: useEffect(() => {
L2024: useEffect(() => {
L2047: const toggleResultPause = useCallback(() => {
L2121: const handleFinishGame = useCallback(
L2137: const safeConfig = useMemo(() => {
L2157: const hookConfig = useMemo(
L2173: const hookCallbacks = useMemo(
L2209: const handleBookmarkSafe = useCallback(
L2229: const notebookKeySet = useMemo(() => {
L2241: const isBookmarked = useMemo(() => {
L2250: const safeOnPlay = useCallback(
```

**Lời gọi Hợp đồng Trọng yếu (8):**
```text
L1308: const pulledCard = pullRetryCardWithLock(
L1552: coordinatorRef.current = QueueEngine.createQueueCoordinator(
L1595: setCurrentQuestion(applyAntiStreak(data));
L1641: coordinatorRef.current = QueueEngine.createQueueCoordinator(
L1687: setCurrentQuestion(applyAntiStreak(firstData));
L1781: setCurrentQuestion(applyAntiStreak(resolvedNext));
L1824: setCurrentQuestion(applyAntiStreak(data));
L2128: onFinish(correct, elapsed, wrong);
```

### [18/25] `src/features/games/ImageQuizGame.jsx` (2294 dòng · 72.1 KB · Ver 1.1)

**Exports:**
- `L558: export const useImageQuizLogic = (cards, config, callbacks) => {`
- `L2087: export const ImageQuizGame = ({`

**Imports:**
- `import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';`
- `import { Utils } from '@/utils/helpers';`
- `import { AiMemoryManager } from '@/utils/memoryManager';`
- `import { pullRetryCardWithLock } from '@/services/db';`
- `import { fillCardWithAi } from '@/services/geminiApi';`
- `import { GameAlgoEngine } from '@/engines/gameOfflineEngine';`
- `import { FallbackDataEngine } from '@/engines/fallbackData';`
- `import { QueueEngine } from '@/engines/queueEngine';`
- `import { ExamEngine } from '@/engines/exam';`
- `import { ImageQuizPlayScreen } from './ImageQuizUI';`
- `import { getSafeLevelString, resolveActiveApiKey, getConfiguredUiCooldown } from './common/gameHelpers';`

**States & Refs (27):**
```text
L583: state [currentQuestion, setCurrentQuestion] = (()
L592: state [selectedIndex, setSelectedIndex] = (()
L597: state [checkStatus, setCheckStatus] = (()
L600: state [attempts, setAttempts] = (()
L603: state [score, setScore] = (()
L604: state [combo, setCombo] = (()
L610: state [time, setTime] = (()
L611: state [isFinished] = (false)
L623: state [resultTimer, setResultTimer] = (0)
L624: state [isResultPaused, setIsResultPaused] = (false)
L627: state [timeLeft, setTimeLeft] = (()
L634: state [queueLength, setQueueLength] = (0)
L635: state [aiWaitTime, setAiWaitTime] = (()
L665: ref callbacksRef = (safeCallbacks)
L668: ref enrichedCardsRef = (Array.isArray(cards)
L673: ref globalRetryBagRef = (safeConfig.globalRetryBag)
L679: ref deckRef = ([])
L687: ref coordinatorRef = (null)
L688: ref isGameActiveRef = (true)
L689: ref hasExitedRef = (false)
L691: ref gameTimerRef = (null)
L693: ref retryResetTimerRef = (null)
L695: ref autoSaveDebounceRef = (null)
L696: ref isInitializingRef = (false)
L697: ref aiGeneratedCountRef = (0)
L699: ref streakTrackerRef = ([])
L733: ref latestStateRef = ({})
```

**Functions / Hooks / Effects (52):**
```text
L73: const toSafeLang = (rawLang) => {
L82: const normalizeTermKey = (raw) => {
L93: const toCanonicalHarvestLevelKey = (rawLevel, lang) => {
L104: const getConfiguredMaintainTimeoutMs = () => {
L120: const safeAddTotalTokens = (usedTokens) => {
L143: const pushTermToAiMemory = (term, historyQueueRef) => {
L169: const hasValidImageUrl = (url) => {
L184: const buildCleanOptionImageUrl = (item, safeLang) => {
L232: const filterVisualCards = (sourceCards) => {
L258: const normalizeImageQuizQuestion = (raw, fallbackOrigin, safeLang) => {
L379: const applyImageOptionsAntiStreak = (questionData, streakTrackerRef) => {
L437: const extractCleanBaseCardsFromQueue = (coordinator, isPureMode) => {
L481: const mergeCleanDecks = (pendingCards, existingDeck) => {
L513: const buildHardFallbackQuestion = (safeLang, safeLevelString, cfg) => {
L558: export const useImageQuizLogic = (cards, config, callbacks) => {
L669: useEffect(() => {
L674: useEffect(() => {
L701: const clearAuxTimers = useCallback(() => {
L712: const safeShowToast = useCallback((msg, type = 'success') => {
L734: useEffect(() => {
L765: const triggerAutoSave = useCallback(() => {
L800: const scheduleAutoSave = useCallback(() => {
L810: useEffect(() => {
L822: useEffect(() => {
L835: useEffect(() => {
L845: const applyAntiStreak = useCallback((data) => {
L850: const localPushToRetryBag = useCallback((questionData) => {
L861: const localRemoveFromRetryBag = useCallback((termToCheck) => {
L869: const logMistake = useCallback((question) => {
L898: const handleEndGameInternal = useCallback(
L930: const handleSaveAndBack = useCallback(() => {
L989: const persistEnrichedCardImmutably = useCallback((updatedCard) => {
L1024: const fetchTask = useCallback(async () => {
L1425: const startNewGame = useCallback(async () => {
L1565: useEffect(() => {
L1710: const proceedToNext = useCallback(
L1723: const nextRound = useCallback(() => {
L1764: const finishNextFetch = () => {
L1826: const handleOptionClick = useCallback(
L1905: const handleSkip = useCallback(() => {
L1940: useEffect(() => {
L1960: useEffect(() => {
L1999: useEffect(() => {
L2018: const toggleResultPause = useCallback(
L2119: const emitToast = useCallback(
L2140: const handleFinishBridge = useCallback(
L2154: const handleBackBridge = useCallback(
L2165: const resolvedConfig = useMemo(() => {
L2203: const hookCallbacks = useMemo(
L2230: const handleSaveToNotebookBridge = useCallback(
L2243: const safeOnPlay = useCallback(
L2264: const isBookmarked = useMemo(() => {
```

**Lời gọi Hợp đồng Trọng yếu (8):**
```text
L1036: card = pullRetryCardWithLock(
L1506: coordinatorRef.current = QueueEngine.createQueueCoordinator(fetchTask, 4);
L1535: setCurrentQuestion(applyAntiStreak(firstData));
L1603: coordinatorRef.current = QueueEngine.createQueueCoordinator(
L1649: setCurrentQuestion(applyAntiStreak(data));
L1746: setCurrentQuestion(applyAntiStreak(nextData));
L1782: setCurrentQuestion(applyAntiStreak(data));
L2146: onFinish(c, tm, w);
```

### [19/25] `src/features/games/OddOneOutGame.jsx` (2029 dòng · 69.1 KB · Ver 1.0)

**Exports:**
- `L433: export const useOddOneOutLogic = (cards, config, callbacks) => {`
- `L1813: export const OddOneOutGame = ({`

**Imports:**
- `import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';`
- `import { Utils } from '@/utils/helpers';`
- `import { AiMemoryManager } from '@/utils/memoryManager';`
- `import { pullRetryCardWithLock } from '@/services/db';`
- `import { fillCardWithAi } from '@/services/geminiApi';`
- `import { GameAlgoEngine } from '@/engines/gameOfflineEngine';`
- `import { FallbackDataEngine } from '@/engines/fallbackData';`
- `import { QueueEngine } from '@/engines/queueEngine';`
- `import { AiFactoryEngine } from '@/engines/aiFactory';`
- `import { ExamEngine } from '@/engines/exam';`
- `import { OddOneOutPlayScreen } from './OddOneOutUI';`
- `import { resolveActiveApiKey, getSafeLevelString, getConfiguredUiCooldown } from './common/gameHelpers';`

**States & Refs (29):**
```text
L450: ref configRef = (safeCfg)
L452: ref callbacksRef = (safeCbs)
L454: ref enrichedCardsRef = (Array.isArray(cards)
L456: ref globalRetryBagRef = (safeCfg.globalRetryBag)
L487: state [currentQuestion, setCurrentQuestion] = (()
L492: state [selectedIndex, setSelectedIndex] = (()
L497: state [checkStatus, setCheckStatus] = (()
L500: state [attempts, setAttempts] = (()
L503: state [score, setScore] = (()
L504: state [combo, setCombo] = (()
L508: state [time, setTime] = (()
L509: state [isFinished] = (false)
L521: state [resultTimer, setResultTimer] = (0)
L522: state [isResultPaused, setIsResultPaused] = (false)
L523: state [timeLeft, setTimeLeft] = (()
L531: state [queueLength, setQueueLength] = (0)
L532: state [aiWaitTime, setAiWaitTime] = (()
L541: ref historyQueueRef = (readFreshAiMemory()
L543: ref coordinatorRef = (null)
L544: ref isGameActiveRef = (true)
L545: ref hasExitedRef = (false)
L546: ref isInitializingRef = (false)
L547: ref aiGeneratedCountRef = (0)
L549: ref deckRef = ([])
L551: ref streakTrackerRef = ([])
L555: ref gameTimerRef = (null)
L557: ref retryResetTimerRef = (null)
L559: ref autoSaveDebounceRef = (null)
L595: ref latestStateRef = ({})
```

**Functions / Hooks / Effects (50):**
```text
L53: const normalizeOddWordKey = (raw) => {
L64: const safeStorageGet = (key, fallback = '') => {
L78: const safeAddTotalTokens = (usedTokens) => {
L94: const getSafeAiRuntimeConfig = () => {
L119: const readFreshAiMemory = () => {
L142: const rememberWordsToAiMemory = (wordsList, historyQueueRef) => {
L191: const toCanonicalLevelKey = (rawLevel, safeLang) => {
L205: const normalizeOddOneOutQuestion = (rawData) => {
L277: const applyOddWordAntiStreak = (rawData, streakTrackerRef) => {
L333: const extractCleanBaseCardsFromQueue = (coordinator) => {
L374: const sanitizeCardDeck = (rawList) => {
L404: const createHardEmergencyOddQuestion = (safeLang) => {
L433: export const useOddOneOutLogic = (cards, config, callbacks) => {
L469: useEffect(() => {
L473: useEffect(() => {
L561: const cleanupAuxTimers = useCallback(() => {
L573: const safeShowToast = useCallback((msg, type = 'success') => {
L613: const triggerAutoSave = useCallback(() => {
L647: const scheduleAutoSave = useCallback(() => {
L658: const handleEndGameInternal = useCallback(
L687: useEffect(() => {
L696: useEffect(() => {
L711: useEffect(() => {
L721: const localPushToRetryBag = useCallback((questionData) => {
L736: const localRemoveFromRetryBag = useCallback((termToCheck, wordsArray) => {
L746: const logMistake = useCallback((question) => {
L779: const handleSaveAndBack = useCallback(() => {
L835: const fetchTask = useCallback(async () => {
L1140: const getRescuedQuestion = useCallback((contextLabel) => {
L1168: useEffect(() => {
L1187: const startGameClock = () => {
L1196: const mountCoordinator = () => {
L1303: const runStartNewGame = async () => {
L1449: const proceedToNext = useCallback(
L1462: const nextRound = useCallback(() => {
L1552: const handleOptionClick = useCallback(
L1636: const handleSkip = useCallback(() => {
L1670: useEffect(() => {
L1687: useEffect(() => {
L1729: useEffect(() => {
L1744: const toggleResultPause = useCallback(() => {
L1849: useEffect(() => {
L1863: const handleEndGame = useCallback(
L1881: const handleQuit = useCallback(
L1892: const safeConfig = useMemo(() => {
L1908: const hookConfig = useMemo(
L1921: const hookCallbacks = useMemo(
L1949: const notebookKeySet = useMemo(() => {
L1966: const safeOnPlay = useCallback(
L1987: const handleSaveToNotebookInternal = useCallback(
```

**Lời gọi Hợp đồng Trọng yếu (5):**
```text
L845: const pulledCard = pullRetryCardWithLock(
L887: callbacksRef.current.onSaveToHarvest(activeLevelKey, {
L1062: callbacksRef.current.onSaveToHarvest(activeLevelKey, {
L1202: coordinatorRef.current = QueueEngine.createQueueCoordinator(
L1869: onFinish(safeCorrect, safeTime, safeWrong);
```

### [20/25] `src/features/games/MatchGame.jsx` (1958 dòng · 70.6 KB · Ver 1.1)

**Exports:**
- `L471: export const MatchGame = ({`

**Imports:**
- `import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';`
- `import { Utils } from '@/utils/helpers';`
- `import { AiMemoryManager } from '@/utils/memoryManager';`
- `import { pullRetryCardWithLock } from '@/services/db';`
- `import { callGeminiApi } from '@/services/geminiApi';`
- `import { GameAlgoEngine } from '@/engines/gameOfflineEngine';`
- `import { FallbackDataEngine } from '@/engines/fallbackData';`
- `import { QueueEngine } from '@/engines/queueEngine';`
- `import { ExamEngine } from '@/engines/exam';`
- `import { normalizeLevelAndTopic, getConfiguredUiCooldown, playGameSFX, mergePendingAmmoToDeck, resolveActiveApiKey } from './common/gameHelpers';`
- `import { MatchPlayScreen } from './MatchUI';`

**States & Refs (37):**
```text
L625: state [timeLeft, setTimeLeft] = (()
L633: state [gameStats, setGameStats] = (()
L638: state [internalPaused, setInternalPaused] = (false)
L641: state [isLoading] = (false)
L642: state [isGenerating, setIsGenerating] = (()
L643: state [queueLength, setQueueLength] = (0)
L644: state [aiWaitTime, setAiWaitTime] = (()
L653: ref isGameActiveRef = (true)
L654: ref configRef = (resolvedConfig)
L655: ref cardsRef = (cards)
L656: ref langRef = (/** @type {'en' | 'zh'} */ (safeLang)
L657: ref apiKeyRef = (apiKey)
L658: ref globalRetryBagRef = (globalRetryBag)
L659: ref onSaveToHarvestRef = (onSaveToHarvest)
L660: ref onUpdateCardsRef = (onUpdateCards)
L661: ref onLogWrongRef = (onLogWrong)
L662: ref showToastRef = (showToast)
L663: ref onPauseRef = (onPause)
L664: ref stopSpeakingRef = (stopSpeaking)
L665: ref effectiveMutedRef = (effectiveMuted)
L666: ref addToRetryBagRef = (addToRetryBag)
L667: ref removeFromRetryBagRef = (removeFromRetryBag)
L669: ref matchStateRef = (matchState)
L670: ref gameStatsRef = (gameStats)
L671: ref timeLeftRef = (timeLeft)
L672: ref aiWaitTimeRef = (aiWaitTime)
L673: ref effectivePausedRef = (effectivePaused)
L674: ref resultCountdownRef = (matchState.timer)
L679: ref coordinatorRef = (/** @type {any} */ (null)
L680: ref timerIntervalRef = (/** @type {ReturnType<typeof setInterval)
L681: ref resultIntervalRef = (/** @type {ReturnType<typeof setInterval)
L682: ref autoSaveTimerRef = (/** @type {ReturnType<typeof setTimeout>)
L683: ref isCheckingLockRef = (false)
L684: ref isTransitioningRoundRef = (false)
L1304: ref fetchTaskRef = (fetchTask)
L1419: ref generateMatchRef = (generateMatch)
L1540: ref checkMatchRef = (checkMatch)
```

**Functions / Hooks / Effects (38):**
```text
L53: const nextMatchUid = (prefix) => {
L103: const normalizeKey = (val) => {
L113: const readStoredMatchConfig = () => {
L126: const readAiCoreConfig = () => {
L142: const safeAddTotalTokens = (delta) => {
L160: const readFreshAiMemory = () => {
L177: const pushTermToAiMemory = (term) => {
L208: const toCanonicalHarvestLevelKey = (rawLevel, safeLang) => {
L233: const shuffleNoAdjacentTraps = (arr) => {
L258: const extractCleanOriginCard = (item) => {
L294: const buildMatchRetryPayload = (cleanCard) => {
L515: const resolvedConfig = useMemo(() => {
L708: const safeShowToast = useCallback((msg, type = 'success') => {
L720: const cleanupTimers = useCallback(() => {
L735: const syncQueueLength = useCallback(() => {
L747: const buildSessionSnapshot = useCallback((overrides = /** @type {Record<string, any>} */ ({})) => {
L768: const triggerAutoSave = useCallback(() => {
L779: const scheduleAutoSave = useCallback(() => {
L787: useEffect(() => {
L796: useEffect(() => {
L802: useEffect(() => {
L819: const localPushToRetryBag = useCallback((cardOrItem) => {
L835: const localRemoveFromRetryBag = useCallback((termToCheck) => {
L844: const logMistake = useCallback((cardOrItem) => {
L869: const buildHardFallbackMatchRound = useCallback(() => {
L905: const fetchTask = useCallback(async () => {
L1310: const applyMatchData = useCallback(
L1360: const generateMatch = useCallback(async () => {
L1423: const checkMatch = useCallback(
L1546: useEffect(() => {
L1550: const initSession = async () => {
L1684: useEffect(() => {
L1739: useEffect(() => {
L1789: const handleTogglePause = useCallback(() => {
L1808: const toggleResultPause = useCallback(() => {
L1817: const handleMatchClick = useCallback((side, id) => {
L1843: const handleSaveAndBack = useCallback(() => {
L1899: const handleEndGameInternal = useCallback(
```

**Lời gọi Hợp đồng Trọng yếu (2):**
```text
L923: const pulledCard = pullRetryCardWithLock('match', globalRetryBagRef.current, curLang);
L1607: ? QueueEngine.createBatchQueueCoordinator(() => fetchTaskRef.current(), maxAmmo)
```

### [21/25] `src/features/games/ListeningGame.jsx` (1908 dòng · 61.1 KB · Ver 1.0)

**Exports:**
- `L405: export const useListeningLogic = (config, callbacks) => {`
- `L1733: export const ListeningGame = ({`

**Imports:**
- `import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';`
- `import { Utils } from '@/utils/helpers';`
- `import { AiMemoryManager } from '@/utils/memoryManager';`
- `import { pullRetryCardWithLock } from '@/services/db';`
- `import { ExamEngine } from '@/engines/exam';`
- `import { FallbackDataEngine } from '@/engines/fallbackData';`
- `import { QueueEngine } from '@/engines/queueEngine';`
- `import { resolveActiveApiKey, getSafeLevelString, getConfiguredUiCooldown } from './common/gameHelpers';`
- `import { ListeningPlayScreen } from './ListeningUI';`

**States & Refs (35):**
```text
L435: state [currentQuestion, setCurrentQuestion] = (()
L443: state [selectedOptionIndex, setSelectedOptionIndex] = (()
L450: state [checkStatus, setCheckStatus] = (()
L455: state [attempts, setAttempts] = (()
L460: state [score, setScore] = (()
L463: state [combo, setCombo] = (()
L466: state [playedCount, setPlayedCount] = (()
L469: state [time, setTime] = (()
L472: state [isFinished] = (false)
L473: state [correctCount, setCorrectCount] = (()
L476: state [wrongCount, setWrongCount] = (()
L479: state [isGenerating, setIsGenerating] = (()
L484: state [isAudioPlaying, setIsAudioPlaying] = (false)
L485: state [playCount, setPlayCount] = (()
L492: state [resultTimer, setResultTimer] = (0)
L493: state [isResultPaused, setIsResultPaused] = (false)
L494: state [timeLeft, setTimeLeft] = (()
L503: state [queueLength, setQueueLength] = (0)
L504: state [aiWaitTime, setAiWaitTime] = (()
L516: ref coordinatorRef = (/** @type {any} */ (null)
L517: ref isMountedRef = (true)
L518: ref isGameActiveRef = (true)
L519: ref hasExitedRef = (false)
L520: ref gameTimerRef = (/** @type {any} */ (null)
L521: ref audioTimeoutRef = (/** @type {any} */ (null)
L522: ref audioSessionIdRef = (0)
L523: ref retryTimerRef = (/** @type {any} */ (null)
L524: ref autoSaveTimerRef = (/** @type {any} */ (null)
L525: ref isInitializingRef = (false)
L526: ref aiGeneratedCountRef = (0)
L527: ref fallbackIndexRef = (0)
L528: ref streakTrackerRef = (/** @type {number[]} */ ([])
L531: ref globalRetryBagRef = (globalRetryBag)
L532: ref callbacksRef = (cbs)
L604: ref latestStateRef = (/** @type {Record<string, any>} */ ({})
```

**Functions / Hooks / Effects (46):**
```text
L168: const normalizeCompareKey = (text) => {
L184: const toCanonicalHarvestLevelKey = (rawLevel, lang) => {
L206: const runWithTimeout = async (promise, timeoutMs, label) => {
L228: const recordListeningAiMemory = (snippet, historyQueueRef) => {
L265: const applyListeningAntiStreak = (questionData, streakTrackerRef) => {
L327: const normalizeListeningQuestion = (raw, isAiFlag = false) => {
L388: const extractCorrectAnswerText = (question) => {
L405: export const useListeningLogic = (config, callbacks) => {
L547: useEffect(() => {
L551: useEffect(() => {
L555: useEffect(() => {
L584: const safeShowToast = useCallback((msg, type = 'success') => {
L605: useEffect(() => {
L640: const stopAudio = useCallback(() => {
L668: const handlePlayAudio = useCallback(() => {
L694: const finishPlay = () => {
L752: const triggerAutoSave = useCallback(() => {
L769: const scheduleAutoSave = useCallback(() => {
L779: const handleEndGameInternal = useCallback(
L826: const localPushToRetryBag = useCallback((questionData) => {
L833: const localRemoveFromRetryBag = useCallback((questionData) => {
L848: const logMistake = useCallback((question) => {
L872: const handleSaveAndBack = useCallback(() => {
L926: const getDefaultFallbackListening = useCallback(() => {
L967: const fetchTask = useCallback(async () => {
L1113: const applyNextQuestionToState = useCallback(
L1135: const startNewGame = useCallback(async () => {
L1217: useEffect(() => {
L1319: useEffect(() => {
L1332: useEffect(() => {
L1346: useEffect(() => {
L1364: useEffect(() => {
L1379: const proceedToNext = useCallback(
L1392: const nextRound = useCallback(() => {
L1465: const handleOptionClick = useCallback(
L1547: const handleSkip = useCallback(() => {
L1587: useEffect(() => {
L1608: useEffect(() => {
L1653: useEffect(() => {
L1688: const toggleResultPause = useCallback(() => {
L1766: const safeConfig = useMemo(() => {
L1790: const handleEndGameAction = useCallback(
L1806: const hookConfig = useMemo(() => {
L1840: const handleNotebookSave = useCallback(
L1860: const notebookKeySet = useMemo(() => {
L1872: const isBookmarked = useMemo(() => {
```

**Lời gọi Hợp đồng Trọng yếu (4):**
```text
L973: const pulledCard = pullRetryCardWithLock(
L1175: coordinatorRef.current = QueueEngine.createQueueCoordinator(fetchTask, 3);
L1240: coordinatorRef.current = QueueEngine.createQueueCoordinator(
L1793: onFinish(
```

### [22/25] `src/features/games/FillBlankGame.jsx` (1891 dòng · 61.4 KB · Ver 1.0)

**Exports:**
- `L362: export const useFillBlankLogic = (cards, config = {}, callbacks = {}) => {`
- `L1689: export const FillBlankGame = ({`

**Imports:**
- `import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';`
- `import { Utils } from '@/utils/helpers';`
- `import { AiMemoryManager } from '@/utils/memoryManager';`
- `import { pullRetryCardWithLock } from '@/services/db';`
- `import { GameAlgoEngine } from '@/engines/gameOfflineEngine';`
- `import { FallbackDataEngine } from '@/engines/fallbackData';`
- `import { QueueEngine } from '@/engines/queueEngine';`
- `import { ExamEngine } from '@/engines/exam';`
- `import { FillBlankPlayScreen } from './FillBlankUI';`
- `import { resolveActiveApiKey, getSafeLevelString, getConfiguredUiCooldown } from './common/gameHelpers';`

**States & Refs (26):**
```text
L394: ref configRef = ({})
L410: ref callbacksRef = ({})
L414: state [currentQuestion, setCurrentQuestion] = (()
L423: state [inputBuffer, setInputBuffer] = (()
L426: state [checkStatus, setCheckStatus] = (()
L429: state [attempts, setAttempts] = (()
L432: state [score, setScore] = (()
L433: state [combo, setCombo] = (()
L437: state [time, setTime] = (()
L438: state [isFinished] = (false)
L448: state [aiAmmoCount, setAiAmmoCount] = (0)
L451: state [resultTimer, setResultTimer] = (0)
L452: state [isResultPaused, setIsResultPaused] = (false)
L455: state [timeLeft, setTimeLeft] = (()
L463: state [aiWaitTime, setAiWaitTime] = (()
L469: ref enrichedCardsRef = (Array.isArray(cards)
L471: ref deckRef = ([])
L479: ref coordinatorRef = (/** @type {any} */ (null)
L480: ref isGameActiveRef = (true)
L481: ref hasExitedRef = (false)
L482: ref gameTimerRef = (/** @type {any} */ (null)
L483: ref retryResetTimerRef = (/** @type {any} */ (null)
L484: ref autoSaveDebounceRef = (/** @type {any} */ (null)
L485: ref isInitializingRef = (false)
L486: ref globalRetryBagRef = (config?.globalRetryBag)
L528: ref latestStateRef = ({})
```

**Functions / Hooks / Effects (48):**
```text
L53: const toSafeLang = (lang) => (lang === 'zh' ? 'zh' : 'en');
L60: const normalizeCompareKey = (value) => {
L74: const replaceBlankTokens = (sentence, replacement) => {
L93: const isSentenceLikeTerm = (term, safeLang) => {
L110: const toCanonicalHarvestLevelKey = (levelStr, safeLang) => {
L122: const getDynamicAiTimeoutMs = (fallbackMs = 22000) => {
L144: const pushToAiMemorySafe = (term, historyRefList) => {
L174: const normalizeFillBlankQuestion = (raw, baseCard, safeLang) => {
L272: const extractCleanBaseCardsFromQueue = (coordinator, sourceMode) => {
L309: const sanitizeDeckList = (rawList, fallbackCards) => {
L344: const normalizeFillAnswer = (str, safeLang) => {
L362: export const useFillBlankLogic = (cards, config = {}, callbacks = {}) => {
L488: useEffect(() => {
L492: useEffect(() => {
L496: const clearTransientTimers = useCallback(() => {
L507: const safeShowToast = useCallback((msg, type = 'success') => {
L529: useEffect(() => {
L560: const triggerAutoSave = useCallback(() => {
L598: const scheduleAutoSave = useCallback(() => {
L608: useEffect(() => {
L619: useEffect(() => {
L636: useEffect(() => {
L651: const localPushToRetryBag = useCallback((questionData) => {
L666: const localRemoveFromRetryBag = useCallback((termToCheck) => {
L674: const logMistake = useCallback((question) => {
L722: const handleSaveAndBack = useCallback(() => {
L787: const handleEndGameInternal = useCallback(
L814: const buildCardDeck = useCallback((sourceCards, cfg) => {
L872: const buildOfflineFillQuestion = useCallback((baseCard, cfg, isRescued) => {
L909: const fetchTask = useCallback(async () => {
L1123: const getJitFallbackQuestion = useCallback(() => {
L1172: const applyNextQuestionState = useCallback(
L1216: useEffect(() => {
L1227: const startGameClock = () => {
L1351: const proceedToNext = useCallback(
L1364: const nextRound = useCallback(() => {
L1411: const checkAnswer = useCallback(() => {
L1508: const handleSkip = useCallback(() => {
L1539: useEffect(() => {
L1558: useEffect(() => {
L1597: useEffect(() => {
L1620: const toggleResultPause = useCallback(() => {
L1722: const handleEndGameWrapper = useCallback(
L1733: const mergedConfig = useMemo(() => {
L1764: const hookCallbacks = useMemo(
L1801: const isBookmarked = useMemo(() => {
L1823: const handlePlayAudio = useCallback(
L1849: const handleSaveToNotebookWrapper = useCallback(
```

**Lời gọi Hợp đồng Trọng yếu (5):**
```text
L916: const pulledCard = pullRetryCardWithLock(
L1248: coordinatorRef.current = QueueEngine.createQueueCoordinator(fetchTask, 4);
L1306: coordinatorRef.current = QueueEngine.createQueueCoordinator(fetchTask, 4);
L1383: coordinatorRef.current = QueueEngine.createQueueCoordinator(fetchTask, 4);
L1725: onFinish(stats.correct || 0, stats.time || 0, stats.wrong || 0);
```

### [23/25] `src/features/games/ReadingGame.jsx` (1354 dòng · 43.4 KB · Ver 1.0)

**Exports:**
- `L189: export const useReadingLogic = ({`
- `L1295: export const ReadingGame = (props) => {`

**Imports:**
- `import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';`
- `import { Utils } from '@/utils/helpers';`
- `import { AiMemoryManager } from '@/utils/memoryManager';`
- `import { pullRetryCardWithLock } from '@/services/db';`
- `import { QueueEngine } from '@/engines/queueEngine';`
- `import { ExamEngine } from '@/engines/exam';`
- `import { FallbackDataEngine } from '@/engines/fallbackData';`
- `import { ReadingSetup, ReadingPlayScreen } from './ReadingUI';`
- `import { getSafeLevelString, resolveActiveApiKey, getConfiguredUiCooldown } from './common/gameHelpers';`

**States & Refs (29):**
```text
L257: state [subIndex, setSubIndex] = (()
L260: state [inputBuffer, setInputBuffer] = ('')
L264: state [checkStatus, setCheckStatus] = ('idle')
L265: state [attempts, setAttempts] = (0)
L268: state [score, setScore] = (()
L269: state [combo, setCombo] = (()
L273: state [time, setTime] = (()
L274: state [timeLeft, setTimeLeft] = (()
L279: state [isFinished, setIsFinished] = (false)
L282: state [isGenerating, setIsGenerating] = (()
L283: state [aiCountdown, setAiCountdown] = (()
L286: state [queueLength, setQueueLength] = (0)
L295: state [resultTimer, setResultTimer] = (0)
L296: state [isResultPaused, setIsResultPaused] = (false)
L297: state [aiWaitTime, setAiWaitTime] = (0)
L300: ref queueCoordinatorRef = (/** @type {any} */ (null)
L301: ref isMountedRef = (true)
L302: ref isSubmittingRef = (false)
L303: ref timeUpHandledRef = (false)
L304: ref typeInputRef = (/** @type {HTMLInputElement | null} */ ()
L305: ref seenSignaturesRef = (/** @type {Set<string>} */ (new Set()
L306: ref latestStateRef = (/** @type {Record<string, any>} */ ({})
L311: ref configRef = (config)
L312: ref apiKeyRef = (apiKey)
L313: ref retryBagRef = (globalRetryBag)
L314: ref removeRetryRef = (removeFromRetryBag)
L315: ref addRetryRef = (addToRetryBag)
L316: ref harvestRef = (onSaveToHarvest)
L317: ref toastRef = (showToast)
```

**Functions / Hooks / Effects (46):**
```text
L41: const normalizeNfcKey = (val) =>
L49: const readSafeMockDelay = () => {
L66: const readSafeAiTimings = () => {
L87: const normalizeReadingCocoon = (raw, overrides = {}) => {
L180: const isZombieKillerActive = () =>
L184: const delayMsSafe = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
L209: const initialResumePlan = useMemo(() => {
L319: useEffect(() => {
L322: useEffect(() => {
L325: useEffect(() => {
L328: useEffect(() => {
L331: useEffect(() => {
L334: useEffect(() => {
L337: useEffect(() => {
L341: const notifyToast = useCallback((msg, type = 'info') => {
L348: const safeSetTimeout = useCallback((fn, delay) => {
L357: const clearAllTimeouts = useCallback(() => {
L363: const currentSubQuestion = useMemo(() => {
L369: const totalSubQuestions = useMemo(() => {
L379: const isBookmarked = useMemo(() => {
L399: const syncQueueLength = useCallback((coordinator) => {
L418: const buildEmergencyCocoon = useCallback(() => {
L466: useEffect(() => {
L475: useEffect(() => {
L486: const fetchTask = useCallback(async () => {
L528: const invokeHydrate = async () => {
L642: const loadNextPassage = useCallback(
L751: useEffect(() => {
L791: const nextRound = useCallback(() => {
L829: const toggleResultPause = useCallback(() => {
L834: useEffect(() => {
L841: useEffect(() => {
L871: const handlePassageTimeUp = useCallback(() => {
L920: useEffect(() => {
L934: useEffect(() => {
L958: const handleSuccess = useCallback(() => {
L969: const handleFailure = useCallback(() => {
L1012: const handleOptionClick = useCallback(
L1056: const handleFillSubmit = useCallback(() => {
L1107: const handleSkip = useCallback(() => {
L1123: useEffect(() => {
L1155: useEffect(() => {
L1186: const handleSaveAndBack = useCallback(() => {
L1282: const ReadingPlayWrapper = (props) => {
L1295: export const ReadingGame = (props) => {
L1311: const mergedConfig = useMemo(
```

**Lời gọi Hợp đồng Trọng yếu (3):**
```text
L502: const retryItem = await pullRetryCardWithLock(
L605: harvestRef.current({
L755: const coordinator = QueueEngine.createQueueCoordinator(fetchTask, 1);
```

### [24/25] `src/components/modals/NotebookModal.jsx` (1797 dòng · 65.2 KB · Ver 1.3)

**Exports:**
- `L597: export const ReviewDropdown = ({`
- `L718: export const NotebookModal = ({`

**Imports:**
- `import React, { useState, useEffect, useRef } from 'react';`
- `import { Icons } from '../common/Icons';`
- `import { STORAGE_KEYS } from '../../config/constants';`
- `import { Utils, isValidImageUrl, buildSmartImageUrl } from '../../utils/helpers';`
- `import { fillCardWithAi } from '../../services/geminiApi';`

**States & Refs (17):**
```text
L602: state [isOpen, setIsOpen] = (false)
L741: state [showConfirmDelete, setShowConfirmDelete] = (false)
L745: state [isAutoFillingAll, setIsAutoFillingAll] = (false)
L746: state [isStoppingBatch, setIsStoppingBatch] = (false)
L747: state [fillProgress, setFillProgress] = ({ current: 0, total: 0 })
L750: ref editingDataRef = (editingData)
L753: ref fillingRowIdsRef = (fillingRowIds)
L756: ref dataRef = (data)
L759: ref isOpenRef = (isOpen)
L762: ref prevIsOpenRef = (false)
L765: ref isAutoFillingAllRef = (false)
L766: ref isStoppingBatchRef = (false)
L769: ref isBatchCancelledRef = (false)
L773: ref batchTimerResolveRef = (/** @type {(()
L775: ref showConfirmDeleteRef = (showConfirmDelete)
L778: ref pendingFillRowIdsRef = (pendingFillRowIds)
L781: ref onCloseRef = (onClose)
```

**Functions / Hooks / Effects (39):**
```text
L162: const getColorTheme = (mainColor, fallbackKey = 'sky') => {
L174: const getErrorMessage = (err) => {
L187: const notify = (msg, type = 'info') => {
L201: const safeReadStorage = (key, fallback = '') => {
L215: const safeAddTotalTokens = (usedTokens) => {
L235: const normalizeTermKey = (val) => {
L245: const cloneCardRowsSafe = (rows) => {
L274: const getDirectLevelContext = (lang) => {
L298: const resolveActiveApiKey = (propApiKey = '') => {
L300: const cleanKey = (val) =>
L334: const getDynamicBatchDelayMs = (defaultMs = 4000) => {
L354: const checkIsValidImage = (val) => {
L373: const sanitizeImageKeywordCandidate = (raw) => {
L451: const sanitizeCardForStorage = (card) => {
L472: const getCoreMissingFieldsForRow = (item, lang, dataMode) => {
L507: const getMissingFieldsForRow = (item, lang, dataMode) => {
L526: const findCardInLocalPools = (term, lang, sourceData = []) => {
L578: const createBlankNotebookRow = () => ({
L607: useEffect(() => {
L610: const handleEsc = (e) => {
L794: const safeNotify = (msg, type = 'info') => {
L801: const cancelBatchWorker = () => {
L820: const cancellableBatchDelay = (ms) =>
L836: const done = () => {
L852: useEffect(() => {
L861: useEffect(() => {
L895: useEffect(() => {
L899: const handleKeyDown = (e) => {
L938: const handleChange = (index, field, value) => {
L958: const handleDelete = (index) => {
L971: const handleDeleteAllClick = () => {
L975: const confirmDeleteAll = () => {
L982: const handleSave = () => {
L991: const handleCloseModal = () => {
L1003: const handleAiFill = async (indexOrRowId, isBatch = false) => {
L1031: const patchRowById = (updaterFn) => {
L1235: const handleAiFillAll = () => {
L1270: const executeAiFillAll = async () => {
L1402: const handleSelectReviewGame = (type) => {
```

### [25/25] `src/features/games/ScrambleUI.jsx` (1756 dòng · 68.5 KB · Ver 1.0)

**Exports:**
- `L251: export const ScrambleSetup = ({`
- `L628: export const ScramblePlayScreen = ({`

**Imports:**
- `import React, { useState, useEffect, useRef } from 'react';`
- `import { Icons } from '@/components/common/Icons';`
- `import { MenuToggle } from '@/components/common/Controls';`
- `import { GlobalLoadingScreen } from '@/components/common/GlobalLoadingScreen';`
- `import { Utils } from '@/utils/helpers';`
- `import { getSafeLevelString } from './common/gameHelpers';`

**States & Refs (9):**
```text
L258: state [initialConfig] = (()
L260: state [sourceMode, setSourceMode] = (()
L261: state [timerMode, setTimerMode] = (()
L262: state [hardMode, setHardMode] = (()
L263: state [aiMode, setAiMode] = (()
L264: state [timeLimit, setTimeLimit] = (()
L681: state [showConfirmEnd, setShowConfirmEnd] = (false)
L682: ref backdropMouseDownRef = (false)
L684: ref fallbackSaveTimerRef = (null)
```

**Functions / Hooks / Effects (13):**
```text
L174: const getScrambleTheme = (mainColor) => {
L191: const getSavedScrambleConfig = () => {
L231: const getScrambleTimerColor = (timeLeft, totalLimit) => {
L275: const handleStart = () => {
L301: const handleHardModeChange = (val) => {
L729: useEffect(() => {
L739: useEffect(() => {
L744: const handleKeyDown = (e) => {
L756: const scheduleFallbackSave = () => {
L771: const handleSelectChunkFromPool = (chunk) => {
L793: const handleRemoveChunkFromAnswer = (chunk) => {
L819: const handleCleanBookmark = (e) => {
L838: const renderChunk = (chunk, isFromPool) => {
```

**Lời gọi Hợp đồng Trọng yếu (1):**
```text
L294: onStart('scramble', config);
```
