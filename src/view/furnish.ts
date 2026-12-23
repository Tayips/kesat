import type { Item } from '../model/furniture.ts';
import type { Pt } from '../scene/geom.ts';

/** Mobilya malzemeleri: renk ve pürüzlülük. */
export const FMATS = {
  wood: [0xa9774a, 0.65], dark: [0x2c313c, 0.45], fabric: [0x6f86ad, 0.95], cushion: [0x89a0c6, 0.95], white: [0xf6f6f3, 0.35], linen: [0xf1ece2, 0.95], blanket: [0x3f6f78, 0.95], steel: [0xaeb6bf, 0.3], stone: [0x5b5f66, 0.4], cabinet: [0xe9e4da, 0.6], leaf: [0x4f8a4c, 0.9], paint: [0xb3352d, 0.3], neutral: [0xb9b3a8, 0.9],
} as const satisfies Record<string, readonly [number, number]>;
export type FMat = keyof typeof FMATS;
type Prism = (p: Pt[], h0: number, h1: number, side: FMat, top: FMat) => void;

/** Eşyayı kendi ekseninde (x sağ, y ön; arka kenar y = -d/2) basit kutu ve silindirlerle kurar. */
export function furnishMesh(it: Item, prism: Prism): void {
  const { w, d, h } = it, c = Math.cos(it.a), s = Math.sin(it.a), W = w / 2, D = d / 2;
  const at = (x: number, y: number): Pt => [it.at[0] + s * x + c * y, it.at[1] - c * x + s * y];
  const box = (x0: number, x1: number, y0: number, y1: number, h0: number, h1: number, side: FMat, top = side) => { if (x1 - x0 > 0.004 && y1 - y0 > 0.004) prism([at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)], h0, h1, side, top); };
  const cyl = (x: number, y: number, rx: number, ry: number, h0: number, h1: number, side: FMat, top = side, n = 20) => prism(Array.from({ length: n }, (_, k) => at(x + Math.cos(k * 2 * Math.PI / n) * rx, y + Math.sin(k * 2 * Math.PI / n) * ry)), h0, h1, side, top);
  const legs = (m: number, t: number, top: number, mat: FMat) => { for (const x of [-1, 1]) for (const y of [-1, 1]) { const px = x * (W - m), py = y * (D - m); box(px - t / 2, px + t / 2, py - t / 2, py + t / 2, 0, top, mat); } };
  /** Önü kapaklara bölünmüş dolap gövdesi. */
  const doors = (h0: number, h1: number, step: number, body: FMat, knob: FMat) => {
    box(-W, W, -D, D - 0.02, h0, h1, body);
    const n = Math.max(1, Math.round(w / step)), g = 0.006;
    for (let i = 0; i < n; i++) { const a = -W + w * i / n + g, b = -W + w * (i + 1) / n - g; box(a, b, D - 0.02, D, h0 + g, h1 - g, body); const k = i % 2 ? a + 0.04 : b - 0.055, m = h1 > 1.2 ? 1 : h1 - 0.2; box(k, k + 0.015, D, D + 0.02, m, m + 0.13, knob); }
  };
  switch (it.kind) {
    case 'bed': {
      const b = Math.max(0.12, h - 0.2);
      box(-W, W, -D, D, 0.06, b, 'wood'); box(-W, W, -D, -D + 0.06, 0, h + 0.5, 'wood');
      box(-W + 0.03, W - 0.03, -D + 0.07, D - 0.03, b, h, 'linen'); box(-W + 0.01, W - 0.01, -D + d * 0.32, D - 0.01, b + 0.03, h + 0.03, 'blanket');
      const n = w > 1.25 ? 2 : 1, q = w / n; for (let i = 0; i < n; i++) box(-W + q * i + q * 0.12, -W + q * (i + 1) - q * 0.12, -D + 0.12, -D + 0.5, h, h + 0.1, 'white'); break;
    }
    case 'sofa': case 'armchair': {
      const arm = Math.min(0.18, w * 0.14), back = Math.min(0.24, d * 0.28), n = Math.max(1, Math.round((w - 2 * arm) / 0.75)), q = (w - 2 * arm) / n;
      box(-W, W, -D, D, 0.05, h - 0.14, 'fabric'); box(-W, W, -D, -D + back, h - 0.14, h + 0.42, 'fabric');
      for (const x of [-1, 1]) box(x < 0 ? -W : W - arm, x < 0 ? -W + arm : W, -D + back, D, h - 0.14, h + 0.18, 'fabric');
      for (let i = 0; i < n; i++) { const a = -W + arm + q * i + 0.008; box(a, a + q - 0.016, -D + back, D + 0.01, h - 0.13, h, 'cushion'); box(a, a + q - 0.016, -D + back, -D + back + 0.12, h, h + 0.34, 'cushion'); } break;
    }
    case 'chair':
      if (it.round) { cyl(0, 0, W, D, h - 0.05, h, 'wood'); cyl(0, 0, 0.03, 0.03, 0, h - 0.05, 'dark'); cyl(0, 0, W * 0.7, D * 0.7, 0, 0.02, 'dark'); break; }
      legs(0.03, 0.035, h - 0.04, 'dark'); box(-W, W, -D, D, h - 0.04, h, 'wood'); box(-W, W, -D, -D + 0.035, h + 0.12, h + 0.45, 'wood'); for (const x of [-1, 1]) box(x * (W - 0.03) - 0.017, x * (W - 0.03) + 0.017, -D, -D + 0.035, h, h + 0.12, 'dark'); break;
    case 'table': case 'coffee':
      if (it.round) { cyl(0, 0, W, D, h - 0.04, h, 'wood', 'wood', 32); cyl(0, 0, 0.05, 0.05, 0, h - 0.04, 'dark'); cyl(0, 0, W * 0.45, D * 0.45, 0, 0.03, 'dark'); }
      else { box(-W, W, -D, D, h - 0.04, h, 'wood'); legs(0.06, 0.06, h - 0.04, 'dark'); } break;
    case 'desk': box(-W, W, -D, D, h - 0.03, h, 'wood'); box(-W, -W + 0.03, -D, D, 0, h - 0.03, 'cabinet'); box(W - 0.42, W, -D, D - 0.03, 0, h - 0.03, 'cabinet'); box(-0.27, 0.27, -D + 0.1, -D + 0.13, h + 0.08, h + 0.42, 'dark'); box(-0.03, 0.03, -D + 0.08, -D + 0.1, h, h + 0.2, 'dark'); box(-0.12, 0.12, -D + 0.05, -D + 0.2, h, h + 0.015, 'dark'); break;
    case 'wardrobe': doors(0, h, 0.5, 'cabinet', 'steel'); break;
    case 'dresser': case 'nightstand': { box(-W, W, -D, D - 0.02, 0, h, 'wood'); const n = h > 0.6 ? 3 : 2; for (let i = 0; i < n; i++) { const a = 0.05 + (h - 0.07) * i / n, b = 0.05 + (h - 0.07) * (i + 1) / n - 0.012; box(-W + 0.01, W - 0.01, D - 0.02, D, a, b, 'wood'); box(-0.06, 0.06, D, D + 0.015, (a + b) / 2, (a + b) / 2 + 0.015, 'steel'); } if (it.kind === 'nightstand') { cyl(0, 0, 0.06, 0.06, h, h + 0.02, 'dark'); cyl(0, 0, 0.012, 0.012, h + 0.02, h + 0.2, 'dark'); cyl(0, 0, 0.1, 0.1, h + 0.2, h + 0.36, 'linen'); } break; }
    case 'shelf': {
      const n = Math.max(2, Math.round(h / 0.37)); box(-W, W, -D, -D + 0.015, 0, h, 'wood'); for (const x of [-W, W - 0.025]) box(x, x + 0.025, -D, D, 0, h, 'wood');
      const tint: FMat[] = ['blanket', 'paint', 'linen', 'fabric', 'dark'];
      for (let i = 0; i <= n; i++) { const y = (h - 0.025) * i / n; box(-W, W, -D, D, y, y + 0.025, 'wood'); if (i === n) break; let x = -W + 0.05, k = i * 3; while (x < W - 0.12 - (i % 3) * w * 0.15) { const t = 0.028 + (k * 7 % 5) * 0.007; box(x, x + t, -D + 0.03, D - 0.06, y + 0.025, y + 0.2 + (k * 3 % 4) * 0.025, tint[k % 5]); x += t + 0.002; k++; } } break;
    }
    case 'tv': { doors(0.06, h, 0.6, 'wood', 'steel'); const t = Math.min(W * 0.85, 0.72); box(-t, t, -0.03, 0.01, h + 0.07, h + 0.07 + t * 1.13, 'dark'); box(-0.15, 0.15, -0.1, 0.08, h, h + 0.015, 'dark'); box(-0.03, 0.03, -0.03, 0, h, h + 0.08, 'dark'); break; }
    case 'counter': case 'sink': case 'stove': {
      if (!it.on) { doors(0.1, h - 0.04, 0.6, 'cabinet', 'steel'); box(-W, W, -D, D - 0.06, 0, 0.1, 'dark'); box(-W, W, -D, D + 0.02, h - 0.04, h, 'stone'); }
      if (it.kind === 'stove') { box(-W + 0.03, W - 0.03, -D + 0.04, D - 0.04, h, h + 0.012, 'dark'); for (const x of [-1, 1]) for (const y of [-1, 1]) cyl(x * W * 0.45, y * D * 0.45, Math.min(W, D) * 0.28, Math.min(W, D) * 0.28, h + 0.012, h + 0.03, 'steel'); break; }
      const bowls = (it.marks ?? []).filter(m => !m.round), rings = (it.marks ?? []).filter(m => m.round);
      if (it.kind === 'sink') box(-W + 0.01, W - 0.01, -D + 0.01, D - 0.01, h, h + 0.008, 'steel');
      if (it.kind === 'sink' && !bowls.length) bowls.push({ x: 0, y: 0.03, w: w * 0.7, d: d * 0.65, round: false });
      for (const m of bowls) { box(m.x - m.w / 2, m.x + m.w / 2, m.y - m.d / 2, m.y + m.d / 2, h, h + 0.012, 'steel'); box(m.x - m.w / 2 + 0.025, m.x + m.w / 2 - 0.025, m.y - m.d / 2 + 0.025, m.y + m.d / 2 - 0.025, h + 0.004, h + 0.014, 'steel', 'dark'); }
      if (rings.length) { const x0 = Math.min(...rings.map(m => m.x - m.w / 2)), x1 = Math.max(...rings.map(m => m.x + m.w / 2)), y0 = Math.min(...rings.map(m => m.y - m.d / 2)), y1 = Math.max(...rings.map(m => m.y + m.d / 2)); if (rings.length > 1) box(x0 - 0.04, x1 + 0.04, y0 - 0.04, y1 + 0.04, h, h + 0.01, 'dark'); for (const m of rings) cyl(m.x, m.y, m.w / 2, m.d / 2, h + 0.008, h + 0.028, 'steel', 'dark'); }
      const b = bowls[0]; if (b) { const x = b.x, y = Math.max(-D + 0.03, b.y - b.d / 2 - 0.03); cyl(x, y, 0.015, 0.015, h, h + 0.28, 'steel', 'steel', 10); box(x - 0.012, x + 0.012, y, y + 0.18, h + 0.265, h + 0.285, 'steel'); }
      break;
    }
    case 'fridge': box(-W, W, -D, D - 0.03, 0, h, 'steel'); box(-W, W, D - 0.025, D, 0.04, h * 0.34, 'steel'); box(-W, W, D - 0.025, D, h * 0.345, h, 'steel'); box(-W + 0.05, -W + 0.07, D, D + 0.03, h * 0.4, h * 0.65, 'dark'); break;
    case 'washer': {
      box(-W, W, -D, D, 0, h, 'white'); const R = Math.min(w, h) * 0.3, n = 20, y = D, m = h * 0.48; // yuvarlak kapak: ön yüzde ince dilimler
      for (let i = 0; i < n; i++) { const a = -R + 2 * R * i / n, b = a + 2 * R / n, e = Math.sqrt(Math.max(0, R * R - ((a + b) / 2) ** 2)); box(a, b, y, y + 0.02, m - e, m + e, 'dark'); } box(-W + 0.03, W - 0.03, y, y + 0.008, h - 0.13, h - 0.03, 'steel'); break;
    }
    case 'toilet': box(-W * 0.95, W * 0.95, -D, -D + d * 0.3, 0.1, h + 0.38, 'white'); cyl(0, d * 0.13, W * 0.62, D * 0.6, 0, h - 0.1, 'white'); cyl(0, d * 0.13, W * 0.92, D * 0.74, h - 0.12, h - 0.02, 'white', 'white', 28); cyl(0, d * 0.13, W * 0.95, D * 0.75, h - 0.015, h + 0.01, 'linen', 'linen', 28); break;
    case 'bidet': box(-W * 0.8, W * 0.8, -D, -D + d * 0.3, 0, h, 'white'); cyl(0, 0, W * 0.95, D, h - 0.18, h, 'white', 'white', 28); cyl(0, 0, W * 0.6, D * 0.8, 0, h - 0.18, 'white'); cyl(0, d * 0.05, W * 0.65, D * 0.7, h, h + 0.004, 'steel', 'steel', 28); cyl(0, -D + 0.05, 0.015, 0.015, h, h + 0.12, 'steel', 'steel', 10); break;
    case 'basin': if (!it.on) { box(-W + 0.02, W - 0.02, -D, D - 0.03, 0.25, h - 0.12, 'cabinet'); box(-0.004, 0.004, D - 0.03, D - 0.026, 0.25, h - 0.12, 'dark'); } box(-W, W, -D, D, h - 0.12, h, 'white'); cyl(0, d * 0.06, W * 0.72, D * 0.66, h, h + 0.005, 'steel', 'neutral', 28); cyl(0, -D + 0.06, 0.016, 0.016, h, h + 0.17, 'steel', 'steel', 10); box(-0.012, 0.012, -D + 0.06, -D + 0.18, h + 0.15, h + 0.17, 'steel'); if (!it.on) box(-W * 0.9, W * 0.9, -D, -D + 0.02, h + 0.35, h + 1.05, 'steel'); break;
    case 'bath': { const t = 0.07; box(-W, W, -D, -D + t, 0, h, 'white'); box(-W, W, D - t, D, 0, h, 'white'); box(-W, -W + t, -D + t, D - t, 0, h, 'white'); box(W - t, W, -D + t, D - t, 0, h, 'white'); box(-W + t, W - t, -D + t, D - t, 0, 0.14, 'white', 'neutral'); break; }
    case 'shower': box(-W, W, -D, D, 0, h - 0.02, 'white'); box(-W, W, -D, -D + 0.05, h - 0.02, h, 'white'); box(-W, W, D - 0.05, D, h - 0.02, h, 'white'); box(-W, -W + 0.05, -D + 0.05, D - 0.05, h - 0.02, h, 'white'); box(W - 0.05, W, -D + 0.05, D - 0.05, h - 0.02, h, 'white'); cyl(0, 0, 0.045, 0.045, h - 0.02, h - 0.015, 'steel'); cyl(0, -D + 0.05, 0.012, 0.012, 1, 2.1, 'steel', 'steel', 10); box(-0.01, 0.01, -D + 0.05, -D + 0.3, 2.08, 2.1, 'steel'); cyl(0, -D + 0.3, 0.1, 0.1, 2.06, 2.08, 'steel'); break;
    case 'car': {
      for (const x of [-1, 1]) for (const y of [-0.31, 0.31]) box(x < 0 ? -W : W - 0.2, x < 0 ? -W + 0.2 : W, y * d - 0.3, y * d + 0.3, 0, 0.6, 'dark');
      box(-W + 0.03, W - 0.03, -D, D, 0.25, h * 0.6, 'paint'); box(-W + 0.12, W - 0.12, -D + d * 0.14, D - d * 0.3, h * 0.6, h - 0.05, 'dark'); box(-W + 0.14, W - 0.14, -D + d * 0.18, D - d * 0.36, h - 0.05, h, 'paint');
      for (const x of [-1, 1]) { box(x * (W - 0.3) - 0.14, x * (W - 0.3) + 0.14, D, D + 0.01, 0.55, 0.68, 'linen'); box(x * (W - 0.3) - 0.14, x * (W - 0.3) + 0.14, -D - 0.01, -D, 0.6, 0.72, 'paint'); } break;
    }
    case 'plant': { const r = Math.min(W, D, 0.6); cyl(0, 0, r * 0.4, r * 0.4, 0, h * 0.28, 'linen', 'dark'); cyl(0, 0, 0.02, 0.02, h * 0.28, h * 0.5, 'wood'); [[0.45, 0.55, 0.7], [0.55, 0.85, 1], [0.8, 1, 0.65]].forEach(([a, b, k]) => cyl(0, 0, r * k, r * k, h * a, h * b, 'leaf')); break; }
    default: if (it.round) cyl(0, 0, W, D, 0, h, 'neutral'); else box(-W, W, -D, D, 0, h, 'neutral');
  }
}
