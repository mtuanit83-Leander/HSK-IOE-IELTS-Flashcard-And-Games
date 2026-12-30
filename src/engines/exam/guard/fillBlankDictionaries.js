// ============================================================================
// FILE: src/engines/exam/guard/fillBlankDictionaries.js
// NGUỒN GỐC: Tầng 3 (Engines/Exam/Guard) — Giải phẫu src/engines/exam/examLanguageGuard.js
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 30/12/2026 - 17:18 (GMT+7)
// NHIỆM VỤ: Lá dữ liệu thuần (0 import, Cycle-free DAG Lớp 0) lưu trữ trọn bộ
//           23 bảng từ điển & biểu thức chính quy cho Tường lửa Sư phạm Lớp 3
//           (0ms · 0 Token) của Game Điền Từ & Phòng thi Khảo thí:
//           1. Nhóm giới từ cơ bản & ký tự cấm gõ phím (Ø, dấu câu rìa).
//           2. Nhóm đồng nghĩa thay thế cứng EN (16 nhóm) & ZH (14 nhóm).
//           3. Nhóm cặp đối cực Khẳng định <-> Phủ định EN (16 cặp) & ZH (7 cặp)
//              cùng bộ nhận diện mỏ neo cực tính.
//           4. Nhóm từ/cụm đúng ngữ pháp bản ngữ CẤM làm nhiễu (`in here`,
//              `in there`, `different to`, `Will`/`Do` trong `Shall we`) & mẫu
//              nhận diện lời giải thích bào chữa / giảng sai kiến thức.
//           5. Bảng 49 động từ bất quy tắc & bộ trợ động từ vượt cấp phục vụ
//              Over-Level Distractor Morphology Guard và danh từ riêng bảo toàn
//              chữ hoa cho Casing Parity Auto-Sync.
//           (23 named exports khớp 1:1 với fillBlankPedagogyGuard.js, 0 export
//            default thừa, sạch tsc / Knip / Radar).
// ============================================================================

// ============================================================================
// 1. GIỚI TỪ CƠ BẢN, KÝ TỰ CẤM GÕ PHÍM & DANH TỪ RIÊNG BẢO TOÀN VIẾT HOA
// ============================================================================

/**
 * Nhóm giới từ Tiếng Anh cơ bản ưu tiên trả nhiễu cùng từ loại ở cấp độ nhỏ.
 * @type {Set<string>}
 */
export const EN_BASIC_PREPOSITIONS = new Set([
  'in',
  'on',
  'at',
  'to',
  'for',
  'from',
  'with',
  'under',
  'near',
  'by',
  'of'
]);

/** Chặn ký tự rỗng/mạo từ Ø không thể gõ trên bàn phím FillBlank. */
export const ZERO_MARKER_REGEX = /[Øø∅]|^\(\s*none\s*\)$|^zero\s+article$/i;

/** Chặn dấu câu rìa ở đầu hoặc cuối `targetWord` / `distractors`. */
export const EDGE_CLOZE_PUNCT_REGEX = /^[;,.:?!，。；：？！]+|[;,.:?!，。；：？！]+$/;

/** Đảm bảo phương án FillBlank chứa ít nhất 1 chữ cái hoặc chữ số hợp lệ. */
export const HAS_ALPHANUM_LETTER_REGEX = /[\p{L}\p{N}]/u;

/**
 * Danh từ riêng phổ biến được bảo toàn viết hoa chữ đầu khi nằm giữa câu Tiếng Anh.
 * @type {Set<string>}
 */
export const EN_PROPER_CAPITALIZED_WORDS = new Set([
  'i',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
  'english',
  'vietnamese',
  'chinese',
  'french',
  'japanese',
  'american',
  'british',
  'vietnam',
  'china',
  'london',
  'hanoi',
  'paris',
  'tet',
  'christmas',
  'easter',
  'sun',
  'earth',
  'moon'
]);

