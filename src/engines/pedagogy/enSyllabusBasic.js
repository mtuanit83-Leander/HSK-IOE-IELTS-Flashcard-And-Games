// ============================================================================
// FILE: src/engines/pedagogy/enSyllabusBasic.js
// NGUỒN GỐC: Tầng 3 (Engines/Pedagogy) — Ma trận Giáo trình Tiếng Anh Cơ bản
// PHIÊN BẢN: Ver 1.2
// NGÀY GIỜ NÂNG CẤP: 30/12/2026 - 15:10 (GMT+7)
// NHIỆM VỤ: Lưu trữ chuẩn hóa 15 bậc kiến thức (en_level_1 -> en_level_5 x
//           low / middle / high) gồm đúng 150 chuyên đề ngữ pháp cốt lõi
//           (10 chuyên đề/bậc) biên dịch 1:1 từ chương trình GDPT 2018
//           (Global Success / i-Learn Smart Start & Smart World Lớp 1–9),
//           Cambridge English Grammar Profile (Pre-A1 Starters -> A2+ KET/PET)
//           và đề tuyển sinh vào 10:
//           1. Kiến trúc Nén Tuple + Runtime Expander giữ sạch trần < 650 dòng,
//              0 import (Lá thuần Cycle-free DAG), 1 named export duy nhất
//              `EN_SYLLABUS_BASIC` (0 export default thừa, sạch Knip/tsc/Radar).
//           2. Tích hợp Tường lửa Sư phạm Lớp 2 (`report3.md` & `report2.md`):
//              - Bọc sẵn quy tắc Mỏ Neo Vật lý/Thời gian/Giới tính và Nhiễu Sai
//                Cấu trúc cho 5 nhóm ngữ pháp nhạy cảm.
//              - Hóa giải chuyên đề `en5_l_zero_article` để luôn gõ được từ thực
//                trên bàn phím trong FillBlank (TUYỆT ĐỐI CẤM `Ø` làm targetWord).
//              - Giữ nguyên 100% 150 chuyên đề (bao gồm `en2_l_possessive_s` ở
//                `en_level_2.low`), siết bối cảnh 2 vế tương phản cho câu phủ
//                định (`en2_l_be_jobs`, `en2_l_pres_cont_wh`), khóa
//                `en2_l_dont_imperative` đục `[Don't]` và thanh lọc nhiễu vượt cấp.
//           3. Nâng cấp Ver 1.2 (Vá Prompt Poisoning & Nhiễu Đúng Ngữ Pháp):
//              - Vá `en2_l_room_location`: xóa sạch `in here` & `on here` khỏi
//                `distractorRule` (do `in here` / `in there` đúng ngữ pháp bản
//                ngữ), yêu cầu cài mỏ neo khoảng cách/hướng nhìn rõ ràng và chỉ
//                dùng nhiễu sai ngữ pháp 100% (`at here, at there, to there,
//                in over there, at over there`).
//              - Vá `en3_h_shall_we`: xóa `Will` & `Do` khỏi nhiễu (do đều tạo
//                câu hỏi đúng ngữ pháp), thay bằng `Are, Is, Have, Shall to`.
//              - Vá `en4_m_as_different_from`: xóa `different to` (đúng trong
//                Anh–Anh / Cambridge), thay bằng `different with, different of,
//                different at, same from`.
// ============================================================================

/**
 * @typedef {'low' | 'middle' | 'high'} SyllabusTierKey
 *
 * @typedef {[
 *   id: string,
 *   category: string,
 *   label: string,
 *   structure: string,
 *   distractorRule: string
 * ]} SyllabusTopicTuple
 *
 * @typedef {{
 *   id: string,
 *   category: string,
 *   label: string,
 *   structure: string,
 *   distractorRule: string
 * }} SyllabusTopic
 *
 * @typedef {{
 *   subtitle: string,
 *   unitRange: string,
 *   forbidden: string,
 *   topics: SyllabusTopic[]
 * }} SyllabusTierConfig
 *
 * @typedef {Record<SyllabusTierKey, SyllabusTierConfig>} SyllabusLevelTiers
 */

/**
 * Bung mảng Tuple nén 5 phần tử sang mảng đối tượng `SyllabusTopic` chuẩn hóa.
 *
 * @param {SyllabusTopicTuple[]} rows
 * @returns {SyllabusTopic[]}
 */
const expandTierTopics = (rows) =>
  rows.map(([id, category, label, structure, distractorRule]) => ({
    id,
    category,
    label,
    structure,
    distractorRule
  }));

/**
 * Kho giáo trình Tiếng Anh 5 cấp cơ bản (`en_level_1` -> `en_level_5`):
 * 15 bậc x 10 chuyên đề = 150 chuyên đề ngữ pháp cốt lõi không trùng lặp.
 *
 * @type {Record<string, SyllabusLevelTiers>}
 */
