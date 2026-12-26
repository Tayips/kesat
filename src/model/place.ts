/** Elle eşya yerleştirme: duvara yaslama, duvardan dışarı itme ve çakışma uyarısı. */
import type { Pt } from '../scene/geom.ts';
import type { Model } from './detect.ts';
import { FURN, type Furn, type Item } from './furniture.ts';

export interface Goods { name: string; kind: Furn; w: number; d: number; round?: boolean }
const g = (name: string, kind: Furn, w: number, d: number, round?: boolean): Goods => ({ name, kind, w, d, ...(round ? { round } : {}) });
export const CATALOG: [string, Goods[]][] = [
  ['Salon', [g('Üçlü kanepe', 'sofa', 2.1, 0.9), g('İkili kanepe', 'sofa', 1.6, 0.9), g('Koltuk', 'armchair', 0.85, 0.85), g('Sehpa', 'coffee', 1, 0.6), g('TV ünitesi', 'tv', 1.6, 0.4), g('Yemek masası', 'table', 1.6, 0.9), g('Yuvarlak masa', 'table', 1.1, 1.1, true), g('Sandalye', 'chair', 0.45, 0.5), g('Kitaplık', 'shelf', 0.9, 0.35), g('Bitki', 'plant', 0.5, 0.5)]],
  ['Yatak ve çalışma', [g('Çift kişilik yatak', 'bed', 1.6, 2), g('Tek kişilik yatak', 'bed', 0.9, 2), g('Komodin', 'nightstand', 0.45, 0.4), g('Gardırop', 'wardrobe', 1.8, 0.6), g('Şifonyer', 'dresser', 1, 0.45), g('Çalışma masası', 'desk', 1.2, 0.6)]],
  ['Mutfak', [g('Tezgâh', 'counter', 1.8, 0.6), g('Evye', 'sink', 0.8, 0.6), g('Ocak', 'stove', 0.6, 0.6), g('Buzdolabı', 'fridge', 0.7, 0.7), g('Çamaşır makinesi', 'washer', 0.6, 0.6)]],
  ['Banyo', [g('Klozet', 'toilet', 0.37, 0.65), g('Lavabo', 'basin', 0.6, 0.45), g('Duş', 'shower', 0.9, 0.9), g('Küvet', 'bath', 1.7, 0.75)]],
  ['Garaj', [g('Otomobil', 'car', 1.8, 4.3)]],
];
export const make = (q: Goods, a = -Math.PI / 2): Item => ({ kind: q.kind, at: [0, 0], a, w: q.w, d: q.d, h: FURN[q.kind].h, own: true, ...(q.round ? { round: true } : {}) });

/** Ortada durabilen eşyalar duvara yaslanmaz. */
const FREE = new Set<Furn>(['table', 'coffee', 'chair', 'armchair', 'car', 'plant', 'other']), GAP = 0.005;
interface Box { c: Pt; x: Pt; y: Pt; hx: number; hy: number }
export const boxOf = (i: Item): Box => ({ c: i.at, x: [Math.sin(i.a), -Math.cos(i.a)], y: [Math.cos(i.a), Math.sin(i.a)], hx: i.w / 2, hy: i.d / 2 });
const dot = (a: Pt, b: Pt) => a[0] * b[0] + a[1] * b[1];
/** a'yı b'den ayıran en kısa kaydırma; değmiyorlarsa null. */
export function apart(a: Box, b: Box): { by: Pt; depth: number } | null {
  const v: Pt = [a.c[0] - b.c[0], a.c[1] - b.c[1]]; let depth = Infinity, by: Pt = [0, 0];
  for (const e of [b.y, b.x, a.y, a.x]) {
    const r = (q: Box) => Math.abs(dot(q.x, e)) * q.hx + Math.abs(dot(q.y, e)) * q.hy, s = dot(v, e), o = r(a) + r(b) - Math.abs(s);
    if (o <= 1e-4) return null;
    if (o < depth - 1e-6) { depth = o; const k = s < 0 ? -o : o; by = [e[0] * k, e[1] * k]; }
  }
  return { by, depth };
}
export function walls(m: Model): Box[] {
  return m.walls.map(w => { const l = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]) || 1, x: Pt = [(w.b[0] - w.a[0]) / l, (w.b[1] - w.a[1]) / l]; return { c: [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2], x, y: [-x[1], x[0]], hx: l / 2, hy: w.t / 2 }; });
}

