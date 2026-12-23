import type { Pt } from '../scene/geom.ts';

/** $INSUNITS → metre. */
export const UNITS: Record<number, [string, number]> = { 4: ['mm', 0.001], 5: ['cm', 0.01], 6: ['m', 1], 1: ['inç', 0.0254], 2: ['fit', 0.3048] };
export const pathLength = (p: Pt[]) => p.reduce((s, q, i) => i ? s + Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0, 0);
export const polyArea = (p: Pt[]) => Math.abs(p.reduce((s, q, i) => { const r = p[(i + 1) % p.length]; return s + (q[0] - p[0][0]) * (r[1] - p[0][1]) - (r[0] - p[0][0]) * (q[1] - p[0][1]); }, 0)) / 2;
const nf = (v: number, d: number) => v.toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });
export const fmtLength = (v: number, unit: number) => UNITS[unit] ? nf(v * UNITS[unit][1], 3) + ' m' : nf(v, 2) + ' birim';
export const fmtArea = (v: number, unit: number) => UNITS[unit] ? nf(v * UNITS[unit][1] ** 2, 2) + ' m²' : nf(v, 2) + ' birim²';
/** Birim yazılmamış çizimde genişliğe bakıp tahmin eder: tipik bir plan paftası 5-300 m arasıdır. */
export function guessUnit(w: number): number { return w <= 0 ? 0 : w < 300 ? 6 : w < 5000 ? 5 : 4; }

/** Yakalama noktaları için ızgara. */
export class SnapIndex {
  private cells = new Map<number, number[]>();
  private cell: number;
  constructor(private p: Float32Array, private info: Uint16Array, span: number) {
    this.cell = Math.max(span / 256, 1e-6);
    for (let i = 0; i < p.length / 2; i++) { const k = this.key(Math.floor(p[i * 2] / this.cell), Math.floor(p[i * 2 + 1] / this.cell)); const c = this.cells.get(k); if (c) c.push(i); else this.cells.set(k, [i]); }
  }
  private key(x: number, y: number) { return (x + 1e6) * 4e6 + (y + 1e6); }
  /** r içindeki en iyi nokta; uç noktalar orta noktalara göre önceliklidir. */
  find(x: number, y: number, r: number, visible: (layer: number) => boolean): { at: Pt; type: number } | null {
    const c = this.cell, n = Math.ceil(r / c);
    if (n > 40) return null;
    let best = r, hit = -1;
    const X = Math.floor(x / c), Y = Math.floor(y / c);
    for (let i = X - n; i <= X + n; i++) for (let j = Y - n; j <= Y + n; j++) for (const k of this.cells.get(this.key(i, j)) ?? []) {
      const d = Math.hypot(this.p[k * 2] - x, this.p[k * 2 + 1] - y), s = d * (this.info[k * 2 + 1] === 1 ? 1.5 : 1);
      if (d <= r && s < best && visible(this.info[k * 2])) { best = s; hit = k; }
    }
    return hit < 0 ? null : { at: [this.p[hit * 2], this.p[hit * 2 + 1]], type: this.info[hit * 2 + 1] };
  }
}
