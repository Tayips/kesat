/**
 * Merdivenler: eşit aralıklı basamak çizgilerinden kollar, kolların dizilişinden sahanlıklar bulunur.
 * Çıkış yönü ok ucundan anlaşılır; ok yoksa varsayılır, kullanıcı çevirebilir.
 */
import type { Scene } from '../scene/build.ts';
import { inside, type Pt } from '../scene/geom.ts';
import type { Model } from './detect.ts';
import { fold } from './furniture.ts';
import { ray, solids } from './solid.ts';

/** a: kolun alt ucunun ortası, b: üst ucunun ortası, w: genişlik, n: basamak sayısı. */
export interface Flight { a: Pt; b: Pt; w: number; n: number }
/** Kollar çıkış sırasındadır; pads[i], i. kol ile sonrakinin arasındaki sahanlıktır. */
export interface Stair { flights: Flight[]; pads: Pt[][]; arrow: boolean }

const STAIR = /STRS|STAIR|MERD|SCALA|TREPP|ESCAL/, MIN_GOING = 0.2, MAX_GOING = 0.42;
export interface Frame { d: Pt; l: number; at: (s: number, n: number) => Pt }
/** Kolun ekseni: s çıkış yönünde, n solunda. */
export function frame(f: Flight): Frame {
  const l = Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]) || 1, d: Pt = [(f.b[0] - f.a[0]) / l, (f.b[1] - f.a[1]) / l];
  return { d, l, at: (s, n) => [f.a[0] + d[0] * s - d[1] * n, f.a[1] + d[1] * s + d[0] * n] };
}
export const flightBox = (f: Flight): Pt[] => { const { l, at } = frame(f), h = f.w / 2; return [at(0, -h), at(l, -h), at(l, h), at(0, h)]; };
export const footprint = (s: Stair): Pt[][] => [...s.flights.map(flightBox), ...s.pads];
export function center(s: Stair): Pt { const p = footprint(s).flat(), x = p.map(q => q[0]), y = p.map(q => q[1]); return [(Math.min(...x) + Math.max(...x)) / 2, (Math.min(...y) + Math.max(...y)) / 2]; }
export const flip = (s: Stair): Stair => ({ ...s, flights: s.flights.map(f => ({ ...f, a: f.b, b: f.a })).reverse(), pads: [...s.pads].reverse() });

/** Her kolun alt ve üst kotu (0'dan rise'a) ve basamak yüksekliği. */
export function heights(s: Stair, rise: number): { z0: number; z1: number; r: number; n: number }[] {
  const drawn = s.flights.reduce((n, f) => n + f.n, 0), extra = rise / drawn > 0.205 ? 1 : 0, r = rise / (drawn + extra * s.flights.length);
  let z = 0;
  return s.flights.map(f => { const n = f.n + extra, z0 = z; z += n * r; return { z0, z1: z, r, n }; });
}

type Line = [Pt, Pt];
export function findStairs(s: Scene, k: number, m: Model): Stair[] {
  const names = s.layers.map(l => fold(l.name)), on = names.map(n => STAIR.test(n)), lines: Line[] = [], boxes: Pt[][] = [];
  const line = (j: number): Line => [[s.segs[j] * k, s.segs[j + 1] * k], [s.segs[j + 2] * k, s.segs[j + 3] * k]];
  const taken = new Set<number>();
  for (const b of s.blocks) if (STAIR.test(fold(b.name))) { for (let j = b.segs[0]; j < b.segs[1]; j += 5) taken.add(j); for (let i = b.shapes[0]; i < b.shapes[1]; i++) boxes.push(s.shapes[i].pts.map((q): Pt => [q[0] * k, q[1] * k])); }
  for (let j = 0; j < s.segs.length && lines.length < 20000; j += 5) if (on[s.segs[j + 4]] || taken.has(j)) lines.push(line(j));
  for (const q of s.shapes) if (on[q.layer]) boxes.push(q.pts.map((p): Pt => [p[0] * k, p[1] * k]));
  const S = solids({ ...m, items: [], stairs: [] });
  return group(flights(lines)).map(g => assemble(g, lines, boxes, S)).filter((q): q is Stair => q !== null);
}

/** Aynı boyda, paralel, 20-42 cm aralıklı en az dört çizgi bir koldur. */
function flights(lines: Line[]): Flight[] {
  const sets: { d: Pt; u0: number; u1: number; v: number[] }[] = [];
  for (const [a, b] of lines) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 0.55 || l > 5) continue;
    let d: Pt = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; if (d[0] < -1e-6 || (Math.abs(d[0]) <= 1e-6 && d[1] < 0)) d = [-d[0], -d[1]];
    const fit = sets.find(g => {
      if (Math.abs(g.d[0] * d[1] - g.d[1] * d[0]) > 0.015) return false;
      const u = [a, b].map(q => q[0] * g.d[0] + q[1] * g.d[1]).sort((x, y) => x - y); return Math.abs(u[0] - g.u0) < 0.05 && Math.abs(u[1] - g.u1) < 0.05;
    });
    const g = fit ?? { d, u0: Math.min(a[0] * d[0] + a[1] * d[1], b[0] * d[0] + b[1] * d[1]), u1: 0, v: [] };
    if (!fit) { g.u1 = g.u0 + l; sets.push(g); }
    g.v.push(((a[1] + b[1]) * g.d[0] - (a[0] + b[0]) * g.d[1]) / 2);
  }
  const out: Flight[] = [];
  for (const g of sets) {
    const v = [...g.v].sort((a, b) => a - b).filter((x, i, l) => !i || x - l[i - 1] > 0.03), u = (g.u0 + g.u1) / 2;
    for (let i = 0; i < v.length - 1;) {
      const step = v[i + 1] - v[i]; let j = i + 1;
      if (step >= MIN_GOING && step <= MAX_GOING) while (j + 1 < v.length && Math.abs(v[j + 1] - v[j] - step) < step * 0.18) j++;
      if (j - i >= 3 && j - i <= 30) { const at = (x: number): Pt => [g.d[0] * u - g.d[1] * x, g.d[1] * u + g.d[0] * x]; out.push({ a: at(v[i]), b: at(v[j]), w: g.u1 - g.u0, n: j - i }); }
      i = j;
    }
  }
  return out;
}

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** Uçları birbirine yakın kollar aynı merdivendendir. */
function group(f: Flight[]): Flight[][] {
  const left = [...f], out: Flight[][] = [];
  while (left.length) {
    const g = [left.pop()!];
    for (let i = 0; i < g.length; i++) for (let j = left.length - 1; j >= 0; j--) { const q = left[j], p = g[i]; if (Math.min(dist(p.a, q.a), dist(p.a, q.b), dist(p.b, q.a), dist(p.b, q.b)) < Math.max(p.w, q.w) + 0.6) g.push(...left.splice(j, 1)); }
    out.push(g);
  }
  return out;
}