/** Eşyayı p noktasına koyar. Yakındaki duvara sırtını yaslar (snap), duvarın içinde kalan kısmı dışarı iter. */
export function fit(m: Model, it: Item, p: Pt, snap = true): Item {
  const q: Item = { ...it, at: [p[0], p[1]] }, W = walls(m);
  if (snap && !FREE.has(q.kind)) {
    let best = q.d / 2 + 0.45;
    for (const w of W) {
      const v: Pt = [p[0] - w.c[0], p[1] - w.c[1]], s = dot(v, w.x), n = dot(v, w.y), gap = Math.abs(n) - w.hy;
      if (Math.abs(s) > w.hx || gap >= best) continue;
      best = gap; const k = n < 0 ? -1 : 1, off = k * (w.hy + q.d / 2 + GAP); q.a = Math.atan2(w.y[1] * k, w.y[0] * k); q.at = [w.c[0] + w.x[0] * s + w.y[0] * off, w.c[1] + w.x[1] * s + w.y[1] * off];
    }
  }
  const start = q.at;
  for (let i = 0; i < 6; i++) { let hit = false; for (const w of W) { const o = apart(boxOf(q), w); if (o) { const k = 1 + GAP / o.depth; q.at = [q.at[0] + o.by[0] * k, q.at[1] + o.by[1] * k]; hit = true; } } if (!hit) break; }
  // Dar yerde itilirken duvarın öbür yanına geçtiyse yerinde kalır ve "sığmıyor" uyarısı alır.
  const side = (w: Box, z: Pt): Pt => { const v: Pt = [z[0] - w.c[0], z[1] - w.c[1]]; return [dot(v, w.x), dot(v, w.y)]; };
  if (W.some(w => { const [s, n] = side(w, p), [u, k] = side(w, q.at); return Math.abs(n) > w.hy && n * k < 0 && Math.abs(s + (u - s) * n / (n - k)) < w.hx; })) q.at = start;
  return q;
}

const PAIR = new Set<Furn>(['table', 'desk', 'coffee', 'counter']);
/** Yerleşimdeki sorun; engellemez, yalnız uyarır. */
export function clash(m: Model, it: Item, skip = -1): string | null {
  const a = boxOf(it);
  if (walls(m).some(w => (apart(a, w)?.depth ?? 0) > 0.03)) return 'Buraya sığmıyor';
  for (const w of m.walls) for (const o of w.openings) {
    if (o.kind === 'window') continue;
    const l = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]) || 1, x: Pt = [(w.b[0] - w.a[0]) / l, (w.b[1] - w.a[1]) / l], s = o.s + o.w / 2;
    if ((apart(a, { c: [w.a[0] + x[0] * s, w.a[1] + x[1] * s], x, y: [-x[1], x[0]], hx: o.w * 0.4, hy: w.t / 2 + 0.45 })?.depth ?? 0) > 0.03) return 'Kapının önünü kapatıyor';
  }
  const near = (m.items ?? []).some((o, i) => i !== skip && !o.on && !it.on && !(it.kind === 'chair' && PAIR.has(o.kind)) && !(o.kind === 'chair' && PAIR.has(it.kind)) && (apart(a, boxOf(o))?.depth ?? 0) > 0.03);
  return near ? 'Başka eşyayla çakışıyor' : null;
}

/** Işının eşya kutusuna girdiği uzaklık; değmiyorsa Infinity. from ve dir plan ekseninde, z yukarı. */
export function hitItem(it: Item, from: [number, number, number], dir: [number, number, number]): number {
  const b = boxOf(it), v: Pt = [from[0] - it.at[0], from[1] - it.at[1]], e: Pt = [dir[0], dir[1]]; let lo = 0, hi = Infinity;
  for (const [o, d, h0, h1] of [[dot(v, b.x), dot(e, b.x), -b.hx, b.hx], [dot(v, b.y), dot(e, b.y), -b.hy, b.hy], [from[2], dir[2], 0, Math.max(it.h, 0.15)]]) {
    if (Math.abs(d) < 1e-9) { if (o < h0 || o > h1) return Infinity; continue; }
    const p = (h0 - o) / d, q = (h1 - o) / d; lo = Math.max(lo, Math.min(p, q)); hi = Math.min(hi, Math.max(p, q)); if (lo > hi) return Infinity;
  }
  return lo;
}
