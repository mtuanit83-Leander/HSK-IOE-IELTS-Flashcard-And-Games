// ============================================================================
// FILE: src/engines/pedagogy/zhSyllabusAdvanced.js
// NGUỒN GỐC: Tầng 3 (Engines/Pedagogy) — Ma trận Giáo trình Tiếng Trung HSK 6–9
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 30/12/2026 - 00:04 (GMT+7)
// NHIỆM VỤ: Lưu trữ chuẩn hóa 12 bậc kiến thức (zh_level_6 -> zh_level_9 x
//           low / middle / high) gồm đúng 96 chuyên đề ngữ pháp cốt lõi
//           (8 chuyên đề/bậc) biên dịch 1:1 từ chuẩn quốc tế HSK 3.0
//           (GF 0025-2021 — Hạng mục 【六01–六67】 & kho 148 điểm Cấp 7–9
//           【七—九001–148】) cùng Văn ngôn cổ điển (文言文) & lỗi chuyển di
//           Việt–Hán (thành ngữ, cận nghĩa, Hán-Việt, ngữ đoạn 句群):
//           1. Kiến trúc Nén Tuple + Runtime Expander giữ sạch trần < 650 dòng,
//              0 import (Lá thuần Cycle-free DAG), 1 named export duy nhất
//              `ZH_SYLLABUS_ADVANCED` (0 export default thừa, sạch Knip/tsc/Radar).
//           2. Tích hợp Tường lửa Sư phạm Lớp 2 (`report2.md` & `report3.md`):
//              - 100% chữ Hán giản thể, TUYỆT ĐỐI CẤM chèn Pinyin vào câu/đáp án.
//              - Khóa độ dài `targetWord` gọn 1–4 chữ Hán chuẩn gõ phím cho
//                FillBlank (rút gọn an toàn các cụm 5–6 chữ như `但[与此同时]`,
//                `话说是这么说，[不过]`), bọc sẵn mỏ neo logic & cấm cặp đồng nghĩa.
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
 * Kho giáo trình Tiếng Trung HSK 3.0 4 cấp cao–chuyên sâu (`zh_level_6` -> `zh_level_9`):
 * 12 bậc x 8 chuyên đề = 96 chuyên đề ngữ pháp cốt lõi & Văn ngôn không trùng lặp.
 *
 * @type {Record<string, ZhSyllabusLevelTiers>}
 */
