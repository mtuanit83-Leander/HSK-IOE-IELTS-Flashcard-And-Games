// ============================================================================
// FILE: src/engines/factory/aiFactoryPrompts.js
// NGUỒN GỐC: Tầng 3 (Engines/Factory) — Giải phẫu & Nâng cấp src/engines/aiFactory.js
// PHIÊN BẢN: Ver 1.2
// NGÀY GIỜ NÂNG CẤP: 30/12/2026 - 00:31 (GMT+7)
// NHIỆM VỤ: Bộ dựng System Prompt cho 3 Lò đúc AI 1-Shot (`base_card`, `matrix`,
//           `context`) trong cụm `src/engines/factory/*`:
//           1. Bảo toàn 100% ma trận sư phạm CEFR/HSK, Array Armor cấp độ/chủ đề,
//              Vắc-xin Ngữ pháp, Ma trận Thị giác EN/ZH & Seed chống lặp.
//           2. Bảo toàn nâng cấp Trắc Nghiệm AI Thuần (`vocab_mcq` & `grammar_mcq`):
//              khóa ngôn ngữ 2 chiều, `Same-Arity`, chống đồng nghĩa 2 chiều,
//              cân bằng hình thái/độ dài ±25%/đại từ/dấu câu và `hardMode`.
//           3. Bảo toàn Ver 1.1: Xóa neo cứng `'B1'`/`'HSK 3'` (gắn `${cefrLevel}`),
//              bắt buộc đủ `distractors` + `explanation` Tiếng Việt cho `fill_blank`.
//           4. Nâng cấp Ver 1.2 (Tường lửa Sư phạm Lớp 1 trên System Prompt chung
//              cho nhánh `fill_blank` theo report3.md):
//              - Blind-Hint Self-Check: Câu ngoại ngữ tự thân phải đủ mỏ neo để
//                đơn nghiệm 100% ngay cả khi CHE ĐI bản dịch Tiếng Việt (`hint`)
//                và không có tranh minh họa.
//              - Cấm cặp đồng nghĩa EN/ZH, Casing Parity đầu câu (EN) & cấm Pinyin (ZH).
//              - Chuẩn gõ phím: cấm ký tự `Ø`, chuỗi rỗng và dấu câu rìa trong `targetWord`.
//              - Khuôn mẫu Giải thích 3 bước chống lời giải thích bào chữa hậu nghiệm.
//           (1 named export sạch Knip & tsc, 0 export default thừa, Cycle-free DAG).
// ============================================================================

import { IoeEnumRegistry } from '../../config/constants.js';
import { shuffleArray } from '../../utils/helpers.js';
import { IoeDataEngine } from '../pedagogyEngine.js';
import {
  normalizeForgeLang,
  resolveCefrLevel,
  resolvePosThreshold,
  normalizeTopicInput,
  buildVisualImageRule
} from './aiFactoryUtils.js';

/** @type {any} */
const SafePedagogyEngine = IoeDataEngine;

/** @type {string[]} */
const ODD_ONE_OUT_TOPICS = [
  'Animals',
  'Food',
  'Colors',
  'Numbers',
  'Body parts',
  'Clothes',
  'House',
  'School',
  'Jobs',
  'Weather',
  'Sports',
  'Vehicles',
  'Nature',
  'Emotions',
  'Technology',
  'Space',
  'Art',
  'Music',
  'Medicine',
  'Business'
];

// ============================================================================
// 1. CÁC NHÁNH DỰNG CHỈ THỊ CHUYÊN BIỆT CHO TỪNG LÒ ĐÚC
// ============================================================================

/**
 * Dựng phần chỉ dẫn cho Lò đúc 1 (`base_card`: từ vựng hoặc câu văn).
 *
 * @param {{
 *   safeLang: 'en' | 'zh',
 *   level: any,
 *   dataMode: string,
 *   posThresholdStr: string,
 *   pedagogyRules: { example: string, definition: string }
 * }} ctx
 * @returns {string}
 */
