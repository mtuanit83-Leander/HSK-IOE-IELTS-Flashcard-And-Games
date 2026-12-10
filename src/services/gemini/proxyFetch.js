// ============================================================================
// FILE 14c/100: src/services/gemini/proxyFetch.js
// NGUỒN GỐC: Tầng 2 - Tách từ src/services/geminiApi.js (Ver 1.3)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 11/12/2026 - 05:47 (GMT+7)
// NHIỆM VỤ: Trạm Proxy & Thăm dò Xung kích (Heuristic Probing):
//           1. `fetchWithFallback`: Mạng lưới 7 tầng Proxy có Timeout 8s/node,
//              bảo toàn tham số Tab `gid` Google Sheets và lọc trang HTML lỗi/
//              captcha khi yêu cầu CSV (S3).
//           2. `pingGeminiKey`: Thăm dò trực tiếp API Key (Timeout 10s), tự
//              kích hoạt án phạt 429/403/400 `API_KEY_INVALID` và cầu dao 15s
//              (0 vòng lặp phụ thuộc, 0/0/0/0 Radar, 0 tsc & sạch Knip).
// ============================================================================

import { STORAGE_KEYS } from '../../config/constants.js';
import {
  safeStorageGet,
  cleanApiKey,
  isInvalidApiKeyError,
  setKeyCooldown,
  triggerGlobalPause,
  getCooldown429Ms
} from './apiLockQueue.js';

// ============================================================================
// 1. TẢI DỮ LIỆU TỪ GOOGLE SHEETS BẰNG MẠNG LƯỚI 7 PROXY THÔNG MINH (TIMEOUT 8S)
// ============================================================================
/**
 * Tải tài nguyên từ xa với 7 tầng fallback vượt CORS (mỗi tầng timeout 8s)
 * @param {string} url
 * @returns {Promise<Response>}
 */
export const fetchWithFallback = async (url) => {
  if (!url) throw new Error('Đường dẫn URL trống');

  // Trích xuất chính xác gid trước khi thay thế /edit -> /export?format=csv
  let finalUrl = String(url).trim();
  if (finalUrl.includes('docs.google.com') && finalUrl.includes('/edit')) {
    const gidMatch = finalUrl.match(/[?#&]gid=(\d+)/);
    const gid = gidMatch ? gidMatch[1] : '0';
    finalUrl = finalUrl.replace(/\/edit.*$/, `/export?format=csv&gid=${gid}`);
  }

  const expectsCsv = /[?&](format|output)=csv/i.test(finalUrl);
  const cacheBuster = finalUrl.includes('?')
    ? `&cb=${Date.now()}`
    : `?cb=${Date.now()}`;

  const strategies = [
    { name: 'Direct', url: finalUrl },
    {
      name: 'AllOrigins',
      url: `https://api.allorigins.win/raw?url=${encodeURIComponent(
        finalUrl + cacheBuster
      )}`
    },
    {
      name: 'CorsProxyIO',
      url: `https://corsproxy.io/?${encodeURIComponent(finalUrl + cacheBuster)}`
    },
    {
      name: 'ThingProxy',
      url: `https://thingproxy.freeboard.io/fetch/${finalUrl}`
    },
    {
      name: 'CodeTabs',
      url: `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(
        finalUrl
      )}`
    },
    {
      name: 'CorsAnywhere',
      url: `https://cors-anywhere.herokuapp.com/${finalUrl}`
    },
    { name: 'CorsSH', url: `https://proxy.cors.sh/${finalUrl}` }
  ];

  for (const s of strategies) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(s.url, { signal: controller.signal });
      if (res.ok) {
        // [S3] Chặn Proxy trả HTTP 200 kèm trang HTML lỗi / captcha khi đang yêu cầu CSV
        const ct = (res.headers?.get?.('content-type') || '').toLowerCase();
        if (expectsCsv && ct.includes('text/html')) {
          console.warn(
            `[Proxy Fallback] ${s.name} trả về HTML thay vì CSV, thử node tiếp theo...`
          );
          continue;
        }
        return res;
      }
    } catch {
      console.warn(
        `[Proxy Fallback] ${s.name} thất bại/quá hạn 8s, thử node tiếp theo...`
      );
    } finally {
      clearTimeout(timeoutId);
    }
  }
  throw new Error(
    'Lỗi tải dữ liệu mạng (Tất cả Proxy đều bị chặn hoặc quá hạn)'
  );
};

// ============================================================================
// 2. THĂM DÒ XUNG KÍCH (HEURISTIC PROBING - RADAR)
// ============================================================================
/**
 * Kiểm tra tình trạng sống/hạn ngạch của 1 API Key Gemini trực tiếp (Timeout 10s)
 * @param {string} apiKey
 * @returns {Promise<{ status: number, ok: boolean, error?: string }>}
 */
export const pingGeminiKey = async (apiKey) => {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);
  try {
    const k = cleanApiKey(apiKey);
    if (!k) return { status: 400, ok: false, error: 'API Key trống' };

    const body = { contents: [{ parts: [{ text: "Hãy trả lời 'OK'" }] }] };
    const primaryModelId =
      safeStorageGet(STORAGE_KEYS?.AI_MODEL || 'fc_ai_model', '') ||
      'gemini-3.5-flash-lite';

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        primaryModelId
      )}:generateContent?key=${encodeURIComponent(k)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal
      }
    );

    if (res.status === 429) {
      setKeyCooldown(k, getCooldown429Ms());
      triggerGlobalPause(15000);
    } else if (res.status === 403) {
      setKeyCooldown(k, 24 * 60 * 60 * 1000);
    } else if (res.status === 400) {
      // [S2] Xác minh lỗi 400 API_KEY_INVALID khi thăm dò
      try {
        const errData = await res.json();
        const errObj = errData?.error || {};
        const msgLower = String(errObj.message || '').toLowerCase();
        if (isInvalidApiKeyError(errObj, msgLower)) {
          setKeyCooldown(k, 24 * 60 * 60 * 1000);
        }
      } catch {
        // Bỏ qua lỗi parse
      }
    }
    return { status: res.status, ok: res.ok };
  } catch (e) {
    const errName =
      e && typeof e === 'object' && 'name' in e ? String(e.name) : '';
    const errMsg =
      e instanceof Error ? e.message : String(e || 'Network Error');
    return {
      status: errName === 'AbortError' ? 408 : 0,
      ok: false,
      error: errMsg
    };
  } finally {
    clearTimeout(timeoutId);
  }
};