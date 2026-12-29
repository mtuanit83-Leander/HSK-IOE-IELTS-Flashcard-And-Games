// ============================================================================
// FILE: src/engines/pedagogy/zhSyllabusBasic.js
// NGUỒN GỐC: Tầng 3 (Engines/Pedagogy) — Ma trận Giáo trình Tiếng Trung HSK 1–5
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 29/12/2026 - 23:56 (GMT+7)
// NHIỆM VỤ: Lưu trữ chuẩn hóa 15 bậc kiến thức (zh_level_1 -> zh_level_5 x
//           low / middle / high) gồm đúng 120 chuyên đề ngữ pháp cốt lõi
//           (8 chuyên đề/bậc) biên dịch 1:1 từ chuẩn quốc tế HSK 3.0
//           (GF 0025-2021 — 357 điểm ngữ pháp Cấp 1–5) & dữ liệu thực nghiệm
//           lỗi chuyển di Việt–Hán:
//           1. Kiến trúc Nén Tuple + Runtime Expander giữ sạch trần < 650 dòng,
//              0 import (Lá thuần Cycle-free DAG), 1 named export duy nhất
//              `ZH_SYLLABUS_BASIC` (0 export default thừa, sạch Knip/tsc/Radar).
//           2. Tích hợp Tường lửa Sư phạm Lớp 2 (`report2.md` & `report3.md`):
//              - Bọc sẵn mỏ neo vật lý/góc nhìn cho phương vị từ (`水[里]`, `墙[上]`)
//                & `来/去` (CẤM câu mơ hồ như `小猫在桌子[下边]` với `上边/旁边`).
//              - Cấm tuyệt đối Pinyin trong câu/đáp án, khóa `targetWord` gọn
//                1–4 chữ Hán giản thể và cấm cặp đồng nghĩa (`但是/可是`, `常常/经常`,
//                `因为/由于`, `如果/假如`, `无论/不管`, `非常/十分`, `马上/立刻`).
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
 *   idiomBudget: string,
 *   forbidden: string,
 *   topics: SyllabusTopic[]
 * }} ZhSyllabusTierConfig
 *
 * @typedef {Record<SyllabusTierKey, ZhSyllabusTierConfig>} ZhSyllabusLevelTiers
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
 * Kho giáo trình Tiếng Trung HSK 3.0 5 cấp cơ bản–trung cấp (`zh_level_1` -> `zh_level_5`):
 * 15 bậc x 8 chuyên đề = 120 chuyên đề ngữ pháp cốt lõi không trùng lặp.
 *
 * @type {Record<string, ZhSyllabusLevelTiers>}
 */