const buildBaseCardPromptSection = ({
  safeLang,
  level,
  dataMode,
  posThresholdStr,
  pedagogyRules
}) => {
  let section = `NHIỆM VỤ: Tạo một ${dataMode === 'sentence' ? 'câu văn' : 'từ vựng'} phù hợp với cấp độ và chủ đề đã giao.\n`;

  const typeRule =
    SafePedagogyEngine &&
    typeof SafePedagogyEngine.getMicroTierVocabTypeRule === 'function'
      ? SafePedagogyEngine.getMicroTierVocabTypeRule(level, safeLang)
      : '';
  if (typeRule && dataMode === 'vocab') {
    section += typeRule + '\n';
    section += `TÍNH TRỰC QUAN: Đối với từ vựng, ưu tiên chọn các danh từ cụ thể, có hình khối rõ ràng nếu có thể.\n`;
  }

  if (dataMode === 'sentence') {
    section += `QUY TẮC CÂU VĂN & ĐỊNH NGHĨA: Trường 'term' là câu văn hoàn chỉnh tuân thủ: ${pedagogyRules.example}\n`;
    section += `Trường 'definition' là bản dịch TIẾNG VIỆT CÓ DẤU tự nhiên, chuẩn xác của toàn bộ câu 'term'.\n`;
    section += buildVisualImageRule(safeLang, 'sentence');

    if (IoeEnumRegistry && IoeEnumRegistry.LEVEL_TO_TRAPS) {
      /** @type {string[]} */
      const tagsArr = [];
      const prefix = safeLang === 'zh' ? 'zh' : 'en';
      for (const [lvl, traps] of Object.entries(IoeEnumRegistry.LEVEL_TO_TRAPS)) {
        if (lvl.startsWith(prefix) && Array.isArray(traps)) {
          tagsArr.push(...traps);
        }
      }
      const uniqueTags = [...new Set(tagsArr)];
      if (uniqueTags.length > 0) {
        section += `QUY TẮC NHÃN NGỮ PHÁP ('grammar_type'): Nếu câu mang cấu trúc giao tiếp bình thường, trả về mảng rỗng []. Nếu có cấu trúc đặc trưng, chỉ chọn 1-2 mã cốt lõi từ: [${uniqueTags.join(', ')}].\n`;
      }
    }
    return section;
  }

  section += `QUY TẮC ĐỊNH NGHĨA: Trường 'definition' BẮT BUỘC bằng TIẾNG VIỆT CÓ DẤU và tuân thủ: ${pedagogyRules.definition}\n`;
  section += buildVisualImageRule(safeLang, 'vocab');

  section += `\n[CÁC LỖI NGỮ PHÁP NGHIÊM CẤM]:\n`;
  const grammarRule =
    SafePedagogyEngine &&
    typeof SafePedagogyEngine.getMicroTierGrammarRule === 'function'
      ? SafePedagogyEngine.getMicroTierGrammarRule(safeLang)
      : `- Chỉ phân loại theo đúng ngữ pháp ngôn ngữ gốc, tuyệt đối không vay mượn ngữ pháp bản dịch Tiếng Việt.\n`;
  section += grammarRule + '\n';

  section += `\n[QUY TẮC ĐỊNH DẠNG JSON (TỪ VỰNG)]:\n`;
  section += `  -> THỨ TỰ BẮT BUỘC: Phải xuất trường 'posAnalysis' ĐẦU TIÊN trong chuỗi JSON để làm nháp.\n`;
  section += `  -> 'posAnalysis' (TỜ GIẤY NHÁP): Tư duy theo chuỗi. BẮT BUỘC viết phân tích chức năng ngữ pháp TRƯỚC, sau đó mới chốt lại tỉ lệ % ở cuối cùng. (VD: Từ này ghép bởi A và B, hoạt động như C, do đó C chiếm 100%, D chiếm 0%). [LUẬT ÉP 0%]: Nếu vi phạm [CÁC LỖI NGỮ PHÁP NGHIÊM CẤM], lập tức ép % về 0.\n`;
  section += `  -> 'partOfSpeech': Dựa vào 'posAnalysis', CHỈ xuất các từ loại >${posThresholdStr}, cách nhau bằng '|'. Dịch tên từ loại sang Tiếng Việt.\n`;
  section += `  -> 'example': Câu ví dụ BẮT BUỘC phải chứa CHÍNH XÁC từ vựng ở trường 'term'. [TIÊU CHUẨN SƯ PHẠM]: ${pedagogyRules.example}\n`;
  section += `  -> [ĐỊNH DẠNG BẮT BUỘC CỦA EXAMPLE]:\n`;
  section += `     1. Ánh xạ 1:1 với 'partOfSpeech' (Đúng số lượng, đúng thứ tự từ loại), mỗi câu 1 dòng.\n`;
  section += `     2. Bắt đầu mỗi câu bằng dấu "- " (gạch ngang và khoảng trắng), theo sau là: Câu ngoại ngữ | Bản dịch.\n`;
  section += `     3. KHÔNG chứa Pinyin/IPA, KHÔNG chèn tag từ loại.\n`;

  return section;
};

/**
 * Dựng phần chỉ dẫn cho Lò đúc 2 (`matrix`: match, match_hard, odd_one_out, pronunciation).
 *
 * @param {{
 *   subType: any,
 *   safeLang: 'en' | 'zh',
 *   targetLangName: string,
 *   cefrLevel: string,
 *   level: any,
 *   cleanTopic: string,
 *   dataMode: string,
 *   pedagogyRules: { example: string, definition: string }
 * }} ctx
 * @returns {string}
 */
