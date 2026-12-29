// ============================================================================
// FILE: src/engines/pedagogy/enSyllabusAcademic.js
// NGUỒN GỐC: Tầng 3 (Engines/Pedagogy) — Ma trận Giáo trình Tiếng Anh Học thuật
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 29/12/2026 - 23:50 (GMT+7)
// NHIỆM VỤ: Lưu trữ chuẩn hóa 12 bậc kiến thức (en_level_6 -> en_level_9 x
//           low / middle / high) gồm đúng 120 chuyên đề ngữ pháp cốt lõi
//           (10 chuyên đề/bậc) biên dịch 1:1 từ chương trình GDPT 2018
//           (Global Success Lớp 10–12, ma trận THPT 2025–2026), Cambridge
//           English Grammar Profile (B1 PET -> B2 FCE -> C1 CAE -> C2 CPE)
//           và tiêu chí IELTS Academic GRA (Band 3.5 -> 8.5+):
//           1. Kiến trúc Nén Tuple + Runtime Expander giữ sạch trần < 650 dòng,
//              0 import (Lá thuần Cycle-free DAG), 1 named export duy nhất
//              `EN_SYLLABUS_ACADEMIC` (0 export default thừa, sạch Knip/tsc/Radar).
//           2. Tích hợp Tường lửa Sư phạm Lớp 2 (`report2.md` & `report3.md`):
//              - Hóa giải chuyên đề `en8_m_transitive_verbs` để luôn gõ được
//                ngoại động từ thực (`discuss/address/mention`), CẤM `Ø` làm targetWord.
//              - Tách dấu câu `; ,` ra ngoài `[__________]` (`en8_l_sentence_boundaries`)
//                và khóa `targetWord` gọn `1–3` từ (tối đa `4` từ đảo ngữ) chuẩn gõ phím.
//              - Khóa mỏ neo bối cảnh/thời gian và cấm cặp đồng nghĩa trên toàn bộ 120 chuyên đề.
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
 * Kho giáo trình Tiếng Anh 4 cấp học thuật (`en_level_6` -> `en_level_9`):
 * 12 bậc x 10 chuyên đề = 120 chuyên đề ngữ pháp cốt lõi không trùng lặp.
 *
 * @type {Record<string, SyllabusLevelTiers>}
 */