// ============================================================================
// 2. NHÓM ĐỒNG NGHĨA THAY THẾ CỨNG (HARD SYNONYM COLLISION GUARD — EN / ZH)
// ============================================================================

/**
 * Nhóm đồng nghĩa thay thế cứng Tiếng Anh (chỉ báo trùng khi cả hai từ cùng nằm trong 1 tập).
 * @type {Array<Set<string>>}
 */
export const EN_HARD_SYNONYM_GROUPS = [
  new Set(['although', 'though', 'even though']),
  new Set(['maybe', 'perhaps']),
  new Set(['start', 'begin']),
  new Set(['started', 'began']),
  new Set(['starting', 'beginning']),
  new Set(['big', 'large']),
  new Set(['fast', 'quick']),
  new Set(['quickly', 'rapidly']),
  new Set(['often', 'frequently']),
  new Set(['glad', 'happy']),
  new Set(['sofa', 'couch']),
  new Set(['kids', 'children']),
  new Set(['despite', 'in spite of']),
  new Set(['however', 'nevertheless']),
  new Set(['therefore', 'consequently']),
  new Set(['provided that', 'as long as'])
];

/**
 * Nhóm đồng nghĩa thay thế cứng Tiếng Trung (chỉ báo trùng khi cả hai từ cùng nằm trong 1 tập).
 * @type {Array<Set<string>>}
 */
export const ZH_HARD_SYNONYM_GROUPS = [
  new Set(['但是', '可是', '不过']),
  new Set(['常常', '经常']),
  new Set(['马上', '立刻']),
  new Set(['因为', '由于']),
  new Set(['如果', '假如', '要是', '倘若', '假使']),
  new Set(['无论', '不管']),
  new Set(['非常', '十分', '极为']),
  new Set(['好在', '幸好', '幸亏']),
  new Set(['不禁', '不由得', '忍不住']),
  new Set(['好容易', '好不容易']),
  new Set(['也罢', '也好']),
  new Set(['无非', '不过']),
  new Set(['必须', '务必']),
  new Set(['而且', '并且'])
];

// ============================================================================
// 3. NHÓM ĐỐI CỰC KHẲNG–PHỦ ĐỊNH & MỎ NEO CỰC TÍNH (POLARITY COLLISION GUARD)
// ============================================================================

/**
 * 16 cặp đối cực Khẳng định <-> Phủ định Tiếng Anh.
 * @type {Array<[string[], string[]]>}
 */
export const EN_POLARITY_PAIRS = [
  [['is'], ["isn't", 'is not']],
  [['are'], ["aren't", 'are not']],
  [['am'], ['am not']],
  [['can'], ["can't", 'cannot']],
  [['do'], ["don't", 'do not']],
  [['does'], ["doesn't", 'does not']],
  [['did'], ["didn't", 'did not']],
  [['will'], ["won't", 'will not']],
  [['was'], ["wasn't", 'was not']],
  [['were'], ["weren't", 'were not']],
  [['has'], ["hasn't", 'has not']],
  [['have'], ["haven't", 'have not']],
  [['should'], ["shouldn't", 'should not']],
  [['must'], ["mustn't", 'must not']],
  [['would'], ["wouldn't", 'would not']],
  [['could'], ["couldn't", 'could not']]
];

/**
 * 7 cặp đối cực Khẳng định <-> Phủ định Tiếng Trung.
 * @type {Array<[string[], string[]]>}
 */
export const ZH_POLARITY_PAIRS = [
  [['是'], ['不是']],
  [['有'], ['没有', '没']],
  [['会'], ['不会']],
  [['能'], ['不能']],
  [['可以'], ['不可以']],
  [['要'], ['不要']],
  [['喜欢'], ['不喜欢']]
];

/** Từ khóa khóa cực tính (mỏ neo tương phản / phủ định hợp lệ cho cặp đối cực EN). */
export const EN_POLARITY_ANCHOR_REGEX =
  /\b(?:no|yes|but|however|although|though|instead|whereas|never|any|anything|anyone|anybody|yet|either|neither|nor|because|so|sorry|unfortunately|not)\b|n't\b/i;

