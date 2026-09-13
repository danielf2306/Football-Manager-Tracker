/* ──────────────────────────────────────────────────────────────────────────
   fitImageToBudget — downscale + re-encode a picked image until its data URL
   fits a byte budget.

   The existing upload sheets compress at a fixed quality, which is fine when
   the server cap is generous. A stadium photo is stored inline in the database
   behind a hard cap, so a one-shot encode can still come back over budget for
   a large picture. This steps the JPEG quality down (and then the dimensions)
   until it fits, and reports honestly when it can't.
   ────────────────────────────────────────────────────────────────────── */

export type FitImageOptions = {
  /** Longest edge, in pixels, before any quality stepping. */
  maxDim?: number;
  /** Hard ceiling for the resulting data URL's length, in bytes. */
  maxBytes?: number;
  /** Quality steps tried in order, highest first. */
  qualities?: number[];
};

const DEFAULTS: Required<FitImageOptions> = {
  maxDim: 1600,
  maxBytes: 600 * 1024,
  qualities: [0.82, 0.72, 0.62, 0.5, 0.4],
};

/** Scale (w, h) so the longest edge is at most maxDim. Never scales up. */
export function scaleToFit(width: number, height: number, maxDim: number): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: 0, height: 0 };
  const longest = Math.max(width, height);
  if (longest <= maxDim) return { width: Math.round(width), height: Math.round(height) };
  const ratio = maxDim / longest;
  return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) };
}

export async function fitImageToBudget(file: File, options: FitImageOptions = {}): Promise<string> {
  const { maxDim, maxBytes, qualities } = { ...DEFAULTS, ...options };
  const dataUrl = await readAsDataUrl(file);
  const img = await decode(dataUrl);

  // Try the full size at each quality, then halve the dimensions and retry.
  // Two rounds of halving is plenty to get any phone photo under budget.
  for (let round = 0; round < 3; round++) {
    const dim = Math.round(maxDim / 2 ** round);
    const { width, height } = scaleToFit(img.naturalWidth || img.width, img.naturalHeight || img.height, dim);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not prepare the image');
    ctx.drawImage(img, 0, 0, width, height);
    for (const q of qualities) {
      const out = canvas.toDataURL('image/jpeg', q);
      if (out.length <= maxBytes) return out;
    }
  }
  throw new Error('That image is too large — try a smaller one');
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the file'));
    reader.onloadend = () => resolve(reader.result as string);
    reader.readAsDataURL(file);
  });
}

function decode(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onerror = () => reject(new Error('Failed to decode image'));
    img.onload = () => resolve(img);
    img.src = dataUrl;
  });
}
