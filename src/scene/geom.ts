export type Mat = [number, number, number, number, number, number];
export type Pt = [number, number];
export const I: Mat = [1, 0, 0, 1, 0, 0];
/** m ∘ n: önce n, sonra m uygulanır. */
export const mul = (m: Mat, n: Mat): Mat => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
export const apply = (m: Mat, x: number, y: number): Pt => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
export const rot = (deg: number): Mat => { const r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r); return [c, s, -s, c, 0, 0]; };

/** Nesne koordinatından (OCS) dünya XY düzlemine geçiş; "arbitrary axis" kuralı. Aynalanmış öğelerde normal (0,0,-1) olur. */
export function ocs(nx: number, ny: number, nz: number, z = 0): Mat {
  if (nx === 0 && ny === 0 && nz >= 0) return I;
  const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
  let ax: number[] = Math.abs(nx) < 1 / 64 && Math.abs(ny) < 1 / 64 ? [nz, 0, -nx] : [-ny, nx, 0];
  const k = Math.hypot(ax[0], ax[1], ax[2]); ax = ax.map(v => v / k);
  return [ax[0], ax[1], ny * ax[2] - nz * ax[1], nz * ax[0] - nx * ax[2], nx * z, ny * z];
}

const STEP = Math.PI / 48;
export function arc(cx: number, cy: number, r: number, a0: number, sweep: number): Pt[] {
  const n = Math.max(2, Math.ceil(Math.abs(sweep) / STEP)), out: Pt[] = [];
  for (let i = 0; i <= n; i++) { const a = a0 + sweep * i / n; out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  return out;
}
export function ellipse(cx: number, cy: number, mx: number, my: number, ratio: number, a0: number, sweep: number): Pt[] {
  const n = Math.max(2, Math.ceil(Math.abs(sweep) / STEP)), out: Pt[] = [];
  for (let i = 0; i <= n; i++) { const a = a0 + sweep * i / n, c = Math.cos(a), s = Math.sin(a) * ratio; out.push([cx + mx * c - my * s, cy + my * c + mx * s]); }
  return out;
}
/** Bulge: yayın açısının dörtte birinin tanjantı. p1 hariç noktaları ekler. */
export function bulge(out: Pt[], a: Pt, b: Pt, k: number): void {
  if (Math.abs(k) < 1e-9) { out.push(b); return; }
  const dx = b[0] - a[0], dy = b[1] - a[1], t = (1 - k * k) / (4 * k);
  const cx = (a[0] + b[0]) / 2 - dy * t, cy = (a[1] + b[1]) / 2 + dx * t;
  const p = arc(cx, cy, Math.hypot(a[0] - cx, a[1] - cy), Math.atan2(a[1] - cy, a[0] - cx), 4 * Math.atan(k));
  p[p.length - 1] = b;
  for (let i = 1; i < p.length; i++) out.push(p[i]);
}
export function spline(deg: number, knots: number[], ctrl: Pt[], w: number[]): Pt[] {
  const n = ctrl.length;
  if (deg < 1 || n <= deg || knots.length < n + deg + 1) return ctrl.slice();
  const out: Pt[] = [];
  for (let s = deg; s < n; s++) {
    const u0 = knots[s], u1 = knots[s + 1];
    if (u1 - u0 < 1e-12) continue;
    const m = deg === 1 ? 1 : 12;
    for (let i = out.length ? 1 : 0; i <= m; i++) {
      const u = u0 + (u1 - u0) * i / m, d: number[][] = [];
      for (let j = 0; j <= deg; j++) { const c = ctrl[s - deg + j], q = w[s - deg + j] ?? 1; d.push([c[0] * q, c[1] * q, q]); }
      for (let r = 1; r <= deg; r++) for (let j = deg; j >= r; j--) {
        const lo = knots[j + s - deg], a = (u - lo) / ((knots[j + 1 + s - r] - lo) || 1);
        for (let k = 0; k < 3; k++) d[j][k] = (1 - a) * d[j - 1][k] + a * d[j][k];
      }
      out.push([d[deg][0] / d[deg][2], d[deg][1] / d[deg][2]]);
    }
  }
  return out;
}
export const area2 = (p: Pt[]): number => { let s = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += p[j][0] * p[i][1] - p[i][0] * p[j][1]; return s; };
export function inside(p: Pt[], x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
}