const buildMatrixPromptSection = ({
  subType,
  safeLang,
  targetLangName,
  cefrLevel,
  level,
  cleanTopic,
  dataMode,
  pedagogyRules
}) => {
  let section = '';

  if (subType === 'match' || subType === 'match_hard') {
    section += `NHIỆM VỤ: Tạo chính xác 5 cặp ${dataMode === 'sentence' ? 'câu văn' : 'từ vựng'} và bản dịch Tiếng Việt chính xác của chúng.\n`;
    section += `QUY TẮC DỊCH NGHĨA: ${pedagogyRules.definition}\n`;
    if (subType === 'match_hard') {
      section += `NHIỆM VỤ BỔ SUNG: Tạo thêm 2 mục BẪY (đáp án sai, có vẻ hợp lý) để thử thách học viên, kèm theo giải thích bằng Tiếng Việt.\n`;
    }
    return section;
  }

  if (subType === 'odd_one_out') {
    const shuffledTopics = shuffleArray
      ? shuffleArray([...ODD_ONE_OUT_TOPICS])
      : [...ODD_ONE_OUT_TOPICS].sort(() => Math.random() - 0.5);
    section += `NHIỆM VỤ: Tạo một câu hỏi 'Tìm Từ Khác Loại' gồm 4 từ ${targetLangName} ở cấp độ ${cefrLevel}.\n`;
    section += `MỒI NGỮ NGHĨA: Hãy chọn 3 từ thuộc nhóm [${shuffledTopics[0]}] và 1 từ khác loại thuộc nhóm [${shuffledTopics[1]}].\n`;
    const oddRule =
      SafePedagogyEngine &&
      typeof SafePedagogyEngine.getMicroTierOddRule === 'function'
        ? SafePedagogyEngine.getMicroTierOddRule(
            safeLang,
            dataMode,
            level,
            cleanTopic || 'ANY'
          )
        : '';
    if (oddRule) section += oddRule + '\n';
    section += `QUY TẮC BẮT BUỘC: Trường 'explanation' PHẢI BẰNG TIẾNG VIỆT.\n`;
    return section;
  }

  if (subType === 'pronunciation') {
    section += `NHIỆM VỤ: Tạo một câu hỏi Ngữ âm/Phát âm gồm 4 từ ${targetLangName} ở cấp độ ${cefrLevel}.\n`;
    section += `QUY TẮC BẮT BUỘC: Trường 'explanation' PHẢI BẰNG TIẾNG VIỆT.\n`;
    return section;
  }

  return section;
};

/**
 * Dựng khối chỉ dẫn Chống lộ đáp án, Đồng số nghĩa (`Same-Arity`), Chống đồng nghĩa 2 chiều
 * và Độ khó (`hardMode`) dành riêng cho nhánh Trắc Nghiệm AI Thuần (`vocab_mcq` / `grammar_mcq`).
 *
 * @param {{
 *   isSentenceTask: boolean,
 *   actualIsReverse: boolean,
 *   safeLang: 'en' | 'zh',
 *   isHardMode: boolean
 * }} ctx
 * @returns {string}
 */
const buildMcqAntiLeakSection = ({
  isSentenceTask,
  actualIsReverse,
  safeLang,
  isHardMode
}) => {
  let section = '';

  if (!isSentenceTask) {
    section += `[ANTI-LEAK & FORM ALIGNMENT - VOCABULARY]:\n`;
    section += `- SAME-ARITY LOCK (1-VS-1 / 2-VS-2): Giữ ĐỒNG BỘ TUYỆT ĐỐI số lượng nghĩa hiển thị giữa cả 4 đáp án (chỉ 1 hoặc tối đa 2 nghĩa). Nếu 'definition' có 1 nghĩa ngắn gọn -> CẢ 4 đáp án Tiếng Việt PHẢI chỉ có đúng 1 nghĩa ngắn gọn (KHÔNG dùng dấu phẩy/chấm phẩy/gạch chéo liệt kê nhiều nghĩa). Nếu 'definition' có 2 nghĩa phân tách bằng ", " -> CẢ 4 đáp án PHẢI có đúng 2 nghĩa phân tách bằng ", " (KHÔNG xuất 1 nghĩa và KHÔNG xuất 3+ nghĩa).\n`;
    section += `- NO SYNONYM & NO MEANING-ATOM OVERLAP (2 CHIỀU): Cả 3 phương án nhiễu PHẢI là từ/nghĩa sai dứt khoát, KHÔNG đồng nghĩa với đáp án đúng và KHÔNG chia sẻ bất kỳ nghĩa đơn con nào với 'definition' hoặc với nhau (tránh tuyệt đối tình huống 2 đáp án đều đúng ở cả chiều xuôi lẫn chiều đảo ngược).\n`;
    section += `- SAME POS & SHAPE PARITY: 4 phương án phải cùng từ loại (POS), tương đồng độ dài từ${
      actualIsReverse
        ? safeLang === 'zh'
          ? ' và cùng số lượng chữ Hán'
          : ' và cùng số từ + quy ước viết hoa/thường'
        : ''
    } để đáp án đúng không nổi bật về hình thức.\n`;
    if (isHardMode) {
      section +=
        safeLang === 'zh'
          ? `- HARD MODE (BẪY CẤP ĐỘ CAO - ZH): Ưu tiên bẫy đồng âm/cận âm, cùng bộ thủ hoặc từ ghép chung 1 chữ Hán (Gốc AB -> Bẫy AC/CB) cực kỳ dễ nhầm lẫn nhưng chắc chắn SAI nghĩa.\n`
          : `- HARD MODE (BẪY CẤP ĐỘ CAO - EN): Ưu tiên bẫy lookalikes (gần hình/gần âm), cùng họ từ khác tiền/hậu tố hoặc từ dễ nhầm ngữ cảnh (confusables) nhưng chắc chắn SAI nghĩa.\n`;
    }
    return section;
  }

  section += `[ANTI-LEAK & FORM ALIGNMENT - SENTENCE]:\n`;
  section += `- LENGTH PARITY (±25%): Độ dài của CẢ 4 câu trong 'options' phải tương đương nhau trong biên độ ±25% (đáp án đúng TUYỆT ĐỐI KHÔNG được dài nhất hay ngắn nhất bất thường).\n`;
  section += `- REGISTER, PRONOUN & PUNCTUATION LOCK: Giữ đồng nhất đại từ xưng hô (tôi/bạn/anh ấy/cô ấy/chúng tôi...), sắc thái văn phong và dấu câu kết thúc ("?", "!", ".") trên CẢ 4 đáp án (nếu câu đúng là câu hỏi thì CẢ 4 đáp án phải là câu hỏi).\n`;
  section += `- NO SYNONYM / DOUBLE-CORRECT: Chỉ duy nhất 1 đáp án khớp nghĩa/cấu trúc gốc; 3 đáp án nhiễu phải sai rõ ràng về chủ thể, thì, phủ định, động từ hoặc đối tượng.\n`;
  if (isHardMode) {
    section += `- HARD MODE (BẪY CẤP ĐỘ CAO): Giữ nguyên 70-85% khung câu và từ vựng của đáp án đúng, chỉ thay đổi 1-2 tiểu tiết tinh vi (thì động từ, phủ định, giới từ, hướng/mức độ hoặc từ trái nghĩa) buộc người học đọc kỹ từng chi tiết.\n`;
  }
  return section;
};