/** Thán từ ngắn mở đầu câu Tiếng Anh được gọt bỏ trước khi đếm số mệnh đề. */
export const EN_LEADING_INTERJECTION_REGEX =
  /^(?:look|listen|hi|hello|hey|oh|wow|well|excuse me|please)[!,.\s]+/i;

/** Từ khóa khóa cực tính (mỏ neo tương phản / phủ định hợp lệ cho cặp đối cực ZH). */
export const ZH_POLARITY_ANCHOR_REGEX =
  /(?:可是|但是|不过|而是|虽然|尽管|因为|所以|从来|根本|并|却|任何|太忙|太累|没时间|没有|不，|对不起|抱歉)/;

// ============================================================================
// 4. BỘ NHẬN DIỆN GIẢI THÍCH BÀO CHỮA, GIẢNG SAI & CỤM ĐÚNG NGỮ PHÁP BẢN NGỮ
// ============================================================================

/**
 * Mẫu nhận diện lời giải thích bào chữa hậu nghiệm (Post-hoc Rationalization + Polarity Excuse).
 * @type {RegExp[]}
 */
export const POST_HOC_RATIONALIZATION_PATTERNS = [
  /(?:dù|tuy|mặc dù|cho dù)\s+(?:vẫn\s+|đều\s+|cũng\s+)?đúng\s+(?:về\s+)?ngữ\s+pháp/i,
  /không\s+(?:khớp|phù hợp|mô tả đúng)\s+(?:với\s+)?(?:câu\s+ví\s+dụ|ngữ\s+cảnh\s+ví\s+dụ|vị\s+trí[^.]{0,40}thường)/i,
  /so\s+với\s+đáp\s+án\s+(?:tốt|phù\s+hợp|chuẩn|tự\s+nhiên)\s+nhất/i,
  /(?:các\s+)?(?:từ|đáp\s+án|phương\s+án)\s+(?:khác|còn\s+lại|nhiễu)\s+(?:cũng\s+)?(?:có\s+thể\s+|vẫn\s+)?(?:đúng|hợp\s+lý)/i,
  /(?:cả\s+hai|nhiều)\s+(?:đáp\s+án|từ)\s+(?:đều\s+)?(?:đúng|hợp\s+lý)/i,
  /(?:tạo\s+thành|biến\s+thành|làm\s+thành|cho\s+ra)\s+câu\s+(?:khẳng\s+định|phủ\s+định)\s+(?:nên\s+|là\s+|sẽ\s+)?sai\s+nghĩa/i,
  /(?:trái|ngược|khác)\s+nghĩa\s+với\s+(?:câu\s+gợi\s+ý|bản\s+dịch|gợi\s+ý\s+tiếng\s+việt|yêu\s+cầu)/i,
  /không\s+khớp\s+(?:với\s+)?(?:bản\s+dịch|nghĩa\s+gợi\s+ý|câu\s+dịch)/i,
  /(?:grammatically\s+correct\s+but\s+not\s+the\s+best|also\s+grammatically\s+possible)/i
];

/** Nhóm trạng từ chỉ định vị trí cơ bản `here / there / over there`. */
export const EN_LOCATION_DEICTIC_TARGETS = new Set(['here', 'there', 'over there']);

/** Cụm vị trí đúng ngữ pháp bản ngữ CẤM dùng làm nhiễu của `here / there / over there`. */
export const EN_VALID_LOCATION_PHRASES = new Set(['in here', 'in there']);

/** Trợ động từ tạo câu hỏi đúng ngữ pháp CẤM dùng làm nhiễu của `Shall we ...?`. */
export const EN_SHALL_WE_VALID_AUX = new Set(['will', 'do']);

/**
 * Mẫu nhận diện lời giải thích giảng sai kiến thức khẳng định cụm đúng ngữ pháp bản ngữ
 * (`in here`, `in there`, `different to`) là "sai ngữ pháp".
 * @type {RegExp[]}
 */