export const ZH_SYLLABUS_ADVANCED = {
  // ==========================================================================
  // CẤP 6: zh_level_6 (HSK 6 — +67 điểm mới, tích lũy 424 điểm GF 0025-2021)
  // ==========================================================================
  zh_level_6: {
    low: {
      subtitle: 'HSK 6 Nền',
      unitRange: '34–48 chữ Hán',
      idiomBudget: '2–3 thành ngữ trung tính',
      forbidden:
        'CẤM hư từ văn ngôn cấp 7–9 (乃/皆/凡/未/勿/矣/兹/何/之/颇/尚), câu chữ 把 gây tổn thất bất đắc dĩ, 三重复句 và thành ngữ điển cố cổ văn bậc 7–9.',
      topics: expandTierTopics([
        ['zh6_l_affixes_hua_xing', 'Hình vị', 'Bán tiền tố & bán hậu tố cấu từ (-化/-性/-型/-式)', 'Mỏ neo quá trình chuyển đổi (智能...和绿色转型升级): 随着人工智能技术普及，传统制造业正加速向智能[化]和绿色方向转型升级.', 'Nhiễu L1: 性 (thuộc tính), 型 (kiểu mẫu), 式 (nghi thức/phương thức).'],
        ['zh6_l_prep_yu_written', 'Giới từ', 'Giới từ văn viết 于 / 因 / 除 / 据 / 至于', 'Mỏ neo 将 + mốc thời gian phát hành tương lai: 这项针对青少年阅读习惯的调研报告将[于]下个月初在国家图书馆正式发布.', 'Nhiễu L1: 在 (sai sau 将 trong văn viết chuẩn), 从 (xuất phát điểm), 对 (đối tượng).'],
        ['zh6_l_particle_suo', 'Trợ từ', 'Trợ từ kết cấu 所 (S + 所 + V)', 'Danh hóa hành động sau định ngữ trung tâm: 专家在报告中[所]提出的改革建议充分考虑了基层民众的实际诉求.', 'Nhiễu L1: 被 (bị động sai với 提出), 给 (tác nhân sai), 把 (sai chức năng).'],
        ['zh6_l_pron_mw_hsk6', 'Đại từ & Lượng từ', 'Đại từ 本 / 此 & động lượng từ 趟 / 番 / 声', 'Mỏ neo chuyến đi khứ hồi (专程去...跑了一...): 为核实这份档案的原始出处，他专程去南方档案馆跑了一[趟].', 'Nhiễu L1: 遍 (đọc/nghe trọn đầu tới cuối), 件 (danh lượng từ), 本 (lượng từ sách).'],
        ['zh6_l_adv_bujin', 'Phó từ', 'Phó từ văn viết 不禁 / 特地 / 异常 / 仿佛', 'Mỏ neo cảm xúc tự nhiên không kìm được (激动得流下眼泪): 看到多年不见的家乡如此繁荣，老华侨[不禁]激动得流下了眼泪.', 'Nhiễu L1: 故意 (cố tình xấu), 特意 (chủ ý trước), 居然 (bất ngờ về người/việc ngoài ý) — CẤM đặt 不由得/忍不住.'],
        ['zh6_l_conj_er_contrast', 'Liên từ', 'Liên từ văn viết 而 (đối chiếu), 不料, 若', 'Mỏ neo đối chiếu hai phương án (新方案...旧方案则...): 新方案在成本控制方面优势明显，[而]旧方案则在稳定性上更为突出.', 'Nhiễu L1: 而且 (tăng tiến), 并且 (bổ sung cùng chiều), 于是 (kết quả tiếp nối).'],
        ['zh6_l_four_char_hsk6', 'Cụm cố định', 'Cụm 4 chữ (左A右B / 无A无B) & 数+Adj+量', 'Mỏ neo cân nhắc trước khi quyết định (激烈讨论...最终采纳): 经过连续几小时的激烈讨论，他[左思右想]，最终还是采纳了折中方案.', 'Nhiễu sai khuôn cố định: 大思大想, 一思一想, 无思无想 (CẤM đặt 前思后想 làm nhiễu).'],
        ['zh6_l_hao_bu_rongyi', 'Cụm cố định', 'Bẫy ngữ nghĩa 好容易 / 好不容易 (= rất vất vả mới)', 'Mỏ neo điều kiện khắc nghiệt + 才 + 绝不能丢失: 我们在高原恶劣气候下[好不容易]才采集到完整样本，绝不能轻易丢失.', 'Nhiễu L1: 很容易 (ngược nghĩa do dịch mặt chữ), 差不多 (xấp xỉ), 随便 (tùy tiện) — CẤM đặt 好容易 làm nhiễu.']
      ])
    },
    middle: {
      subtitle: 'HSK 6 Chuẩn',
      unitRange: '36–52 chữ Hán',
      idiomBudget: '2–3 thành ngữ trung tính',
      forbidden:
        'CẤM hư từ văn ngôn và phó từ bậc 7–9 (乃/皆/凡/未/勿/矣/兹/何/之/尚), bị động 被…所…, 三重复句 và thành ngữ điển cố bậc 7–9.',
      topics: expandTierTopics([
        ['zh6_m_ba_causative', 'Câu chữ 把', 'Câu chữ 把 bậc 4 (gây khiến chủ ngữ vô tri)', 'Chủ ngữ sự kiện thiên tai 连续暴雨 tác động lên 农作物: 连续几天的暴雨不仅冲毁了道路，还[把]山脚下的农作物全部浸泡坏了.', 'Nhiễu L1: 被 (ngược chiều bị động), 由 (tác nhân bị động), 向 (hướng tới).'],
        ['zh6_m_shier_bian', 'Câu ghép', 'Đẳng lập & kế tiếp văn viết (时而…时而… / 便)', 'Giữ sẵn vế 2 时而又 làm mỏ neo luân phiên: 深秋山谷天气变化极快，天空[时而]乌云翻滚，时而又突然放晴.', 'Nhiễu L1: 一边 (chỉ hành động đồng thời), 虽然 (nhượng bộ), 只要 (điều kiện).'],
        ['zh6_m_yaome_even', 'Câu ghép', 'Tăng tiến 连…也…更… & lựa chọn 要么……，要么……', 'Giữ sẵn vế 2 要么就 làm mỏ neo chọn 1 trong 2: 面对激烈竞争，企业[要么]投入资金推动创新，要么就会被市场淘汰.', 'Nhiễu L1: 不是 (sai cặp với 要么就), 虽然 (nhượng bộ), 既然 (suy luận).'],
        ['zh6_m_fanshi_jiusuan', 'Câu ghép', 'Điều kiện toàn thể 凡是……，都…… & 就算……，也……', 'Mỏ neo phạm vi tập hợp tổng quát + 都有资格: [凡是]在截止日期前提交完整材料的学生，都有资格参与奖学金评审.', 'Nhiễu L1: 只要 (đi với 就), 无论 (cần từ nghi vấn/lựa chọn), 既然 (tiền đề đã xảy ra).'],
        ['zh6_m_sui_dan_que', 'Câu ghép', 'Chuyển ngoặt cô đọng 虽……，但/却…… & 要不然', 'Mỏ neo vế sau 但...却... (giữa S và Adj dùng 虽): 这项新工艺初期成本[虽]高，但从长期节能效益来看却具有显著优势.', 'Nhiễu L1: 若 (giả thiết), 因 (nguyên nhân), 除 (loại trừ).'],
        ['zh6_m_fei_buke', 'Nhấn mạnh', 'Nhấn mạnh 非……不可 (nhất quyết phải)', 'Giữ sẵn 不可 ở cuối câu làm mỏ neo: 为弄清异常数据的原因，团队下定决心[非]把实验流程彻底核查一遍不可.', 'Nhiễu L1: 不 (mâu thuẫn 不可), 别 (cấm đoán), 未 (chưa — sai sắc thái).'],
        ['zh6_m_weile_er', 'Cố định', 'Mô thức mục đích 为了……而……', 'Giữ sẵn 而努力奋斗 + mục đích tương lai rõ: 无数科研工作者默默奉献，正是[为了]推动科技自主创新而努力奋斗.', 'Nhiễu L1: 由于 (nguyên nhân đã có), 关于 (phạm vi), 根据 (căn cứ).'],
        ['zh6_m_semantic_obj2', 'Tân ngữ', 'Tân ngữ ngữ nghĩa bậc 2 (nơi chốn: 吃食堂 / 住楼上)', 'Động từ trực tiếp mang tân ngữ địa điểm cô đọng: 为节省中午往返宿舍的时间，大部分研究生都选择直接[吃食堂].', 'Nhiễu L1: 吃在食堂 (dịch cứng L1), 吃上食堂 (sai nghĩa), 饭吃食堂 (đảo cú pháp).']
      ])
    },
    high: {
      subtitle: 'HSK 6+→7',
      unitRange: '38–55 chữ Hán',
      idiomBudget: '2–3 thành ngữ (tích lũy 4–5)',
      forbidden:
        'CẤM cấu trúc cổ văn thuần túy (乃/矣/兹/莫不如是/开…之先河), thành ngữ điển cố hiếm bậc 8–9 và câu đa trùng vượt quá 3 tầng.',
      topics: expandTierTopics([
        ['zh6_h_two_layer_complex2', 'Câu ghép', 'Câu đa trùng bậc 2 (二重复句2: Phức + Phức)', 'Mỏ neo kết luận nhân-quả tầng 1 nối 2 vế phức: 成功的基础是奋斗，奋斗的收获是成功，[所以]，只有勇于实践才能实现价值.', 'Nhiễu L1: 但是 (ngược nghĩa), 即使 (giả thiết), 而且 (tăng tiến).'],
        ['zh6_h_dir_comp_abstract', 'Bổ ngữ', 'Bổ ngữ xu hướng bậc 5 (平静下来 / 坚持下去)', 'Mỏ neo giảm cường độ cảm xúc từ lo âu về ổn định: 听到救援队已安全抵达的消息，焦急等待的村民们这才渐渐平静[下来].', 'Nhiễu L1: 起来 (tăng/bắt đầu, sai với 平静), 下去 (tiếp diễn), 过去 (qua đi).'],
        ['zh6_h_adv_pian_qiahao', 'Phó từ', 'Phó từ ngữ khí 偏 (cố tình/trớ trêu) vs 恰好', 'Mỏ neo bướng bỉnh trái lời khuyên (大家劝他...非要...): 大家劝他雨天改期出行，可他[偏]不听劝告，非要按原计划独自上山.', 'Nhiễu L1: 才 (muộn/chỉ), 只 (phạm vi đơn), 刚 (vừa mới) — CẤM đặt 偏偏 làm nhiễu.'],
        ['zh6_h_spoken_fangzhe', 'Khẩu ngữ', 'Khẩu ngữ bất mãn 放着 X 不 Y', 'Mỏ neo phê bình lãng phí điều kiện sẵn có (现成工具不用): 你[放着]现成的专业分析工具不用，却非要手工核对上千条记录.', 'Nhiễu L1: 拿着 (cầm trên tay), 留着 (giữ lại), 关着 (đóng kín).'],
        ['zh6_h_spoken_summary', 'Khẩu ngữ', 'Khẩu ngữ quy nạp X 来 X 去，都是……', 'Mỏ neo quy nạp nguyên nhân (争来争去...因为...): 团队为这个细节争来争去，[都是]因为启动前没有把具体职责写清楚.', 'Nhiễu L1: 而是 (bác bỏ A khẳng định B), 还是 (chọn lựa/nghi vấn), 并且 (tăng tiến).'],
        ['zh6_h_synonym_weinan', 'Cận nghĩa từ', 'Cận nghĩa HSK 6 (为难 vs 难为 / 夸耀 vs 炫耀)', 'Đặt sau 非常 (chỉ chấp nhận Adj, cấm động từ 难为): 面对老同事的不合理请求，她既想维护友谊又不能违规，心里非常[为难].', 'Nhiễu L1: 难为 (động từ làm khó ai), 困难 (trở ngại sự việc), 麻烦 (phiền phức).'],
        ['zh6_h_hanviet_duixian', 'Cận nghĩa từ', 'Bẫy Hán-Việt lệch kết hợp (兑现诺言 ≠ 实现诺言)', 'Mỏ neo tân ngữ 环保承诺 (collocation chuẩn 兑现): 为赢得消费者信赖，企业始终诚信经营，认真[兑现]了此前的环保承诺.', 'Nhiễu L1: 实现 (lỗi Hán-Việt, chỉ đi với 理想/目标), 到达 (đến nơi), 发明 (phát minh).'],
        ['zh6_h_idiom_transition', 'Thành ngữ', 'Thành ngữ trung cấp cố định (实事求是 / 半途而废)', 'Mỏ neo thái độ khoa học 切忌猜测: 开展任何学术调查时，我们都必须坚持[实事求是]的科学态度，切忌猜测.', 'Nhiễu L1: 求是实事 (đảo tố), 实事求实 (biến tố sai), 半途而废 (ngược nghĩa).']
      ])
    }
  },

  // ==========================================================================
  // CẤP 7: zh_level_7 (HSK 7 — Tầng 1 của kho 148 điểm GF 0025-2021)
  // ==========================================================================
  zh_level_7: {
    low: {
      subtitle: 'HSK 7 Nền',
      unitRange: '38–55 chữ Hán',
      idiomBudget: 'Thành ngữ tần suất cao',
      forbidden:
        'CẤM hư từ cổ đặc trưng bậc 9 (矣/兹/乃/莫不如是/开…之先河), câu 把 tổn thất cực hạn, 三重复句 và nguyên đoạn cổ văn chưa chú giải.',
      topics: expandTierTopics([
        ['zh7_l_adv_degree_youwei', 'Phó từ', 'Phó từ mức độ văn viết (尤为 / 极为 / 越发 / 稍稍)', 'Mỏ neo nổi bật trong đối chiếu đánh giá (在本次评估中...突出): 在本次生态评估中，湿地保护区的恢复成效显得[尤为]突出，备受关注.', 'Nhiễu L1: 蛮 (khẩu ngữ lệch văn phong), 稍稍 (mức thấp, mâu thuẫn 备受关注), 尽 (toàn bộ).'],
        ['zh7_l_adv_scope_weidu', 'Phó từ', 'Phó từ phạm vi & thời gian (唯独 / 历来 / 向来 / 频频)', 'Mỏ neo đối lập toàn tập thể (全班都赞同...他提出反对): 全班同学都赞同新教学方案，[唯独]他在分组讨论时提出了反对意见.', 'Nhiễu L1: 统统 (toàn bộ, ngược nghĩa), 历来 (xưa nay), 频频 (liên tiếp).'],
        ['zh7_l_adv_mood_anshuo', 'Phó từ', 'Phó từ tình thái (按说 / 不妨 / 必定 / 不由得)', 'Mỏ neo báo hiệu vế chuyển ngoặt (早就该...可今年...): [按说]深秋北方早就该降温了，可今年异常暖空气竟持续到了十一月.', 'Nhiễu L1: 必定 (khẳng định chắc chắn, mâu thuẫn 可今年), 不妨 (khuyên cứ thử), 暂且 (tạm thời).'],
        ['zh7_l_prep_jiu_jiyu', 'Giới từ', 'Giới từ cao cấp 就5 (+ phát ngôn/thảo luận) & 基于', 'Mỏ neo động từ thảo luận 展开深入研讨: 与会专家在国际峰会上[就]人工智能的数据安全问题展开了深入研讨.', 'Nhiễu L1: 顺着 (dọc theo), 趁 (nhân lúc), 依 (tùy theo).'],
        ['zh7_l_semi_fixed_4char', 'Cụm cố định', 'Cụm 4 chữ bán cố định (半A半B / 东A西B / 忽A忽B)', 'Mỏ neo thái độ người nghe + 议论纷纷: 听到公司突然调整架构的消息，员工们普遍显得[半信半疑]，议论纷纷.', 'Nhiễu L1: 半真半假 (mô tả lời nói, không phải thái độ), 时好时坏 (diễn tiến), 爱理不理 (lạnh nhạt).'],
        ['zh7_l_comp_gebuyting', 'Bổ ngữ', 'Bổ ngữ trạng thái V + 个不停 / 个没完 (cấm thừa 得)', 'Động từ trực tiếp + 个不停 (KHÔNG chèn 得): 会后那位年轻工程师依然兴致勃勃地向大家讲[个不停]，分享新发现.', 'Nhiễu L1: 得不停 (sai cấu trúc), 得个不停 (thừa 得), 着不停 (sai cấu trúc).'],
        ['zh7_l_semantic_obj3', 'Tân ngữ', 'Tân ngữ ngữ nghĩa bậc 3 (寄航空 / 写毛笔 / 吃大碗)', 'Tân ngữ phương thức cô đọng văn viết: 为确保紧急资料两天内送达海外合作机构，行政部决定直接[寄航空].', 'Nhiễu L1: 寄在航空 (sai trật tự/giới từ), 航空寄着 (sai cú pháp), 寄出航空 (lệch nghĩa).'],
        ['zh7_l_abstract_mw_renci', 'Lượng từ', 'Lượng từ phức hợp 人次 & trừu tượng (栋/粒/枚/则)', 'Mỏ neo 累计接待游客 (tổng lượt khách tích lũy): 今年国庆期间该历史街区累计接待游客突破八十万[人次]，创下新高.', 'Nhiễu sai loại lượng từ: 颗 (vật tròn nhỏ), 栋 (tòa nhà), 则 (mẩu tin).']
      ])
    },
    middle: {
      subtitle: 'HSK 7 Chuẩn',
      unitRange: '42–60 chữ Hán',
      idiomBudget: 'Thành ngữ tần suất cao',
      forbidden:
        'CẤM văn ngôn cổ đặc thù bậc 9 (矣/兹/莫不如是/开…之先河), 三重复句 phức tạp và thành ngữ điển cố cực hiếm.',
      topics: expandTierTopics([
        ['zh7_m_adv_mood_haozai', 'Phó từ', 'Phó từ ngữ khí 好在 / 幸亏 / 难怪 / 索性 / 偏偏', 'Mỏ neo vớt vát rủi ro (遭遇强台风...才把损失降到最低): 货运航线遭遇强台风，[好在]团队提前做了预案，才把损失降到最低.', 'Nhiễu L1: 难怪 (hèn gì), 偏偏 (trớ trêu), 索性 (làm liều) — CẤM đặt 幸好/幸亏 làm nhiễu.'],
        ['zh7_m_compare_biqi', 'So sánh', 'So sánh văn viết 比起……来 (cấm thừa 比)', 'Giữ sẵn 来 + 更能 làm mỏ neo đối chiếu: [比起]单纯依赖财政补贴来，培育特色电商产业链更能激发乡村动力.', 'Nhiễu L1: 关于 (phạm vi), 由于 (nguyên nhân), 至于 (chuyển chủ đề).'],
        ['zh7_m_parallel_yimian', 'Câu ghép', 'Song song văn viết 一面……，一面…… / 此后', 'Giữ sẵn vế 2 一面深入 làm mỏ neo: 他在留学期间[一面]攻克材料课题，一面深入调研当地产业转化机制.', 'Nhiễu L1: 暂时 (tạm thời), 一旦 (giả thiết bước ngoặt), 偶尔 (thỉnh thoảng).'],
        ['zh7_m_escalation_bieshuo', 'Câu ghép', 'Tăng tiến nâng bậc 别说……，连……也…… / 何况', 'Giữ sẵn vế 2 连看懂...都很吃力 làm mỏ neo: 以他刚入门的基础，[别说]独立开发算法，连看懂核心源码都很吃力.', 'Nhiễu L1: 不管 (điều kiện toàn phần), 无论 (bất luận), 除了 (ngoại trừ).'],
        ['zh7_m_choice_yuqi_buru', 'Câu ghép', 'Cân nhắc được mất 与其……，不如…… / 宁可……，也不……', 'Giữ sẵn vế 2 不如先 làm mỏ neo đối ứng: [与其]盲目投入巨额研发资金，不如先通过小规模试点验证真实需求.', 'Nhiễu L1: 宁可 (đi với 也不), 尽管 (sự thật), 即使 (giả thiết nhượng bộ).'],
        ['zh7_m_causal_zhisuoyi', 'Câu ghép', 'Nhân quả đảo ngược 之所以……，是因为……', 'Giữ sẵn vế 2 是因为 làm mỏ neo (kết quả đặt trước): 这款车型[之所以]能迅速打开市场，是因为其在续航方面具备优势.', 'Nhiễu L1: 因为 (phải đứng trước nguyên nhân), 由于 (trước nguyên nhân), 鉴于 (căn cứ).'],
        ['zh7_m_conj_jier_yaobushi', 'Liên từ', 'Liên từ văn viết 继而 & giả thiết phản thực 要不是', 'Mỏ neo chuỗi hệ quả nối tiếp (先推高成本...引发连锁涨价): 供应链紧张先推高了采购成本，[继而]引发了下游市场的连锁涨价.', 'Nhiễu L1: 然而 (chuyển ngoặt), 反而 (ngược kỳ vọng), 否则 (cảnh báo xấu).'],
        ['zh7_m_frame_yi_wei', 'Cố định', 'Mô thức học thuật 以……为…… / 因……而……', 'Giữ sẵn 为根本出发点 làm mỏ neo: 当代城市更新应当坚持[以]居民的实际生活便利度为根本出发点.', 'Nhiễu L1: 把 (không hô ứng 为), 将 (sai với 为), 对 (sai với 为).']
      ])
    },
    high: {
      subtitle: 'HSK 7+→8',
      unitRange: '45–65 chữ Hán',
      idiomBudget: 'Thành ngữ tần suất cao',
      forbidden:
        'CẤM nguyên văn cổ văn không dẫn ngữ cảnh (《论语》/《伤寒杂病论》), hư từ cổ cực đoan (矣/兹/莫不如是) và phương ngôn quá hẹp.',
      topics: expandTierTopics([
        ['zh7_h_passive_bei_suo', 'Câu bị động', 'Bị động văn viết 被……所…… / 为……所……', 'Giữ sẵn tác nhân 学术界 + 所广泛认同 làm mỏ neo: 经数十年验证，这位经济学家的前瞻观点已逐渐[被]学术界所广泛认同.', 'Nhiễu L1: 由 (không đi với 所), 让 (khẩu ngữ, cấm với 所), 叫 (khẩu ngữ, cấm với 所).'],
        ['zh7_h_discourse_youcikejian', 'Liên kết', 'Dấu nối diễn ngôn (由此可见 / 归根到底 / 与此同时)', 'Mỏ neo dữ liệu mở đầu (数据显示...) dẫn tới suy luận: 数据显示青年投身基层比例连年攀升，[由此可见]，择业观趋向务实.', 'Nhiễu L1: 除此之外 (bổ sung ý), 与此同时 (song song), 恰恰相反 (đối lập).'],
        ['zh7_h_escalation_naizhi', 'Câu ghép', 'Tăng tiến phạm vi ……，乃至…… (nhỏ -> lớn)', 'Mỏ neo mở rộng phạm vi (金融与医疗 -> 整个基础教育): AI变革重塑了金融与医疗领域，[乃至]对整个基础教育都产生了冲击.', 'Nhiễu L1: 以及 (liệt kê đồng đẳng), 然而 (chuyển ngoặt), 由于 (nguyên nhân).'],
        ['zh7_h_contrast_er_ze', 'Câu ghép', 'Đối chiếu song hành ……，而……(则)……', 'Mỏ neo đối lập Đông–Tây + chữ 则 ở vế 2: 西方油画注重精准透视再现物象，[而]中国水墨画则讲究留白与意境.', 'Nhiễu L1: 而且 (tăng tiến), 并且 (bổ sung), 于是 (kế tiếp kết quả).'],
        ['zh7_h_wufei_eryi', 'Cố định', 'Mô thức 无非 / 不过……而已 / 罢了', 'Giữ sẵn 说穿了...罢了 làm mỏ neo bản chất: 他反复强调所谓技术门槛，说穿了[无非]是想在谈判中争取更多主动罢了.', 'Nhiễu L1: 未免 (không khỏi hơi), 莫非 (chẳng lẽ), 未必 (chưa chắc) — CẤM đặt 不过 làm nhiễu.'],
        ['zh7_h_synonym_shiyan', 'Cận nghĩa từ', 'Cận nghĩa học thuật HSK 7 (试验 vs 实验)', 'Mỏ neo thực địa ngoài phòng lab (完成实验室验证后...实地飞行): 团队完成实验室理论验证后，还须去高寒地区开展实地飞行[试验].', 'Nhiễu L1: 实验 (kiểm chứng trong phòng lab), 测算 (tính toán), 审查 (kiểm duyệt).'],
        ['zh7_h_idiom_freq', 'Thành ngữ', 'Thành ngữ tần suất cao (脱颖而出 / 循序渐进 / 层出不穷)', 'Mỏ neo nổi bật giữa nhiều ứng viên (在众多候选人中...获得资助): 在激烈人才竞争中，唯有功底扎实的青年学者才能[脱颖而出]获得资助.', 'Nhiễu L1: 水落石出 (sự thật sáng tỏ), 半途而废 (bỏ dở), 画蛇添足 (thừa thãi) — CẤM đặt 出人头地/鹤立鸡群.'],
        ['zh7_h_rhetorical_hebi', 'Nhấn mạnh', 'Phản vấn bậc 3 (何必 / 何苦……呢？)', 'Mỏ neo đã đạt đồng thuận + 呢 (việc gì phải): 双方在核心条款上已达成共识，咱们又[何必]为无关细节伤了和气呢？', 'Nhiễu L1: 莫非 (phỏng đoán), 何况 (huống chi), 未免 (không khỏi hơi).']
      ])
    }
  },

  // ==========================================================================
  // CẤP 8: zh_level_8 (HSK 8 — Tầng 2: Lập luận học thuật, 三重复句 & 句群)
  // ==========================================================================
  zh_level_8: {
    low: {
      subtitle: 'HSK 8 Nền',
      unitRange: '45–65 chữ Hán',
      idiomBudget: 'Thành ngữ bao-biếm & cú pháp',
      forbidden:
        'CẤM cổ văn nguyên văn chưa hiện đại hóa, thành ngữ điển cố quá hiếm và câu văn ngôn thuần cổ không có điểm tựa bạch thoại.',
      topics: expandTierTopics([
        ['zh8_l_concess_guran', 'Câu ghép', 'Nhượng bộ học thuật (固然……，但…… vs 即便……，也……)', 'Mỏ neo thừa nhận sự thật mặt 1 (能短期改善) + 但仍难: 增加硬件投入[固然]能短期改善环境，但缺乏高素质师资支撑质量仍难跃升.', 'Nhiễu L1: 即便 (giả thiết chưa xảy ra, đi với 也), 纵然 (giả thiết), 鉴于 (căn cứ).'],
        ['zh8_l_hypo_tangruo', 'Câu ghép', 'Giả thiết trang trọng 倘若 / 假使……，便……', 'Mỏ neo vế điều kiện chưa xảy ra + 便面临考验: [倘若]各流域未能建立协同调度机制，一旦遇大旱下游灌溉便面临考验.', 'Nhiễu L1: 既然 (tiền đề đã xác thực), 鉴于 (căn cứ thực tế), 固然 (thừa nhận sự thật).'],
        ['zh8_l_causal_yizhi', 'Câu ghép', 'Nhân quả hậu quả xấu 以致 vs 以至 / 鉴于', 'Mỏ neo tổn thất lớn (蒙受巨额损失): 前期低估汇率波动且未及时对冲，[以致]企业在三季度蒙受巨额损失.', 'Nhiễu L1: 以至 (mức độ/phạm vi), 从而 (hệ quả tích cực), 以便 (mục đích).'],
        ['zh8_l_purpose_yimian', 'Câu ghép', 'Mục đích phòng tránh 以免 vs 以便 / 以', 'Mỏ neo ngăn chặn hậu quả xấu (造假现象损害公信力): 研究机构应完善学术不端监督机制，[以免]造假现象损害学科公信力.', 'Nhiễu L1: 以致 (hậu quả đã xảy ra), 以便 (đạt mục tiêu tốt), 从而 (kết quả tích cực).'],
        ['zh8_l_discourse_zongshang', 'Liên kết', 'Dấu nối tổng kết luận văn 综上所述 vs 总的来说', 'Đứng đầu câu kết đúc rút 3 luận điểm (制度、资金与人才): [综上所述]，唯有在制度、资金与人才三方面形成合力，振兴战略方可持续.', 'Nhiễu L1: 除此之外 (bổ sung), 与此同时 (song song), 这样一来 (hệ quả ngắn).'],
        ['zh8_l_adv_weimian', 'Phó từ', 'Phó từ đánh giá 未免 vs 难免 / 万万 / 莫非', 'Mỏ neo phê bình uyển chuyển + 过于草率: 尚未听取基层反馈就匆忙否定整套方案，这种决策方式[未免]过于草率.', 'Nhiễu L1: 难免 (khách quan khó tránh, lệch với 过于草率), 分明 (rành rành), 莫非 (chẳng lẽ).'],
        ['zh8_l_conj_ji_guigong', 'Liên từ & Cụm từ', 'Liên từ 及 & khung 归功于 (công) vs 归咎于 (lỗi)', 'Mỏ neo kết quả tích cực (空气质量显著改善): 空气质量的显著改善，很大程度上应当[归功于]清洁能源工程的全面落地.', 'Nhiễu L1: 归咎于 (đổ lỗi — trái cực nghĩa), 取决于 (tùy thuộc), 着眼于 (nhắm tới).'],
        ['zh8_l_ba_unfortunate', 'Câu chữ 把', 'Câu chữ 把 bậc 5 (tổn thất bất đắc dĩ)', 'Mỏ neo 反倒...流失了 (mất mát khách quen ngoài ý muốn): 小餐馆盲目扩张导致钱没挣到，反倒[把]苦心经营十年的老主顾流失了.', 'Nhiễu L1: 被 (ngược chiều tác động), 让 (sai vai nghĩa chủ thể), 使 (sai ngữ thể).']
      ])
    },
    middle: {
      subtitle: 'HSK 8 Chuẩn',
      unitRange: '48–70 chữ Hán',
      idiomBudget: 'Thành ngữ bao-biếm & cú pháp',
      forbidden:
        'CẤM cổ văn nguyên đoạn bậc 9 không mạch dẫn hiện đại và hư từ cổ cực đoan 矣/兹 trong đoạn văn bạch thoại.',
      topics: expandTierTopics([
        ['zh8_m_three_layer_complex', 'Câu ghép', 'Câu đa trùng bậc 3 (三重复句: 3 tầng logic)', 'Mỏ neo chuyển ngoặt tầng 1 sau 尽管...尚未商用: 尽管量子计算尚未商用，[但是]，如果能攻克瓶颈并加强协同，必将迎来突破.', 'Nhiễu L1: 因此 (nhân quả), 甚至 (tăng tiến), 除非 (điều kiện duy nhất).'],
        ['zh8_m_group_linked', 'Ngữ đoạn 句群', 'Ngữ đoạn liên từ xuyên câu (然而 / 因此 / 此外)', 'Mỏ neo tương phản lợi ích ↔ hệ lụy giữa 2 câu trọn: 数字技术大幅提升了信息传播效率。[然而]，算法茧房也在削弱独立思考能力.', 'Nhiễu L1: 因此 (nhân quả sai), 此外 (bổ sung cùng cực), 从而 (tích cực).'],
        ['zh8_m_group_explain', 'Ngữ đoạn 句群', 'Ngữ đoạn giải thuyết (具体而言 / 换言之)', 'Câu 1 nêu khái quát, câu 2 triển khai chi tiết: 城市宜居绝不只看高楼指标。[具体而言]，公交网络与绿色公园同样决定幸福感.', 'Nhiễu L1: 综上所述 (tổng kết cuối bài), 由此可见 (suy luận), 恰恰相反 (đối lập).'],
        ['zh8_m_group_subord', 'Ngữ đoạn 句群', 'Ngữ đoạn chính–phụ nhượng bộ (诚然…但[与此同时]…)', 'Giữ sẵn 但 bên ngoài (đục gọn 4 chữ 与此同时): 诚然远程办公节省了通勤时间。但[与此同时]，沟通缺失也削弱了团队凝聚力.', 'Nhiễu L1: 换言之 (diễn giải lại), 归根到底 (quy nạp bản chất), 总而言之 (kết bài).'],
        ['zh8_m_idiom_baobian', 'Thành ngữ', 'Sắc thái bao-biếm thành ngữ (呕心沥血 vs 处心积虑)', 'Mỏ neo cống hiến tích cực (挽救传统工艺 + 三十年): 为挽救濒危传统工艺，老艺人三十年来[呕心沥血]，终于整理出完整图谱.', 'Nhiễu L1: 处心积虑 (mưu mô xấu — biếm), 挖空心思 (tính kế), 昙花一现 (chóng tàn).'],
        ['zh8_m_idiom_syntax', 'Thành ngữ', 'Chức năng cú pháp & nội động của thành ngữ (蔚然成风)', 'Mỏ neo trào lưu xã hội tốt lan rộng (已在各大城市): 随着环保意识觉醒，垃圾分类与低碳出行已在各大城市[蔚然成风].', 'Nhiễu L1: 风起云涌 (biến động trào lưu lớn), 一鸣惊人 (cá nhân đột phá), 津津有味 (say mê).'],
        ['zh8_m_synonym_hushi', 'Cận nghĩa từ', 'Cận nghĩa thái độ HSK 8 (忽视 / 轻视 / 漠视)', 'Mỏ neo lơ là vấn đề xã hội (绝不能...老年群体数字鸿沟): 推进数字化政务服务时，有关部门绝不能[忽视]老年群体的数字鸿沟问题.', 'Nhiễu L1: 鄙视 (khinh bỉ cá nhân), 羡慕 (ngưỡng mộ ghen tị), 敬仰 (tôn kính).'],
        ['zh8_m_register_kaizhan', 'Ngữ thể', 'Kiểm soát ngữ thể văn viết (开展 thay 搞/弄)', 'Mỏ neo văn bản kế hoạch nhà nước + 项目: 该省计划依托重点高校与科研院所，联合[开展]多项前沿基础学科攻关项目.', 'Nhiễu L1: 搞起 (khẩu ngữ suồng sã), 弄好 (khẩu ngữ), 干出 (khẩu ngữ).']
      ])
    },
    high: {
      subtitle: 'HSK 8+→9',
      unitRange: '50–72 chữ Hán',
      idiomBudget: 'Thành ngữ bao-biếm & Hán-Việt',
      forbidden:
        'Chỉ dùng bán văn ngôn (半文半白) phổ biến trên báo chí/luận văn/hành chính; CẤM đưa nguyên đoạn cổ văn Tiền Tần–Hán Đường chưa giải nghĩa.',
      topics: expandTierTopics([
        ['zh8_h_rhetorical_nayou', 'Nhấn mạnh', 'Phản vấn bác bỏ 哪有 X 这么 Y 的/道理', 'Mỏ neo dấu hỏi + 的道理 cuối câu: 作为负责重大工程质量把关的人员，[哪有]连原始数据都不核对就签字的道理？', 'Nhiễu L1: 哪儿有 (hỏi nơi chốn), 是否 (câu hỏi trung tính), 或许 (phỏng đoán).'],
        ['zh8_h_concess_yeba', 'Khẩu ngữ cao', 'Nhượng bộ bao hàm X 也罢，Y 也罢', 'Giữ sẵn vế 2 也罢，都无法 làm mỏ neo đối xứng: 面对舆论风波，推诿辩解[也罢]，回避沉默也罢，都无法消除公众关切.', 'Nhiễu L1: 也行 (đồng ý), 也是 (công nhận), 也算 (tạm coi) — CẤM đặt 也好 làm nhiễu.'],
        ['zh8_h_stance_buguo', 'Khẩu ngữ cao', 'Điều chỉnh lập trường 话说是这么说，[不过]……', 'Đục gọn 2 chữ 不过 sau mỏ neo 话说是这么说: 话说是这么说，[不过]在实际推行跨部门改革时，打破行业壁垒仍面临阻力.', 'Nhiễu L1: 因此 (nhân quả), 从而 (hệ quả tích cực), 于是 (kế tiếp).'],
        ['zh8_h_idiom_hanviet_trap', 'Thành ngữ', 'Bẫy thành ngữ biến tố Hán-Việt (登堂入室 ≠ 升堂入室)', 'Mỏ neo đạt trình độ nghệ thuật tinh xảo (精湛境界): 经多年潜心钻研，这位年轻钢琴家对古典乐派的诠释已达[登堂入室]之境.', 'Nhiễu L1: 升堂入室 (biến tố sai chuẩn hiện hành), 走马观花 (cưỡi ngựa xem hoa), 纸上谈兵 (lý thuyết suông).'],
        ['zh8_h_adv_shang_wei', 'Phó từ', 'Phó từ văn ngôn nhập bạch thoại (尚 / 颇 / 即)', 'Mỏ neo 至今 + 无确凿定论 (tới nay vẫn chưa): 关于这一古老文明衰落的真正成因，国内外考古学界至今[尚]无确凿定论.', 'Nhiễu L1: 既 (đã — mâu thuẫn 无), 曾 (từng — lệch 定论), 已 (đã rồi).'],
        ['zh8_h_adv_fan_jie', 'Phó từ', 'Phủ định văn ngôn 未 / 勿 & toàn xưng 凡……皆……', 'Giữ sẵn 皆可 ở vế 2 làm mỏ neo: [凡]参与本次会议并提交原创论文的学者，通过评审后皆可收录入论文集.', 'Nhiễu L1: 但 (chuyển ngoặt), 若 (giả thiết), 仅 (giới hạn — ngược nghĩa 皆).'],
        ['zh8_h_particle_zhi_4char', 'Trợ từ', 'Trợ từ văn ngôn 之 (重中之重 / 所爱之人)', 'Giữ khung nhịp 1+之+1 trong cụm cố định: 在传统制造业转型过程中，攻克底层核心工业软件堪称[重中之重].', 'Nhiễu L1: 重要中之重 (phá nhịp), 重中的重 (sai ngữ thể), 重大之中 (sai nghĩa).'],
        ['zh8_h_prosody_qianshu', 'Vần nhịp & Biên dịch', 'Cân bằng âm tiết 2+2 (签署协议)', 'Ngoại động từ song âm đi với tân ngữ 长期战略协议: 经友好协商，双方企业决定就核心零部件联合储备机制[签署]长期战略协议.', 'Nhiễu L1: 签字 (nội động, cấm kèm tân ngữ 协议), 写下 (khẩu ngữ), 画押 (lạc ngữ cảnh).']
      ])
    }
  },

  // ==========================================================================
  // CẤP 9: zh_level_9 (HSK 9 — Tầng 3: Ngữ dụng bản ngữ, Bán văn ngôn & 文言文)
  // ==========================================================================
  zh_level_9: {
    low: {
      subtitle: 'HSK 9 Ngữ dụng',
      unitRange: '45–68 chữ Hán',
      idiomBudget: 'Toàn kho thành ngữ',
      forbidden:
        'Chưa kiểm tra đoạn cổ văn thuần túy không dẫn ngữ cảnh (dành cho bậc High); CẤM sáo ngữ rập khuôn và lệch ngữ thể công văn.',
      topics: expandTierTopics([
        ['zh9_l_pron_gai_xu', 'Đại từ & Động từ', 'Năng nguyện 需 & đại từ văn bản 该 / 另 / 兹', 'Mỏ neo hồi chiếu công văn hành chính (经核查确认...企业): 经主管部门全面核查确认，[该]企业在废水排放中严重违规，需停产整改.', 'Nhiễu L1: 其 (sai chuẩn hành chính sau 确认), 何 (nào), 兹 (nay — chỉ thời điểm).'],
        ['zh9_l_adv_nai_kewei', 'Phó từ', 'Phán đoán văn ngôn 乃 & đánh giá 可谓', 'Mỏ neo định nghĩa học thuật (A...根本动力): 严谨的实证精神与敢于质疑的批判思维，[乃]推动人类科学突破的根本动力.', 'Nhiễu L1: 颇 (khá/rất), 岂 (há lẽ), 未 (chưa) — CẤM đặt 即 làm nhiễu.'],
        ['zh9_l_native_meishuode', 'Khẩu ngữ cao', 'Khẩu ngữ bản ngữ (没说的 / 可不是 / 巴不得)', 'Mỏ neo khen tuyệt đối (配合默契、斗志昂扬、全场喝彩): 经半年特训，球队配合默契、斗志昂扬，决赛中的表现真是[没说的].', 'Nhiễu L1: 说不清 (mơ hồ), 不可说 (cấm nói), 没意思 (nhàm chán).'],
        ['zh9_l_implicit_cohesion', 'Ngữ đoạn 句群', 'Ngữ đoạn ý hợp không liên từ (不带关联词语的句群)', 'Mỏ neo đối xứng khí hậu khắc nghiệt (风越猛、雪越大、艰难跋涉): 风，越刮越猛。雪，越下越大。队员们艰难跋涉，每一步都消耗着[惊人]的体力.', 'Nhiễu L1: 微弱 (yếu ớt — trái nghĩa), 普通 (bình thường), 舒适 (thoải mái).'],
        ['zh9_l_rongyuyilu', 'Tu từ học thuật', 'Khung tu từ 熔……于一炉 (kết tinh tinh hoa)', 'Mỏ neo tích cực (理、法、方、药 -> 经典范式): 这部医学巨著系统总结前代经验，更将理、法、方、药[熔于一炉]，确立范式.', 'Nhiễu L1: 混为一谈 (đánh đồng biếm nghĩa), 一概而论 (vơ đũa cả nắm), 相提并论 (xếp ngang).'],
        ['zh9_l_adv_yi_feiafeib', 'Phó từ', 'Phó từ liên kết 亦 & đối chiếu 非A非B', 'Mỏ neo 不仅损害他国...自身...难独善其身: 任何经济体若企图以封闭取代开放，不仅损害他国利益，自身[亦]难独善其身.', 'Nhiễu L1: 已 (đã), 即 (tức là), 尚 (vẫn còn).'],
        ['zh9_l_idiom_bujinzetui', 'Thành ngữ', 'Thành ngữ đối lập & trùng điệp (不进则退)', 'Giữ sẵn vế trước 宛如逆水行舟 làm mỏ neo cố định: 全球数字经济浪潮风起云涌，科技企业竞争宛如逆水行舟，[不进则退].', 'Nhiễu L1: 急流勇退 (dừng đúng lúc), 半途而废 (bỏ dở), 知难而退 (gặp khó rút lui).'],
        ['zh9_l_synonym_jiezhi', 'Cận nghĩa từ', 'Cận nghĩa pháp lý–kinh tế (截至 vs 截止到)', 'Đứng trước mốc thời gian không có 到 (tính đến cuối quý 3): [截至]今年第三季度末，该绿色能源示范基地累计发电量已突破百亿千瓦时.', 'Nhiễu L1: 截止 (phải có 到 khi đứng trước mốc), 终止 (chấm dứt), 停止 (tạm dừng).']
      ])
    },
    middle: {
      subtitle: 'HSK 9 Bán văn ngôn',
      unitRange: '25–75 chữ Hán',
      idiomBudget: 'Toàn kho & điển cố',
      forbidden:
        'Duy trì học thuật – bán văn ngôn đương đại; CHƯA yêu cầu giải mã toàn văn cổ văn độc lập không có câu dẫn hiện đại (thuộc bậc High).',
      topics: expandTierTopics([
        ['zh9_m_gongwen_zi', 'Công văn', 'Công văn & thư tín thương mại (兹定于 / 敬请 / 届时)', 'Mỏ neo mở đầu thông báo ngày ấn định (定于下周五): [兹]定于下周五上午九时举行年度成果发布会，届时敬请各位专家拨冗莅临.', 'Nhiễu L1: 该 (hồi chiếu đối tượng), 另 (khác), 此 (này — không mở 定于 chuẩn công văn).'],
        ['zh9_m_particle_yi', 'Trợ từ cổ', 'Trợ từ ngữ khí văn ngôn 矣 (足矣 / 可谓……矣)', 'Mỏ neo cảm thán trọn vẹn cuối câu (便已...): 喧嚣时代里，若能坚守志向并得一志同道合的知己，此生便已[足矣].', 'Nhiễu L1: 而已 (hạ thấp mức độ), 也罢 (miễn cưỡng chấp nhận), 哉 (cảm thán hỏi).'],
        ['zh9_m_classical_zhi', 'Hư từ cổ 之', 'Bốn chức năng của 之 (取而代之 — cấm lặp O)', 'Mỏ neo bị động văn viết 被智能手机拍摄...: 胶片摄影在数字浪潮冲击下萎缩，最终在消费市场上被智能手机拍摄[取而代之].', 'Nhiễu L1: 取而代之它 (lặp thừa 它), 以之取代胶片 (sai khung 被), 代之而取 (đảo ngược).'],
        ['zh9_m_classical_yu', 'Giới từ cổ 于', 'Bốn chức năng của 于 (致力于 / 源于 / 胜于)', 'Cụm cố định trang trọng 致力于 + mục tiêu: 具有生命力的企业绝不满足于模仿现有技术，而是始终[致力于]源头创新.', 'Nhiễu L1: 致力在, 致力为, 致力与 (lỗi giới từ phổ biến L1).'],
        ['zh9_m_classical_yi', 'Hư từ cổ 以', 'Bốn chức năng của 以 (phương thức / mục đích)', 'Khung cổ cô đọng 以 + phương thức + 取代: 面对全球气候变暖挑战，国际社会必须摒弃分歧，[以]务实协作取代空洞承诺.', 'Nhiễu L1: 因 (nguyên nhân), 由 (tác nhân), 向 (phương hướng).'],
        ['zh9_m_classical_er', 'Liên từ cổ 而', 'Năm quan hệ tinh vi của 而 (博而精 / 华而不实)', 'Mỏ neo nhịp 3 chữ song hành 博...精: 评价学术专著的真正价值，关键在于论证是否严谨、观点是否[博而精].', 'Nhiễu L1: 博而且精 (phá nhịp cổ), 博但是精 (sai chuyển ngoặt), 博与精 (sai liên từ).'],
        ['zh9_m_classical_zhe_suo', 'Kết cấu cổ', 'Kết cấu danh hóa 所 + V & VP + 者', 'Chủ ngữ chỉ người sau cụm động từ 坚守风控底线: 在金融投资领域，唯有时刻保持理性敬畏、坚守风控底线[者]，方能行稳致远.', 'Nhiễu L1: 的 (lệch ngữ thể bán văn ngôn), 之 (không danh hóa sau VP), 所 (đứng trước V).'],
        ['zh9_m_idiom_xuezhong', 'Thành ngữ', 'Thành ngữ điển cố (雪中送炭 vs 锦上添花)', 'Mỏ neo tình cảnh nguy cấp (资金链濒临断裂的危急关头): 在初创企业资金链濒临断裂的危急关头，这笔低息贷款无异于[雪中送炭].', 'Nhiễu L1: 锦上添花 (tốt thêm tốt), 火上浇油 (làm tệ thêm), 画龙点睛 (điểm xuyết chỗ hay).']
      ])
    },
    high: {
      subtitle: 'HSK 9 Văn ngôn 文言文',
      unitRange: '14–85 chữ Hán',
      idiomBudget: 'Toàn kho & cổ văn',
      forbidden:
        'Mở khóa trọn bộ 572 điểm ngữ pháp & cổ văn kinh điển; CẤM pha tạp khẩu ngữ bình dân vào câu học vị/văn ngôn và CẤM giải thích sai nghĩa cổ–kim (古今异义).',
      topics: expandTierTopics([
        ['zh9_h_classical_qi', 'Hư từ cổ 其', 'Hệ chức năng của 其 (đại từ định ngữ / phỏng đoán)', 'Trích đề mẫu HSK 7–9 《伤寒杂病论·序》: 《伤寒杂病论·序》载：“余宗族素多，向余二百……[其]死亡者，三分有二。”', 'Nhiễu L1: 之 (không đứng đầu định ngữ quy chiếu ở đây), 彼 (kẻ kia), 者 (người/vật).'],
        ['zh9_h_classical_ze', 'Hư từ cổ 则', 'Hư từ cổ 则 (giả thiết / chuyển ngoặt / châm ngôn)', 'Thành ngữ cổ 欲速则不达: 治学贵在循序渐进，若一味贪图捷径而忽视根基，往往欲速[则]不达.', 'Nhiễu L1: 而 (sai châm ngôn cố định), 乃 (chính là), 故 (do đó).'],
        ['zh9_h_classical_yan', 'Hư từ cổ 焉', 'Trợ từ & kiêm từ cuối câu (焉 / 乎 / 哉 / 也)', 'Kiêm từ 于之 (ở trong đó) trích 《论语》: 《论语》有云：“三人行，必有我师[焉]。”此语至今仍是学者座右铭.', 'Nhiễu L1: 乎 (nghi vấn), 哉 (cảm thán), 矣 (hoàn tất trạng thái).'],
        ['zh9_h_classical_zhe_ye', 'Cú pháp cổ', 'Phán đoán cổ ……者，……也 & bị động 见……于……', 'Khung 师...，所以...也: 古语云：“师[者]，所以传道受业解惑也。”此句概括了教师的崇高使命.', 'Nhiễu L1: 之 (sai khung 者...也), 其 (sai chức năng), 所 (phải đặt trước V).'],
        ['zh9_h_classical_inversion', 'Cú pháp cổ', 'Đảo ngữ tân ngữ văn ngôn (时不我待 / 何陋之有)', 'Phủ định + đại từ tân ngữ đảo trước động từ: 面对新一轮科技革命的历史窗口，可谓时[不我待]，须以紧迫感加快创新.', 'Nhiễu L1: 不待我 (trật tự bạch thoại sai cổ ngữ), 我待不, 待我不.'],
        ['zh9_h_classical_shidong', 'Từ loại cổ', 'Linh hoạt từ loại cổ (使动用法: 利其器 & 意动用法)', 'Trích 《论语》 (đề viết HSK 7–9): 《论语》言“工欲善其事，必先[利]其器”，阐明了打磨工具与方法的重要性.', 'Nhiễu L1: 锐 (tính từ "nhọn"), 磨 (sai nguyên văn kinh điển), 善 (trùng động từ vế trước).'],
        ['zh9_h_gujin_yiyi', 'Cổ–kim dị nghĩa', 'Từ cổ–kim dị nghĩa (妻子 = vợ và con) & thiên nghĩa', 'Mỏ neo giải nghĩa Thực指妻子与儿女: 《桃花源记》“率[妻子]邑人来此绝境”，其中该词实指妻子与儿女.', 'Nhiễu L1: 夫人 (chỉ vợ, mất nghĩa con), 配偶 (hiện đại), 妻室 (chỉ vợ).'],
        ['zh9_h_classical_ranze', 'Hư từ nghị luận', 'Hư từ nghị luận cổ (然则 vs 然而 / 盖)', 'Suy luận thuận tiếp sau luận cứ (既需...亦需...; ..., 如何...): 学术既需定力，亦需魄力；[然则]，如何在传承与开拓间平衡，诚为深思之命题.', 'Nhiễu L1: 然而 (chuyển ngoặt — lệch mạch thuận tiếp), 固然 (nhượng bộ sự thật), 诚然 (thừa nhận).']
      ])
    }
  }
};