/**
 * Dựng Tường lửa Sư phạm Lớp 1 dùng chung cho nhánh `fill_blank` trong System Prompt
 * (Blind-Hint Self-Check, Cấm Đồng Nghĩa, Casing Parity, Chuẩn gõ phím & Giải thích 3 bước).
 *
 * @param {{ safeLang: 'en' | 'zh', targetLangName: string, cefrLevel: string }} ctx
 * @returns {string}
 */
const buildFillBlankPedagogyFirewallSection = ({
  safeLang,
  targetLangName,
  cefrLevel
}) => {
  const isZh = safeLang === 'zh';
  let section = `\n[TƯỜNG LỬA SƯ PHẠM LỚP 1 — CHUẨN ĐƠN NGHIỆM CHO FILL_BLANK]:\n`;
  section += `- BLIND-HINT SELF-CHECK (ĐỘC LẬP BẢN DỊCH): Tự kiểm tra bằng cách CHE ĐI 'hint' Tiếng Việt và giả định KHÔNG CÓ tranh minh họa. Câu ${targetLangName} tự thân PHẢI chứa đủ mỏ neo (ngữ pháp, dấu hiệu thời gian, vật lý/không gian bất biến, tiền ngữ giới tính/số lượng hoặc logic 2 vế) để chỉ có DUY NHẤT 1 đáp án đúng trong 4 phương án {targetWord + 3 distractors}. TUYỆT ĐỐI CẤM tạo câu may rủi đa đáp án kiểu "The cat is ___ the table." (under/on/in/at) hay "小猫在桌子___睡觉" (上边/下边/旁边).\n`;
  section += `- CẤM CẶP ĐỒNG NGHĨA & ĐỒNG BỘ HÌNH THÁI: Cả 3 'distractors' phải SAI DỨT KHOÁT khi lắp vào lỗ trống (cùng từ loại và đúng cấp độ ${cefrLevel}). TUYỆT ĐỐI CẤM đặt cặp từ đồng nghĩa thay thế được cho nhau (VD ${
    isZh
      ? '但是/可是/不过, 常常/经常, 马上/立刻, 因为/由于, 如果/假如/要是, 无论/不管, 非常/十分'
      : 'although/though, maybe/perhaps, big/large, fast/quick, often/frequently, however/nevertheless'
  }).${
    isZh
      ? ' 100% chữ Hán giản thể, TUYỆT ĐỐI CẤM chèn Pinyin vào câu, đáp án hay nhiễu.\n'
      : ' CASING PARITY: Nếu lỗ trống ở ĐẦU CÂU, viết hoa chữ cái đầu của CẢ 4 phương án; nếu ở giữa câu (trừ I/danh từ riêng), giữ viết thường đồng đều để không lộ đáp án.\n'
  }`;
  section += isZh
    ? `- CHUẨN GÕ PHÍM: 'targetWord' dài gọn 1-4 chữ Hán giản thể, tồn tại nguyên văn trong 'displaySentence'; CẤM ký tự Ø, chuỗi rỗng hoặc dấu câu rìa (，。；：？！).\n`
    : `- CHUẨN GÕ PHÍM: 'targetWord' dài gọn 1-3 từ (tối đa 4 từ với đảo ngữ cao cấp), tồn tại nguyên văn trong 'displaySentence'; CẤM ký tự Ø, chuỗi rỗng hoặc dấu câu rìa (; , . : ? !).\n`;
  section += `- KHUÔN MẪU GIẢI THÍCH 3 BƯỚC ('explanation' bằng TIẾNG VIỆT CÓ DẤU, 2-3 câu): (1) Chỉ đích danh mỏ neo có thật trong câu ${targetLangName}; (2) Chốt quy tắc ngữ pháp/từ vựng cho 'targetWord'; (3) Giải thích vì sao cả 3 'distractors' đều sai dứt khoát. TUYỆT ĐỐI CẤM lời giải thích bào chữa kiểu "tuy/dù đúng ngữ pháp nhưng không khớp ví dụ / không mô tả đúng vị trí thường nằm / so với đáp án tốt nhất".\n`;
  return section;
};

