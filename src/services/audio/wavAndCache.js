// ============================================================================
// FILE 15b: src/services/audio/wavAndCache.js
// NGUỒN GỐC: Tầng 2 - Tách từ backgroundAudioEngine.js Ver 2.0 (Sóng 3 - Đợt 3A)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 10/12/2026 - 05:58 (GMT+7)
// NHIỆM VỤ: Mô-đun chuyên trách tài nguyên nhị phân & bộ nhớ đệm RAM 0ms cho
//           Động cơ Phát nền Xuyên Tắt Màn Hình (`BackgroundAudioEngine`):
//           1. Sinh duy nhất 1 file WAV im lặng 60s (180Hz trong dải thông,
//              biên độ 0.0008 ~ -62dB) giữ sóng vượt High-Pass Filter iOS &
//              Silence Detector Android — 0 rác ObjectURL (`getSilenceLoop60sUrl`).
//           2. Sinh & cache ảnh bìa Canvas PNG 192x192 cho Màn hình khóa
//              Android/iOS/Desktop MediaSession (`getFallbackArtworkPng`).
//           3. Quản lý bộ nhớ đệm LRU Pre-fetch Blob RAM 0ms (trần 16 mục) cho
//              Cloudflare Worker TTS hỗ trợ CORS (`getPrefetchedBlob`,
//              `prefetchWorkerBlob`).
// ============================================================================

// Thông số file WAV im lặng bất tử duy nhất (60s, 180Hz trong dải thông, -62dB vô thanh)
const SILENCE_LOOP_DURATION_SEC = 60;
const SILENCE_SAMPLE_RATE = 22050;
const SILENCE_FREQ_HZ = 180;
const SILENCE_AMPLITUDE_RATIO = 0.0008;

// Giới hạn bộ nhớ đệm Pre-fetch Blob URL cho Worker CORS
const MAX_PREFETCH_BLOB_ENTRIES = 16;

// ============================================================================
// 1. 1 FILE WAV IM LẶNG DUY NHẤT 60s (180Hz, -62dB) — KHÔNG SINH RÁC OBJECT URL
// ============================================================================

/** @type {string | null} */
let silenceLoop60sUrl = null;

/**
 * Tạo (1 lần duy nhất) hoặc tái sử dụng Blob URL của file WAV 60s sóng sin 180Hz biên độ 0.0008
 * @returns {string}
 */
export const getSilenceLoop60sUrl = () => {
  if (silenceLoop60sUrl) return silenceLoop60sUrl;

  const sampleRate = SILENCE_SAMPLE_RATE;
  const numSamples = Math.floor(sampleRate * SILENCE_LOOP_DURATION_SEC);
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  /**
   * @param {number} offset
   * @param {string} str
   */
  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  // Sóng sin 180Hz (nằm gọn trong dải thông âm thanh 20Hz-20kHz), biên độ ~-62dB vô thanh với tai người
  const amplitude = 32767 * SILENCE_AMPLITUDE_RATIO;
  const twoPiFreq = 2 * Math.PI * SILENCE_FREQ_HZ;
  for (let i = 0; i < numSamples; i++) {
    const sample = amplitude * Math.sin(twoPiFreq * (i / sampleRate));
    view.setInt16(44 + i * 2, Math.round(sample), true);
  }

  const blob = new Blob([buffer], { type: 'audio/wav' });
  silenceLoop60sUrl = URL.createObjectURL(blob);
  return silenceLoop60sUrl;
};

// ============================================================================
// 2. BỘ SINH ẢNH BÌA PNG 192x192 CHO MÀN HÌNH KHÓA (CHUẨN ANDROID / iOS / DESKTOP)
// ============================================================================

/** @type {Record<'en' | 'zh', string>} */
const artworkPngCache = {
  en: '',
  zh: ''
};

/**
 * Tạo ảnh bìa PNG 192x192 bằng Canvas (tương thích 100% Android/iOS MediaSession)
 * @param {'en' | 'zh'} lang
 * @returns {string}
 */