export const FALSE_GRAMMAR_CLAIM_PATTERNS = [
  /['"“‘]?(?:in\s+here|in\s+there|different\s+to)['"”’]?[^.!?;,\n]{0,12}(?:,[^.!?;,\n]{0,28}){0,3}[^.!?\n]{0,60}(?:sai\s+(?:về\s+)?ngữ\s+pháp|không\s+(?:đúng|hợp)\s+ngữ\s+pháp|không\s+tồn\s+tại|ungrammatical|grammatically\s+incorrect)/i,
  /(?:sai\s+(?:về\s+)?ngữ\s+pháp|không\s+(?:đúng|hợp)\s+ngữ\s+pháp|ungrammatical|grammatically\s+incorrect)[^.!?\n]{0,80}['"“‘]?(?:in\s+here|in\s+there|different\s+to)['"”’]?/i
];

// ============================================================================
// 5. BẢNG ĐỘNG TỪ BẤT QUY TẮC & TRỢ ĐỘNG TỪ VƯỢT CẤP (MORPHOLOGY GUARD 0ms)
// ============================================================================

/**
 * Bảng 49 động từ bất quy tắc phổ biến cho Over-Level Distractor Morphology Guard.
 * @type {Record<string, string>}
 */
export const EN_BASE_TO_PAST_IRREGULAR = {
  go: 'went',
  see: 'saw',
  eat: 'ate',
  swim: 'swam',
  run: 'ran',
  come: 'came',
  do: 'did',
  have: 'had',
  make: 'made',
  take: 'took',
  give: 'gave',
  get: 'got',
  write: 'wrote',
  drink: 'drank',
  sing: 'sang',
  sit: 'sat',
  stand: 'stood',
  draw: 'drew',
  fly: 'flew',
  buy: 'bought',
  bring: 'brought',
  think: 'thought',
  teach: 'taught',
  catch: 'caught',
  sleep: 'slept',
  keep: 'kept',
  feel: 'felt',
  tell: 'told',
  say: 'said',
  find: 'found',
  know: 'knew',
  wear: 'wore',
  ride: 'rode',
  drive: 'drove',
  speak: 'spoke',
  break: 'broke',
  choose: 'chose',
  begin: 'began',
  grow: 'grew',
  throw: 'threw',
  hold: 'held',
  meet: 'met',
  leave: 'left',
  send: 'sent',
  spend: 'spent',
  build: 'built',
  hear: 'heard',
  win: 'won',
  lose: 'lost'
};

/** Trợ động từ quá khứ/tương lai bị cấm làm nhiễu ở bậc `en1_*` và `en2_l/m`. */
export const EN_ALWAYS_PAST_OR_FUTURE_AUX = new Set(['did', "didn't", 'will', "won't"]);

/** Quá khứ `to be` bị cấm làm nhiễu ở bậc `en1_*` và `en2_l`. */
export const EN_WAS_WERE_AUX = new Set(['was', 'were', "wasn't", "weren't"]);

/** Trợ động từ ngôi 3 số ít bị cấm làm nhiễu ở bậc `en1_*` và `en2_l`. */
export const EN_DOES_AUX = new Set(['does', "doesn't"]);

/** Khung ngữ cảnh trước lỗ trống xác nhận vị trí đang điền động từ (tránh chặn nhầm danh từ). */
export const EN_VERB_FRAME_BEFORE_BLANK_REGEX =
  /(?:^|[\s.!?,])(?:don't|do\s+not|let's|can|can't|cannot|may|must|mustn't|should|shouldn't|would\s+like\s+to|to|i|you|we|they|am|is|are|isn't|aren't|do)$/i;

/** Khung chuyên đề số nhiều / sở hữu cách được miễn kiểm tra đuôi `-s` động từ ngôi 3. */
export const EN_PLURAL_OR_POSSESSIVE_TOPIC_REGEX = /(?:possessive|plural|how_many|there_)/i;