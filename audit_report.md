# BÁO CÁO RADAR RÀ SOÁT TOÀN ỨNG DỤNG FLASHCARD-3D

* **Thời điểm quét:** 02/01/2027 - 07:47:11
* **Phạm vi quét:** `204` tệp mã nguồn trong `src/`
* **Thời gian thực thi:** `355 ms`

---

## 1. BẢNG TỔNG QUAN MỨC ĐỘ NGHIÊM TRỌNG

| Mức độ | Số lượng phát hiện | Ý nghĩa |
| :--- | :---: | :--- |
| 🔴 **CRITICAL** | **0** | Lỗi gãy build, crash Runtime, vi phạm Kho Master Lai hoặc StrictMode |
| 🟠 **HIGH** | **0** | Rủi ro tràn Quota, nhánh `vi` cũ sót, hộp thoại `alert/confirm` chặn UI |
| 🟡 **MEDIUM** | **0** | Rò rỉ Timer/Listener, phụ thuộc `window.*` legacy |
| ⚪ **INFO** | **0** | Thông tin đối chiếu kiểm kê |

## 3. CHI TIẾT PHÁT HIỆN THEO MỨC ĐỘ

✅ **XUẤT SẮC!** Không phát hiện vi phạm nào trên toàn bộ 9 luật đặc chủng của Flashcard-3D.

## 4. KIỂM KÊ KHÓA LƯU TRỮ (`fc_*`) NGOÀI DANH MỤC CHUẨN

Các khóa dưới đây chưa có trong danh mục chuẩn `CANONICAL_FC_KEYS` (kiểm tra xem là khóa hợp lệ mới thêm hay gõ nhầm chính tả):

| Khóa `fc_*` | Số lần xuất hiện | Vị trí mẫu |
| :--- | :---: | :--- |
| `fc_active_exam` | 3 | `src/config/constants.js:20`, `src/features/games/GameMenu.jsx:35`, `src/features/games/GameMenu.jsx:37` |
| `fc_ai_memory_vi` | 1 | `src/hooks/useCoreState.js:657` |
| `fc_aichat_size` | 2 | `src/components/modals/AiChatModal.jsx:387`, `src/components/modals/AiChatModal.jsx:541` |
| `fc_api_cooldowns` | 4 | `src/components/modals/ApiKeyModal.jsx:102`, `src/services/gemini/apiLockQueue.js:267`, `src/services/gemini/apiLockQueue.js:285` |
| `fc_apikey_sheet_url` | 4 | `src/components/modals/LinkManagerModal.jsx:459`, `src/config/constants.js:16`, `src/hooks/useCoreState.js:448` |
| `fc_cards` | 1 | `src/config/constants.js:10` |
| `fc_current_lang` | 1 | `src/config/constants.js:18` |
| `fc_current_level_vi` | 1 | `src/hooks/useCoreState.js:653` |
| `fc_current_topic_vi` | 1 | `src/hooks/useCoreState.js:654` |
| `fc_data_vi` | 1 | `src/hooks/useCoreState.js:652` |
| `fc_debug_legacy_ai` | 3 | `src/engines/exam/examAiHydrator.js:612`, `src/features/games/GameMenu.jsx:66`, `src/features/games/GameMenu.jsx:240` |
| `fc_fallback_history` | 1 | `src/utils/fallbackHistoryUtils.js:36` |
| `fc_fillblank_config` | 1 | `src/features/games/fillblank/FillBlankSetup.jsx:53` |
| `fc_gemini_api_key` | 16 | `src/components/common/Controls.jsx:234`, `src/components/modals/ApiKeyModal.jsx:119`, `src/components/modals/notebook/notebookUtils.js:420` |
| `fc_global_api_pause` | 2 | `src/services/gemini/apiLockQueue.js:319`, `src/services/gemini/apiLockQueue.js:331` |
| `fc_global_retry_bag_vi` | 1 | `src/hooks/useCoreState.js:675` |
| `fc_imagequiz_config` | 2 | `src/features/games/ImageQuizUI.jsx:247`, `src/features/games/ImageQuizUI.jsx:285` |
| `fc_incorrect_list_vi` | 1 | `src/hooks/useCoreState.js:673` |
| `fc_instant_dedup_en` | 1 | `src/engines/bank/instantDedupLedger.js:33` |
| `fc_instant_dedup_zh` | 1 | `src/engines/bank/instantDedupLedger.js:34` |
| `fc_is_auto_cascade` | 3 | `src/components/modals/ApiKeyModal.jsx:323`, `src/components/modals/ApiKeyModal.jsx:497`, `src/services/geminiApi.js:156` |
| `fc_is_premium_key` | 3 | `src/components/modals/ApiKeyModal.jsx:322`, `src/components/modals/ApiKeyModal.jsx:485`, `src/services/geminiApi.js:157` |
| `fc_key_pointer` | 2 | `src/services/geminiApi.js:150`, `src/services/geminiApi.js:428` |
| `fc_listening_config` | 2 | `src/features/games/ListeningUI.jsx:267`, `src/features/games/ListeningUI.jsx:326` |
| `fc_master_data_vi_sentence` | 1 | `src/hooks/useCoreState.js:656` |
| `fc_master_data_vi_vocab` | 1 | `src/hooks/useCoreState.js:655` |
| `fc_mastered` | 1 | `src/config/constants.js:12` |
| `fc_mastered_vi` | 1 | `src/hooks/useCoreState.js:669` |
| `fc_match_config` | 3 | `src/features/games/MatchUI.jsx:206`, `src/features/games/MatchUI.jsx:236`, `src/features/games/match/matchUtils.js:268` |
| `fc_match_history` | 1 | `src/components/modals/settings/SystemLogsSection.jsx:222` |
| `fc_notebook` | 1 | `src/config/constants.js:11` |
| `fc_notebook_vi` | 1 | `src/hooks/useCoreState.js:668` |
| `fc_oddoneout_config` | 2 | `src/features/games/OddOneOutUI.jsx:220`, `src/features/games/OddOneOutUI.jsx:257` |
| `fc_pronunciation_config` | 2 | `src/features/games/PronunciationUI.jsx:270`, `src/features/games/PronunciationUI.jsx:320` |
| `fc_quota_tracker` | 3 | `src/config/constants.js:22`, `src/services/gemini/rpdTracker.js:52`, `src/services/gemini/rpdTracker.js:76` |
| `fc_reading_config` | 2 | `src/features/games/ReadingUI.jsx:152`, `src/features/games/ReadingUI.jsx:178` |
| `fc_scramble_config` | 3 | `src/features/games/scramble/ScrambleSetup.jsx:87`, `src/features/games/scramble/scrambleUiConstants.js:216`, `src/features/games/scramble/scrambleUtils.js:113` |
| `fc_spotmistake_config` | 3 | `src/features/games/SpotMistakeUI.jsx:227`, `src/features/games/SpotMistakeUI.jsx:253`, `src/features/games/spotmistake/spotMistakeUtils.js:201` |

## 5. KẾT QUẢ QUÉT TĨNH OXLINT (TẦNG 1)

* **Trạng thái:** `not_installed`

```text
Chưa cài đặt oxlint trong node_modules (bỏ qua để không tải mạng tự động). Bạn có thể chạy riêng lệnh: npx oxlint --react-plugin --import-plugin src/
```