export const getFallbackArtworkPng = (lang) => {
  const key = lang === 'zh' ? 'zh' : 'en';
  if (artworkPngCache[key]) return artworkPngCache[key];

  if (typeof document === 'undefined') return '';
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 192;
    canvas.height = 192;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    const grad = ctx.createLinearGradient(0, 0, 192, 192);
    if (key === 'zh') {
      grad.addColorStop(0, '#ef4444');
      grad.addColorStop(1, '#b91c1c');
    } else {
      grad.addColorStop(0, '#0ea5e9');
      grad.addColorStop(1, '#1d4ed8');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 192, 192);

    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    ctx.arc(154, 42, 54, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 58px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(key === 'zh' ? '中文' : 'EN', 96, 86);

    ctx.font = 'bold 20px sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fillText('Flashcard 3D', 96, 146);

    const pngDataUrl = canvas.toDataURL('image/png');
    artworkPngCache[key] = pngDataUrl;
    return pngDataUrl;
  } catch {
    return '';
  }
};

// ============================================================================
// 3. BỘ NHỚ ĐỆM PRE-FETCH BLOB CHO WORKER CORS (CHUYỂN THẺ 0ms CHUẨN ZINGMP3)
// ============================================================================

/** @type {Map<string, string>} */
const prefetchedBlobCache = new Map();
/** @type {Set<string>} */
const prefetchInFlight = new Set();

/**
 * Lưu Blob URL đã tải trước vào cache LRU có giới hạn dung lượng
 * @param {string} key
 * @param {string} blobUrl
 */
const storePrefetchedBlob = (key, blobUrl) => {
  if (prefetchedBlobCache.has(key)) {
    const prev = prefetchedBlobCache.get(key);
    prefetchedBlobCache.delete(key);
    if (prev && prev !== blobUrl) {
      try {
        URL.revokeObjectURL(prev);
      } catch {
        // Bỏ qua an toàn
      }
    }
  }

  if (prefetchedBlobCache.size >= MAX_PREFETCH_BLOB_ENTRIES) {
    const oldestKey = prefetchedBlobCache.keys().next().value;
    if (oldestKey !== undefined) {
      const oldestUrl = prefetchedBlobCache.get(oldestKey);
      prefetchedBlobCache.delete(oldestKey);
      if (oldestUrl) {
        try {
          URL.revokeObjectURL(oldestUrl);
        } catch {
          // Bỏ qua an toàn
        }
      }
    }
  }

  prefetchedBlobCache.set(key, blobUrl);
};

/**
 * Tra cứu Blob URL đã được tải trước trên RAM theo khóa endpoint
 * @param {string | undefined} key
 * @returns {string}
 */
export const getPrefetchedBlob = (key) => {
  if (!key) return '';
  return prefetchedBlobCache.get(key) || '';
};

/**
 * Tải trước 1 endpoint Worker TTS (có CORS) thành Blob URL lưu RAM 0ms (chống gọi đúp)
 * @param {string} endpointUrl
 * @returns {Promise<boolean>}
 */
export const prefetchWorkerBlob = async (endpointUrl) => {
  if (!endpointUrl || typeof fetch !== 'function') return false;
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return false;
  }

  if (
    prefetchedBlobCache.has(endpointUrl) ||
    prefetchInFlight.has(endpointUrl)
  ) {
    return true;
  }

  prefetchInFlight.add(endpointUrl);
  try {
    const res = await fetch(endpointUrl, { mode: 'cors' });
    if (!res.ok) return false;
    const blob = await res.blob();
    if (!blob || blob.size < 200) return false;
    const blobUrl = URL.createObjectURL(blob);
    storePrefetchedBlob(endpointUrl, blobUrl);
    return true;
  } catch {
    return false;
  } finally {
    prefetchInFlight.delete(endpointUrl);
  }
};