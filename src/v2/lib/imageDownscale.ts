/* ──────────────────────────────────────────────────────────────────────────
   downscaleImage — canvas-based client-side downsize used before uploading
   small images (club crests, competition trophies). Emits a webp data URL
   (falls back to PNG on browsers that don't support webp encoding). SVGs
   are passed through as a data URL directly since they scale losslessly.
   ────────────────────────────────────────────────────────────────────── */

export async function downscaleImage(file: File, maxSide: number): Promise<string> {
  if (file.type === 'image/svg+xml') {
    const text = await file.text();
    const encoded = typeof btoa === 'function' ? btoa(unescape(encodeURIComponent(text))) : '';
    return `data:image/svg+xml;base64,${encoded}`;
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('image load failed'));
      i.src = url;
    });
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) throw new Error('image has no dimensions');
    const scale = Math.min(1, maxSide / Math.max(w, h));
    const dw = Math.max(1, Math.round(w * scale));
    const dh = Math.max(1, Math.round(h * scale));
    const canvas = document.createElement('canvas');
    canvas.width = dw;
    canvas.height = dh;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas 2d unavailable');
    ctx.drawImage(img, 0, 0, dw, dh);
    return canvas.toDataURL('image/webp', 0.9);
  } finally {
    URL.revokeObjectURL(url);
  }
}
