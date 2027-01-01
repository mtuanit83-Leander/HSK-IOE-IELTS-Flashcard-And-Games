// ============================================================================
// FILE: src/hooks/useAiCurator.js
// NGUỒN GỐC: Tầng 5 (Hooks) — Phương án 2 (Hợp nhất Kho AI & Vá TSC TS2353)
// PHIÊN BẢN: Ver 1.2
// NGÀY GIỜ NÂNG CẤP: 01/01/2027 - 22:43 (GMT+7)
// NHIỆM VỤ: Quản lý Kho dữ liệu AI cũ (`fc_ai_harvest_pool`) ở chế độ Lưu trữ
//           Lịch sử (Legacy Archive) sau khi hợp nhất về 6 Kho Đề Chuẩn:
//           1. Khóa ghi kép Lớp 2 (`Zero-Double-Storage Guard`): `handleSaveToHarvest`
//              trở thành no-op an toàn vì 100% câu hỏi AI đã Auto-Vault trực tiếp
//              vào 6 Kho Đề Chuẩn (`QuestionBankStore`).
//           2. Bảo toàn nguyên vẹn 4/4 API trả về (`handleSaveToHarvest`,
//              `handleCheckHarvestMemory`, `handleClearHarvestPool`,
//              `handleExportHarvestToExcel`) & exports gốc (`Zero Breaking Changes`).
//           3. Nâng cấp `handleExportHarvestToExcel`: lọc sạch khóa/bản ghi `'vi'`
//              (`[S17]`) và ưu tiên tải Blob trì hoãn 1000ms qua `triggerBlobDownload`
//              tương thích Safari/iOS (fallback `XLSX.writeFile`).
//           4. Vá Ver 1.2: Mở rộng JSDoc `@param callbacks` nhận thêm `t` &
//              `[key: string]: any` giải phóng dứt điểm `TS2353` tại `useAppLogic.js:391`.
// ============================================================================

import { useCallback } from 'react';
import * as XLSX from 'xlsx';
import { triggerBlobDownload } from './dataio/excelExportUtils';

const VI_PREFIX_REGEX = /^vi(?:_|-|$)/i;
const ZH_PREFIX_REGEX = /^(?:zh|cn|hsk)(?:_|-|$)/i;

/**
 * Trình lấy thư viện SheetJS (`xlsx`) an toàn (hỗ trợ cả ES Module lẫn Global Window).
 * @returns {any}
 */
const getXlsx = () => {
  if (XLSX && XLSX.utils) return XLSX;
  if (typeof window !== 'undefined' && /** @type {any} */ (window).XLSX) {
    return /** @type {any} */ (window).XLSX;
  }
  return null;
};

/**
 * Chuẩn hóa ngôn ngữ xuất Excel từ khóa cấp độ (`en` / `zh`), trả `null` nếu là `vi` ([S17]).
 * @param {string} rawLevelKey
 * @returns {'en' | 'zh' | null}
 */
const resolveExportLangFromKey = (rawLevelKey) => {
  const clean = String(rawLevelKey || '').trim();
  if (!clean || VI_PREFIX_REGEX.test(clean)) return null;
  if (ZH_PREFIX_REGEX.test(clean)) return 'zh';
  return 'en';
};

/**
 * Hook quản lý Kho dữ liệu AI lịch sử (`fc_ai_harvest_pool`).
 * @param {Record<string, any>} core
 * @param {{ current: Record<string, any> | null }} latestStateRef
 * @param {{ showToast?: (msg: string, type?: string) => void, t?: (key: string) => string, [key: string]: any }} [callbacks={}]
 */