/**
 * Dựng phần chỉ dẫn cho Lò đúc 3 (`context`: fill_blank, vocab_mcq, grammar_mcq,
 * spot_mistake, listening, reading_passage).
 *
 * @param {{
 *   subType: any,
 *   safeLang: 'en' | 'zh',
 *   targetLangName: string,
 *   cefrLevel: string,
 *   level: any,
 *   cleanTopic: string,
 *   dataMode: string,
 *   actualIsReverse: boolean,
 *   isHardMode: boolean,
 *   pedagogyRules: { example: string, definition: string }
 * }} ctx
 * @returns {string}
 */
const buildContextPromptSection = ({
  subType,
  safeLang,
  targetLangName,
  cefrLevel,
  level,
  cleanTopic,
  dataMode,
  actualIsReverse,
  isHardMode,
  pedagogyRules
}) => {
  let section = '';

  if (subType === 'fill_blank') {
    section += `NHIỆM VỤ: Tạo một câu văn ${targetLangName} hoàn chỉnh bám sát đúng cấp độ ${cefrLevel} (TUYỆT ĐỐI KHÔNG vượt cấp từ vựng/ngữ pháp). Chọn MỘT từ hoặc cụm ngắn quan trọng có thật trong câu để làm 'targetWord'.\n`;
    section += `TỐI QUAN TRỌNG: KHÔNG ĐƯỢC chèn '[__________]' vào trong câu. Trường 'displaySentence' BẮT BUỘC phải chứa nguyên văn toàn bộ câu không bị chỉnh sửa.\n`;
    const clozeRule =
      SafePedagogyEngine &&
      typeof SafePedagogyEngine.getMicroTierClozeRule === 'function'
        ? SafePedagogyEngine.getMicroTierClozeRule(
            safeLang,
            dataMode,
            level,
            cleanTopic || 'ANY'
          )
        : '';
    if (clozeRule) section += clozeRule + '\n';
    section += `QUY TẮC CÁC TRƯỜNG BẮT BUỘC:\n`;
    section += `- 'hint': Bản dịch TIẾNG VIỆT CÓ DẤU tự nhiên của toàn bộ câu 'displaySentence' (chỉ hỗ trợ hiểu nghĩa, KHÔNG dùng làm chìa khóa phân biệt đáp án).\n`;
    section += `- 'distractors': Chính xác 3 phương án nhiễu bằng ${targetLangName}, khác hẳn 'targetWord', cùng từ loại và đúng cấp độ ${cefrLevel} (không để mảng rỗng).\n`;
    section += `- 'explanation': Giải thích ngữ pháp/từ vựng sắc nét bằng TIẾNG VIỆT CÓ DẤU (2-3 câu) theo đúng Khuôn mẫu 3 bước.\n`;
    section += buildFillBlankPedagogyFirewallSection({
      safeLang,
      targetLangName,
      cefrLevel
    });
    return section;
  }

  if (subType === 'vocab_mcq' || subType === 'grammar_mcq') {
    const isSentenceTask = dataMode === 'sentence' || subType === 'grammar_mcq';
    section += `NHIỆM VỤ: Tạo một câu hỏi trắc nghiệm kiểm tra kỹ năng ${isSentenceTask ? 'đọc hiểu câu văn' : 'nhận diện từ vựng'} ở cấp độ ${cefrLevel}.\n`;
    section += `ĐỘ KHÓ MỤC TIÊU: ${isHardMode ? 'HARD MODE (Bẫy nhiễu tinh vi, độ tương đồng hình thức/ngữ cảnh cao)' : 'STANDARD'}.\n`;
    section += `QUY TẮC RÀNG BUỘC DỮ LIỆU JSON (JSON DATA BINDING RULES):\n`;
    section += `- 'term': Từ/cụm từ mục tiêu cốt lõi bằng ${targetLangName}.\n`;

    if (isSentenceTask) {
      section += `- 'displaySentence': Một câu văn hoàn chỉnh bằng ${targetLangName} chứa từ 'term'.\n`;
      if (actualIsReverse) {
        section += `- 'definition': BẢN DỊCH TIẾNG VIỆT CÓ DẤU HOÀN CHỈNH của 'displaySentence' (dùng làm câu hỏi ở Chế độ Đảo ngược).\n`;
        section += `- 'options': Chính xác 4 câu văn hoàn chỉnh bằng ${targetLangName} (1 câu đúng có isCorrect=true, 3 câu nhiễu có isCorrect=false). TỐI QUAN TRỌNG: Đáp án đúng BẮT BUỘC SAO CHÉP GIỐNG HỆT nội dung của trường 'displaySentence'.\n`;
        section += `[CRITICAL LANGUAGE LOCK]: 100% cả 4 đáp án trong 'options[].text' BẮT BUỘC viết bằng ${targetLangName.toUpperCase()}. TUYỆT ĐỐI CẤM viết Tiếng Việt${safeLang === 'zh' ? ' hoặc Pinyin' : ' hoặc phiên âm IPA'} trong 'options'.\n`;
      } else {
        section += `- 'definition': BẢN DỊCH TIẾNG VIỆT CÓ DẤU HOÀN CHỈNH, tự nhiên của câu 'displaySentence'.\n`;
        section += `- 'options': Chính xác 4 câu văn hoàn chỉnh bằng TIẾNG VIỆT CÓ DẤU dịch nghĩa cho 'displaySentence' (1 đáp án dịch đúng có isCorrect=true, 3 đáp án nhiễu có isCorrect=false). TỐI QUAN TRỌNG: Đáp án đúng BẮT BUỘC SAO CHÉP GIỐNG HỆT nội dung của trường 'definition'.\n`;
        section += `[CRITICAL LANGUAGE LOCK]: 100% cả 4 đáp án trong 'options[].text' BẮT BUỘC viết bằng TIẾNG VIỆT CÓ DẤU. TUYỆT ĐỐI CẤM xuất câu Tiếng Anh, Tiếng Trung, Pinyin hoặc giải nghĩa Anh-Anh trong 'options'.\n`;
      }
    } else {
      section += `- 'definition': BẢN DỊCH TIẾNG VIỆT CÓ DẤU (tối đa 1-2 nghĩa cốt lõi, không dài dòng) tuân thủ: ${pedagogyRules.definition}\n`;
      section += `- 'displaySentence': Một câu ví dụ ngắn gọn bằng ${targetLangName}.\n`;
      if (actualIsReverse) {
        section += `- 'options': Chính xác 4 từ/cụm từ ngắn bằng ${targetLangName} dịch từ 'definition' (1 đúng có isCorrect=true, 3 nhiễu có isCorrect=false). TỐI QUAN TRỌNG: Đáp án đúng BẮT BUỘC SAO CHÉP GIỐNG HỆT nội dung của trường 'term'.\n`;
        section += `[CRITICAL LANGUAGE LOCK]: 100% cả 4 đáp án trong 'options[].text' BẮT BUỘC viết bằng ${targetLangName.toUpperCase()}. TUYỆT ĐỐI CẤM viết Tiếng Việt${safeLang === 'zh' ? ' hoặc Pinyin' : ' hoặc phiên âm IPA'} trong 'options'.\n`;
      } else {
        section += `- 'options': Chính xác 4 từ/cụm từ ngắn bằng TIẾNG VIỆT CÓ DẤU dịch nghĩa cho 'term' (1 đúng có isCorrect=true, 3 nhiễu có isCorrect=false). TỐI QUAN TRỌNG: Đáp án đúng BẮT BUỘC SAO CHÉP GIỐNG HỆT nội dung của trường 'definition'.\n`;
        section += `[CRITICAL LANGUAGE LOCK]: 100% cả 4 đáp án trong 'options[].text' BẮT BUỘC viết bằng TIẾNG VIỆT CÓ DẤU. TUYỆT ĐỐI CẤM xuất từ Tiếng Anh, Tiếng Trung, Pinyin hoặc định nghĩa kiểu từ điển Anh-Anh trong 'options'.\n`;
      }
    }

    section += buildMcqAntiLeakSection({
      isSentenceTask,
      actualIsReverse,
      safeLang,
      isHardMode
    });
    section += `ĐÁP ÁN NHIỄU (DISTRACTORS): Cung cấp 3 đáp án nhiễu sai rõ ràng nhưng tự nhiên, có sức đánh lừa cao và liên quan đến chủ đề.\n`;
    section += buildVisualImageRule(safeLang, isSentenceTask ? 'sentence' : 'vocab');
    section += `QUY TẮC BẮT BUỘC: Trường 'explanation' PHẢI BẰNG TIẾNG VIỆT CÓ DẤU, giải thích lý do tại sao đáp án đúng lại phù hợp và tại sao các đáp án khác lại sai.\n`;
    return section;
  }

  if (subType === 'spot_mistake') {
    section += `NHIỆM VỤ: Tạo một câu ${targetLangName} ở cấp độ ${cefrLevel} chứa DUY NHẤT MỘT lỗi sai nhỏ (về ngữ pháp hoặc từ vựng).\n`;
    section += `QUY TẮC SƯ PHẠM: Câu văn BẮT BUỘC tuân thủ: ${pedagogyRules.example}\n`;
    section += `VẮC-XIN CHỐNG LỖI TỪ ĐỒNG DẠNG (SUBSTRING FALLACY): Từ bị sai PHẢI là một từ độc lập trong câu. TUYỆT ĐỐI CẤM chọn một từ nằm bên trong một từ ghép khác để làm lỗi.\n`;
    section += `QUY TẮC: Cung cấp câu sai, từ bị sai, từ sửa lại cho đúng, và phần giải thích bằng TIẾNG VIỆT.\n`;
    return section;
  }

  if (subType === 'listening') {
    section += `NHIỆM VỤ: Tạo một kịch bản bài nghe hiểu và 1 câu hỏi trắc nghiệm 4 đáp án ở cấp độ ${cefrLevel}. Phần giải thích PHẢI BẰNG TIẾNG VIỆT.\n`;
    const listenRule =
      SafePedagogyEngine &&
      typeof SafePedagogyEngine.getMicroTierListeningRule === 'function'
        ? SafePedagogyEngine.getMicroTierListeningRule(level, safeLang)
        : '';
    if (listenRule) section += listenRule + '\n';
    return section;
  }

  if (subType === 'reading_passage') {
    section += `NHIỆM VỤ: Tạo một đoạn văn đọc hiểu và các câu hỏi kèm theo ở cấp độ ${cefrLevel}.\n`;
    const readRule =
      SafePedagogyEngine &&
      typeof SafePedagogyEngine.getMicroTierReadingRule === 'function'
        ? SafePedagogyEngine.getMicroTierReadingRule(level, safeLang)
        : '';
    if (readRule) section += readRule + '\n';
    section += `CÂU HỎI: Kết hợp giữa Trắc nghiệm, True/False/Not Given hoặc Điền Khuyết. Phần giải thích cho mỗi câu PHẢI BẰNG TIẾNG VIỆT.\n`;
    return section;
  }

  return section;
};

