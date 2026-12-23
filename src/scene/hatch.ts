import earcut from 'earcut';
import type { Entity } from '../dxf/parse.ts';
import { arc, area2, bulge, ellipse, inside, spline, type Pt } from './geom.ts';

export interface PatternLine { angle: number; x: number; y: number; dx: number; dy: number; dashes: number[] }
export interface Hatch { solid: boolean; loops: Pt[][]; pattern: PatternLine[] }

const R = Math.PI / 180;
export function readHatch(e: Entity): Hatch {
  const { codes, values } = e;
  let i = codes.indexOf(91);
  const h: Hatch = { solid: e.num(70) === 1 || e.num(450) === 1, loops: [], pattern: [] };
  if (i < 0) return h;
  const f = () => parseFloat(values[i++]) || 0;
  /** Beklenen kod sıradaysa okur, değilse varsayılanı verir. */
  const opt = (code: number, d = 0) => (codes[i] === code ? f() : d);
  const pt = (c = 10): Pt => [opt(c), opt(c + 10)];
  const loops = f();
  for (let l = 0; l < loops && codes[i] === 92; l++) {
    const flags = f();
    let p: Pt[] = [];
    if (flags & 2) {
      const hasBulge = opt(72); opt(73);
      const n = opt(93), v: Pt[] = [], b: number[] = [];
      for (let k = 0; k < n; k++) { v.push(pt()); b.push(hasBulge ? opt(42) : 0); }
      if (n) { p.push(v[0]); for (let k = 0; k < n; k++) bulge(p, v[k], v[(k + 1) % n], b[k]); }
    } else {
      const n = opt(93);
      for (let k = 0; k < n && codes[i] === 72; k++) {
        const t = f();
        let s: Pt[] = [];
        if (t === 1) s = [pt(), pt(11)];
        else if (t === 2 || t === 3) {
          const c = pt(), m = t === 3 ? pt(11) : null, r = opt(40);
          let a = opt(50) * R, b = opt(51) * R;
          const ccw = opt(73, 1);
          let sweep = b - a;
          while (sweep <= 1e-9) sweep += 2 * Math.PI;
          if (!ccw) { a = -a; sweep = -sweep; }
          s = m ? ellipse(c[0], c[1], m[0], m[1], r, a, sweep) : arc(c[0], c[1], r, a, sweep);
        } else {
          const deg = opt(94), rational = opt(73); opt(74);
          const nk = opt(95), nc = opt(96), knots: number[] = [], ctrl: Pt[] = [], w: number[] = [];
          for (let q = 0; q < nk; q++) knots.push(opt(40));
          for (let q = 0; q < nc; q++) { ctrl.push(pt()); w.push(rational ? opt(42, 1) : 1); }
          if (codes[i] === 97) { i++; while ([11, 21, 12, 22, 13, 23].includes(codes[i])) i++; }
          s = spline(deg, knots, ctrl, w);
        }
        // Kenarlar ters yönde yazılmış olabilir: uç uca gelecek yönü seç.
        const q = p[p.length - 1];
        if (q && s.length > 1) {
          const z = s[s.length - 1];
          if (Math.hypot(z[0] - q[0], z[1] - q[1]) < Math.hypot(s[0][0] - q[0], s[0][1] - q[1]) * 0.999) s.reverse();
        }
        p = p.concat(s);
      }
    }
    if (codes[i] === 97) i++;
    while (codes[i] === 330) i++;
    if (p.length > 2) h.loops.push(p);
  }
  while (i < codes.length && codes[i] !== 78) i++;
  if (i < codes.length) {
    const n = f();
    for (let k = 0; k < n && codes[i] === 53; k++) {
      const q: PatternLine = { angle: f(), x: opt(43), y: opt(44), dx: opt(45), dy: opt(46), dashes: [] };
      for (let m = opt(79); m > 0; m--) q.dashes.push(opt(49));
      h.pattern.push(q);
    }
  }
  return h;
}

/** Tek-çift kuralıyla üçgenler: çift derinlikteki halka dolu, içindeki halka deliktir. */
export function triangulate(loops: Pt[][]): Pt[] {
  const depth = loops.map((p, i) => loops.reduce((n, q, j) => n + (i !== j && inside(q, p[0][0], p[0][1]) && Math.abs(area2(q)) >= Math.abs(area2(p)) ? 1 : 0), 0));
  const out: Pt[] = [];
  loops.forEach((outer, i) => {
    if (depth[i] % 2) return;
    const holes = loops.filter((p, j) => depth[j] === depth[i] + 1 && inside(outer, p[0][0], p[0][1]));
    const v: Pt[] = outer.concat(...holes), at: number[] = [];
    let n = outer.length;
    for (const x of holes) { at.push(n); n += x.length; }
    for (const k of earcut(v.flat(), at)) out.push(v[k]);
  });
  return out;
}

const MAX_ROWS = 4000, MAX_PIECES = 60000;
/** Tarama desenini sınırın içine kırpılmış çizgi parçalarına çevirir. */
export function patternLines(h: Hatch): [Pt, Pt][] {
  const out: [Pt, Pt][] = [];
  for (const q of h.pattern) {
    const c = Math.cos(q.angle * R), s = Math.sin(q.angle * R);
    const loops = h.loops.map(p => p.map(([x, y]): Pt => [(x - q.x) * c + (y - q.y) * s, (y - q.y) * c - (x - q.x) * s]));
    const du = q.dx * c + q.dy * s, dv = q.dy * c - q.dx * s;
    if (Math.abs(dv) < 1e-9) continue;
    let lo = Infinity, hi = -Infinity;
    for (const p of loops) for (const [, v] of p) { lo = Math.min(lo, v / dv); hi = Math.max(hi, v / dv); }
    if (Math.min(lo, hi) === Infinity || Math.abs(hi - lo) > MAX_ROWS) continue;
    [lo, hi] = [Math.min(lo, hi), Math.max(lo, hi)];
    const period = q.dashes.reduce((a, d) => a + Math.abs(d), 0);
    const back = (u: number, v: number): Pt => [q.x + u * c - v * s, q.y + u * s + v * c];
    for (let k = Math.ceil(lo); k <= hi; k++) {
      const v = k * dv, xs: number[] = [];
      for (const p of loops) for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > v) !== (p[j][1] > v)) xs.push(p[i][0] + (p[j][0] - p[i][0]) * (v - p[i][1]) / (p[j][1] - p[i][1]));
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const a = xs[i], b = xs[i + 1];
        if (period < 1e-9 || (b - a) / period > 2000) { out.push([back(a, v), back(b, v)]); continue; }
        let u = k * du + Math.floor((a - k * du) / period) * period;
        while (u < b) for (const d of q.dashes) {
          const w = u + Math.abs(d), p = Math.max(u, a), z = Math.min(w, b);
          if (d >= 0 && z >= p) out.push([back(p, v), back(z, v)]);
          u = w;
        }
        if (out.length > MAX_PIECES) return out;
      }
    }
  }
  return out;
}
