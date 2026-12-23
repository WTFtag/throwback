/* The one filter: Summer '16 (warm, faded, pink-washed). Baked into the photo. */
const S16 = (() => { const R = new Uint8ClampedArray(256), G = new Uint8ClampedArray(256), B = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) { const x = i / 255, m = Math.sin(Math.PI * x), y = .10 + x * .84 + .06 * m, sh = (1 - x) ** 2, hi = x * x;
    R[i] = (y + .09 * sh + .07 * m + .06 * hi) * 255; G[i] = (y - .09 * m - .02 * sh) * 255; B[i] = (y + .11 * sh - .11 * hi) * 255; }
  return { R, G, B }; })();
export function summer16(canvas) {
  const w = canvas.width, h = canvas.height, x = canvas.getContext('2d'), d = x.getImageData(0, 0, w, h), a = d.data;
  for (let py = 0, i = 0; py < h; py++) { const ny = py / h; for (let px = 0; px < w; px++, i += 4) { const nx = px / w;
    let r = S16.R[a[i]], g = S16.G[a[i + 1]], b = S16.B[a[i + 2]]; const l = .299 * r + .587 * g + .114 * b; r = l + (r - l) * 1.08; g = l + (g - l) * 1.08; b = l + (b - l) * 1.08;
    const lk = Math.max(0, 1 - Math.hypot(nx - 1, ny) / .9) ** 2 * .33; r += (255 - r) * lk; g += (170 - g) * lk; b += (110 - b) * lk;
    const v = 1 - .28 * (Math.hypot(nx - .5, ny - .5) / .707) ** 2.2; a[i] = r * v; a[i + 1] = g * v; a[i + 2] = b * v; } }
  x.putImageData(d, 0, 0); return canvas;
}