// ============================================================================
// 2. CỔNG XUẤT DUY NHẤT: MASTER SYSTEM PROMPT BUILDER
// ============================================================================

/**
 * Lắp ráp System Prompt chuẩn sư phạm cho cả 3 Lò đúc (`base_card`, `matrix`, `context`),
 * tôn trọng tuyệt đối `isReverse` và `hardMode` truyền tường minh từ tầng gọi.
 *
 * @param {any} forgeType
 * @param {any} subType
 * @param {any} level
 * @param {any} lang
 * @param {any} topic
 * @param {string} [dataMode='vocab']
 * @param {boolean} [isReverse=false]
 * @param {boolean} [hardMode=false]
 * @returns {string}
 */
export const buildForgeSystemPrompt = (
  forgeType,
  subType,
  level,
  lang,
  topic,
  dataMode = 'vocab',
  isReverse = false,
  hardMode = false
) => {
  const actualIsReverse = Boolean(isReverse);
  const isHardMode = Boolean(hardMode);
  const safeLang = normalizeForgeLang(lang);

  const targetLangName = safeLang === 'zh' ? 'Tiếng Trung' : 'Tiếng Anh';
  const cefrLevel = resolveCefrLevel(level, safeLang);
  const levelDisplay = Array.isArray(level) ? level.join(', ') : String(level || '');
  const posThresholdStr = resolvePosThreshold(level);

  const pedagogyRules =
    SafePedagogyEngine &&
    typeof SafePedagogyEngine.getPedagogyMatrixRule === 'function'
      ? SafePedagogyEngine.getPedagogyMatrixRule(level, safeLang)
      : {
          example: 'Tự nhiên, chuẩn ngữ pháp, có ngữ cảnh thực tế rõ ràng.',
          definition:
            'Bản dịch Tiếng Việt trực tiếp, chuẩn xác. TUYỆT ĐỐI KHÔNG giải nghĩa kiểu từ điển bách khoa.'
        };

  let prompt = `Bạn là một gia sư ${targetLangName} chuyên nghiệp và tận tâm, đang tạo nội dung cho một ứng dụng giáo dục.\n`;
  prompt += `CẤP ĐỘ MỤC TIÊU: ${levelDisplay} (Tiêu chuẩn tương đương: ${cefrLevel}).\n`;

  // Hợp nhất ngữ cảnh đa cấp độ (hỗ trợ cả mã chuẩn lẫn mã legacy qua _getHighestLevelKey)
  if (level) {
    const levelArr = Array.isArray(level) ? level : [level];
    const contexts = [
      ...new Set(
        levelArr
          .map((lvl) => {
            if (typeof lvl !== 'string' || !SafePedagogyEngine?.GRADE_CONTEXTS) {
              return '';
            }
            if (SafePedagogyEngine.GRADE_CONTEXTS[lvl]) {
              return SafePedagogyEngine.GRADE_CONTEXTS[lvl];
            }
            if (typeof SafePedagogyEngine._getHighestLevelKey === 'function') {
              const canonical = SafePedagogyEngine._getHighestLevelKey(lvl, safeLang);
              return SafePedagogyEngine.GRADE_CONTEXTS[canonical] || '';
            }
            return '';
          })
          .filter(Boolean)
      )
    ];
    if (contexts.length > 0) {
      prompt += `NGỮ CẢNH (CONTEXT): ${contexts.join(' | ')}\n`;
    }
  }

  if (safeLang === 'zh') {
    prompt += `QUY TẮC TỪ VỰNG: Vui lòng sử dụng từ vựng phù hợp chính xác với tiêu chuẩn ${cefrLevel}. Đối với cấp độ cơ bản (HSK 1-2), chỉ dùng các từ giao tiếp hàng ngày cơ bản. Với cấp độ cao hơn, dùng từ vựng nâng cao phù hợp nhưng không quá hiếm gặp hoặc tối nghĩa.\n`;
  } else {
    prompt += `QUY TẮC TỪ VỰNG: Vui lòng sử dụng từ vựng bám sát chính xác tiêu chuẩn ${cefrLevel}. TUYỆT ĐỐI KHÔNG đẩy độ khó từ vựng/ngữ pháp vượt quá trình độ học viên mục tiêu.\n`;
  }

  if (dataMode === 'sentence' || subType === 'grammar_mcq') {
    const optionsLangDesc =
      subType === 'vocab_mcq' || subType === 'grammar_mcq'
        ? actualIsReverse
          ? `bằng ${targetLangName}`
          : 'bằng TIẾNG VIỆT CÓ DẤU'
        : 'nghe tự nhiên';
    prompt += `QUY TẮC ĐỊNH DẠNG: Trường 'displaySentence' là câu văn hoàn chỉnh bằng ${targetLangName}, và tất cả các đáp án (options) đều phải là các câu văn hoàn chỉnh ${optionsLangDesc}.\n`;
  } else if (safeLang === 'zh') {
    prompt += `QUY TẮC ĐỊNH DẠNG: Đối với HSK 1 hoặc 2, hãy giữ cho các đáp án (options) tương đối ngắn gọn và dễ đọc.\n`;
  } else {
    prompt += `QUY TẮC ĐỊNH DẠNG: Đối với cấp độ cơ bản (Pre-A1 đến A2), hãy giữ cho các đáp án (options) tương đối đơn giản, dễ đọc.\n`;
  }

  // Xóa ví dụ neo cứng 'B1'/'HSK 3', gắn trực tiếp cấp độ mục tiêu `${cefrLevel}`
  if (safeLang === 'zh') {
    prompt += `GẮN NHÃN CẤP ĐỘ: Vui lòng khai báo đúng cấp độ HSK mục tiêu ('${cefrLevel}') vào trường 'cefr_level'.\n`;
  } else {
    prompt += `GẮN NHÃN CẤP ĐỘ: Vui lòng khai báo đúng cấp độ CEFR mục tiêu ('${cefrLevel}') vào trường 'cefr_level'.\n`;
  }

  const cleanTopic = normalizeTopicInput(topic);
  const isTopicFree =
    !cleanTopic ||
    subType === 'pronunciation' ||
    subType === 'odd_one_out' ||
    subType === 'spot_mistake';
  if (isTopicFree) {
    prompt += `TỰ DO CHỦ ĐỀ: Bạn có thể tùy ý chọn từ các chủ đề ${safeLang === 'zh' ? 'đời sống hàng ngày' : 'Cambridge'} phổ biến.\n`;
  } else {
    prompt += `TẬP TRUNG CHỦ ĐỀ: Vui lòng tạo nội dung liên quan chặt chẽ đến chủ đề: "${cleanTopic}".\n`;
  }

  if (forgeType === 'base_card') {
    prompt += buildBaseCardPromptSection({
      safeLang,
      level,
      dataMode,
      posThresholdStr,
      pedagogyRules
    });
  } else if (forgeType === 'matrix') {
    prompt += buildMatrixPromptSection({
      subType,
      safeLang,
      targetLangName,
      cefrLevel,
      level,
      cleanTopic,
      dataMode,
      pedagogyRules
    });
  } else if (forgeType === 'context') {
    prompt += buildContextPromptSection({
      subType,
      safeLang,
      targetLangName,
      cefrLevel,
      level,
      cleanTopic,
      dataMode,
      actualIsReverse,
      isHardMode,
      pedagogyRules
    });
  }

  const randomSeed = Math.random().toString(36).substring(2, 10).toUpperCase();
  prompt += `\n[MÃ HẠT GIỐNG - SEED: ${randomSeed}] SỰ SÁNG TẠO: Vui lòng giữ cho nội dung luôn phong phú, đa dạng và thú vị.\n`;
  return prompt;
};