export const EN_SYLLABUS_BASIC = {
  // ==========================================================================
  // CẤP 1: en_level_1 (Kiddie — Lớp 1–2 / Pre-A1 Starters)
  // ==========================================================================
  en_level_1: {
    low: {
      subtitle: 'Lớp 1',
      unitRange: '3–6 từ',
      forbidden:
        'CẤM Quá khứ đơn (was/were/V-ed), Tương lai (will/going to), chia V ngôi 3 số ít (likes/has), do/does, these/those, số nhiều bất quy tắc, so sánh, because/but, have got, số > 10 và từ trừu tượng.',
      topics: expandTierTopics([
        ['en1_l_intro_im', 'Động từ', "Chào hỏi & giới thiệu I'm / I am", "Hi, [I'm] + [Tên riêng] hoặc I [am] + [Tên riêng] (đục đúng động từ to be/I'm).", 'Nhiễu sai ngữ pháp: thiếu to be (I), chia sai ngôi (is, are, be).'],
        ['en1_l_article_a_an', 'Mạo từ', 'Mạo từ bất định a / an', 'This is [a/an] + N số ít rõ âm đầu (an apple/orange/egg vs a pen/cat/book).', 'Nhiễu sai cấu trúc: đảo a/an, dùng sai số từ/đại từ (are, is, they).'],
        ['en1_l_this_is', 'Đại từ', 'Chỉ định gần This is', '[This] is my + N số ít (cài mỏ neo "here in my hand") HOẶC This [is] my bag.', 'Nhiễu sai cấu trúc: They, Are, Am, My (sai cấu trúc/số ít; CẤM dùng these/those hay It).'],
        ['en1_l_that_is', 'Đại từ', "Chỉ định xa That's / That is", "Look far away! [That] is a bird in the sky (mỏ neo khoảng cách xa) hoặc That [is] a monkey.", 'Nhiễu sai cấu trúc: They, Are, Am, My (sai cấu trúc/số ít; CẤM dùng those hay đặt This làm nhiễu nếu thiếu mỏ neo xa).'],
        ['en1_l_i_have', 'Động từ', 'Sở hữu cơ bản I have a', 'I [have] a + Adj + N số ít (đục đúng động từ have với chủ ngữ I).', 'Nhiễu sai cấu trúc: am, is, are, having (tránh want/like cùng hợp nghĩa và CẤM dùng has ở Lớp 1).'],
        ['en1_l_i_like', 'Động từ', 'Sở thích I like + N', 'I [like] + N đồ ăn/uống (đục động từ like; nhiễu chỉ gồm dạng sai ngữ pháp).', 'Nhiễu sai ngữ pháp: am like, liking, is, are (KHÔNG nhét want/drink/have và CẤM chia likes ở Lớp 1).'],
        ['en1_l_adj_noun_order', 'Tính từ', "Trật tự Adj + N với It's a", "It's a [red pen] / [big dog] (đục CẢ CỤM Adj+N, KHÔNG đục riêng tính từ màu tự do).", 'Nhiễu sai trật tự L1: pen red, a pen red, red a pen (sai ngữ pháp 100%).'],
        ['en1_l_there_is', 'Cấu trúc câu', "Tồn tại số ít There's a / There is a", '[There is] a big garden / There [is] a cat in the box (mỏ neo danh từ số ít a + N).', 'Nhiễu L1: Have, There are, Is there (cấm There are trước a + N số ít).'],
        ['en1_l_imperative', 'Câu mệnh lệnh', 'Mệnh lệnh lớp học khẳng định', '[Touch] your hair! / [Open] your book! / Look [at] the board! (đục V nguyên mẫu hoặc at).', 'Nhiễu sai dạng chuẩn Lớp 1: Touching, To touch, Am touch (hoặc sai giới từ in/on/for sau Look; CẤM chia V-s/-es hay V-ed như Touches/Touched).'],
        ['en1_l_how_many', 'Câu hỏi', 'Hỏi số lượng How many + Ns', 'How many [clocks/pens/cats] can you see? (hoặc đục [How many] khi có N số nhiều phía sau).', 'Nhiễu sai số ít/từ hỏi: N số ít không -s (clock), What, Who, Is.']
      ])
    },
    middle: {
      subtitle: 'Lớp 1–2',
      unitRange: '4–7 từ',
      forbidden:
        "CẤM Quá khứ đơn, Tương lai, chia V thường ngôi 3 số ít (likes/wants), does/doesn't, so sánh hơn/nhất, must/should/have to, because/but và MĐQH.",
      topics: expandTierTopics([
        ['en1_m_adj_predicate', 'Tính từ', 'Vị ngữ tính từ The N + is/are + Adj', 'The popcorn [is] yummy / The apples [are] sweet (BẮT BUỘC đục is/are, KHÔNG đục tính từ tự do).', 'Nhiễu sai hòa hợp/trợ V: am, are/is trái số, do, have.'],
        ['en1_m_pres_cont_aff', 'Thì', 'Hiện tại tiếp diễn khẳng định', 'Look! She is [flying] a kite / He [is] drawing a cat (cài mỏ neo Look!/now).', 'Nhiễu sai dạng chuẩn Lớp 1–2: fly, to fly, are, do (bắt lỗi bỏ to be hoặc bỏ -ing; CẤM chia ngôi 3 -s/-es hay quá khứ như flies/flew).'],
        ['en1_m_pres_cont_q', 'Câu hỏi', 'Câu hỏi Hiện tại tiếp diễn', '[Is] she drawing a cat? / What [is] he doing now? (đục trợ V to be hoặc V-ing).', 'Nhiễu L1 chuẩn Lớp 1–2: Do, Am, Are (sai số), draw (thiếu -ing sau Is; CẤM dùng Does/Did).'],
        ['en1_m_lets_v', 'Đề nghị', "Rủ rê với Let's + V nguyên mẫu", "Let's [play] a game! / [Let's] sing a song together! (đục V-bare sau Let's).", "Nhiễu sai dạng L1: to play, playing, is play, Let (thiếu 's; CẤM chia plays/played)."],
        ['en1_m_is_there_q', 'Câu hỏi', 'Hỏi tồn tại Is there a...?', '[Is there] a cat in the box? — Yes, there [is]. (mỏ neo dấu hỏi + a + N số ít).', 'Nhiễu L1: Are there, There is (không đảo ngữ), Have, it is.'],
        ['en1_m_can_you_q', 'Động từ khuyết thiếu', 'Hỏi khả năng Can you + V?', "[Can] you draw a fish? — Yes, I [can] / No, I can't (đục Can hoặc V-bare sau Can).", 'Nhiễu L1: Do you can, Are, to draw, drawing.'],
        ['en1_m_do_you_like', 'Câu hỏi', 'Hỏi sở thích Do you like...?', "[Do] you like football? — Yes, I [do] / No, I don't (đục trợ động từ Do).", 'Nhiễu L1 chuẩn Lớp 1–2: Are, Is, Am, Can (sai trợ động từ với like; CẤM dùng Does/Did).'],
        ['en1_m_want_some', 'Hạn định từ', 'Mong muốn want some + N', 'I want [some] ice cream / milk / water (mỏ neo N không đếm được hoặc N số nhiều khẳng định).', 'Nhiễu sai ngữ pháp: a, an, am, is (KHÔNG nhét much/the nếu cùng hợp).'],
        ['en1_m_prepositions_basic', 'Giới từ', 'Vị trí cơ bản in / on / near & is/are', 'Cài MỎ NEO VẬT LÝ bất biến (The fish is swimming [in] the water / The picture is hanging [on] the wall) HOẶC đục [are] với N số nhiều.', 'Nhiễu sai vật lý/cấu trúc: at, to, for, is (CẤM đề mơ hồ "cat is ___ table" với under/on/in/at).'],
        ['en1_m_how_old', 'Câu hỏi', 'Hỏi tuổi người thân How old', 'How [old] is your mother? — She [is] thirty (cài mỏ neo trả lời tuổi hoặc cấu trúc How old).', 'Nhiễu L1: many, much, are, do (dịch "bao nhiêu tuổi" -> How many).']
      ])
    },
    high: {
      subtitle: 'Lớp 2+ (Starters)',
      unitRange: '5–9 từ',
      forbidden:
        'CẤM Quá khứ đơn (was/were/did/V-ed), Tương lai (will/going to), so sánh hơn/nhất, trạng từ tần suất (always/usually), must/should/have to và mệnh đề because/when/if.',
      topics: expandTierTopics([
        ['en1_h_irregular_plural', 'Danh từ', 'Số nhiều bất quy tắc Starters', 'Pat has six white [mice] / two small [feet] / three happy [children] (mỏ neo số đếm >= 2).', 'Nhiễu quá khái quát L1: mouses, mouse, childs, foots.'],
        ['en1_h_these_those', 'Hạn định từ', 'Chỉ định số nhiều These / Those', '[These] blue books are big (mỏ neo here/are + N số nhiều) hoặc These books [are] big.', 'Nhiễu sai số lượng: This, That, It, is.'],
        ['en1_h_possessive_adj', 'Tính từ', 'Tính từ sở hữu đủ bộ', 'BẮT BUỘC có TIỀN NGỮ rõ giới tính/số lượng: Tom loves [his] pet dog / Anna rides [her] bike.', 'Nhiễu sai hình thái/giới tính: he, him, she (sai chức năng trước N) hoặc sai ngôi so với tiền ngữ.'],
        ['en1_h_object_pronouns', 'Đại từ', 'Đại từ tân ngữ (Object Pronouns)', 'V/Prep + [me / him / her / us / them]: Can you see [me] now? / Ben is playing with [them].', 'Nhiễu sai chức năng cùng ngôi: I, my, mine (cho me) hoặc he, his (cho him) — sai ngữ pháp 100%.'],
        ['en1_h_possessive_pron', 'Đại từ', 'Đại từ sở hữu độc lập mine / yours', 'This is my yellow car; it is [mine]! / Is that red bag [yours]? (đứng độc lập cuối câu).', 'Nhiễu L1: my, me, I (cho mine) hoặc your, you (cho yours).'],
        ['en1_h_there_are', 'Cấu trúc câu', 'Tồn tại số nhiều There are', 'There [are] five books on the desk (mỏ neo số đếm >= 2 hoặc some + N số nhiều).', 'Nhiễu L1: is, am, have, has.'],
        ['en1_h_have_got', 'Động từ', 'Sở hữu Have got / Has got', "[Have] you got a pet? / Anna [hasn't got] a dog (chỉ đục Have/Has hoặc has got).", "Nhiễu L1: Do (trước got), Are, haven't (với ngôi 3 số ít), haves got."],
        ['en1_h_gerund_subject', 'Động từ', 'Danh động từ sau like & làm chủ ngữ', '[Swimming] is fun for children / I like [reading] comic books (đục V-ing).', 'Nhiễu L1 chuẩn Starters: Swim, To swim, Is swim, Are swimming (dịch "Bơi thì vui" -> Swim is fun; CẤM chia quá khứ Swam hay V-s Swims).'],
        ['en1_h_would_like', 'Động từ khuyết thiếu', 'Lời mời lịch sự Would you like', "Would you [like] an orange? — Yes, please! / I'd [like] some juice, please.", 'Nhiễu sai dạng sau Would: liking, to like, wanting, is like (CẤM chia likes/liked).'],
        ['en1_h_prepositions_exclam', 'Giới từ & Cảm thán', 'Giới từ kép & Cảm thán What a', 'Cài mỏ neo cấu trúc: next [to] the lamp, in front [of] the house, HOẶC [What a] good dog you have!', 'Nhiễu sai cấu trúc: in/at/for sau next/in front; What (thiếu a), How a, Which a.']
      ])
    }
  },

  // ==========================================================================
  // CẤP 2: en_level_2 (Junior — Lớp 3–4 / A1 Movers)
  // ==========================================================================
  en_level_2: {
    low: {
      subtitle: 'Lớp 3',
      unitRange: '5–8 từ',
      forbidden:
        "CẤM Quá khứ đơn (was/were/V-ed/did), Tương lai (will/going to), chia -s/-es cho V thường (ngoài has), does/doesn't, so sánh, because, HTHT, bị động, thứ/tháng và trạng từ -ly.",
      topics: expandTierTopics([
        ['en2_l_be_jobs', 'Động từ', 'To be phủ định/nghi vấn & nghề nghiệp', "My father is [a] doctor / Is she [an] artist? Nếu chia phủ định BẮT BUỘC dùng bối cảnh 2 vế tương phản khóa cực tính (VD: He is a doctor. He [isn't] a nurse. HOẶC No, she [isn't] a nurse. She is a teacher.).", "Nhiễu L1: an/a đảo nhau, are/aren't (sai ngôi), am not, do, the (sai giới thiệu nghề); TUYỆT ĐỐI CẤM đặt 'is' làm nhiễu của 'isn't' (hoặc ngược lại) trong câu đơn thiếu ngữ cảnh tương phản."],
        ['en2_l_have_has', 'Động từ', 'Have / Has sở hữu đồ vật & thú cưng', 'My sister [has] two cute cats / Do you [have] a new ruler? (rõ chủ ngữ số ít/nhiều).', 'Nhiễu L1: have (với ngôi 3 số ít), haves, is, having.'],
        ['en2_l_possessive_s', 'Danh từ', "Sở hữu cách cơ bản 's", "Look at Mary! That is [Mary's] new school bag (rõ tên chủ sở hữu ở ngữ cảnh).", "Nhiễu L1: Mary (thiếu 's), bag's Mary, Marys, Mary is."],
        ['en2_l_may_i', 'Động từ khuyết thiếu', 'Xin phép trong lớp May I...?', '[May] I come in, teacher? — Yes, you can / May I [open] the window?', 'Nhiễu L1: Am, Do, to open, opening (CẤM chia V-ed/V-s như opened/opens).'],
        ['en2_l_dont_imperative', 'Câu mệnh lệnh', "Mệnh lệnh phủ định Don't + V", "KHÓA ĐỤC [Don't] đầu câu mệnh lệnh phủ định: [Don't] run in the classroom! / [Don't] open the door during class! (KHÔNG đục động từ thường sau Don't để tránh sinh nhiễu chia thì vượt cấp).", "Nhiễu chuẩn Lớp 3: No, Not, Isn't, Aren't (dịch \"Không chạy\" -> No run; TUYỆT ĐỐI CẤM dùng Doesn't/Didn't hay động từ chia -ed/-s như opened/opens)."],
        ['en2_l_there_any', 'Cấu trúc câu', "There isn't / aren't / Are there any", "[Are there] any chairs in the room? / There aren't [any] pens on the desk.", 'Nhiễu L1: Is there (với N số nhiều), some (trong phủ định/nghi vấn), There have, a.'],
        ['en2_l_what_colour', 'Câu hỏi', 'Hỏi màu sắc What colour is/are', 'What colour [are] your new pens? — They are blue (mỏ neo N số ít vs số nhiều).', 'Nhiễu sai hòa hợp: is, am, do, have.'],
        ['en2_l_would_like_some', 'Động từ khuyết thiếu', 'Mời ăn uống Would you like some', 'Would you like [some] water? — Yes, please! (mỏ neo câu mời lịch sự + N không đếm được).', 'Nhiễu sai ngữ pháp: a, an, many, do.'],
        ['en2_l_pres_cont_wh', 'Thì', 'Hiện tại tiếp diễn phủ định & Wh-', "What [are] the monkeys doing now? / Look! They [aren't] sleeping, they are playing! (nếu chia phủ định BẮT BUỘC có vế tương phản khóa cực tính).", "Nhiễu L1 chuẩn Lớp 3: do, is (sai số nhiều), am, sleep (thiếu -ing; CẤM dùng does/did và CẤM đặt 'are' làm nhiễu của 'aren't' nếu thiếu vế tương phản)."],
        ['en2_l_room_location', 'Giới từ', 'Vị trí phòng & here / there / over there', 'Cài mỏ neo khoảng cách/hướng nhìn rõ ràng: Look at that room! The kitchen is [over there]. / Come [here] and look at this book! (tránh thêm giới từ sai at/to trước here/there).', "Nhiễu sai ngữ pháp 100%: at here, at there, to there, in over there, at over there (TUYỆT ĐỐI CẤM dùng 'in here', 'in there' hay 'on here' làm đáp án nhiễu vì 'in here'/'in there' đúng ngữ pháp tiếng Anh)."]
      ])
    },
    middle: {
      subtitle: 'Lớp 3–4',
      unitRange: '6–10 từ',
      forbidden:
        'CẤM Quá khứ đơn V thường (V-ed/V2/did — chỉ dùng was/were), Tương lai (will/going to), HTHT, QKTD, so sánh hơn/nhất, bị động, If và Câu tường thuật.',
      topics: expandTierTopics([
        ['en2_m_pres_3rd_s', 'Thì', 'Hiện tại đơn ngôi 3 số ít (-s/-es)', 'My mother [works] in a hospital every day (BẮT BUỘC cài mỏ neo every day/usually).', 'Nhiễu L1: work, working, is work, are working (CẤM chia quá khứ worked).'],
        ['en2_m_does_questions', 'Câu hỏi', "Hiện tại đơn với Does / Doesn't", "Where [does] your father work every day? / She loves books, so she [doesn't] watch TV at night (phủ định phải có mỏ neo tương phản).", 'Nhiễu L1: do, is, are, works (chia kép sau does; CẤM dùng did và CẤM đặt does làm nhiễu của doesn\'t trong câu đơn cụt).'],
        ['en2_m_prep_time', 'Giới từ', 'Giới từ thời gian at / on / in', 'Mỏ neo cứng: [at] 6:30, [on] Mondays/Sunday, [in] August/the morning.', "Nhiễu L1: đảo in/on/at sai quy tắc thời gian (in Monday, on August, in 7 o'clock)."],
        ['en2_m_was_were', 'Thì', 'Quá khứ đơn của to be (was / were)', '[Were] you at the beach last summer? / He [was] at home yesterday (mỏ neo yesterday/last).', 'Nhiễu L1 chuẩn Lớp 3–4: Are/Is (sai thì), Was/Were sai ngôi, Do (sai trợ động từ với cụm giới từ; CẤM dùng Did/V-ed).'],
        ['en2_m_weather_like', 'Câu hỏi', 'Hỏi thời tiết quá khứ What was... like?', 'What was the weather [like] last Sunday? — It was sunny and cool.', 'Nhiễu L1: is, look, likes, how (nhầm How is the weather với What... like).'],
        ['en2_m_why_because', 'Liên từ', 'Mệnh đề nguyên nhân Why... Because', 'I like English [because] I want to talk to foreign friends (2 vế nhân-quả rõ chiều).', 'Nhiễu sai logic: so, but, or, what (ngược chiều hoặc sai liên từ).'],
        ['en2_m_but_contrast', 'Liên từ', 'Đối lập khả năng với but', "He can't play the guitar, [but] he can swim very well (2 vế đối lập cực rõ).", 'Nhiễu sai logic: and, so, because, or.'],
        ['en2_m_look_like', 'Cấu trúc câu', 'Ngoại hình be + Adj vs have/has + N', 'My sister [has] long black hair vs My brother [is] tall and strong.', 'Nhiễu L1: is (trước long hair), has (trước tall), have (sai ngôi), are.'],
        ['en2_m_ordinal_floor', 'Số từ & Giới từ', 'Số thứ tự & vị trí tầng / hỏi giá', 'The bookstore is [on] the second floor / How [much] is this blue T-shirt?', 'Nhiễu L1: in/at trước floor, two (số đếm), How many (hỏi giá tiền).'],
        ['en2_m_adverb_ly', 'Trạng từ', 'Trạng từ cách thức đuôi -ly', 'The big lions roar very [loudly] / She dances [beautifully] on stage (bổ nghĩa V thường).', 'Nhiễu L1 chuẩn Lớp 3–4: tính từ gốc (loud/beautiful), loudness, be loud (sai từ loại sau V thường; CẤM dùng so sánh hơn louder).']
      ])
    },
    high: {
      subtitle: 'Lớp 4+ (Movers)',
      unitRange: '7–12 từ',
      forbidden:
        'CẤM Hiện tại hoàn thành (have/has V3), Quá khứ tiếp diễn, Tương lai (will/going to), Câu bị động tổng quát, Điều kiện If, Tường thuật lùi thì và Câu hỏi đuôi.',
      topics: expandTierTopics([
        ['en2_h_past_simple_v', 'Thì', 'Quá khứ đơn động từ thường (Movers)', 'We [went] to the park yesterday afternoon / Did you [see] the panda last week? (mỏ neo yesterday/last).', 'Nhiễu L1: go/goed/going (hoặc saw sau Did).'],
        ['en2_h_comparative', 'Tính từ', 'So sánh hơn tính từ cơ bản', 'Your new house is [bigger] than mine / Maths is [more difficult] than Art (mỏ neo than).', 'Nhiễu L1: big, biggest, more bigger, biger.'],
        ['en2_h_superlative', 'Tính từ', 'So sánh nhất tính từ cơ bản', 'Anna is [the best] singer in my class / Mount Everest is [the highest] mountain (mỏ neo in my class/the world).', 'Nhiễu L1: best (thiếu the), better, goodest, most tall.'],
        ['en2_h_freq_adv_pos', 'Trạng từ', 'Vị trí trạng từ tần suất', 'She [never eats] meat for lunch / He [is always] on time (đục cặp trợ từ/V + trạng từ để kiểm tra vị trí).', 'Nhiễu L1: eats never, always is, never eat (quên -s), is nevering.'],
        ['en2_h_must_had_to', 'Động từ khuyết thiếu', "Bắt buộc must / mustn't / had to", "Yesterday he [had to] draw a whale for homework / You [mustn't] shout in the library.", 'Nhiễu L1: musted, have to (sai thì yesterday), must to, had.'],
        ['en2_h_could_shall', 'Động từ khuyết thiếu', 'Khả năng quá khứ could & Shall I', 'Yesterday, I [could] see three birds in the tree / [Shall] I carry your heavy bag?', 'Nhiễu L1: can (sai thì yesterday), could to, could saw, Am.'],
        ['en2_h_to_v_purpose', 'Động từ', 'Nguyên mẫu chỉ mục đích to + V', 'She went to the shop [to buy] a new toothbrush (mỏ neo hành động + mục đích).', 'Nhiễu L1: for buy, buying, bought, buy.'],
        ['en2_h_how_about_good_at', 'Cấu trúc câu', 'How/What about + V-ing & be good at', 'How about [going] to the cinema today? / Nam is very good [at] swimming.', 'Nhiễu L1: go, to go, goes (sau about); in, on, with (sau good).'],
        ['en2_h_when_past', 'Mệnh đề', 'Mệnh đề thời gian When (quá khứ)', 'When he [got] home yesterday, he ate his dinner (2 hành động nối tiếp trong quá khứ).', 'Nhiễu sai thì: gets, getting, is getting, get.'],
        ['en2_h_rel_who_where', 'Mệnh đề', 'MĐQH nhập môn who / where', 'Vicky is the girl [who] is riding a red bike / That is the park [where] we play football.', 'Nhiễu sai đại từ: which (cho người), what, who she, where in.']
      ])
    }
  },

  // ==========================================================================
  // CẤP 3: en_level_3 (Junior+ — Lớp 5 / A1+ Flyers)
  // ==========================================================================
  en_level_3: {
    low: {
      subtitle: 'Lớp 5 HK1',
      unitRange: '7–11 từ',
      forbidden:
        "CẤM Tương lai (will/going to), should/shouldn't, Hiện tại hoàn thành, Quá khứ tiếp diễn, Bị động, Điều kiện If, Câu hỏi đuôi, Tường thuật và từ vựng HK2 Lớp 5.",
      topics: expandTierTopics([
        ['en3_l_address_prep', 'Giới từ', 'Giới từ địa chỉ at / on / in', 'My friend lives [at] 11 King Street / His school is [on] Tran Hung Dao Street (rõ số nhà vs tên đường).', 'Nhiễu L1: in/on/to sai cấp địa chỉ (in 11 King Street, at Hanoi).'],
        ['en3_l_nationality', 'Câu hỏi', 'Tính cách What... like? vs Quốc tịch', 'Sally comes from America, so she is [American] / What is your new teacher [like]?', 'Nhiễu L1: America (dùng tên nước thay quốc tịch), likes, look, how.'],
        ['en3_l_ving_spelling', 'Động từ', 'Chính tả V-ing sau like / enjoy', 'I enjoy [riding] my bike / He enjoys [swimming] in the pool (kiểm tra bỏ -e / gấp đôi phụ âm).', 'Nhiễu L1: rideing, to ride, ride, swiming.'],
        ['en3_l_would_like_be', 'Mạo từ', 'Nghề tương lai would like to be a/an', 'I would like [to be] an actor / She would like to be [an] artist in the future.', 'Nhiễu L1: be (thiếu to), being, a (trước artist/actor), is.'],
        ['en3_l_ask_way', 'Động từ khuyết thiếu', 'Hỏi đường lịch sự Could you tell me', 'Could you [tell] me the way to the library? / Turn left and go [past] the bakery.', 'Nhiễu L1: to tell, telling, tells (sau Could); of/in (sau the way).'],
        ['en3_l_why_thinks', 'Câu hỏi', 'Lý do sở thích với thinks it is', 'She likes reading books because she [thinks] it is very fun (đồng bộ ngôi 3 số ít).', 'Nhiễu L1: think, thinking, is think, thought.'],
        ['en3_l_whose_q', 'Đại từ', "Hỏi sở hữu Whose & 's độc lập", "[Whose] school bag is this on the desk? — It's [Mary's].", "Nhiễu L1: Who's, Who, What, Mary (thiếu 's)."],
        ['en3_l_was_were_compound', 'Thì', 'Quá khứ was/were với chủ ngữ ghép', '[Were] you and Lily at the zoo yesterday? — Yes, we [were]. (mỏ neo A and B + yesterday).', 'Nhiễu L1: Was (nhìn 1 tên), Did (sai với at the zoo), Are, do.'],
        ['en3_l_past_ed_spelling', 'Thì', 'Chính tả -ed / -ied Quá khứ đơn', 'Yesterday, we [danced] happily / Last night, Lan [studied] English for an hour (mỏ neo yesterday/last).', 'Nhiễu L1: danceed, studyed, dance, studying.'],
        ['en3_l_did_questions', 'Câu hỏi', 'Câu hỏi Quá khứ đơn với Did', 'Did Alex and Mary [go] to the theme park yesterday? / What [did] they do there?', 'Nhiễu L1: went (chia kép sau Did), going, goes, Do.']
      ])
    },
    middle: {
      subtitle: 'Lớp 5 (Flyers)',
      unitRange: '8–13 từ',
      forbidden:
        'CẤM Hiện tại hoàn thành (have/has V3), Quá khứ tiếp diễn, Bị động đầy đủ các thì, Điều kiện loại 1–2–3, Tường thuật, Quá khứ hoàn thành và MĐQH không xác định.',
      topics: expandTierTopics([
        ['en3_m_will_future', 'Thì', "Tương lai đơn will / won't", "Where [will] your family go at Tet next year? / I [won't] stay at home tomorrow (mỏ neo next/tomorrow).", "Nhiễu L1: will to, willn't, did, are (trước V-bare)."],
        ['en3_m_holiday_prep', 'Giới từ', 'Giới từ dịp lễ on Day vs at Festival', 'We will play badminton [on] Sports Day / Families gather [at] Tet (rõ có chữ Day vs lễ hội).', 'Nhiễu L1: in, at (trước Day), on (trước Tet), to.'],
        ['en3_m_how_often', 'Trạng từ', 'Tần suất How often & once / twice', 'She goes swimming [twice] a week / [How often] do you brush your teeth?', 'Nhiễu L1: two times, two, second, How many.'],
        ['en3_m_should_health', 'Động từ khuyết thiếu', "Lời khuyên sức khỏe should / shouldn't", "You have a bad toothache, so you [should] see a dentist / You [shouldn't] eat lots of sweets.", 'Nhiễu L1: should to, shoulds, seeing, are (cài rõ bối cảnh bệnh để chỉ 1 cực đúng).'],
        ['en3_m_irregular_adv', 'Trạng từ', 'Trạng từ bất quy tắc hard / fast / well', 'The farmer worked very [hard] yesterday / Lan sings English songs very [well].', 'Nhiễu L1: hardly (sai nghĩa), fastly, good (sai từ loại sau sings), weller.'],
        ['en3_m_transport_prep', 'Giới từ', 'Phương tiện by + N vs on foot & How far', 'You can get to the museum [by] bus / I walk to school [on] foot / How [far] is it?', 'Nhiễu L1: by a bus, by foot, in foot, How long (hỏi khoảng cách).'],
        ['en3_m_be_going_to', 'Thì', 'Tương lai gần be going to + V', 'We [are going to] visit Phu Quoc Island this summer (mỏ neo this summer/next holiday).', 'Nhiễu L1: going to (thiếu are), are going, will going to, is going to (sai ngôi).'],
        ['en3_m_may_might', 'Động từ khuyết thiếu', 'Phỏng đoán may / might (Flyers)', 'Look at the gray sky! It [might] rain later, so take an umbrella (mỏ neo chưa chắc chắn).', 'Nhiễu L1: might to, mights, raining, did (KHÔNG đặt may và might cùng làm nhiễu nhau).'],
        ['en3_m_sense_verbs', 'Động từ', 'Động từ tri giác + like & make + O + Adj', 'That fresh pizza smells delicious and makes me very [hungry] / That cloud looks [like] a rabbit.', 'Nhiễu L1: hungrily (sai Adv sau make O), hunger, likes, as.'],
        ['en3_m_before_after', 'Mệnh đề', 'Mệnh đề thời gian before / after (quá khứ)', 'I finished my homework [before] I played football outside (rõ trình tự việc 1 rồi mới việc 2).', 'Nhiễu sai trình tự/dạng: after (ngược nghĩa), whening, during, so.']
      ])
    },
    high: {
      subtitle: 'Lớp 5→6',
      unitRange: '9–14 từ',
      forbidden:
        'CẤM Bị động tổng quát các thì (chỉ dùng cụm cố định be made of), Điều kiện loại 2–3, Tường thuật lùi thì, Quá khứ hoàn thành, HTHT tiếp diễn và động từ đổi nghĩa.',
      topics: expandTierTopics([
        ['en3_h_past_cont_when', 'Thì', 'Quá khứ tiếp diễn cắt ngang (Flyers)', 'I [was walking] down the street when I suddenly saw my old teacher (mỏ neo when + V2).', 'Nhiễu L1: walk, am walking, were walking (sai ngôi), walked.'],
        ['en3_h_pres_perf_intro', 'Thì', 'HTHT nhập môn (ever / just / yet)', 'Have you ever [been] to the circus in Hanoi? / She has just [finished] her lunch.', 'Nhiễu L1: went, be, was, finish (dùng V1/V2 thay V3 sau Have/Has).'],
        ['en3_h_zero_cond', 'Mệnh đề', 'Câu điều kiện loại 0 (Sự thật/thói quen)', 'If you heat ice, it [melts] / If it [is] sunny on Sundays, we always go swimming.', 'Nhiễu L1: melted, will melt (nếu câu có always/sự thật khoa học), melting, are.'],
        ['en3_h_tag_q_basic', 'Câu hỏi', 'Câu hỏi đuôi cơ bản (to be / can)', "That red bicycle is very fast, [isn't it]? / Your brother can swim well, [can't he]?", "Nhiễu L1: is it (cùng cực), isn't bicycle, no, doesn't it."],
        ['en3_h_so_vs_because', 'Liên từ', 'Phân biệt so (kết quả) và because (lý do)', 'I did not want to walk in the rain, [so] I took the bus (rõ chiều nguyên nhân -> kết quả).', 'Nhiễu sai logic: because, but, although, or.'],
        ['en3_h_be_made_of', 'Cụm cố định', 'Cấu trúc chất liệu be made of', 'That small toy boat on the shelf is [made of] wood (mỏ neo vật + chất liệu).', 'Nhiễu L1: make of, made by, made with, making of.'],
        ['en3_h_long_adj_comp', 'Tính từ', 'So sánh hơn/nhất tính từ dài', "Our summer trip was [more exciting] than last year's / This is [the most] interesting book here.", 'Nhiễu L1: excitinger, most exciting (thiếu the / sai với than), more excited, excitingest.'],
        ['en3_h_shall_we', 'Động từ khuyết thiếu', 'Đề xuất với Shall we + V', '[Shall] we have a picnic in the park tomorrow? (mỏ neo dấu hỏi + we + V-bare).', "Nhiễu sai ngữ pháp 100%: Are, Is, Have, Shall to (TUYỆT ĐỐI CẤM dùng 'Will' hay 'Do' làm nhiễu vì đều tạo câu hỏi đúng ngữ pháp)."],
        ['en3_h_quant_much_many', 'Hạn định từ', 'Lượng từ much / many / a lot of', 'There is not [much] milk left in the fridge / How [many] apples are in the basket?', 'Nhiễu L1: many (cho N không đếm được), much (cho N số nhiều), a lots of, few.'],
        ['en3_h_indef_pronouns', 'Đại từ', 'Đại từ bất định + Động từ số ít', 'Everyone in my class [likes] the new English teacher / Nobody [knows] the secret answer.', 'Nhiễu L1: like (chia số nhiều), liking, are liking, know.']
      ])
    }
  },

  // ==========================================================================
  // CẤP 4: en_level_4 (Discovery — Lớp 6–7 / A2 KET / IELTS 3.0–4.0)
  // ==========================================================================
  en_level_4: {
    low: {
      subtitle: 'Lớp 6 (IELTS 3.0)',
      unitRange: '8–12 từ',
      forbidden:
        'CẤM So sánh nhất tính từ dài (Lớp 6 chỉ dùng tính từ ngắn), Although/Though/However, HTHT, QKTD, Bị động, Tường thuật, Điều kiện loại 2–3, MĐQH và Idioms/từ B1–B2.',
      topics: expandTierTopics([
        ['en4_l_pres_simple_cont', 'Thì', 'Hiện tại đơn vs Hiện tại tiếp diễn', 'Look! The children [are swimming] in the pool now vs They [swim] every Sunday (BẮT BUỘC mỏ neo thời gian).', 'Nhiễu sai thì: swim, swims, is swimming (sai ngôi), swam.'],
        ['en4_l_possessive_s_pl', 'Danh từ', "Sở hữu cách số ít 's & số nhiều s'", "My [parents'] bedroom is next to the kitchen / That is the [teacher's] notebook.", "Nhiễu L1: parents's, parents, parent's (khi câu nói cả bố và mẹ), parent."],
        ['en4_l_prepositions_place', 'Giới từ', 'Giới từ vị trí Lớp 6 (khóa mỏ neo)', 'BẮT BUỘC cài mỏ neo cấu trúc: [between] the sofa and the desk / in front [of] the school / next [to] the bank.', 'Nhiễu sai cấu trúc: among, in, on, at (chỉ 1 giới từ đúng khung cấu trúc).'],
        ['en4_l_comp_short_long', 'Tính từ', 'So sánh hơn tính từ ngắn & dài', 'Life in the city is [more expensive] than in the village / This street is [noisier] than that one (mỏ neo than).', 'Nhiễu L1: expensiver, most expensive, more noisier, noisy.'],
        ['en4_l_count_some_any', 'Danh từ', 'Đếm được/không đếm được & some/any', 'We do not have [any] homework tonight / There is [some] fresh fruit on the plate (rõ khẳng định vs phủ định).', 'Nhiễu L1: some (trong phủ định), a/an (trước homework), many (trước homework), homeworks.'],
        ['en4_l_must_should', 'Động từ khuyết thiếu', "Must / Mustn't & Should / Shouldn't", "It is against the rules! You [mustn't] litter in the national park / You [should] drink more water.", "Nhiễu L1: mustn't to, don't must, shoulds, must (ngược cực với bối cảnh)."],
        ['en4_l_conj_and_but_so', 'Liên từ', 'Liên từ kết hợp and / but / so', 'I studied very hard, [so] I passed the English test (2 vế nhân-quả hoặc tương phản tuyệt đối rõ).', 'Nhiễu sai logic: because, but, or, although.'],
        ['en4_l_possessive_pron', 'Đại từ', 'Tính từ sở hữu vs Đại từ sở hữu', 'That blue umbrella is not my umbrella; Anna left it here, so it is [hers] (BẮT BUỘC có tiền ngữ tên riêng).', "Nhiễu L1: her, her's, she, him."],
        ['en4_l_articles_basic', 'Mạo từ', 'Mạo từ a / an / the cơ bản', 'I bought a comic book yesterday, and [the] book is very funny / [The] Earth moves around the Sun.', 'Nhiễu L1: a (khi nhắc lại lần 2), an, these, those.'],
        ['en4_l_cond1_short_sup', 'Mệnh đề & Tính từ', 'Điều kiện loại 1 & So sánh nhất Adj ngắn', 'If we [plant] more trees, the air will be greener / Nam is [the tallest] boy in class 6A.', 'Nhiễu L1: will plant (dư will trong vế If), planted, taller, tallest (thiếu the).']
      ])
    },
    middle: {
      subtitle: 'Lớp 6–7 (A2 · 3.5)',
      unitRange: '9–14 từ',
      forbidden:
        'CẤM Câu bị động, Câu tường thuật lùi thì, Hiện tại hoàn thành (chưa học chính thức Lớp 7), QKHT, Điều kiện loại 2–3, MĐQH, used to, Idioms và từ vựng B1–B2.',
      topics: expandTierTopics([
        ['en4_m_verbs_liking', 'Động từ', 'Động từ chỉ sở thích + V-ing', 'My brother enjoys [building] small models in his free time / She dislikes [waking] up early.', 'Nhiễu L1: to build, build, builds, built.'],
        ['en4_m_linking_verbs', 'Cấu trúc câu', 'Câu đơn & Động từ nối look/feel/seem + Adj', 'Those fresh flowers in the garden look very [beautiful] / The soup tastes [delicious].', 'Nhiễu L1: beautifully (sai Adv sau look), beauty, more beautifully, beautify.'],
        ['en4_m_as_different_from', 'So sánh', 'So sánh like, different from, (not) as...as', 'Folk music is quite [different from] pop music / This bag is not as [heavy] as yours.', "Nhiễu L1 sai ngữ pháp: different with, different of, different at, heavier (trong as...as), same from (TUYỆT ĐỐI CẤM dùng 'different to' vì đúng trong Tiếng Anh–Anh)."],
        ['en4_m_lots_of', 'Hạn định từ', 'Lượng từ a lot of / lots of', 'We need [lots of] fresh vegetables for this soup / She drinks [a lot of] water daily.', 'Nhiễu L1: a lots of, lot of, many (trước water), much (trước vegetables).'],
        ['en4_m_prep_in_on_at', 'Giới từ', 'Hệ thống in / on / at nơi chốn & thời gian', 'The school library is [on] the third floor / Our festival starts [at] 8 a.m. [in] May.', 'Nhiễu L1: in the third floor, on May, at the morning, to.'],
        ['en4_m_it_distance', 'Đại từ', 'Chủ ngữ giả It chỉ khoảng cách', '[It is] about two kilometres from my house to school (mỏ neo from A to B + đơn vị khoảng cách).', 'Nhiễu L1: There is, That are, It has, There are.'],
        ['en4_m_although_however', 'Liên từ', 'Nhượng bộ Although vs However', '[Although] the film was very long, we enjoyed it (CẤM đặt Though chung nhiễu với Although; chấm phẩy/chấm cho However).', 'Nhiễu L1: However (sai dấu câu đầu câu nối phẩy), Because (ngược nghĩa), So, But.'],
        ['en4_m_yes_no_multi_aux', 'Câu hỏi', 'Câu hỏi Yes/No đa trợ động từ', '[Did] you join the lantern festival yesterday? / [Are] they watching a cartoon now?', 'Nhiễu L1: Were (với join), Do (sai thì yesterday), Does, Have.'],
        ['en4_m_pres_cont_trend', 'Thì', 'Hiện tại tiếp diễn xu hướng (these days)', 'Many families [are using] solar panels at home these days (mỏ neo these days/currently).', 'Nhiễu L1: using (thiếu are), is using (sai ngôi), used, use (sai mỏ neo xu hướng hiện tại).'],
        ['en4_m_the_countries', 'Mạo từ', 'Mạo từ the với tên quốc gia hợp chủng', 'New Zealand is much smaller than [the] United States / My aunt lives in [the] UK.', 'Nhiễu L1: a, an, this, these (chỉ đục the trước UK/USA/Philippines).']
      ])
    },
    high: {
      subtitle: 'Lớp 7–8 (KET A · 4.0)',
      unitRange: '10–15 từ',
      forbidden:
        'CẤM Quá khứ hoàn thành (had V3), Điều kiện loại 2–3, Tường thuật lùi thì, Bị động với modal/hoàn thành, MĐQH không xác định, Đảo ngữ, Câu chẻ và từ học thuật B2–C1.',
      topics: expandTierTopics([
        ['en4_h_passive_simple', 'Bị động', 'Bị động Hiện tại đơn & Quá khứ đơn (KET)', 'That old stone bridge [was built] over fifty years ago / Rice [is grown] in Vietnam (mỏ neo vật + mốc thời gian).', 'Nhiễu L1: built (thiếu was), was build, were built (sai số ít), builds.'],
        ['en4_h_pres_perf_since_for', 'Thì', 'HTHT với for / since / already / yet', 'My family [has lived] in this town since 2018 / She has studied French [for] three years (mỏ neo since/for).', 'Nhiễu L1: lives, lived, have lived (sai ngôi), since (đảo for/since).'],
        ['en4_h_past_cont_while', 'Thì', 'Quá khứ tiếp diễn song song (While)', 'While my father [was cooking] dinner, my sister was studying in her room (mỏ neo While + was/were V-ing).', 'Nhiễu L1: cooked, were cooking (sai ngôi), is cooking, cooking.'],
        ['en4_h_have_to_must', 'Động từ khuyết thiếu', "Don't have to vs Mustn't", "Tomorrow is Sunday, so we [don't have to] wear school uniforms (mỏ neo không bắt buộc ≠ bị cấm).", "Nhiễu L1: mustn't (ngược nghĩa cấm đoán), haven't to, doesn't have to, must."],
        ['en4_h_used_to', 'Động từ', 'Thói quen quá khứ used to + V', "My grandfather [used to] walk five kilometres to school / I didn't [use to] like coffee.", "Nhiễu L1: use to (ở khẳng định), used to walking, didn't used to, was used to."],
        ['en4_h_comp_adverbs', 'Trạng từ', 'So sánh hơn của trạng từ', 'She speaks English much [more fluently] than her younger brother (bổ nghĩa V thường + mỏ neo than).', 'Nhiễu L1: more fluent (sai Adj), fluentlier, most fluently, fluently.'],
        ['en4_h_double_object', 'Động từ', 'Động từ hai tân ngữ (to / for)', 'My uncle bought a nice new dictionary [for] me / She sent a postcard [to] her friend.', 'Nhiễu L1: to (sau buy/make), for (sau send/give), with, at.'],
        ['en4_h_few_little_enough', 'Hạn định từ', 'Lượng từ a few / a little / enough', 'We only have [a little] sugar left in the jar / There are [a few] eggs in the basket.', 'Nhiễu L1: a few (cho sugar), a little (cho eggs), many (cho sugar), enough (sai vị trí).'],
        ['en4_h_adj_ed_ing', 'Tính từ', 'Tính từ phân từ -ed và -ing (KET)', 'The students felt really [excited] about the trip vs The camping trip was very [exciting].', 'Nhiễu L1: đảo -ed và -ing (felt exciting / an excited trip), excite, excitement.'],
        ['en4_h_rel_who_which', 'Mệnh đề', 'MĐQH xác định nhập môn who / which', 'That is the friendly tour guide [who] helped our family / This is the camera [which] I bought.', 'Nhiễu L1: which (cho người), who (cho vật), what, whose (khi sau là V).']
      ])
    }
  },

  // ==========================================================================
  // CẤP 5: en_level_5 (Discovery+ — Lớp 8–9 / A2+ / Thi vào 10 / IELTS 3.8–4.8)
  // ==========================================================================
  en_level_5: {
    low: {
      subtitle: 'Lớp 8 (IELTS 3.8)',
      unitRange: '10–15 từ',
      forbidden:
        'CẤM So sánh kép (The more..., the more...), Câu ước Wish, MĐQH không xác định, Điều kiện loại 2–3, QKHT, suggest that + V-bare, Đảo ngữ, Mệnh đề phân từ và từ B2.',
      topics: expandTierTopics([
        ['en5_l_verbs_gerund_only', 'Động từ', 'Động từ yêu/ghét chỉ đi với V-ing', 'Many teenagers detest [washing] the dishes / Do you fancy [going] cycling this afternoon?', 'Nhiễu L1: to wash, wash, washed, washes.'],
        ['en5_l_conjunctive_adv', 'Liên từ', 'Trạng từ liên kết however / therefore / otherwise', 'You must review your notes carefully; [otherwise], you will fail the test (mỏ neo dấu chấm phẩy + phẩy).', 'Nhiễu sai logic: therefore, however, although, so.'],
        ['en5_l_zero_article', 'Mạo từ', 'Mạo từ xác định vs không mạo từ (gõ được)', 'ĐỐI CHIẾU gõ được trong FillBlank (CẤM dùng Ø làm targetWord): đục [the] ở danh từ xác định kế bên danh từ khái quát (VD: People love sticky rice, and [the] sticky rice in this village is famous) HOẶC đục danh từ sạch sau by ([by] bus).', 'Nhiễu L1: a, an, these, those (sai với danh từ không đếm được đã xác định).'],
        ['en5_l_wh_quant_q', 'Câu hỏi', 'Câu hỏi Wh- với N đếm được/không đếm được', 'How [many] ethnic groups live in the northern mountains? / How [much] information do we need?', 'Nhiễu L1: much (trước ethnic groups), many (trước information), far, often.'],
        ['en5_l_time_clause_no_will', 'Mệnh đề', 'Mệnh đề thời gian tương lai (CẤM will)', 'I will call you as soon as the train [arrives] / Wait here until the rain [stops].', 'Nhiễu L1: will arrive (dư will trong vế as soon as), arrived, arriving, arrive (quên -s).'],
        ['en5_l_pres_timetable', 'Thì', 'Hiện tại đơn chỉ lịch trình tương lai', "The new shopping centre [opens] at nine o'clock tomorrow morning (mỏ neo giờ cố định lịch trình).", 'Nhiễu L1: open (quên -s), opening, opened, is open to.'],
        ['en5_l_past_cont_time', 'Thì', 'Quá khứ tiếp diễn tại mốc giờ cụ thể', 'At 7 p.m. yesterday, the heavy storm [was hitting] the coast (mỏ neo giờ cụ thể + yesterday).', 'Nhiễu L1: hit, hits, were hitting (sai ngôi), is hitting.'],
        ['en5_l_prep_future_in', 'Giới từ', 'Giới từ thời gian in / by / until / opposite', 'The online meeting will start [in] fifteen minutes / Please finish this report [by] Friday.', 'Nhiễu L1: after (cho 15 phút nữa), at, on, during.'],
        ['en5_l_reported_stmt', 'Tường thuật', 'Câu tường thuật câu kể (Lùi thì)', 'He told me that robots [would] help teachers in the future / She [told] me she was tired.', 'Nhiễu L1: will (quên lùi thì), said me, told that, can.'],
        ['en5_l_reported_q', 'Tường thuật', 'Câu tường thuật câu hỏi (Không đảo ngữ)', 'She asked me where I [lived] last year / He asked me [if] I liked traditional music.', 'Nhiễu L1: did I live (giữ đảo ngữ), live (quên lùi thì), that (trong câu hỏi Yes/No), what.']
      ])
    },
    middle: {
      subtitle: 'Lớp 8–9 (Vào 10 · 4.2)',
      unitRange: '12–17 từ',
      forbidden:
        'CẤM Điều kiện loại 3 & Hỗn hợp, Đảo ngữ, Mệnh đề phân từ rút gọn (V-ing/Having V3), Bị động kép (is said to have), Câu chẻ, Tương lai hoàn thành và từ học thuật B2–C1.',
      topics: expandTierTopics([
        ['en5_m_wh_to_v', 'Động từ', 'Từ để hỏi + to V & Phrasal verbs cơ bản', 'The artisan showed us how [to make] a lantern / We should cut [down on] plastic waste.', 'Nhiễu L1: making, make, why to make, up with.'],
        ['en5_m_double_comp', 'So sánh', 'So sánh kép The more..., the more...', 'The more crowded the city becomes, [the more polluted] the air is (đục cụm so sánh vế 2 hoặc [the] + comp).', 'Nhiễu L1: more polluted (thiếu the), the most polluted, the polluted, polluted more.'],
        ['en5_m_cond1_modals', 'Mệnh đề', 'Động từ khuyết thiếu trong ĐK loại 1', 'If you want to stay healthy, you [should] sleep eight hours nightly (mỏ neo vế If chia HTĐ + lời khuyên).', "Nhiễu L1: would (nhầm ĐK loại 2), should to, slept, mustn't (ngược nghĩa)."],
        ['en5_m_wish_present', 'Giả định', 'Câu ước Wish + Quá khứ đơn (trái hiện tại)', 'Many ninth-grade students wish they [had] more free time now (mỏ neo now/trái hiện tại).', 'Nhiễu L1: have, will have, can have, having.'],
        ['en5_m_pres_perf_vs_past', 'Thì', 'Hiện tại hoàn thành vs Quá khứ đơn', 'Since last summer, our school [has organized] three clean-up events (mỏ neo Since/so far vs ago/in 2022).', 'Nhiễu L1: organized, have organized (sai ngôi), organizes, is organizing.'],
        ['en5_m_v_to_v_vs_ving', 'Động từ', 'Phân loại V + to V và V + V-ing', 'You should avoid [using] single-use plastic bags / They decided [to plant] fifty trees.', 'Nhiễu L1: to use (sau avoid), use, used, planting (sau decide).'],
        ['en5_m_rel_defining', 'Mệnh đề', 'MĐQH xác định who / which / whose', 'That is the talented student [whose] science project won the national prize (mỏ neo danh từ sở hữu ngay sau).', 'Nhiễu L1: who, which, what, whom.'],
        ['en5_m_rel_non_defining', 'Mệnh đề', 'MĐQH không xác định (CẤM that sau phẩy)', 'Ha Long Bay, [which] is a famous natural wonder, attracts millions yearly (mỏ neo 2 dấu phẩy).', 'Nhiễu L1: that (cấm sau dấu phẩy), what, who (cho vật), where (khi sau là is).'],
        ['en5_m_suggest_that', 'Động từ', 'Suggest / Recommend + V-ing / that S + V-bare', 'The expert recommended that teenagers [limit] screen time / She suggested [visiting] the museum.', 'Nhiễu L1: to limit, limits (sai ngôi sau that), limiting (sai sau that S), limited.'],
        ['en5_m_result_concession', 'Mệnh đề', 'So/Such... that & Although vs Despite', 'It was [such] a difficult exam that few finished early / [Despite] the heavy rain, they went out.', 'Nhiễu L1: so (trước a difficult exam), too, Although (trước cụm danh từ), Because of (ngược nghĩa).']
      ])
    },
    high: {
      subtitle: 'Lớp 9→10 (4.5–4.8)',
      unitRange: '13–18 từ',
      forbidden:
        'CẤM Điều kiện hỗn hợp, Đảo ngữ phủ định (Not only did...), Mệnh đề phân từ hoàn thành (Having V3), Câu chẻ phức tạp, Tương lai hoàn thành tiếp diễn và từ C1–C2.',
      topics: expandTierTopics([
        ['en5_h_passive_perf_cont', 'Bị động', 'Bị động HTHT & Hiện tại tiếp diễn', 'A modern metro line [is being built] across the city right now (mỏ neo right now + vật chịu tác động).', 'Nhiễu L1: is building (chủ động), has built, is been built, are being built.'],
        ['en5_h_cond2', 'Mệnh đề', 'Câu điều kiện loại 2 (giả định hiện tại)', 'If I [were] a bit taller, I would join the school basketball team (mỏ neo vế chính would + V-bare).', 'Nhiễu L1: am, will be, would be (dư would trong vế If), have been.'],
        ['en5_h_past_perfect', 'Thì', 'Quá khứ hoàn thành (by the time / before)', 'By the time we arrived at the station, the express train [had left] (mỏ neo By the time + V2).', 'Nhiễu L1: left, has left, was leaving, leaves.'],
        ['en5_h_get_used_to', 'Động từ', 'Used to + V vs Be/Get used to + V-ing', 'After moving to London, she is getting used to [driving] on the left (mỏ neo getting/be used to).', 'Nhiễu L1: drive (V-bare sau to), drove, drives, to drive.'],
        ['en5_h_tag_q_adv', 'Câu hỏi', "Câu hỏi đuôi nâng cao (I am / Let's / nobody)", "Nobody in our village has heard that news, [have they]? / I am late today, [aren't I]?", "Nhiễu L1: haven't they (phủ định kép sau nobody), has he, amn't I, isn't it."],
        ['en5_h_too_enough', 'Cấu trúc câu', 'Too... to vs Adj + enough / enough + N', 'The young boy is not strong [enough] to lift that heavy box alone (kiểm tra vị trí Adj + enough).', 'Nhiễu L1: too (sai cấu trúc phủ định/vị trí), very, so, much.'],
        ['en5_h_spend_it_takes', 'Cấu trúc câu', 'Spend + V-ing vs It takes + to V', 'It usually takes me thirty minutes [to cycle] to school / He spends two hours [reading] daily.', 'Nhiễu L1: cycling (sau It takes), cycle, to read (sau spend), read.'],
        ['en5_h_sva_number_of', 'Hòa hợp', 'Hòa hợp Chủ–Vị (The number of / Neither...nor)', 'The number of international tourists visiting Hoi An [has] increased sharply this year (mỏ neo The number of + V ít).', 'Nhiễu L1: have (bị hút theo tourists), are, were, having.'],
        ['en5_h_adj_verb_prep', 'Giới từ', 'Tính từ & Động từ + Giới từ cố định', 'Every citizen is responsible [for] keeping the environment clean / She succeeded [in] passing the exam.', 'Nhiễu L1: about, with, of, to (dịch giới từ theo tiếng Việt).'],
        ['en5_h_verb_meaning_shift', 'Động từ', 'Động từ đổi nghĩa stop / remember / forget', 'Please remember [to lock] the front door before leaving (nhiệm vụ chưa làm) vs I remember [locking] it (đã làm).', 'Nhiễu L1: locking (sai sắc thái nhắc nhở), lock, locked, locks.']
      ])
    }
  }
};