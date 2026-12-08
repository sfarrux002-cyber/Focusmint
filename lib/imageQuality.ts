export interface ImageQualityReport {
  sharpnessVariance: number;
  sharpnessOk: boolean;
  meanLuminance: number;
  luminanceOk: boolean;
  ok: boolean;
  dataUrl: string;
  mimeType: 'image/jpeg';
  width: number;
  height: number;
}

const MIN_LAPLACIAN_VARIANCE = 55; // blurry photos fall well below 45-55 on 800px scale
const MIN_LUMINANCE = 38;
const MAX_LUMINANCE = 242;

/**
 * Client-side canvas quality gate:
 *  1. Downscales to max 1400px for crisp OCR upload while keeping payload lean.
 *  2. Computes mean BT.601 luminance (0..255) on an analysis buffer.
 *  3. Convolves a 3x3 discrete Laplacian kernel [0,1,0; 1,-4,1; 0,1,0] and computes
 *     its variance to detect motion/focus blur before burning an API round-trip.
 */
export async function analyzePageImage(file: File): Promise<ImageQualityReport> {
  const bitmap = await loadDrawable(file);
  const srcW = bitmap.width;
  const srcH = bitmap.height;

  // Export canvas (max 1400px long edge) for Gemini OCR
  const exportScale = Math.min(1, 1400 / Math.max(srcW, srcH));
  const outW = Math.max(64, Math.round(srcW * exportScale));
  const outH = Math.max(64, Math.round(srcH * exportScale));
  const exportCanvas = document.createElement('canvas');
  exportCanvas.width = outW;
  exportCanvas.height = outH;
  const exportCtx = exportCanvas.getContext('2d');
  if (!exportCtx) throw new Error('Canvas 2D context unavailable.');
  exportCtx.drawImage(bitmap, 0, 0, outW, outH);
  const dataUrl = exportCanvas.toDataURL('image/jpeg', 0.86);

  // Analysis canvas (max 512px long edge) for deterministic Laplacian variance
  const analysisScale = Math.min(1, 512 / Math.max(srcW, srcH));
  const w = Math.max(32, Math.round(srcW * analysisScale));
  const h = Math.max(32, Math.round(srcH * analysisScale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D context unavailable.');
  ctx.drawImage(bitmap, 0, 0, w, h);

  const { data } = ctx.getImageData(0, 0, w, h);
  const gray = new Float32Array(w * h);
  let lumSum = 0;
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    const y = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
    gray[i] = y;
    lumSum += y;
  }
  const meanLuminance = lumSum / gray.length;

  let lapSum = 0;
  let lapSqSum = 0;
  let count = 0;
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const idx = row + x;
      const lap = gray[idx - w] + gray[idx + w] + gray[idx - 1] + gray[idx + 1] - 4 * gray[idx];
      lapSum += lap;
      lapSqSum += lap * lap;
      count++;
    }
  }
  const meanLap = count > 0 ? lapSum / count : 0;
  const sharpnessVariance = count > 0 ? Math.max(0, lapSqSum / count - meanLap * meanLap) : 0;

  const sharpnessOk = sharpnessVariance >= MIN_LAPLACIAN_VARIANCE;
  const luminanceOk = meanLuminance >= MIN_LUMINANCE && meanLuminance <= MAX_LUMINANCE;

  return {
    sharpnessVariance: Math.round(sharpnessVariance),
    sharpnessOk,
    meanLuminance: Math.round(meanLuminance),
    luminanceOk,
    ok: sharpnessOk && luminanceOk,
    dataUrl,
    mimeType: 'image/jpeg',
    width: outW,
    height: outH,
  };
}

async function loadDrawable(file: File): Promise<HTMLImageElement | ImageBitmap> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file);
    } catch {
      // Fallback to HTMLImageElement below
    }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not decode image file.'));
    };
    img.src = url;
  });
}

/** Generates a crisp synthetic book page PNG/JPEG so users without a camera/file handy can test the full OCR + Quiz loop immediately. */
export async function createSampleBookPageFile(pageNumber = 1): Promise<File> {
  const canvas = document.createElement('canvas');
  canvas.width = 900;
  canvas.height = 1200;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  ctx.fillStyle = '#F5F2EA';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle paper texture & page header
  ctx.fillStyle = '#1E2430';
  ctx.font = 'bold 28px Georgia, serif';
  ctx.fillText(`CHAPTER ${pageNumber} • THINKING IN SYSTEMS`, 72, 96);

  ctx.strokeStyle = '#8B8578';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(72, 116);
  ctx.lineTo(828, 116);
  ctx.stroke();

  const lines = [
    'A system is an interconnected set of elements that is coherently',
    'organized in a way that achieves something. A stock is the',
    'foundation of any system: it is the memory of the history of',
    'changing flows within the system. Stocks change over time through',
    'the actions of flows. Inflows fill a stock and outflows drain it.',
    '',
    'When a stock grows, the growth itself can feed back to increase',
    'the inflow even further. This is a reinforcing feedback loop:',
    'each increase in the stock compounds future inflows in the same',
    'direction, which is why populations, savings accounts, and viral',
    'ideas can accelerate exponentially over time.',
    '',
    'Balancing feedback loops do the opposite. They are goal-seeking',
    'structures that oppose whatever direction of change is imposed on',
    'the system, pushing the stock toward a target level. Because',
    'information about the stock takes time to arrive and decisions',
    'take time to act, balancing loops with delays commonly overshoot',
    'and oscillate around their goals rather than settling smoothly.',
  ];

  ctx.font = '24px Georgia, serif';
  ctx.fillStyle = '#1A1E26';
  lines.forEach((line, idx) => {
    ctx.fillText(line, 72, 178 + idx * 46);
  });

  ctx.font = '20px monospace';
  ctx.fillStyle = '#5B584F';
  ctx.fillText(`Page ${14 + pageNumber}`, 740, 1130);

  const blob: Blob = await new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Blob failed'))), 'image/jpeg', 0.9),
  );
  return new File([blob], `sample-book-page-${pageNumber}.jpg`, { type: 'image/jpeg' });
}