export const EN_SYLLABUS_ACADEMIC = {
  // ==========================================================================
  // CẤP 6: en_level_6 (Pre-IELTS — Lớp 10 / B1 / IELTS 3.5–5.0)
  // ==========================================================================
  en_level_6: {
    low: {
      subtitle: 'IELTS 3.5–4.0',
      unitRange: '11–16 từ',
      forbidden:
        'CẤM HTHT tiếp diễn, QKHT, Điều kiện loại 3 & Hỗn hợp, Mệnh đề phân từ rút gọn, Câu chẻ, Đảo ngữ, Câu sai khiến (have sth done), Modal suy luận quá khứ (must have V3) và từ học thuật B2–C1.',
      topics: expandTierTopics([
        ['en6_l_stative_verbs', 'Động từ', 'Hiện tại đơn vs Tiếp diễn & Stative Verbs', 'Stative verbs (belong/know/believe/seem) KHÔNG chia tiếp diễn: This ancient house [belongs] to a local family.', 'Nhiễu L1: is belonging, belong (quên -s), belonging, belonged.'],
        ['en6_l_will_vs_going_to', 'Thì', 'Tương lai will vs be going to (bằng chứng)', 'Mỏ neo bằng chứng thị giác: Look at those dark clouds; it [is going to] rain heavily soon.', 'Nhiễu L1: going to (thiếu is), is going, will going to, rained.'],
        ['en6_l_passive_simple_modals', 'Bị động', 'Bị động các thì đơn & bỏ by + agent', 'Millions of plastic bottles [are recycled] by factories every year / The bridge [will be] opened soon.', 'Nhiễu L1: recycle (chủ động), is recycled (sai số), are recycling, recycled.'],
        ['en6_l_fanboys_compound', 'Câu ghép', 'Câu ghép FANBOYS & chống Comma Splice', 'Mỏ neo dấu phẩy + 2 vế tương phản rõ: He practiced piano every evening, [yet] he still felt nervous.', 'Nhiễu L1: so (sai chiều đối lập), because, for, and.'],
        ['en6_l_to_vs_bare_inf', 'Động từ', 'To-infinitive vs Bare infinitive (make / let)', 'Her inspiring speech made the whole audience [feel] deeply moved / They expect us [to join] early.', 'Nhiễu L1: to feel (sau make), feeling, felt, feels.'],
        ['en6_l_past_cont_when', 'Thì', 'Quá khứ đơn vs Quá khứ tiếp diễn (when / while)', 'The volunteers [were cleaning] the local park when a sudden storm started (mỏ neo when + V2).', 'Nhiễu L1: cleaned, was cleaning (sai số), are cleaning, cleaning.'],
        ['en6_l_pres_perf_modern', 'Thì', 'Hiện tại hoàn thành tác động hiện tại', 'Modern smartphones [have changed] the way young people communicate today (mỏ neo hiện tại + kết quả kéo dài).', 'Nhiễu L1: has changed (sai số), changing, changed (khi có since/recently), have change.'],
        ['en6_l_few_a_few_little', 'Hạn định từ', 'Lượng từ few / a few / little / a little', 'Mỏ neo cực tính: Unfortunately, very [few] local residents attended the cleanup meeting last night.', 'Nhiễu L1: little (cho N đếm được), a little, much, a few (sai với very).'],
        ['en6_l_sing_count_det', 'Mạo từ', 'Bắt buộc hạn định từ trước N đếm được số ít', 'Every young graduate hopes to find [a] stable job after university / She gave me [an] honest answer.', 'Nhiễu L1: an/a đảo nhau, these (sai số), many, some (trước N đếm được số ít).'],
        ['en6_l_adv_order_mpt', 'Cấu trúc câu', 'Trật tự trạng ngữ Manner – Place – Time', 'Không chen trạng ngữ giữa V và O: The students performed the folk dance [gracefully] on stage yesterday (hoặc đục cặp 2 từ [on stage]).', 'Nhiễu L1: graceful (Adj thay Adv), grace, more graceful, gracefully the dance.']
      ])
    },
    middle: {
      subtitle: 'IELTS 4.0–4.5 (PET)',
      unitRange: '13–18 từ',
      forbidden:
        'CẤM Điều kiện loại 3 & Hỗn hợp, QKHT tiếp diễn, Tương lai tiếp diễn/hoàn thành, Mệnh đề phân từ rút gọn, Đảo ngữ, Giả định thức, Bị động kép và từ B2+ hiếm gặp.',
      topics: expandTierTopics([
        ['en6_m_gerund_subj_prep', 'Động từ', 'Danh động từ làm chủ ngữ & sau giới từ', '[Learning] a foreign language early opens up many career opportunities / She left without [saying] goodbye.', 'Nhiễu L1: Learn, Learned, Learns, To learning.'],
        ['en6_m_passive_modals', 'Bị động', 'Bị động với động từ khuyết thiếu', 'Equal educational opportunities [must be provided] for both boys and girls nationwide (mỏ neo vật + modal).', 'Nhiễu L1: must provided, must be provide, must are provided, must providing.'],
        ['en6_m_one_of_superlative', 'Tính từ', 'So sánh nhấn mạnh & one of the + superlative', 'Vietnam has become one of the fastest-growing [economies] in the region / It is [much] faster than before.', 'Nhiễu L1: economy (quên số nhiều sau one of the), very (trước comp), economic, most fast.'],
        ['en6_m_rel_def_nondef', 'Mệnh đề', 'Phân biệt MĐQH Xác định & Không xác định', 'Blended learning, [which] combines online resources and classroom study, is popular (mỏ neo 2 dấu phẩy).', 'Nhiễu L1: that (cấm sau phẩy), what, who, where.'],
        ['en6_m_reported_b1', 'Tường thuật', 'Tường thuật chuẩn B1 (Lùi thì & đổi trạng từ)', 'The scientist warned that urban air pollution [had reached] a dangerous level (mỏ neo warned quá khứ).', 'Nhiễu L1: has reached, reaches, had reach, reaching.'],
        ['en6_m_cond1_vs_cond2', 'Mệnh đề', 'Đối chiếu Điều kiện loại 1 và loại 2', 'If tourists [respected] local wildlife more, ecotourism would protect the forest better (mỏ neo would + V).', 'Nhiễu L1: respect (loại 1 lệch would), will respect, would respect, respecting.'],
        ['en6_m_indirect_questions', 'Câu hỏi', 'Câu hỏi gián tiếp & Câu hỏi lồng (Không đảo ngữ)', 'Could you kindly tell me what time the national museum [closes] on Sundays? (trật tự S + V bình thường).', 'Nhiễu L1: does it close, close (quên -s), is close, did close.'],
        ['en6_m_neednt_mustnt', 'Động từ khuyết thiếu', 'Nghĩa vụ, Cấm đoán & Không cần (needn\'t)', 'Local visitors [needn\'t] pay an entrance fee today because the gallery is free (mỏ neo free -> không cần).', 'Nhiễu L1: mustn\'t (cấm đoán), needn\'t to, haven\'t, don\'t must.'],
        ['en6_m_reflexive_reciprocal', 'Đại từ', 'Đại từ phản thân vs Tương hỗ (each other)', 'Good teammates always listen to and support [each other] during challenging group projects (hành động qua lại).', 'Nhiễu L1: themselves (tự hỗ trợ mình), them, themself, ourselves.'],
        ['en6_m_subord_purpose_contrast', 'Liên từ', 'Liên từ Lý do, Mục đích (so that) & Tương phản', 'The tour guide spoke slowly [so that] every foreign visitor could understand clearly (mỏ neo + S + could V).', 'Nhiễu L1: in order to (trước S+V), because of, despite, so to.']
      ])
    },
    high: {
      subtitle: 'IELTS 4.5–5.0',
      unitRange: '14–20 từ',
      forbidden:
        'CẤM Điều kiện hỗn hợp, Đảo ngữ (phủ định hoặc điều kiện), Câu chẻ, Mệnh đề phân từ hoàn thành (Having V3), Tương lai hoàn thành tiếp diễn, Danh từ hóa C1 và Phép tỉnh lược nâng cao.',
      topics: expandTierTopics([
        ['en6_h_pres_perf_cont', 'Thì', 'Hiện tại hoàn thành tiếp diễn (B1 Core)', 'She [has been studying] academic writing for nearly six months now (mỏ neo for + khoảng + now).', 'Nhiễu L1: is studying, has studying, have been studying, studied.'],
        ['en6_h_past_perf_adv', 'Thì', 'Quá khứ hoàn thành với already / just / never', 'Before moving to Hanoi for university, he [had never seen] such heavy rush-hour traffic (mỏ neo Before + quá khứ).', 'Nhiễu L1: has never seen, never had seen, had never saw, never saw.'],
        ['en6_h_modal_deduction_pres', 'Động từ khuyết thiếu', 'Suy luận hiện tại (must / can\'t / might + be)', 'All the house lights are completely off, so nobody [can be] at home right now (hoặc He [can\'t be] inside).', 'Nhiễu L1: mustn\'t be (sai suy luận phủ định), can is, couldn\'t been, must to be.'],
        ['en6_h_reported_commands', 'Tường thuật', 'Tường thuật mệnh lệnh & lời khuyên (not to V)', 'The family doctor strongly advised my grandfather [not to eat] too much salty fast food.', 'Nhiễu L1: to not eat, not eat, don\'t eat, not eating.'],
        ['en6_h_try_regret_mean', 'Động từ', 'Động từ đổi nghĩa nâng cao (try / regret / mean)', 'If your computer screen freezes, you should try [restarting] the system first (thử giải pháp mới).', 'Nhiễu L1: to restart (nỗ lực khó khăn), restart, restarted, restarts.'],
        ['en6_h_so_neither_agree', 'Cấu trúc câu', 'Đồng tình đảo trợ động từ (So / Neither / Nor)', 'My older sister has never visited London in winter, and [neither have I] (khớp trợ V has/have + phủ định).', 'Nhiễu L1: neither I have, neither haven\'t I, neither do I, so have I.'],
        ['en6_h_osascomp_order', 'Danh từ', 'Trật tự tính từ OSASCOMP (2–3 tính từ)', 'My parents recently bought a [small round wooden] dining table (khóa 2–3 tính từ ngắn rõ Opinion/Size/Shape/Material).', 'Nhiễu L1: wooden round small, round wooden small, small wooden round.'],
        ['en6_h_task1_multipliers', 'So sánh', 'So sánh số liệu bội số IELTS Task 1', 'According to the chart, urban energy use was [twice as high] as rural use in 2020 (mỏ neo as + cuối).', 'Nhiễu L1: twice higher, two times higher, twice high, double higher.'],
        ['en6_h_unless_as_long_as', 'Mệnh đề', 'Điều kiện thay thế (Unless / As long as / Provided)', 'You will not improve your speaking score [unless] you practise aloud every day (vế sau khẳng định + vế đầu phủ định).', 'Nhiễu L1: if (ngược cực với not), unless not, despite, because.'],
        ['en6_h_cond3_intro', 'Mệnh đề', 'Câu điều kiện loại 3 nhập môn (trái quá khứ)', 'If she [had left] the hotel twenty minutes earlier, she would have caught her flight (mỏ neo would have V3).', 'Nhiễu L1: left, would have left, has left, was leaving.']
      ])
    }
  },

  // ==========================================================================
  // CẤP 7: en_level_7 (Breakthrough — Lớp 11–12 / B1+ / IELTS 4.5–5.5)
  // ==========================================================================
  en_level_7: {
    low: {
      subtitle: 'Lớp 11 (IELTS 4.5–5.0)',
      unitRange: '15–20 từ',
      forbidden:
        'CẤM Đảo ngữ phủ định, Điều kiện hỗn hợp, Câu sai khiến bị động (have sth done — Lớp 12), Cụm động từ 3 thành phần nâng cao, Giả định thức cổ điển và Phép tỉnh lược C1.',
      topics: expandTierTopics([
        ['en7_l_past_vs_pres_perf', 'Thì', 'Quá khứ đơn vs HTHT (over the past...)', 'Average life expectancy in Vietnam [has increased] significantly over the past three decades (mỏ neo over the past).', 'Nhiễu L1: increased, increases, have increased, is increasing.'],
        ['en7_l_must_have_to_rules', 'Động từ khuyết thiếu', 'Must vs Have to (quy định ngoại tại) vs Should', 'Because of strict school regulations, all students [have to] arrive before seven o\'clock daily (mỏ neo quy định bên ngoài).', 'Nhiễu L1: has to (sai ngôi), mustn\'t, having to, have arriving.'],
        ['en7_l_stative_dynamic', 'Động từ', 'Động từ trạng thái mang nghĩa hành động (-ing)', 'The head chef [is tasting] the vegetable soup right now to check the salt (mỏ neo right now + hành động nếm).', 'Nhiễu L1: tastes, tasting, was tasting, tasted.'],
        ['en7_l_linking_verbs_adj', 'Động từ', 'Động từ liên kết remain / become / appear + Adj', 'Despite rapid urban growth, the historic old centre still remains remarkably [peaceful] at night (sau remain dùng Adj).', 'Nhiễu L1: peacefully (sai Adv), peace, peaceable, peacefulness.'],
        ['en7_l_gerund_prep_to', 'Động từ', 'Danh động từ sau look forward to / be worth / object to', 'All young ASEAN delegates look forward to [attending] the annual youth summit next month (to là giới từ).', 'Nhiễu L1: attend (V-bare sau to), to attend, attended, attends.'],
        ['en7_l_participle_clauses', 'Mệnh đề', 'Mệnh đề phân từ Hiện tại (V-ing) & Quá khứ (V3)', '[Caused] mainly by burning fossil fuels, global warming seriously threatens low-lying coastal cities (đồng chủ ngữ bị động).', 'Nhiễu L1: Causing (chủ động sai), Is caused (2 động từ chính), To cause, Cause.'],
        ['en7_l_to_inf_ordinal', 'Mệnh đề', 'Mệnh đề To-infinitive sau the first / last / only', 'Phong Nha was the very first cave in the region [to be recognised] as a heritage site (bị động sau the first).', 'Nhiễu L1: recognising, to recognise (chủ động), was recognised, recognised.'],
        ['en7_l_perfect_participle', 'Động từ', 'Phân từ hoàn thành (Having + V3) & Danh động từ HT', '[Having completed] a two-year vocational course, many school-leavers quickly secure stable technical jobs (xảy ra trước).', 'Nhiễu L1: Completed (bị động sai với người), Have completed, Having completing, Complete.'],
        ['en7_l_it_cleft', 'Nhấn mạnh', 'Câu chẻ nhấn mạnh It is / was... that / who', 'It was strong daily self-discipline [that] helped her manage time well at university (cấu trúc câu chẻ chuẩn).', 'Nhiễu L1: which (sai trong câu chẻ), what, where, whom.'],
        ['en7_l_link_phrases_np', 'Liên kết', 'Cụm từ nối (+ NP) vs Trạng từ liên kết (+ Clause)', '[In addition to] online bullying, intense peer pressure significantly affects teenagers\' mental health (mỏ neo NP).', 'Nhiễu L1: Moreover (đi với S+V), In addition (thiếu to), Although, Because.']
      ])
    },
    middle: {
      subtitle: 'Lớp 11–12 (5.0–5.5)',
      unitRange: '16–22 từ',
      forbidden:
        'CẤM Đảo ngữ phủ định, Đảo ngữ điều kiện (Had/Were/Should), Câu chẻ What... is..., Danh từ hóa tầng sâu C1 và Đảo tính từ văn chương.',
      topics: expandTierTopics([
        ['en7_m_past_bio_tenses', 'Thì', 'Phối hợp QKĐ & QKTD trong tiểu sử (Lớp 12 U1)', 'While she [was researching] new treatments in a Paris lab, she made a life-saving breakthrough (mỏ neo While).', 'Nhiễu L1: researched, is researching, were researching, researching.'],
        ['en7_m_the_adj_group', 'Mạo từ', 'Mạo từ the + Adj chỉ nhóm người (+ V số nhiều)', 'This national charity ensures that the elderly [receive] proper medical care in rural areas (the + Adj chia V nhiều).', 'Nhiễu L1: receives (chia số ít), receiving, is receiving, received (sai thì HTĐ).'],
        ['en7_m_verb_prep_fixed', 'Giới từ', 'Động từ + Giới từ cố định (contribute to / cope with)', 'Excessive single-use plastic waste directly contributes [to] severe marine pollution along coastal waters.', 'Nhiễu L1: for, in, into, with (chuyển di giới từ tiếng Việt).'],
        ['en7_m_sentential_which', 'Mệnh đề', 'MĐQH thay thế cả câu (, which + V số ít)', 'More residents are sorting household waste daily, [which reduces] pressure on local landfills (mỏ neo dấu phẩy + cả vế).', 'Nhiễu L1: that reduces, which reduce (chia sai theo residents), what reduces, reducing which.'],
        ['en7_m_first_time_htht', 'Thì', 'HTHT sau It is the first/second time & so sánh kép', 'It is the second time this quiet rural town [has experienced] such rapid urbanisation in twenty years.', 'Nhiễu L1: experiences, experienced, is experiencing, have experienced.'],
        ['en7_m_complex_even_though', 'Cấu trúc câu', 'Câu phức phân biệt Even though vs Despite / However', '[Even though] the summer internship was unpaid, it gave him valuable practical workplace experience (mỏ neo S + V).', 'Nhiễu L1: Despite (trước S+V), However (comma splice), Because (ngược nghĩa), In spite of.'],
        ['en7_m_causative_passive', 'Bị động', 'Cấu trúc sai khiến bị động (have/get + sth + V3)', 'Many modern tech companies now have their routine customer queries [handled] quickly by AI chatbots (vật + V3).', 'Nhiễu L1: handle (chủ động), to handle, handling, handles.'],
        ['en7_m_so_such_adv', 'Mệnh đề', 'Mệnh đề kết quả so + Adv + that vs such + NP + that', 'The misleading fake news story spread [so] rapidly across social media that millions believed it (trước Adv dùng so).', 'Nhiễu L1: such (trước rapidly), too (không đi với that), very (không đi với that), enough.'],
        ['en7_m_provided_that', 'Mệnh đề', 'Mệnh đề điều kiện Provided that / As long as vs Unless', 'Endangered wild animals will survive in reserves [provided that] tough anti-poaching laws are consistently enforced.', 'Nhiễu L1: unless (ngược chiều điều kiện), despite, in case of, because of.'],
        ['en7_m_three_part_phrasals', 'Động từ', 'Cụm động từ 3 thành phần (keep up with / put up with)', 'Lifelong learners must constantly update their digital skills to [keep up with] rapid workplace change (bắt kịp).', 'Nhiễu L1: put up with (chịu đựng), look up to (ngưỡng mộ), come up with (nghĩ ra).']
      ])
    },
    high: {
      subtitle: 'THPT 9+ (Chớm B2 · 5.5)',
      unitRange: '17–24 từ',
      forbidden:
        'CẤM Đảo ngữ điều kiện C1 (Should/Were it not for), Đảo ngữ phủ định phức (Not until... did), Giả định thức cổ điển (lest), Tỉnh lược C2 và từ hàn lâm cực hiếm.',
      topics: expandTierTopics([
        ['en7_h_reduced_rel_clause', 'Mệnh đề', 'Rút gọn MĐQH 3 dạng (Trọng tâm THPT 2025–2026)', 'All scholarship applications [submitted] after the Friday deadline will not be considered by the committee (đã có V chính will not).', 'Nhiễu L1: are submitted (2 V chính), submitting (chủ động sai), which submitted, submit.'],
        ['en7_h_noun_phrase_order', 'Danh từ', 'Trật tự Cụm danh từ dài (Opinion + Classifying + N)', 'This autumn festival offers an [unforgettable culinary experience] for local residents and visitors (gọn 3 từ rõ trật tự).', 'Nhiễu L1: experience culinary unforgettable, culinary unforgettable experience, unforgettable experience culinary.'],
        ['en7_h_word_form_context', 'Từ loại', 'Từ loại (Word Form) dựa vào vị trí cấu trúc', 'The planning committee is actively seeking [innovative] technological solutions to cut urban carbon emissions (Adj bổ nghĩa NP).', 'Nhiễu L1: innovation (N), innovatively (Adv), innovate (V), innovator (N người).'],
        ['en7_h_other_another_most', 'Hạn định từ', 'Phân hóa other / another / others / most of', 'Unlike [other] rapidly industrialising coastal cities in the region, Da Nang still maintains clean beaches (trước N số nhiều).', 'Nhiễu L1: another (chỉ N số ít), others (đại từ không có N sau), the other (khi chỉ còn 1).'],
        ['en7_h_mixed_cond_3_2', 'Mệnh đề', 'Điều kiện hỗn hợp 3–2 (Quá khứ -> Kết quả now)', 'If she had accepted that engineering scholarship in 2020, she [would work] at a global lab now (mỏ neo had V3 + now).', 'Nhiễu L1: would have worked (sai mốc now), will work, worked, had worked.'],
        ['en7_h_modal_perfect', 'Động từ khuyết thiếu', 'Modal hoàn thành (must have / should have / can\'t have V3)', 'The garden soil is soaked and streets are flooded; it [must have rained] heavily throughout the night (suy luận quá khứ).', 'Nhiễu L1: must rain (hiện tại), should have rained (hối tiếc sai logic), must had rained, can\'t have rained.'],
        ['en7_h_impersonal_passive', 'Bị động', 'Bị động khách quan (is believed to have been V3)', 'According to historians, the ancient wooden temple is widely believed [to have been] built in the eleventh century (3 từ gọn).', 'Nhiễu L1: to be (không lùi thì), to have (thiếu bị động), that it was, having been.'],
        ['en7_h_wish_past', 'Giả định', 'Câu ước Wish / If only quá khứ (had V3)', 'Looking back on my first semester, I wish I [had listened] to my mentor\'s advice before choosing that course.', 'Nhiễu L1: listened (hiện tại), would listen (trùng ngôi I), have listened, listen.'],
        ['en7_h_missing_clause', 'Liên kết', 'Động từ chính sau cụm phân từ mở đầu (Chống câu cụt)', 'Specially designed for remote mountainous areas, the solar-powered mobile clinic [provides] free primary healthcare to local families.', 'Nhiễu L1: providing (tạo câu cụt không có V chính), which provides (thiếu vị ngữ chính), is provided (sai bị động), to provide.'],
        ['en7_h_with_a_view_to', 'Cụm cố định', 'Cụm giới từ học thuật (with a view to + V-ing)', 'The municipality expanded public green parks across downtown districts with a view to [improving] urban air quality sustainably.', 'Nhiễu L1: improve (V-bare sau to), improved, improvement (khi có tân ngữ trực tiếp sau), to improve.']
      ])
    }
  },

  // ==========================================================================
  // CẤP 8: en_level_8 (Academic — B2 / IELTS 5.5–6.5 / FCE)
  // ==========================================================================
  en_level_8: {
    low: {
      subtitle: 'IELTS 5.5 (B2 nền)',
      unitRange: '16–22 từ',
      forbidden:
        'CẤM Đảo ngữ phủ định, Đảo ngữ điều kiện, Giả định thức trang trọng (insist that + V-bare), Câu chẻ What... is..., Đảo tính từ văn chương, Danh từ hóa đa tầng C1–C2 và văn phong khẩu ngữ (kids/stuff/a bunch of).',
      topics: expandTierTopics([
        ['en8_l_narrative_tenses', 'Thì', 'Phối hợp Narrative Tenses (Past Perfect Continuous)', 'The marine researchers [had been collecting] coastal water samples for six months before the storm struck (mỏ neo for + before V2).', 'Nhiễu L1: collected, have been collecting (sai mạch quá khứ), had collecting, were collected.'],
        ['en8_l_future_perfect', 'Thì', 'Tương lai hoàn thành (by + mốc tương lai)', 'According to forecasts, renewable energy sources [will have replaced] over half of all coal plants by 2035 (mỏ neo by 2035).', 'Nhiễu L1: will replace, will replaced, had replaced, have replaced.'],
        ['en8_l_passive_gerund_inf', 'Bị động', 'Bị động Nguyên mẫu (to be V3) & Danh động từ (being V3)', 'Most office employees strongly dislike [being interrupted] by unnecessary notifications while concentrating on analytical tasks.', 'Nhiễu L1: interrupting (chủ động sai nghĩa), to be interrupted (sau dislike), interrupted, to interrupt.'],
        ['en8_l_would_vs_used_to', 'Động từ', 'Thói quen quá khứ Would vs Used to (Stative Verb)', 'Before moving abroad in the 1990s, my grandparents [used to] own a quiet neighbourhood bookshop (CẤM would trước own).', 'Nhiễu L1: would (sai với động từ trạng thái own), were used to, use to, using to.'],
        ['en8_l_rel_quant_prep', 'Mệnh đề', 'MĐQH với Giới từ & Lượng từ (many of whom / in which)', 'The survey interviewed fifty university graduates, many [of whom] struggled to find affordable city housing (chống comma splice).', 'Nhiễu L1: of them (comma splice), of who (sau giới từ), of which (sai cho người), whom.'],
        ['en8_l_reporting_verbs', 'Tường thuật', 'Động từ tường thuật đa mẫu (deny/accuse/insist + V-ing)', 'During the official inquiry, the director strongly denied [having concealed] any product safety flaws from regulators.', 'Nhiễu L1: to conceal (sau deny), to have concealed, conceal, concealed.'],
        ['en8_l_despite_whereas', 'Liên từ', 'Nhượng bộ chuẩn FCE (Despite + V-ing / NP)', '[Despite] facing severe budget cuts last year, the public university still maintained its high international research output.', 'Nhiễu L1: Despite of (ghép thừa of), However (sai cấu trúc), Because (ngược nghĩa), In spite (thiếu of).'],
        ['en8_l_neednt_have_v3', 'Động từ khuyết thiếu', 'Needn\'t have V3 vs Didn\'t need to V', 'You [needn\'t have] printed fifty paper copies because this afternoon\'s meeting was moved online (đã làm thừa rồi).', 'Nhiễu L1: mustn\'t have, needn\'t to have, didn\'t have to, shouldn\'t had.'],
        ['en8_l_polite_past', 'Thì', 'Quá khứ đơn lịch sự (I wondered / was hoping)', 'I [wondered] whether you could kindly send me further details regarding the upcoming summer academic English course.', 'Nhiễu L1: have wondered, am wondering to, will wonder, wondering.'],
        ['en8_l_sentence_boundaries', 'Dấu câu', 'Trạng từ liên kết học thuật sau dấu chấm phẩy (; consequently,)', 'Đặt sẵn dấu `;` và `,` NGOÀI lỗ trống (CẤM dấu câu rìa trong targetWord): Public transport reduces congestion; [consequently], cities should invest in rail.', 'Nhiễu L1: however (ngược chiều nhân-quả), although (không đứng giữa ; và ,), because, nevertheless.']
      ])
    },
    middle: {
      subtitle: 'IELTS 6.0 (FCE)',
      unitRange: '18–24 từ',
      forbidden:
        'CẤM Đảo ngữ phủ định phức (Not until... did), Đảo ngữ điều kiện C1–C2 (Were it not for...), Đảo tính từ văn chương, Giả định thức cổ điển (lest) và Tỉnh lược C2.',
      topics: expandTierTopics([
        ['en8_m_noun_clauses_subj', 'Mệnh đề', 'Mệnh đề danh từ làm Chủ ngữ (Whether / That + V số ít)', '[Whether] advancing artificial intelligence will create more skilled jobs than it destroys remains debatable (CẤM If đầu câu).', 'Nhiễu L1: If (cấm làm chủ ngữ đầu câu), What (sai nghĩa liệu rằng), That (mâu thuẫn remains debatable), Which.'],
        ['en8_m_mixed_cond_2_3', 'Mệnh đề', 'Điều kiện hỗn hợp 2–3 (Bản chất hiện tại -> Quá khứ)', 'If the founder [were] naturally more cautious about financial risks, he would not have signed that contract yesterday.', 'Nhiễu L1: is, would be (dư would trong If), has been, was being.'],
        ['en8_m_high_time_rather', 'Giả định', 'Quá khứ giả định (It\'s high time / would rather + S + V2)', 'Given rising complaints, it is high time urban authorities [implemented] stricter regulations on nighttime industrial noise.', 'Nhiễu L1: implement (HTĐ), will implement, to implement (khi có S), implementing.'],
        ['en8_m_passive_reporting_perf', 'Bị động', 'Bị động tường thuật học thuật (estimated to have been V3)', 'According to humanitarian reports, over two million people are estimated [to have been] displaced by coastal flooding last year.', 'Nhiễu L1: to be (sai mốc last year), to have (chủ động), having been, that they were.'],
        ['en8_m_dangling_modifier', 'Mệnh đề', 'Mệnh đề phân từ & Chống Dangling Modifier (đồng chủ ngữ)', 'Having carefully reviewed the clinical trial data from five hospitals, [the medical board] revised its vaccination guidelines (chủ ngữ người).', 'Nhiễu L1: the trial results (vật không review được), its seasonal guidelines, a major revision.'],
        ['en8_m_parallelism', 'Cấu trúc câu', 'Cấu trúc song song học thuật (Parallelism)', 'Remote work allows employees to cut commuting costs, improve focus, and [maintain] healthier family routines (song song V-bare).', 'Nhiễu L1: maintaining, maintains, maintenance, maintained.'],
        ['en8_m_comp_modifiers', 'Tính từ', 'Trạng từ bổ nghĩa so sánh (considerably / far / by far)', 'Despite recent reforms, public investment in rural primary schools remains [considerably] lower than in metropolitan areas.', 'Nhiễu L1: very (cấm trước so sánh hơn), too (cấm trước comp), considerable (Adj), more.'],
        ['en8_m_future_in_past', 'Thì', 'Tương lai trong quá khứ (was/were about to + V)', 'The clean-tech startup [was about to] launch its electric vehicle prototype when global battery supply chains collapsed.', 'Nhiễu L1: is about to (lệch mạch collapsed), was about (thiếu to), will launch, had about to.'],
        ['en8_m_academic_sva', 'Hòa hợp', 'Hòa hợp Chủ–Vị học thuật (bỏ qua cụm giới từ xen giữa)', 'The growing reliance of online news platforms on automated recommendation algorithms [poses] serious ethical questions today.', 'Nhiễu L1: pose (bị hút bởi algorithms), have posed, posing (thiếu V chính), are posing.'],
        ['en8_m_transitive_verbs', 'Giới từ', 'Ngoại động từ học thuật (Chống lỗi thừa giới từ L1)', 'HÓA GIẢI Ø cho FillBlank (CẤM dùng Ø làm targetWord): đục chính NGOẠI ĐỘNG TỪ sạch ngay trước tân ngữ (VD: Policymakers must carefully [discuss] the fiscal consequences of ageing).', 'Nhiễu L1: cụm có giới từ thừa sai cấu trúc (discuss about, talk the, deal the, mention about).']
      ])
    },
    high: {
      subtitle: 'IELTS 6.5–7.0 (B2+)',
      unitRange: '19–26 từ',
      forbidden:
        'CẤM Đảo ngữ đa tầng kèm mệnh đề phụ phức (Only when... will), Đảo tính từ văn chương C2, cấu trúc cổ điển (lest / was to have V3) và Tỉnh lược C2.',
      topics: expandTierTopics([
        ['en8_h_negative_inversion', 'Nhấn mạnh', 'Đảo ngữ phủ định cơ bản (Not only / Rarely / Seldom)', 'Not only [does cycling reduce] harmful carbon emissions in city centres, but it also improves cardiovascular health.', 'Nhiễu L1: cycling reduces (quên đảo), reduces cycling, does cycling reduces, is cycling reduce.'],
        ['en8_h_what_cleft', 'Nhấn mạnh', 'Câu chẻ What-cleft & The reason why... is that', 'What makes large-scale renewable energy increasingly viable for developing economies [is] the sharp drop in battery costs.', 'Nhiễu L1: are (bị hút theo economies), being, that is, were.'],
        ['en8_h_academic_hedging', 'Rào đón', 'Ngôn ngữ rào đón học thuật (be likely to / tend to)', 'Numerous pediatric studies indicate that excessive evening screen exposure [is likely to] impair deep sleep quality in teens.', 'Nhiễu L1: is likely impairing, likely that (thiếu S), is possibly to, tends impairing.'],
        ['en8_h_nominalisation_base', 'Danh từ hóa', 'Danh từ hóa nền tảng (a dramatic decline in)', 'The line graph clearly illustrates a [dramatic decline in] domestic coal consumption across Western Europe between 2005 and 2020.', 'Nhiễu L1: dramatically decline in, dramatic decline of (nhầm % với đối tượng), dramatically declined, decline dramatic in.'],
        ['en8_h_whereby_clause', 'Mệnh đề', 'Trạng từ quan hệ học thuật whereby / in which', 'The university introduced a structured peer-mentoring scheme [whereby] senior students regularly guide incoming freshmen.', 'Nhiễu L1: which (thiếu giới từ in/by), what, who, whose.'],
        ['en8_h_future_perf_cont', 'Thì', 'Tương lai hoàn thành tiếp diễn (will have been V-ing)', 'By December next year, the joint environmental institute in Hanoi [will have been] operating continuously for twenty years.', 'Nhiễu L1: will be (thiếu have been), will have (thiếu been), has been, would have been.'],
        ['en8_h_that_those_of', 'Phép thế', 'Phép thế so sánh that of / those of (IELTS Task 1)', 'The adult digital literacy rate in Finland remains considerably higher than [that of] comparable neighbouring regions.', 'Nhiễu L1: those of (lệch rate số ít), it of, them of, which of.'],
        ['en8_h_unaccusative_verbs', 'Động từ', 'Nội động từ không chia bị động (occur / happen / rise)', 'An unexpected regional economic downturn [occurred] shortly after several central banks raised benchmark interest rates.', 'Nhiễu L1: was occurred (bị động sai L1), had been occurred, is occurred, occurring.'],
        ['en8_h_no_matter_how', 'Hạn định từ', 'Nhượng bộ No matter how + Adj/Adv + S + V', 'No matter [how strict] national wildlife protection penalties become on paper, illegal logging persists without alternative jobs.', 'Nhiễu L1: how strictly (sai sau become), what strict, however strictly, how much strict.'],
        ['en8_h_but_for_cond', 'Mệnh đề', 'Điều kiện rút gọn không If (But for / Without + NP)', '[But for] timely emergency subsidies during the supply crisis, thousands of small agricultural firms would have collapsed.', 'Nhiễu L1: Unless (phải đi với S+V), In spite of (ngược nghĩa), If not (trước NP), Despite.']
      ])
    }
  },

  // ==========================================================================
  // CẤP 9: en_level_9 (Expert — C1–C2 / IELTS 7.0–8.5+ / CAE–CPE)
  // ==========================================================================
  en_level_9: {
    low: {
      subtitle: 'IELTS 7.0 (C1 CAE)',
      unitRange: '20–28 từ',
      forbidden:
        'CẤM cụm cổ điển cực đoan (lest / be that as it may / was to have V3), đảo ngữ chồng tầng quá 2 lớp và sáo ngữ khuôn mẫu IELTS (every coin has two sides / double-edged sword).',
      topics: expandTierTopics([
        ['en9_l_neg_inversion_clause', 'Nhấn mạnh', 'Đảo ngữ phủ định kèm mệnh đề phụ (Not until / Only after)', 'Not until the external audit was completely finalized in March [did the board] disclose its true budget deficit (đảo ở vế chính).', 'Nhiễu L1: the board did (quên đảo), that the board (nhầm câu chẻ), did the board disclosed, was the board.'],
        ['en9_l_cond_inversion', 'Mệnh đề', 'Đảo ngữ điều kiện 3 loại (CẤM viết tắt Hadn\'t/Weren\'t)', '[Had the city] not invested proactively in tidal flood barriers a decade ago, the historic district would have been submerged.', 'Nhiễu L1: Hadn\'t the city (cấm viết tắt), If had the city, Did the city, Were the city (sai loại 3).'],
        ['en9_l_mandative_subjunctive', 'Giả định', 'Giả định thức mệnh lệnh (demand/vital that S + V-bare)', 'Environmental regulators firmly demanded that every nearby chemical plant [be inspected] independently before resuming operations.', 'Nhiễu L1: was inspected (chia theo demanded), is inspected, inspect (chủ động), being inspected.'],
        ['en9_l_dense_nominalisation', 'Danh từ hóa', 'Danh từ hóa nâng cao & Cụm danh từ dày đặc (C1)', 'The rapid [proliferation of] unverified medical claims across algorithmic platforms seriously undermines public trust in science.', 'Nhiễu L1: proliferate of, proliferation in (sai giới từ), proliferating of, proliferated.'],
        ['en9_l_perf_pass_participle', 'Mệnh đề', 'Phân từ Hoàn thành Bị động (Having been + V3)', '[Having been revised] three times after rigorous peer criticism, the landmark housing policy paper finally gained approval.', 'Nhiễu L1: Having revised (chủ động sai), Being revising, Was revised (2 V chính), To have revised.'],
        ['en9_l_action_cleft', 'Nhấn mạnh', 'Biến thể Câu chẻ nhấn mạnh hành động (What S need to do is V)', 'To withstand global trade shocks, what emerging economies urgently need to do [is diversify] their national export bases.', 'Nhiễu L1: is diversifying, are diversify, diversify (thiếu is), is diversified.'],
        ['en9_l_distancing_prone', 'Thái độ', 'Rào đón & Tạo khoảng cách C1 (prone to V-ing / bound to V)', 'As sea levels climb, low-lying tropical deltas are particularly [prone to experiencing] severe seasonal saltwater intrusion.', 'Nhiễu L1: prone for experiencing, bound to experiencing, prone experience, liable experiencing.'],
        ['en9_l_ellipsis_substitution', 'Phép tỉnh lược', 'Phép thế mệnh đề (fear / assume / suppose + so / not)', 'Analysts fear core service inflation will persist next year, and several senior central bankers privately [fear so] too.', 'Nhiễu L1: fear it (dịch L1), so fear, fear them, fear which.'],
        ['en9_l_emphatic_do_did', 'Nhấn mạnh', 'Trợ động từ nhấn mạnh do / did trong phản biện (CAE)', 'While global streaming platforms [did lower] entry barriers for independent musicians, they failed to guarantee fair royalties.', 'Nhiễu L1: did lowered (chia quá khứ kép), were lower, do lower (lệch failed), did lowering.'],
        ['en9_l_in_which_case', 'Mệnh đề', 'MĐQH học thuật phức (in which case / the extent to which)', 'Strict zoning rules may trigger higher apartment rents, [in which case] municipal housing vouchers must be introduced promptly.', 'Nhiễu L1: in that case (comma splice), in what case, which case (thiếu in), at that point.']
      ])
    },
    middle: {
      subtitle: 'IELTS 7.5–8.0 (C1+)',
      unitRange: '18–30 từ',
      forbidden:
        'CẤM lỗi hệ thống về mạo từ/giới từ/hòa hợp/dấu câu, cấu trúc cổ lạc văn phong (heretofore/whosoever), khẩu ngữ thông tục và dùng từ đao to búa lớn sai collocation.',
      topics: expandTierTopics([
        ['en9_m_so_such_inversion', 'Nhấn mạnh', 'Đảo cụm Tính từ So + Adj + be + S + that', '[So profound was] the post-industrial demographic shift across East Asia that national pension funds required urgent reform.', 'Nhiễu L1: So profound the shift, Such profound was, So profoundly was, So profound were.'],
        ['en9_m_concessive_inversion', 'Nhấn mạnh', 'Đảo ngữ nhượng bộ (Adj/Adv + as/though + S + V)', '[Compelling though] the short-term economic growth arguments may appear, the ecological costs of deep-sea mining remain unacceptable.', 'Nhiễu L1: Compelling although (sai — chỉ as/though), Despite compelling, However compelling though, Compelling despite.'],
        ['en9_m_albeit_notwithstanding', 'Mệnh đề', 'Rút gọn nhượng bộ Albeit (+ Adj/Phrase) & Notwithstanding', 'In clinical trials, the targeted gene therapy proved remarkably effective, [albeit] prohibitively expensive for underfunded clinics.', 'Nhiễu L1: despite (trước trạng-tính từ), however (sai cấu trúc), notwithstanding (trước Adj), whereas.'],
        ['en9_m_too_adj_a_noun', 'Hạn định từ', 'Đảo vị trí so / too / as / how + Adj + a/an + N', 'Cross-border climate migration represents [too complex a] humanitarian challenge for any single sovereign nation to solve alone.', 'Nhiễu L1: a too complex, too complex (thiếu a), such complex a, too a complex.'],
        ['en9_m_had_it_not_been', 'Mệnh đề', 'Điều kiện đảo ngữ Had it not been for / Were it not for', '[Had it not] been for rapid international food relief, prolonged famine would have devastated the province (3 từ gọn).', 'Nhiễu L1: Hadn\'t it (cấm viết tắt), Were it not (sai loại 3), Did it not, If had it.'],
        ['en9_m_absolute_constructions', 'Cấu trúc câu', 'Cấu trúc độc lập tuyệt đối (Absolute Constructions)', 'All economic and social factors [considered], gradual carbon pricing paired with rebates offers the most predictable pathway.', 'Nhiễu L1: were considered (comma splice), considering (chủ động sai), to consider, are considered.'],
        ['en9_m_modal_pass_perf', 'Động từ khuyết thiếu', 'Bị động Modal hoàn thành (should have been V3)', 'According to the engineering inquiry, the critical steel-joint flaw [should have been] detected during stress testing before opening.', 'Nhiễu L1: should have (chủ động sai), should be (sai mốc quá khứ), must be, should had been.'],
        ['en9_m_no_sooner_hardly', 'Nhấn mạnh', 'Đảo ngữ tức thì No sooner... than vs Hardly... when', '[No sooner had] the federal purchase subsidy expired in December than domestic electric vehicle registrations dropped sharply.', 'Nhiễu L1: Hardly had (sai cặp với than), No sooner did (sai với V3), No sooner the subsidy, Scarcely had.'],
        ['en9_m_compound_adjs', 'Tính từ', 'Tính từ ghép tiền bổ ngữ học thuật (long-overdue / far-reaching)', 'After years of parliamentary gridlock, the commission finally proposed a series of [long-overdue] digital regulatory reforms.', 'Nhiễu L1: overdue-long, long-overdues, widely-accepted (thừa gạch nối sau -ly), long overduing.'],
        ['en9_m_rather_than_parallel', 'So sánh', 'Cấu trúc tương quan song song Rather than + V-bare / V-ing', 'Forward-looking governments should prioritize preventive healthcare programmes [rather than spend] billions treating avoidable diseases.', 'Nhiễu L1: rather than to spend, rather than spent, other than spend, rather than spending (lệch V-bare).']
      ])
    },
    high: {
      subtitle: 'IELTS 8.5+ (C2 CPE)',
      unitRange: '15–35 từ',
      forbidden:
        'CẤM mẫu câu khuôn sáo học thuộc (It is an undeniable fact that...), sáo ngữ giả học thuật, collocation dịch từng chữ từ tiếng Việt và bất kỳ lỗi vi mô nào về mạo từ/giới từ/hòa hợp.',
      topics: expandTierTopics([
        ['en9_h_subjunctive_lest', 'Giả định', 'Giả định thức C2 & Liên từ Lest (+ S + V-bare)', 'Central banks raised benchmark rates cautiously throughout the quarter, [lest] premature tightening trigger a prolonged recession.', 'Nhiễu L1: lest not (phủ định kép), unless (sai cấu trúc V-bare), in case (thiếu -s), so that.'],
        ['en9_h_only_when_will', 'Nhấn mạnh', 'Đảo ngữ Modal C2 (Only when + HTĐ + will + S + V)', 'Only when heavy industrial supply chains fully decarbonise [will global emissions] begin to fall sustainably over coming decades.', 'Nhiễu L1: global emissions will (quên đảo), will begin global, do global emissions, would global emissions.'],
        ['en9_h_was_to_have_v3', 'Động từ khuyết thiếu', 'Dự định quá khứ bất thành (was/were to have + V3)', 'The international climate summit [was to have] concluded on Friday evening, yet fierce deadlock forced a weekend extension.', 'Nhiễu L1: was to (mất sắc thái bất thành), had to (sai nghĩa bắt buộc), was having to, were to have.'],
        ['en9_h_so_adj_as_to', 'Tính từ', 'Bổ ngữ tính từ C2 (so + Adj + as to + V)', 'No credible macroeconomist today would be [so shortsighted as] to dismiss the compounding fiscal risks of persistent deflation.', 'Nhiễu L1: so shortsighted (thiếu as), such shortsighted as, so shortsighted that, too shortsighted as.'],
        ['en9_h_multi_part_phrasal', 'Động từ', 'Cụm động từ đa thành phần (put it down to / chalk up to)', 'Modern economic historians largely put the ancient empire\'s rapid decline [down to] chronic fiscal overextension rather than invasion.', 'Nhiễu L1: down for, up with (sai nghĩa), out on, over to.'],
        ['en9_h_be_it_or', 'Phép tỉnh lược', 'Tỉnh lược tu từ C2 & Giả định Be it... or...', 'Every high-stakes autonomous system, [be it] clinical diagnostic software or self-driving hardware, requires transparent human oversight.', 'Nhiễu L1: is it (chia sai giả định), whether it (thiếu be), being it, were it (sai cấu trúc).'],
        ['en9_h_fronting_appositive', 'Nhấn mạnh', 'Đảo cụm tính từ học thuật (Central / Crucial to NP is...)', 'Central to this landmark longitudinal study [is] the empirically grounded premise that early nutrition shapes lifelong resilience.', 'Nhiễu L1: are (chia sai số), being (thiếu V chính), it is (dư chủ ngữ giả), was being.'],
        ['en9_h_almost_no_stance', 'Thái độ', 'Độ chính xác Stance & Almost trước từ phủ định (CẤM nearly)', 'Across international datasets, there is [almost] no credible empirical evidence that longer school hours alone raise creativity.', 'Nhiễu L1: nearly (cấm trước no), hardly (phủ định kép), scarcely (phủ định kép), mostly.'],
        ['en9_h_shell_nouns', 'Liên kết', 'Hồi chiếu danh từ trừu tượng (Such a/an + Abstract Shell Noun)', '[Such a] glaring methodological oversight could irreversibly undermine public confidence in automated judicial risk-assessment tools.', 'Nhiễu L1: Such (thiếu mạo từ a), So a (sai cấu trúc), A such, What a (sai sắc thái học thuật).'],
        ['en9_h_micro_grammar_c2', 'Vi ngữ pháp', 'Vi ngữ pháp C2 (comprise Ø vs be composed of / fewer vs less)', 'The newly appointed monetary advisory council [comprises] twelve independent economists representing diverse regulatory traditions.', 'Nhiễu L1: comprises of (lỗi thừa of L1), is comprised (thiếu of), consists (thiếu of), composes of.']
      ])
    }
  }
};