const rev = (f: Flight): Flight => ({ ...f, a: f.b, b: f.a });
function assemble(g: Flight[], lines: Line[], boxes: Pt[][], S: ReturnType<typeof solids>): Stair | null {
  if (g.length > 4) return null;
  // Bir kolun sonundan ötekinin başına en kısa yolu veren sıra.
  let best: Flight[] = g, cost = Infinity;
  const walk = (done: Flight[], left: Flight[], c: number) => {
    if (c >= cost) return; if (!left.length) { best = done; cost = c; return; }
    left.forEach((f, i) => { const rest = left.filter((_, j) => j !== i); for (const q of [f, rev(f)]) walk([...done, q], rest, c + (done.length ? dist(done[done.length - 1].b, q.a) : 0)); });
  };
  walk([], g, 0);
  const pads = best.slice(1).map((f, i) => pad(best[i], f, boxes, S)), one: Stair = { flights: best, pads, arrow: false };
  // Ok ucu: ortak uçlu iki kısa eğik çizgi.
  const area = footprint(one), short = lines.filter(([a, b]) => dist(a, b) > 0.04 && dist(a, b) < 0.5), start = best[0].a, end = best[best.length - 1].b;
  let near = Math.max(1, best[0].w), up: boolean | null = null;
  short.forEach(([a, b], i) => { for (let j = i + 1; j < short.length; j++) for (const p of [a, b]) for (const q of short[j]) {
    if (dist(p, q) > 0.004) continue;
    const x = p === a ? b : a, y = q === short[j][0] ? short[j][1] : short[j][0], c = ((x[0] - p[0]) * (y[0] - p[0]) + (x[1] - p[1]) * (y[1] - p[1])) / (dist(x, p) * dist(y, p) || 1);
    if (c < 0.3 || c > 0.999 || !(area.some(r => inside(r, p[0], p[1])) || Math.min(dist(p, start), dist(p, end)) < 0.5)) continue;
    const e = dist(p, end), t = dist(p, start), d = Math.min(e, t); if (d < near) { near = d; up = e < t; }
  } });
  if (up === false) return { ...flip(one), arrow: true };
  return { ...one, arrow: up === true };
}

/** İki kolun arasındaki sahanlık: dönüşlerde kol genişliği kadar, çizilmişse çizildiği kadar derin. */
function pad(p: Flight, q: Flight, boxes: Pt[][], S: ReturnType<typeof solids>): Pt[] {
  const F = frame(p), G = frame(q), uv = (x: Pt): Pt => [(x[0] - p.a[0]) * F.d[0] + (x[1] - p.a[1]) * F.d[1], (x[1] - p.a[1]) * F.d[0] - (x[0] - p.a[0]) * F.d[1]];
  const pts = [F.at(F.l, -p.w / 2), F.at(F.l, p.w / 2), G.at(0, -q.w / 2), G.at(0, q.w / 2)].map(uv), n0 = Math.min(...pts.map(x => x[1])), n1 = Math.max(...pts.map(x => x[1])), s0 = Math.min(...pts.map(x => x[0]));
  let s1 = Math.max(...pts.map(x => x[0]));
  if (F.d[0] * G.d[0] + F.d[1] * G.d[1] < -0.7) {
    let deep = Math.min(p.w, ray(S, [...F.at(s1, 0), 1], [F.d[0], F.d[1], 0], 5));
    for (const b of boxes) { const u = b.map(uv), a = Math.min(...u.map(x => x[0])), z = Math.max(...u.map(x => x[0])); if (Math.abs(a - s1) < 0.06 && z - a > 0.5 && z - a < 4 && Math.min(...u.map(x => x[1])) < n0 + 0.1 && Math.max(...u.map(x => x[1])) > n1 - 0.1) deep = z - a; }
    s1 += Math.max(0.5, deep);
  }
  return [F.at(s0, n0), F.at(s1, n0), F.at(s1, n1), F.at(s0, n1)];
}

/** Merdiveni kaydırır. */
export function shift(s: Stair, dx: number, dy: number): Stair { const t = (p: Pt): Pt => [p[0] + dx, p[1] + dy]; return { ...s, flights: s.flights.map(f => ({ ...f, a: t(f.a), b: t(f.b) })), pads: s.pads.map(p => p.map(t)) }; }