export const useAiCurator = (core, latestStateRef, callbacks = {}) => {
  const { showToast } = callbacks || {};
  const { setAiHarvestPool } = core || {};

  // ==========================================================================
  // 1. BẢO TRÌ BỘ NHỚ (MAINTENANCE — CHỈ CẢNH BÁO KHI KHO LỊCH SỬ QUÁ LỚN)
  // ==========================================================================
  const handleCheckHarvestMemory = useCallback(() => {
    try {
      const currentPool = latestStateRef?.current?.aiHarvestPool;
      if (!currentPool || typeof currentPool !== 'object') return;

      const totalItems = Object.values(currentPool).reduce(
        (sum, arr) => sum + (Array.isArray(arr) ? arr.length : 0),
        0
      );
      const WARNING_LIMIT = 50000;

      if (
        totalItems > WARNING_LIMIT &&
        typeof window !== 'undefined' &&
        !(/** @type {any} */ (window).fc_harvest_warned)
      ) {
        if (typeof showToast === 'function') {
          showToast(
            `Kho dữ liệu AI lịch sử hiện có ${totalItems} câu. Bạn nên di cư sang 6 Kho Đề hoặc xuất Excel để sao lưu!`,
            'warning'
          );
        }
        /** @type {any} */ (window).fc_harvest_warned = true;
      }
    } catch (e) {
      console.warn('[AiCurator] Maintenance Error:', e);
    }
  }, [latestStateRef, showToast]);

  // ==========================================================================
  // 2. KHÓA GHI KÉP LỚP 2 & DỌN SẠCH KHO LỊCH SỬ (ZERO-DOUBLE-STORAGE GUARD)
  // ==========================================================================

  /**
   * No-op an toàn: ngừng ghi mới vào `fc_ai_harvest_pool` để triệt tiêu ghi kép
   * (100% câu AI tự sinh đã được Auto-Vault trực tiếp vào 6 Kho Đề Chuẩn).
   */
  const handleSaveToHarvest = useCallback(
    /**
     * @param {any} [_level]
     * @param {any} [_data]
     */
    (_level, _data) => {
      // Cố tình không ghi vào fc_ai_harvest_pool (Phương án 2: Single Source of Truth)
    },
    []
  );

  const handleClearHarvestPool = useCallback(() => {
    if (typeof setAiHarvestPool === 'function') {
      setAiHarvestPool({});
    }
    if (typeof showToast === 'function') {
      showToast('Đã dọn sạch kho dữ liệu AI lịch sử!', 'success');
    }
  }, [setAiHarvestPool, showToast]);

  // ==========================================================================
  // 3. XUẤT BẢN DỮ LIỆU LỊCH SỬ RA EXCEL 12 CỘT (LỌC [S17] & BLOB 1000ms)
  // ==========================================================================
  const handleExportHarvestToExcel = useCallback(() => {
    const pool = latestStateRef?.current?.aiHarvestPool;
    if (!pool || typeof pool !== 'object' || Object.keys(pool).length === 0) {
      if (typeof showToast === 'function') {
        showToast('Kho dữ liệu AI lịch sử trống!', 'warning');
      }
      return;
    }

    const xlsxLib = getXlsx();
    if (!xlsxLib) {
      if (typeof showToast === 'function') {
        showToast('Thư viện Excel chưa được tải!', 'error');
      }
      return;
    }

    const wb = xlsxLib.utils.book_new();
    let hasData = false;

    Object.keys(pool).forEach((levelKey) => {
      // Hàng rào [S17]: loại bỏ tuyệt đối mọi khóa tiếng Việt cũ (`vi` / `vi_level_*`)
      const languageCode = resolveExportLangFromKey(levelKey);
      if (!languageCode) return;

      const rawItems = pool[levelKey];
      if (!Array.isArray(rawItems) || rawItems.length === 0) return;

      const validItems = rawItems.filter((item) => {
        if (!item || typeof item !== 'object') return false;
        const itemLang = String(item.language || '').trim();
        return !itemLang || !VI_PREFIX_REGEX.test(itemLang);
      });
      if (validItems.length === 0) return;

      hasData = true;
      const levelCode = levelKey;

      const formattedData = validItems.map((item) => {
        let term = '';
        let definition = '';
        let analysis = '';
        let example = '';
        let pos = String(item.partOfSpeech || '').trim();

        // Nhận diện cấu trúc dữ liệu theo từng game (tương thích Pre-4C & Post-4C 12 cột)
        if (item.wrongSentence && item.wrongWord && item.correction) {
          pos = pos || 'Spot Mistake';
          term = item.wrongSentence;
          definition = item.correction;
          analysis = item.explanation || '';
          example =
            'Câu hoàn chỉnh: ' +
            String(item.wrongSentence).replace(item.wrongWord, item.correction);
        } else if (
          item.displaySentence &&
          String(item.displaySentence).includes('[__________]') &&
          item.targetWord
        ) {
          pos = pos || 'Fill Blank';
          term = item.displaySentence;
          definition = item.targetWord;
          analysis = item.explanation || item.hint || '';
          example =
            'Câu hoàn chỉnh: ' +
            String(item.displaySentence).replace('[__________]', item.targetWord);
          if (item.hint) example += ' | Bản dịch: ' + item.hint;
        } else if (item.words && item.oddWord) {
          pos = pos || 'Odd One Out';
          term = Array.isArray(item.words) ? item.words.join(' • ') : String(item.words);
          definition = item.oddWord;
          analysis = item.explanation || '';
          example = item.hint ? 'Nghĩa: ' + item.hint : '';
        } else {
          pos = pos || 'Pure AI Content';
          term = item.displaySentence || item.term || '';
          definition = item.targetWord || item.definition || '';
          analysis = item.analysis || item.explanation || item.hint || '';
          example = item.example || '';
        }

        // Map vào 12 cột chuẩn Flashcard Lite (giữ grammar_type tại cột J)
        return {
          term,
          pronunciation: item.pronunciation || '',
          definition,
          analysis,
          sinoViet: item.sinoViet || '',
          example,
          image: item.image || '',
          partOfSpeech: pos,
          topic: item.topic || 'AI Harvested',
          grammar_type: Array.isArray(item.grammar_type)
            ? item.grammar_type.join(', ')
            : item.grammar_type || '',
          level: levelCode,
          language: languageCode
        };
      });

      const ws = xlsxLib.utils.json_to_sheet(formattedData);
      const sheetName = levelKey.substring(0, 31);
      xlsxLib.utils.book_append_sheet(wb, ws, sheetName);
    });

    if (!hasData) {
      if (typeof showToast === 'function') {
        showToast('Không có câu hỏi hợp lệ nào để xuất!', 'warning');
      }
      return;
    }

    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const fileName = `AI_Harvest_Legacy_${dateStr}.xlsx`;

    try {
      const canUseBlob =
        typeof document !== 'undefined' &&
        typeof URL !== 'undefined' &&
        typeof URL.createObjectURL === 'function' &&
        typeof triggerBlobDownload === 'function';

      if (canUseBlob) {
        const wbOut = xlsxLib.write(wb, { bookType: 'xlsx', type: 'array' });
        const blob = new Blob([wbOut], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        });
        triggerBlobDownload(blob, fileName);
      } else {
        xlsxLib.writeFile(wb, fileName);
      }

      if (typeof showToast === 'function') {
        showToast(`Đã tải xuống tệp lịch sử ${fileName}!`, 'success');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err || 'Lỗi xuất Excel');
      if (typeof showToast === 'function') {
        showToast('Lỗi xuất file Excel lịch sử: ' + msg, 'error');
      }
    }
  }, [latestStateRef, showToast]);

  return {
    handleSaveToHarvest,
    handleCheckHarvestMemory,
    handleClearHarvestPool,
    handleExportHarvestToExcel
  };
};

if (typeof window !== 'undefined') {
  /** @type {any} */ (window).Block6_6_useAiCurator = useAiCurator;
  /** @type {any} */ (window).useAiCurator = useAiCurator;
}

export default useAiCurator;