export const ZH_SYLLABUS_BASIC = {
  // ==========================================================================
  // CẤP 1: zh_level_1 (HSK 1 — 48 điểm ngữ pháp GF 0025-2021)
  // ==========================================================================
  zh_level_1: {
    low: {
      subtitle: 'HSK 1 Nền',
      unitRange: '5–9 chữ Hán',
      idiomBudget: '0 thành ngữ',
      forbidden:
        'CẤM 了, 着, 过, 得, 地, câu chữ 把/被, mọi loại bổ ngữ, câu so sánh 比, liên từ câu ghép (因为/所以/虽然/但是), động từ ly hợp tách rời và thành ngữ 4 chữ.',
      topics: expandTierTopics([
        ['zh1_l_shi_sentence', 'Câu chữ 是', 'Câu chữ 是 đồng nhất (N1 + 是 + N2)', 'Xác định danh tính/nghề nghiệp: 我爸爸[是]汉语老师 (phủ định 不是).', 'Nhiễu sai cấu trúc L1: 有, 在, 很 (CẤM dùng 叫 nếu cùng hợp ngữ cảnh tên riêng).'],
        ['zh1_l_adj_predicate', 'Vị ngữ tính từ', 'Câu vị ngữ hình dung từ (S + 很 + Adj)', 'BẮT BUỘC đục 很 trước tính từ: 今天北京天气[很]冷 (KHÔNG thừa 是).', 'Nhiễu sai cấu trúc L1: 是, 有, 在 (TUYỆT ĐỐI CẤM đặt 非常/十分/真 làm nhiễu của 很).'],
        ['zh1_l_demonstratives', 'Đại từ', 'Đại từ chỉ thị 这 / 那 (+ lượng từ + N)', 'Cài mỏ neo lượng từ + N ngay sau lỗ trống: 你认识[那]个学生吗？', 'Nhiễu sai cấu trúc L1: 这儿, 哪里, 什么 (CẤM đặt 这 làm nhiễu của 那 nếu thiếu mỏ neo khoảng cách).'],
        ['zh1_l_er_liang_mw', 'Số & Lượng từ', 'Số từ 二 / 两 & lượng từ cơ bản', 'Trước lượng từ dùng 两: 我们家有[两]口人 / 我买[两]本汉语书.', 'Nhiễu L1: 二 (lỗi kinh điển trước lượng từ), 几 (sai câu trần thuật), 半 (sai với 口人).'],
        ['zh1_l_particle_de1', 'Trợ từ', 'Trợ từ 的 & trật tự định ngữ', 'Định ngữ sở hữu + 的 + Trung tâm ngữ: 这是我妈妈[的]杯子.', 'Nhiễu sai chức năng L1: 吗, 呢, 吧, 是 (100% sai ngữ pháp ở giữa định ngữ).'],
        ['zh1_l_you_sentence', 'Câu chữ 有', 'Câu chữ 有 sở hữu & tồn tại (没有)', 'Phủ định sở hữu/tồn tại dùng 没有: 我现在[没有]汉语书 (CẤM 不有).', 'Nhiễu L1: 不有 (dịch cứng "không có"), 不是, 不在, 不.'],
        ['zh1_l_ma_questions', 'Câu hỏi', 'Câu hỏi 吗 & chính-phản (V不V)', 'Cuối câu trần thuật hỏi Yes/No dùng 吗: 明天你去学校[吗]？ (không có từ hỏi).', 'Nhiễu sai chức năng L1: 呢, 的, 了, 什么 (sai với câu hỏi Yes/No thuần).'],
        ['zh1_l_wh_questions', 'Câu hỏi', 'Đại từ nghi vấn giữ nguyên vị trí', 'Mỏ neo động từ chỉ nơi chốn/người/vật: 你去[哪儿]买水果？ / 他是[谁]？', 'Nhiễu sai phạm trù L1: 几 (thiếu lượng từ), 什么 (sau 去), 这儿 (câu hỏi cần từ hỏi).']
      ])
    },
    middle: {
      subtitle: 'HSK 1 Chuẩn',
      unitRange: '8–13 chữ Hán',
      idiomBudget: '0 thành ngữ',
      forbidden:
        'CẤM 了, 着, 过, 得, 地, câu so sánh 比, câu chữ 把/被, bổ ngữ kết quả/xu hướng/trạng thái, 虽然…但是, 因为…所以, 如果…就 và thành ngữ 4 chữ.',
      topics: expandTierTopics([
        ['zh1_m_localizers', 'Danh từ', 'Phương vị từ đơn & kép (mỏ neo vật lý)', 'Cài MỎ NEO VẬT LÝ bất biến: 小鱼在清澈的水[里]游 / 黑板在教室[前边] (CẤM đề mơ hồ "小猫在桌子___睡觉").', 'Nhiễu sai vật lý/cấu trúc: 上, 外, 下边 (trái hẳn vật lý của cá dưới nước hoặc bảng trước lớp).'],
        ['zh1_m_prep_zai', 'Giới từ', 'Giới từ 在 chỉ nơi chốn đặt TRƯỚC động từ', 'S + [在] + Nơi chốn + V: 我每天[在]学校食堂吃午饭.', 'Nhiễu sai chức năng L1: 是, 有, 去, 和.'],
        ['zh1_m_time_adverbial', 'Trạng ngữ', 'Trạng ngữ thời gian & trật tự giờ ngày', 'Trật tự Lớn -> Nhỏ trước động từ: 我们[明天上午]九点去医院 (đục cụm 2–4 chữ gọn).', 'Nhiễu sai trật tự L1: 上午明天, 明天在上午, 九点明天 (đảo ngược tiếng Việt).'],
        ['zh1_m_modal_basic', 'Động từ', 'Động từ năng nguyện 会 / 能 / 想 / 要', 'Mỏ neo kỹ năng học được (ngoại ngữ/bơi): 他[会]说一点儿汉语.', 'Nhiễu sai cấu trúc/sắc thái: 是, 有, 在, 要 (không dùng cho kỹ năng thuần túy).'],
        ['zh1_m_prep_gen_haishi', 'Giới từ & Liên từ', 'Giới từ 跟 / 和 trước V & lựa chọn 还是', 'Mỏ neo 一起: 星期天我[跟]朋友一起看电影 HOẶC câu hỏi A[还是]B？.', 'Nhiễu L1: 在, 是, 有 (cho 跟); 或者 (sai trong câu hỏi), 也, 都 (cho 还是).'],
        ['zh1_m_adv_dou_ye', 'Phó từ', 'Phó từ phạm vi 都 & 也 / 还', 'Mỏ neo chủ ngữ tập hợp + động từ: 我们班同学[都]喜欢喝中国茶.', 'Nhiễu L1: 很 (trước 喜欢 bị yếu nghĩa bao quát), 太, 是, 有.'],
        ['zh1_m_progressive_zai', 'Thể động tác', 'Thể tiếp diễn 在 / 正在……呢', 'BẮT BUỘC cài mỏ neo 呢 cuối câu: 妈妈[正在]厨房里做晚饭呢.', 'Nhiễu xung đột thể: 经常, 每天, 以前, 明天 (mâu thuẫn 呢 tiếp diễn).'],
        ['zh1_m_negation_bu_mei', 'Phó từ', 'Phủ định 不 / 没 / 别 (mỏ neo quá khứ)', 'BẮT BUỘC cài mỏ neo quá khứ 昨天: 昨天太忙，我[没]看电视.', 'Nhiễu L1: 不 (dịch "không" cho quá khứ), 别 (cấm đoán), 不是, 很.']
      ])
    },
    high: {
      subtitle: 'HSK 1+→2',
      unitRange: '10–16 chữ Hán',
      idiomBudget: '0 thành ngữ',
      forbidden:
        'CẤM 着, 过, 得, câu chữ 把/被, bổ ngữ kết quả/xu hướng/khả năng, câu 是……的, câu ghép điều kiện/nhượng bộ (只要/只有/虽然/尽管) và thành ngữ 4 chữ.',
      topics: expandTierTopics([
        ['zh1_h_aspect_le1', 'Thể động tác', 'Trợ từ động thái 了1 hoàn thành', 'Mỏ neo quá khứ + số lượng: 上午我在商店买[了]两本书.', 'Nhiễu sai chức năng L1: 呢, 吗, 吧, 的.'],
        ['zh1_h_modal_le2', 'Trợ từ', 'Trợ từ ngữ khí 了2 báo biến đổi trạng thái', 'Mỏ neo khuyên hành động ứng phó: 天气冷[了]，你要多穿一件衣服.', 'Nhiễu L1: 吗, 呢, 的, 吧.'],
        ['zh1_h_compare_bi1', 'So sánh', 'Câu so sánh bậc 1 (A 比 B + Adj)', 'So sánh 2 đối tượng rõ rệt: 今天买的苹果[比]昨天的甜 (KHÔNG thêm 很).', 'Nhiễu L1: 跟, 和, 很, 在 (sai cấu trúc so sánh hơn).'],
        ['zh1_h_particle_di', 'Trợ từ', 'Trợ từ kết cấu 地 (trạng ngữ miêu tả)', 'Tính từ + 地 + Động từ: 同学们认真[地]听老师讲课.', 'Nhiễu L1: 的 (nhầm định ngữ), 了, 吗, 呢.'],
        ['zh1_h_yibian', 'Câu ghép', 'Câu ghép đẳng lập 一边……，一边……', 'BẮT BUỘC giữ sẵn 1 vế 一边 làm mỏ neo: 哥哥[一边]听音乐，一边写汉字.', 'Nhiễu L1: 一起, 也, 都, 很 (không tạo cặp hô ứng với 一边).'],
        ['zh1_h_prep_cong', 'Giới từ', 'Giới từ 从 chỉ điểm xuất phát', 'Mỏ neo điểm xuất phát + hướng đích: 爸爸每天[从]家里走路去公司.', 'Nhiễu L1: 在 (tĩnh), 比, 跟, 是.'],
        ['zh1_h_serial_double_obj', 'Cấu trúc câu', 'Câu liên động sơ cấp & hai tân ngữ', 'Mỏ neo địa điểm -> hành động điển hình: 下午我去图书馆[借]两本汉语书.', 'Nhiễu sai ngữ cảnh/cấu trúc: 和, 在, 是, 吃.'],
        ['zh1_h_money_ban', 'Số & Lượng từ', 'Biểu đạt tiền tệ (块/毛) & vị trí 半', 'Mỏ neo giá tiền + 钱: 爸爸买的水果要四十五[块]钱 HOẶC 一小时[半] / [半]个小时.', 'Nhiễu L1: 个, 本, 口, 岁 (sai lượng từ tiền tệ).']
      ])
    }
  },

  // ==========================================================================
  // CẤP 2: zh_level_2 (HSK 2 — +81 điểm mới, tích lũy 129 điểm)
  // ==========================================================================
  zh_level_2: {
    low: {
      subtitle: 'HSK 2 Nền',
      unitRange: '11–17 chữ Hán',
      idiomBudget: '0 thành ngữ',
      forbidden:
        'CẤM câu chữ 把/被, bổ ngữ xu hướng đơn/kép (来/去, 出来), bổ ngữ khả năng (V得/不+C), động từ ly hợp tách phức tạp, 只有…才/无论…都/尽管…但是 và thành ngữ 4 chữ.',
      topics: expandTierTopics([
        ['zh2_l_modal_keneng', 'Động từ', 'Năng nguyện 可能 / 可以 / 应该 / 愿意', 'Mỏ neo suy đoán khách quan (trời tối/mưa): 天黑了，一会儿[可能]要下雨.', 'Nhiễu L1: 可以 (cho phép, không dùng cho mưa), 愿意 (ý chí), 会 (lệch sắc thái 要), 是.'],
        ['zh2_l_reduplication', 'Từ loại', 'Lặp lại động từ (AA / ABAB) & tính từ (AABB)', 'Động từ 2 âm tiết lặp kiểu ABAB: 你忙了一上午，先[休息休息]吧.', 'Nhiễu L1: 休休息息 (nhầm sang AABB), 休一休, 很休息, 休息了息.'],
        ['zh2_l_aspect_zhe', 'Thể động tác', 'Trợ từ động thái 着 duy trì trạng thái', 'Mỏ neo trạng thái kéo dài 一直: 教室的门一直开[着]，里面有人.', 'Nhiễu L1: 了 (đã xong, mâu thuẫn 一直), 过 (từng), 在 (trước V), 的.'],
        ['zh2_l_aspect_guo', 'Thể động tác', 'Trợ từ động thái 过 từng trải', 'BẮT BUỘC cài mỏ neo 以前 + số lần: 我以前去[过]一次北京，很漂亮.', 'Nhiễu L1: 着 (duy trì), 在, 的, 呢 (CẤM dùng 了 nếu không rõ trải nghiệm đã kết thúc hẳn).'],
        ['zh2_l_measure_words', 'Lượng từ', 'Danh lượng từ & động lượng từ chuyên biệt', 'Mỏ neo hành động đọc trọn vẹn từ đầu tới cuối: 这篇新课文我已经认真读了三[遍].', 'Nhiễu L1: 个 (lạm dụng 个), 本 (danh lượng từ), 位, 件.'],
        ['zh2_l_prep_li_wang', 'Giới từ', 'Giới từ 往 / 向 / 离 / 对 / 给', 'Mỏ neo khoảng cách tĩnh + 五百米: 我家[离]地铁站只有五百米.', 'Nhiễu L1: 从 (điểm bắt đầu, lỗi kinh điển L1), 在, 往, 给.'],
        ['zh2_l_result_comp1', 'Bổ ngữ', 'Bổ ngữ kết quả bậc 1 (V + 完/懂/错/好)', 'Mỏ neo phủ định 没 + 作业: 昨天太累了，我没写[完]作业.', 'Nhiễu L1: 了 (cấm sau 没), 着, 过, 得.'],
        ['zh2_l_approx_duo', 'Số từ', 'Số ước lượng 多 (<10 vs số chẵn chục)', 'Số chẵn chục + 多 + lượng từ: 爷爷今年已经七十[多]岁了.', 'Nhiễu L1: 几 (không đứng sau 七十), 半 (sai với tuổi), 个, 来 (dùng bậc 4).']
      ])
    },
    middle: {
      subtitle: 'HSK 2 Chuẩn',
      unitRange: '13–20 chữ Hán',
      idiomBudget: '0 thành ngữ',
      forbidden:
        'CẤM câu chữ 把/被, bổ ngữ xu hướng kép, bổ ngữ khả năng (V得/不+C), câu phức 只有…才/无论…都/尽管…但是 và thành ngữ 4 chữ.',
      topics: expandTierTopics([
        ['zh2_m_state_comp1', 'Bổ ngữ', 'Bổ ngữ trạng thái bậc 1 (V + 得 + Adj)', 'Động từ + 得 + 非常 + Tính từ: 姐姐现在汉语说[得]非常清楚.', 'Nhiễu L1: 的 (nhầm định ngữ), 地 (nhầm trạng ngữ), 着, 过.'],
        ['zh2_m_dir_comp_simple', 'Bổ ngữ', 'Bổ ngữ xu hướng đơn (V + Nơi + 来/去)', 'Mỏ neo góc nhìn người nói đang ở trong phòng: 外边下大雨了，你快回房间[来]吧.', 'Nhiễu L1: 去 (ngược hướng), 着, 过, 的.'],
        ['zh2_m_shi_de_past', 'Câu nhấn mạnh', 'Câu nhấn mạnh 是……的 (quá khứ)', 'Mỏ neo 昨天 + cuối câu 的: 我[是]昨天下午坐火车到北京的.', 'Nhiễu L1: 在, 有, 已经, 正在.'],
        ['zh2_m_compare_bi2', 'So sánh', 'Câu so sánh bậc 2 & 3 (更 / 还 / 一样 / 不如)', 'BẮT BUỘC cài 比 phía trước để cấm 很/非常: 哥哥比我高五厘米，也比我[更]喜欢运动.', 'Nhiễu L1: 很 (cấm sau 比), 非常 (cấm sau 比), 最 (so sánh nhất), 太.'],
        ['zh2_m_adv_jiu_cai', 'Phó từ', 'Phó từ thời gian & ngữ khí 就 vs 才', 'Mỏ neo sớm (8 giờ học, 7:30 đã tới + 了): 八点上课，他七点半[就]到教室了.', 'Nhiễu L1: 才 (muộn & cấm 了 cuối câu), 再, 还, 正在.'],
        ['zh2_m_adv_you_zai', 'Phó từ', 'Phó từ lặp lại 又 (quá khứ) vs 再 (tương lai)', 'Mỏ neo đã xảy ra rồi (今天上午...了): 昨天刚下过雨，今天上午[又]下雨了.', 'Nhiễu L1: 再 (chỉ tương lai — lỗi kinh điển L1), 别, 没, 正在.'],
        ['zh2_m_conj_suiran_yinwei', 'Câu ghép', 'Câu ghép 虽然…但是 & 因为…所以', 'Giữ sẵn vế 2 (可是/但是 hoặc 所以) làm mỏ neo: [虽然]今天外边很冷，但是教室里非常暖和.', 'Nhiễu sai logic L1: 因为, 如果, 只要, 所以 (CẤM đặt 可是 làm nhiễu của 但是).'],
        ['zh2_m_conj_ruguo_zhiyao', 'Câu ghép', 'Câu ghép 如果…就 / 只要…就 / 一…就', 'Mỏ neo điều kiện đủ + 就一定能: [只要]你每天坚持练习，汉语就一定能提高.', 'Nhiễu sai logic L1: 虽然, 因为, 不但, 所以 (CẤM đặt 如果 và 要是/假如 làm nhiễu nhau).']
      ])
    },
    high: {
      subtitle: 'HSK 2+→3',
      unitRange: '15–23 chữ Hán',
      idiomBudget: '0 thành ngữ',
      forbidden:
        'CẤM câu chữ 把/被, bổ ngữ xu hướng kép/trừu tượng (下来/起来 trạng thái), câu đa trùng 二重复句 và thành ngữ 4 chữ.',
      topics: expandTierTopics([
        ['zh2_h_existential_zhe', 'Cấu trúc câu', 'Câu tồn hiện bậc 1 (Nơi chốn + V + 着 + N)', 'Không có 在 đầu câu, đục 着: 教室前边的白墙上挂[着]一张中国地图.', 'Nhiễu L1: 了 (mất trạng thái tồn tại), 过, 的, 在.'],
        ['zh2_h_budan_erqie', 'Câu ghép', 'Câu ghép tăng tiến 不但……，而且……', 'Giữ sẵn 而且 ở vế 2 làm mỏ neo: 这位新老师[不但]课讲得很清楚，而且非常耐心.', 'Nhiễu sai cặp L1: 虽然, 因为, 如果, 但是.'],
        ['zh2_h_huozhe_haishi', 'Liên từ', 'Phân biệt 或者 (trần thuật) vs 还是 (nghi vấn)', 'Câu trần thuật có dấu chấm cuối câu: 周末我通常在家看书，[或者]去公园散步.', 'Nhiễu L1: 还是 (chỉ dùng trong câu hỏi), 但是, 而且, 所以.'],
        ['zh2_h_yuelaiyue_you', 'Cụm cố định', 'Cấu trúc 越来越 + Adj & 又……又……', 'Mỏ neo vế sau 也越来越少了: 这里的冬天[越来越]冷，街上的行人也越来越少了.', 'Nhiễu L1: 很 (không diễn biến đổi tăng dần), 非常, 最, 越 (thiếu vế 越).'],
        ['zh2_h_kuaiyao_jiuyao', 'Thời gian', 'Sắp xảy ra 快要……了 vs 就要……了', 'BẮT BUỘC cài mốc thời gian cụ thể đầu câu (cấm 快要): 下个星期一我们[就要]参加期末考试了.', 'Nhiễu L1: 快要 (cấm đi với mốc thời gian cụ thể), 已经, 正在, 刚.'],
        ['zh2_h_modal_bixu', 'Phó từ', 'Phó từ tình thái 必须 / 一定 / 也许 / 差不多', 'Mỏ neo quy định bắt buộc (重要会议): 明天上午有重要会议，你[必须]准时到达公司.', 'Nhiễu sai cực tính/sắc thái: 也许 (chưa chắc), 差不多, 好像, 不必须.'],
        ['zh2_h_de_phrase', 'Cụm từ', 'Cụm chữ 的 (的字短语 tỉnh lược N)', 'Tỉnh lược 词典 đã nêu ở vế trước: 桌子上有两本词典，那本新[的]是图书馆借的.', 'Nhiễu L1: 地, 得, 了, 着.'],
        ['zh2_h_ne_elliptical', 'Câu hỏi', 'Câu hỏi tỉnh lược N + 呢？ & 是不是', 'Vế trước đã hỏi trọn, vế sau hỏi tắt: 我已经买好火车票了，你的票[呢]？', 'Nhiễu L1: 吗 (sai câu hỏi tỉnh lược), 吧, 了, 的.']
      ])
    }
  },

  // ==========================================================================
  // CẤP 3: zh_level_3 (HSK 3 — +81 điểm mới, tích lũy 210 điểm)
  // ==========================================================================
  zh_level_3: {
    low: {
      subtitle: 'HSK 3 Nền',
      unitRange: '16–24 chữ Hán',
      idiomBudget: '0 thành ngữ',
      forbidden:
        'CẤM câu chữ 把/被 (thuộc bậc Middle), bổ ngữ xu hướng nghĩa trừu tượng (下来/下去 trạng thái), 只有…才/无论…都/尽管…但是 và thành ngữ 4 chữ.',
      topics: expandTierTopics([
        ['zh3_l_separable_verbs', 'Động từ', 'Động từ ly hợp 离合词 (chèn 了/số lượng)', 'Tách đôi 睡觉 chèn 了 + thời lượng: 昨天晚上我只睡[了]五个小时觉，现在很困.', 'Nhiễu L1: 着, 过 (sai ngữ cảnh tối qua cụ thể), 的, 觉 (tạo 睡觉五个小时觉).'],
        ['zh3_l_indef_pronouns', 'Đại từ', 'Đại từ nghi vấn dùng nhậm chỉ (谁/什么 + 都)', 'Mỏ neo 都能 ở câu trần thuật: 这道基础题非常简单，我们班[谁]都能很快做出来.', 'Nhiễu L1: 别人, 自己 (lệch phạm vi toàn lớp), 大家 (không kết hợp sắc thái nhậm chỉ), 吗.'],
        ['zh3_l_dir_comp_compound', 'Bổ ngữ', 'Bổ ngữ xu hướng kép (V + 进/出 + Nơi + 来/去)', 'Mỏ neo người nói ở trong lớp học: 老师刚走进教室[来]，同学们就立刻安静了.', 'Nhiễu L1: 去 (ngược góc nhìn), 着, 过, 得.'],
        ['zh3_l_potential_comp1', 'Bổ ngữ', 'Bổ ngữ khả năng bậc 1 (V + 得/不 + 动/完/懂)', 'Mỏ neo cầu cứu 你帮帮我吧: 这么多行李我一个人拿[不]动，你帮帮我吧.', 'Nhiễu L1: 没 (sai bổ ngữ khả năng), 别, 很, 能 (sai vị trí giữa 拿 và 动).'],
        ['zh3_l_duration_comp', 'Bổ ngữ', 'Bổ ngữ thời lượng & động lượng có tân ngữ', 'Lặp động từ sau tân ngữ: 他在北京学中文[学]了两年，现在说得很流利.', 'Nhiễu L1: 过, 着, 的, 了 (bỏ lặp động từ thành 学中文了两年).'],
        ['zh3_l_degree_comp1', 'Bổ ngữ', 'Bổ ngữ kết quả 2 (到/住) & mức độ 1 (得很)', 'BẮT BUỘC dùng 得 trước 很: 爬了一整天山，大家现在都累[得]很，只想休息.', 'Nhiễu L1: 的, 地, 了, 着.'],
        ['zh3_l_verb_copying', 'Cấu trúc câu', 'Câu lặp động từ 重动句 (V + O + V + 得)', 'Mỏ neo 打篮球 + 得很好: 我哥哥打篮球[打]得很好，经常参加学校比赛.', 'Nhiễu L1: 了, 着, 地, 做 (sai động từ lặp lại).'],
        ['zh3_l_affixes_men', 'Hình vị', 'Tiền tố 老-/小-/第- & hậu tố -家/-子/-们', 'Mỏ neo danh từ nghề nghệ thuật (画...画的画): 那位年轻的画[家]画的风景画非常特别.', 'Nhiễu L1: 子, 头, 们 (lỗi dùng 们 với 1 người), 个.']
      ])
    },
    middle: {
      subtitle: 'HSK 3 Chuẩn',
      unitRange: '18–26 chữ Hán',
      idiomBudget: '0 thành ngữ',
      forbidden:
        'CẤM câu 把 mở rộng/gây khiến, bị động 被…所…, 不但不…反而…, 既然…就… và thành ngữ 4 chữ.',
      topics: expandTierTopics([
        ['zh3_m_ba_sentence1', 'Câu chữ 把', 'Câu chữ 把 bậc 1 (vị trí phủ định & xử trí)', 'Phủ định 没 đặt TRƯỚC 把 (mỏ neo 昨天): 他昨天太忙，[没]把那本词典还给图书馆.', 'Nhiễu L1: 不 (sai thì quá khứ), 别 (cấm đoán), 被, 给.'],
        ['zh3_m_bei_sentence1', 'Câu bị động', 'Câu bị động bậc 1 (被 có tác nhân)', 'Mỏ neo đồ vật chịu tác động xấu (新手机...摔坏了): 我放在桌上的新手机[被]弟弟不小心摔坏了.', 'Nhiễu L1: 把 (ngược chiều chủ–bị động), 给, 向, 对.'],
        ['zh3_m_yue_yue', 'Cố định', 'Cấu trúc 越……越…… & 一……也/都+不/没', 'Giữ sẵn vế 2 越觉得 làm mỏ neo: 这篇文章我[越]读越觉得有意思，一口气读完了.', 'Nhiễu L1: 更, 越来越, 很, 最.'],
        ['zh3_m_chule_yiwai', 'Cố định', 'Cấu trúc 除了……(以外)，……还/也/都……', 'Giữ sẵn 以外，他还 làm mỏ neo: [除了]学习专业课以外，他还参加了学校的书法社团.', 'Nhiễu sai cấu trúc: 因为, 为了, 虽然, 如果.'],
        ['zh3_m_zhiyou_cai', 'Câu ghép', 'Điều kiện duy nhất 只有……，才……', 'Giữ sẵn 才 ở vế 2 làm mỏ neo: [只有]坚持每天多听多说，你的口语水平才会明显提高.', 'Nhiễu L1: 只要 (đi với 就), 如果 (đi với 就), 虽然, 因为.'],
        ['zh3_m_pivotal_v1zhev2', 'Cấu trúc câu', 'Câu kiêm ngữ bậc 1 & liên động V1 + 着 + V2', 'Mỏ neo cách thức hành động đồng thời: 班长笑[着]走进来，请大家立刻准备明天的讨论.', 'Nhiễu L1: 了, 过, 在 (lỗi chuyển di tiếng Việt), 地.'],
        ['zh3_m_compare_bi4', 'So sánh', 'Câu so sánh bậc 4 (比 + 多/少/早/晚 + V)', 'Mỏ neo chuẩn bị thi + 起床半个小时: 为了准备这次考试，她每天比我[早]起床半个小时.', 'Nhiễu L1: 很 (cấm sau 比), 更 (sai với 半个小时 đứng sau), 快, 非常.'],
        ['zh3_m_adv_zhongyu', 'Phó từ', 'Phó từ ngữ khí & tần suất HSK 3 (终于/果然/根本)', 'Mỏ neo quá trình nỗ lực lâu dài (经过三个月努力): 经过三个月的努力复习，他[终于]顺利通过了考试.', 'Nhiễu L1: 果然 (đúng như đoán), 本来 (vốn dĩ), 根本 (cần phủ định), 往往 (thường lệ).']
      ])
    },
    high: {
      subtitle: 'HSK 3+→4',
      unitRange: '20–28 chữ Hán',
      idiomBudget: '0 thành ngữ',
      forbidden:
        'CẤM bổ ngữ xu hướng nghĩa trừu tượng bậc 5–6 (起来/下来 trạng thái), 被…所…, 不料/倘若/固然/以致 và thành ngữ 4 chữ văn ngôn.',
      topics: expandTierTopics([
        ['zh3_h_choice_concess', 'Câu ghép', 'Lựa chọn 不是…就是… & nhượng bộ X是X，就是…', 'Mỏ neo lặp tính từ 好看...好看，就是: 这件大衣好看[是]好看，就是价格对学生来说有点儿贵.', 'Nhiễu L1: 很, 也, 都, 非常.'],
        ['zh3_h_youyu_yinci', 'Câu ghép', 'Nhân quả 由于…因此 & mục đích 为了', 'Giữ sẵn 因此 ở vế 2 làm mỏ neo: [由于]昨晚下了一场大雪，因此今天早上的航班都推迟了.', 'Nhiễu L1: 为了 (mục đích), 虽然, 除了, 只要 (CẤM đặt 因为 làm nhiễu của 由于).'],
        ['zh3_h_rhetorical_nandao', 'Nhấn mạnh', 'Phản vấn bậc 1 (难道……吗？ / 一点儿也不)', 'Mỏ neo 吗 cuối câu + phủ định nhấn mạnh: 这件事大家都已经知道了，[难道]你到现在还不知道吗？', 'Nhiễu L1: 其实, 果然, 当然, 已经.'],
        ['zh3_h_dui_laishuo', 'Cố định', 'Cụm 对……来说, 从……起 & lặp lượng từ', 'Giữ sẵn 来说 làm mỏ neo: [对]刚来中国的留学生来说，适应当地饮食习惯需要时间.', 'Nhiễu L1: 跟, 向, 把, 给.'],
        ['zh3_h_prep_zicong', 'Giới từ', 'Giới từ 自从 (quá khứ), 按照, 朝, 由', 'Mỏ neo mốc quá khứ + 以后: [自从]搬到新校区以后，同学们去图书馆看书方便多了.', 'Nhiễu L1: 为了, 按照, 关于, 把.'],
        ['zh3_h_complex_attr', 'Định ngữ', 'Định ngữ phức ([S + VP] + 的 + N)', 'Mệnh đề đứng trước 那件衣服: 妈妈上周在超市给我买[的]那件衣服又便宜又好看.', 'Nhiễu L1: 地, 得, 了, 着.'],
        ['zh3_h_approx_zuoyou', 'Số từ', 'Số ước lượng bậc 2 (左右 / 前后)', 'Ước lượng số tuổi dùng 左右 sau số: 那位新来的经理看起来三十五岁[左右]，说话很有条理.', 'Nhiễu L1: 前后 (dùng cho mốc thời gian lễ/giờ), 大概 (đứng trước số), 以上 (khác nghĩa), 来.'],
        ['zh3_h_spoken_dou_le', 'Khẩu ngữ', 'Mẫu khẩu ngữ HSK 3 (都……了 / X就X吧)', 'Mỏ neo muộn + 了 cuối vế: [都]晚上十一点半了，你怎么还在客厅里玩儿电脑游戏？', 'Nhiễu L1: 还, 刚, 才, 正在.']
      ])
    }
  },

  // ==========================================================================
  // CẤP 4: zh_level_4 (HSK 4 — +76 điểm mới, tích lũy 286 điểm)
  // ==========================================================================
  zh_level_4: {
    low: {
      subtitle: 'HSK 4 Nền',
      unitRange: '22–32 chữ Hán',
      idiomBudget: '<= 1 thành ngữ sơ khai',
      forbidden:
        'CẤM hư từ văn ngôn đơn âm (于/之/所/乃/皆/未/勿/矣), câu 把 gây khiến, bị động 被…所…, 句群 và thành ngữ điển cố bậc 7–9.',
      topics: expandTierTopics([
        ['zh4_l_ba_sentence2', 'Câu chữ 把', 'Câu chữ 把 bậc 2 (trạng ngữ + động lượng)', 'Mỏ neo 刚才做过的阅读题目 + 认真检查一遍: 考完试以后，请你[把]刚才做过的阅读题目认真检查一遍.', 'Nhiễu L1: 被 (bị động), 给, 对, 向.'],
        ['zh4_l_bei_no_agent', 'Câu bị động', 'Câu bị động bậc 2 lược tác nhân (被 + V)', 'Không có tác nhân (CẤM 叫/让): 经过半年的维修，这座古老的石桥终于[被]彻底修好了.', 'Nhiễu L1: 叫 (bắt buộc có tác nhân), 让 (bắt buộc có tác nhân), 把, 给.'],
        ['zh4_l_dir_comp_result', 'Bổ ngữ', 'Bổ ngữ xu hướng bậc 3 (想起来 vs 想出来)', 'Mỏ neo nhớ lại chuyện đã quên (昨天忘带钥匙): 听了朋友的提醒，我才突然想[起来]昨天忘带钥匙了.', 'Nhiễu L1: 出来 (nghĩ ra ý tưởng mới), 下去, 过去, 进去.'],
        ['zh4_l_multi_attr', 'Định ngữ', 'Trật tự định ngữ đa tầng 多项定语', 'Sau cụm V 戴着眼镜的 đặt định ngữ miêu tả sát N: 站在门口的那位戴着眼镜的[高个子]老人就是校长.', 'Nhiễu sai trật tự/từ loại: 高个子的老人, 戴着眼镜, 那位高个子, 很高个子.'],
        ['zh4_l_guanyu_duiyu', 'Giới từ', 'Phân biệt 关于 (phạm vi) vs 对于 (thái độ)', 'Đứng đầu câu nêu phạm vi chủ đề thông báo: [关于]下个月出国交换项目的具体安排，学院明天会发布通知.', 'Nhiễu L1: 对于 (thái độ), 按照, 根据, 对.'],
        ['zh4_l_zuowei_genju', 'Giới từ', 'Giới từ thân phận & căn cứ 作为 / 根据 / 替', 'Mỏ neo thân phận 负责人 + 必须负责: [作为]这个研究团队的负责人，他必须对最终的实验结果负责.', 'Nhiễu L1: 成为 (động từ "trở thành"), 根据 (căn cứ), 按照, 替.'],
        ['zh4_l_adv_jingran', 'Phó từ', 'Phó từ ngữ khí HSK 4 (竟然 / 究竟 / 反而 / 未必)', 'Mỏ neo trái dự đoán 原本以为会输，没想到: 大家原本以为会输，没想到我们[竟然]拿了第一名.', 'Nhiễu L1: 果然 (đúng dự đoán), 一定, 必然, 本来.'],
        ['zh4_l_modal_dei_conj', 'Động từ & Liên từ', 'Năng nguyện 得 (phải) & liên từ 并 / 以及 / 此外', 'Mỏ neo bắt buộc thực tế (大幅降温): 天气预报说明天会大幅降温，出门时你[得]多穿一件厚外套.', 'Nhiễu L1: 的, 地, 会 (sai sắc thái bắt buộc), 不得.']
      ])
    },
    middle: {
      subtitle: 'HSK 4 Chuẩn',
      unitRange: '24–35 chữ Hán',
      idiomBudget: '<= 1 thành ngữ sơ khai',
      forbidden:
        'CẤM hư từ văn ngôn cấp 6–9 (与/于/所/之), 把 gây khiến, 被…所…, 无非…而已, 固然/倘若/以致/鉴于 và thành ngữ điển cố bậc 7–9.',
      topics: expandTierTopics([
        ['zh4_m_bushi_ershi', 'Câu ghép', 'Đẳng lập 不是……，而是…… & 既……，又……', 'Giữ sẵn 而是 ở vế 2 làm mỏ neo: 成功[不是]靠一两次好运气，而是靠每天认真努力和长期积累.', 'Nhiễu L1: 就是, 虽然, 不但, 既然.'],
        ['zh4_m_wulun_dou', 'Câu ghép', 'Điều kiện toàn phần 无论……，都/也……', 'Mỏ neo đại từ nghi vấn 多大 + 都: [无论]将来遇到多大的困难，我们都应该保持冷静并积极面对.', 'Nhiễu L1: 尽管, 虽然, 既然, 因为 (CẤM đặt 不管 làm nhiễu của 无论).'],
        ['zh4_m_jiran_jiu', 'Câu ghép', 'Nhân quả suy luận 既然……，就……', 'Mỏ neo tiền đề đã xác thực 已经决定 + 就应该: [既然]你已经决定报名参加这次比赛，就应该提前做好充分准备.', 'Nhiễu L1: 因为 (đi với 所以), 虽然, 无论, 除非.'],
        ['zh4_m_fouze_wanyi', 'Câu ghép', 'Giả thiết cảnh báo 否则 / 万一 / 假如', 'Mỏ neo lời khuyên vế 1 + hậu quả xấu vế 2: 出门前请再仔细核对护照和机票，[否则]到了机场会很麻烦.', 'Nhiễu L1: 因此, 于是, 并且, 所以.'],
        ['zh4_m_napa_shenzhi', 'Câu ghép', 'Nhượng bộ 哪怕……，也…… & tăng tiến 甚至', 'Mỏ neo mức độ cực đoan (连续三天没回家): 为了完成这项重要实验，他[甚至]连续三天在实验室里没有回家.', 'Nhiễu L1: 反而, 既然, 否则, 虽然.'],
        ['zh4_m_pivotal_shi', 'Cấu trúc câu', 'Câu kiêm ngữ bậc 2 gây khiến trang trọng (使)', 'Mỏ neo chủ ngữ trừu tượng 宝贵经历 + 改变看法: 那次去乡村支教的宝贵经历[使]她彻底改变了自己对未来的看法.', 'Nhiễu L1: 把, 被, 给, 对.'],
        ['zh4_m_double_neg_budebu', 'Nhấn mạnh', 'Phủ định kép & bất đắc dĩ 不得不 + V', 'Mỏ neo tình huống ép buộc (紧急电话 -> 取消聚会): 由于接到公司的紧急电话，我[不得不]取消今晚的聚会.', 'Nhiễu L1: 不一定, 不用, 不可以, 忍不住.'],
        ['zh4_m_fraction_percent', 'Số từ', 'Phân số (Y分之X), phần trăm & bội số 倍', 'Mỏ neo 百分之 + số tăng trưởng: 今年这个城市的地铁总长度比五年前增长了[百分之]六十，出行很方便.', 'Nhiễu L1: 分之百, 六十倍, 十分之, 两倍 (lỗi đảo mẫu-tử số L1).']
      ])
    },
    high: {
      subtitle: 'HSK 4+→5',
      unitRange: '26–38 chữ Hán',
      idiomBudget: '<= 1 thành ngữ',
      forbidden:
        'CẤM hư từ văn ngôn cấp 6–9 (之/于/以/所/乃/皆/矣), phó từ bậc 6 (特意/不禁), 把 gây khiến, 句群 phức tạp và thành ngữ điển cố bậc 7–9.',
      topics: expandTierTopics([
        ['zh4_h_raner_yushi', 'Câu ghép', 'Chuyển ngoặt văn viết 然而 & kế tiếp 于是', 'Mỏ neo 原本以为...却比想象中复杂: 他原本以为换个环境就能缓解压力，[然而]现实情况却比想象中复杂得多.', 'Nhiễu L1: 而且, 于是, 因此, 并且.'],
        ['zh4_h_zai_xia_yilai', 'Cố định', 'Khung 在……下 / 方面 & 自……以来', 'Giữ sẵn 在大家的共同努力 làm mỏ neo: 在大家的共同努力[下]，这个环保项目终于顺利完成了预期目标.', 'Nhiễu L1: 里, 上, 前, 中 (sai hậu phương vị từ với 努力).'],
        ['zh4_h_shi_de_stance', 'Câu nhấn mạnh', 'Câu 是……的 bậc 2 khẳng định thái độ', 'Khung khẳng định niềm tin 是完全可以克服 + 的: 只要大家共同面对挑战，这场暂时的困难是完全可以克服[的].', 'Nhiễu L1: 了, 着, 地, 吗.'],
        ['zh4_h_laideji_phrases', 'Cụm cố định', 'Cụm 4 chữ & phân biệt 来得及 / 来不及', 'Mỏ neo chỉ còn 15 phút (只剩十五分钟): 距离高铁发车只剩十五分钟了，再不打车恐怕就[来不及]了.', 'Nhiễu L1: 来不了 (không đến được), 不及时 (dịch L1), 赶得上 (ngược nghĩa), 来得及.'],
        ['zh4_h_purpose_hao', 'Câu ghép', 'Câu ghép mục đích khẩu ngữ V1，好 + Mục đích', 'Mỏ neo lời khuyên vế 1 + mục đích tiện lợi vế 2: 你最好把开会重点记录下来，[好]在下次汇报时作为参考.', 'Nhiễu L1: 才, 而, 却, 竟然.'],
        ['zh4_h_que_like_dunshi', 'Phó từ', 'Phó từ chuyển ngoặt 却 (sau chủ ngữ) & 立刻/顿时', 'Đặt SAU chủ ngữ 他 để đối lập vế đầu: 大家都劝他先休息几天，但他[却]坚持要先把这份报告写完.', 'Nhiễu L1: 但是 (trước chủ ngữ), 然而 (trước S), 虽然, 于是 (CẤM đặt 马上 chung nhiễu 立刻).'],
        ['zh4_h_yi_bi_yi', 'Cố định', 'Mô thức 一MW比一MW (一天比一天)', 'Mỏ neo diễn tiến theo ngày (最近这几天): 最近这几天的天气[一天比一天]暖和，公园里的桃花已经陆续开放了.', 'Nhiễu L1: 一年比一年 (lệch 最近几天), 一次比一次, 一天多一天, 非常.'],
        ['zh4_h_spoken_shuoshme', 'Khẩu ngữ', 'Khẩu ngữ kiên quyết 说什么也得', 'Mỏ neo quyết tâm cao độ (工作再忙...抽出时间): 老同学专门来看我，今天工作再忙我[说什么也得]抽出时间去见他.', 'Nhiễu L1: 不管什么, 怎么可能, 差不多, 说不定.']
      ])
    }
  },

  // ==========================================================================
  // CẤP 5: zh_level_5 (HSK 5 — +71 điểm mới, tích lũy 357 điểm)
  // ==========================================================================
  zh_level_5: {
    low: {
      subtitle: 'HSK 5 Nền',
      unitRange: '28–40 chữ Hán',
      idiomBudget: '<= 1 thành ngữ trung tính',
      forbidden:
        'CẤM hư từ văn ngôn cấp 6–9 (于/之/所/乃/皆/凡/未/勿/矣), 把 gây khiến, 被…所…, 三重复句 và thành ngữ điển cố cấp 7–9.',
      topics: expandTierTopics([
        ['zh5_l_notional_passive', 'Câu bị động', 'Câu bị động ẩn ý 意念被动句 (Vật + V + C)', 'Không cần 被 mà vẫn mang nghĩa bị động hoàn chỉnh: 经过整理，书房里杂乱的文件终于全部归类[放好]了.', 'Nhiễu L1: 放着 (thiếu kết quả xong), 放 (thiếu bổ ngữ), 放过, 被放.'],
        ['zh5_l_ba_sentence3', 'Câu chữ 把', 'Câu chữ 把 bậc 3 (把O一V，就……)', 'Mỏ neo 往沙发上一扔，立刻跑出去: 听到这个好消息，他[把]手里的书包往沙发上一扔，立刻跑了出去.', 'Nhiễu L1: 被, 给, 向, 对.'],
        ['zh5_l_youzhe_vy', 'Câu chữ 有', 'Câu chữ 有 bậc 3 (有着 + danh từ trừu tượng)', 'Mỏ neo đối tượng trừu tượng 深远的文化影响: 这座古镇至今保留着传统建筑，在当地[有着]深远的文化影响.', 'Nhiễu L1: 有了 (mất sắc thái tồn tại bền vững), 有过, 具有着 (ghép thừa 着), 在.'],
        ['zh5_l_state_comp2', 'Bổ ngữ', 'Bổ ngữ trạng thái bậc 2 (V + 得 + Mệnh đề)', 'Sau động từ 看 là mệnh đề hệ quả 连新闻都忘了: 昨晚那部历史剧太精彩了，爷爷看[得]连晚间新闻都忘了.', 'Nhiễu L1: 地 (lỗi L1 rất cao trước mệnh đề), 的, 着, 过.'],
        ['zh5_l_potential_bude', 'Bổ ngữ', 'Bổ ngữ khả năng V得/不得 (cấm/không nên)', 'Mỏ neo cảnh báo ngộ độc (野生蘑菇...食物中毒): 这种没有经过检测的野生蘑菇绝对吃[不得]，很容易食物中毒.', 'Nhiễu L1: 不了 (ăn không hết), 不下 (nhét không vừa), 不起 (không đủ tiền), 不完.'],
        ['zh5_l_adv_bijing', 'Phó từ', 'Phó từ ngữ khí HSK 5 (毕竟 / 居然 / 倒是 / 过于)', 'Mỏ neo lý do cốt lõi thông cảm (第一次登台): 虽然他在演讲中略显紧张，但[毕竟]是第一次登上这么大的舞台，大家都很理解.', 'Nhiễu L1: 到底, 竟然, 反而, 过于.'],
        ['zh5_l_prep_jiang_ping', 'Giới từ', 'Giới từ văn viết 将, 凭, 依据', 'Văn phong báo cáo khoa học trang trọng: 为确保数据客观真实，研究小组决定[将]所有问卷进行重新分类统计.', 'Nhiễu L1: 被, 由, 向, 对.'],
        ['zh5_l_bici_side', 'Đại từ & Trợ từ', 'Đại từ 彼此 / 如此 & trợ từ tỷ dụ 似的', 'Mỏ neo hai đối tác tin cậy lẫn nhau: 多年来两家企业在研发领域[彼此]信任、密切合作，取得了共同成果.', 'Nhiễu L1: 各自 (riêng lẻ), 自己, 别人, 似的.']
      ])
    },
    middle: {
      subtitle: 'HSK 5 Chuẩn',
      unitRange: '30–44 chữ Hán',
      idiomBudget: '<= 1 thành ngữ trung tính',
      forbidden:
        'CẤM hư từ văn ngôn cấp 6–9 (所/于/之/乃/皆/凡/未/勿/矣), 把 gây khiến, 被…所…, 三重复句, 句群 nâng cao và thành ngữ điển cố cấp 7–9.',
      topics: expandTierTopics([
        ['zh5_m_dir_comp_state', 'Bổ ngữ', 'Bổ ngữ xu hướng bậc 4 (下来 / 下去 / 起来)', 'Mỏ neo tiếp tục về tương lai 坚持...长期推行: 只要大家把这项利民政策长期推行[下去]，农村教育条件一定会改善.', 'Nhiễu L1: 下来 (quá khứ tới nay), 起来 (bắt đầu), 过来, 出来.'],
        ['zh5_m_multi_adverbial', 'Trạng ngữ', 'Trật tự trạng ngữ đa tầng 多项状语', 'Cách thức + 地 đặt TRƯỚC 向同学们: 昨天下午在报告厅里，那位教授[认真地]向同学们介绍了最新科研成果.', 'Nhiễu L1: 认真的 (sai 的), 认真得 (sai 得), 认真着, 向认真.'],
        ['zh5_m_jinguan_jishi', 'Câu ghép', 'Phân biệt 尽管……但是 (sự thật) vs 即使……也', 'Mỏ neo sự thật đã xảy ra + 但是: [尽管]今年国际原材料价格持续上涨，但是这家工厂仍然保持了稳定的出口量.', 'Nhiễu L1: 即使 (giả thiết, đi với 也), 无论, 既然, 除非.'],
        ['zh5_m_yidan_chufei', 'Câu ghép', 'Giả thiết 一旦……就 & điều kiện 除非……才/否则', 'Mỏ neo bước ngoặt bất lợi + 就很难: [一旦]错过了这次难得的行业转型机遇，这家企业今后就很难再占据优势.', 'Nhiễu L1: 除非 (đi với 才/否则), 虽然, 既然, 尽管.'],
        ['zh5_m_yiner_conger', 'Câu ghép', 'Nhân quả 因而 vs 从而 (hệ quả từ biện pháp)', 'Mỏ neo biện pháp tích cực dẫn tới nâng cao hiệu suất: 新线上预约系统缩短了排队时间，[从而]显著提升了医院的整体效率.', 'Nhiễu L1: 然而 (chuyển ngoặt), 反而 (trái ngược), 除非, 即使.'],
        ['zh5_m_huoshi_zai_ye', 'Câu ghép', 'Chọn lựa 或是……或是 & rút gọn S + 再 + Adj + 也', 'Mỏ neo 也 + phủ định kiên định: 面对科研难题，前方的道路[再]曲折艰难，年轻研究员们也没有放弃过.', 'Nhiễu L1: 更, 越, 很, 最.'],
        ['zh5_m_gen_xiangbi', 'So sánh', 'Câu so sánh văn viết 跟……相比 (cấm thừa 比)', 'Giữ sẵn 相比 làm mỏ neo (KHÔNG thêm 比): [跟]十年前的传统零售模式相比，如今的智慧商业模式显然更具活力.', 'Nhiễu L1: 比 (dư thừa với 相比), 向, 离, 把.'],
        ['zh5_m_cong_laikan', 'Cố định', 'Mô thức 从……来看, 拿……来说 & 再也不/没', 'Giữ sẵn 来看 làm mỏ neo góc độ dữ liệu: [从]目前公布的季度经济数据来看，新能源产业已成为核心增长动力.', 'Nhiễu L1: 对 (đi với 来说), 把, 往, 被.']
      ])
    },
    high: {
      subtitle: 'HSK 5+→6',
      unitRange: '32–48 chữ Hán',
      idiomBudget: '<= 1 thành ngữ trung tính',
      forbidden:
        'CẤM văn ngôn cổ sâu (乃/皆/凡/未/勿/矣/兹/何), 被…所…, 三重复句 và thành ngữ điển cố bậc 7–9.',
      topics: expandTierTopics([
        ['zh5_h_two_layer_complex', 'Câu ghép', 'Câu đa trùng bậc 1 二重复句1 (2 tầng logic)', 'Mỏ neo giả thiết nhượng bộ tầng 2 + 也要: 我决定申请去中国读研，[即使]专业课程难度很高，我也要努力克服障碍.', 'Nhiễu L1: 尽管 (sự thật, sai với quyết định tương lai), 虽然, 既然, 因为.'],
        ['zh5_h_budanmei_faner', 'Câu ghép', 'Tăng tiến nghịch chiều 不但没有……，反而……', 'Mỏ neo quá khứ + 反而: 遭遇那次市场挫折之后，他[不但没有]失去信心，反而更加冷静地调整了发展策略.', 'Nhiễu L1: 不仅 (thiếu phủ định), 虽然没有 (sai cặp với 反而), 不但不 (sai thì quá khứ), 既没有.'],
        ['zh5_h_four_char_hsk5', 'Cụm cố định', 'Cụm 4 chữ HSK 5 (有说有笑 / 没完没了)', 'Mỏ neo không khí ấm cúng bên lửa trại: 大家围坐在篝火旁[有说有笑]，回顾共同奋斗的青春岁月，气氛格外融洽.', 'Nhiễu L1: 有说有听 (tự chế L1), 没完没了 (nghĩa tiêu cực), 想来想去 (lo nghĩ), 走来走去.'],
        ['zh5_h_dilemma_yebushi', 'Khẩu ngữ', 'Mẫu lưỡng nan X 也不是，Y 也不是', 'Giữ sẵn vế 2 拒绝也不是 làm mỏ neo đối xứng: 面对双方不同要求，谈判代表非常为难，答应[也不是]，拒绝也不是.', 'Nhiễu L1: 都不行, 也不是了, 不是, 也不行.'],
        ['zh5_h_synonyms_hsk5', 'Cận nghĩa từ', 'Cận nghĩa từ HSK 5 (以为 vs 认为 / 反映 vs 反应)', 'Mỏ neo nhận định sai khác thực tế (起初...没想到): 起初我[以为]这份翻译两天就能完成，没想到查资料就花了三天.', 'Nhiễu L1: 认为 (quan điểm kiên định), 同意, 觉得 (thiếu sắc thái nhầm tưởng), 知道.'],
        ['zh5_h_bei_gei_passive', 'Câu bị động', 'Câu bị động bậc 3 tăng cường bằng 给', 'Đặt 给 sau tác nhân trước động từ 误删: 我整理了一周的实验数据竟然被实习生不小心[给]误删了，真令人头疼.', 'Nhiễu L1: 把, 向, 替, 对.'],
        ['zh5_h_adv_bian_jianjian', 'Phó từ', 'Phó từ văn viết 便 & 渐渐 vs 慢慢', 'Mỏ neo biến đổi tự nhiên theo mùa (秋风渐起): 随着秋风渐起，山谷里的枫叶[渐渐]染上了深红色，吸引大批摄影爱好者.', 'Nhiễu L1: 慢慢 (tốc độ chậm chủ động), 赶紧 (gấp gáp), 突然 (đột ngột), 立刻.'],
        ['zh5_h_time_cohesion', 'Liên kết', 'Liên kết thời gian 后来 (quá khứ) vs 然后 / 以后', 'Mỏ neo 起初...成了挚友 (quá khứ kéo dài): 起初他们只是通过书信交流观点，[后来]因共同参与跨国研究而成了挚友.', 'Nhiễu L1: 然后 (chuỗi thao tác ngắn), 以后 (thiếu điểm đối chiếu 起初), 其次 (liệt kê), 马上.']
      ])
    }
  }
};