/** Üst katı alttaki kata oturtur: dış yüzler birkaç santim kaçıksa üst duvar alttakiyle aynı hizaya çekilir. Gerçek çıkmalara ve geri çekilmelere dokunulmaz. */
import type { Pt } from '../scene/geom.ts';
import type { Model, Wall } from './detect.ts';
import { outline } from './furniture.ts';
import type { Floor } from './rooms.ts';

/** Bundan küçük kaçıklık çizim farkı, büyüğü çıkma ya da geri çekilme sayılır. */
export const SLIP = 0.3;
const FLUSH = 0.005;
/** Dış duvar parçası: n dışa bakan yön, v dış yüzün n boyunca yeri, u0..u1 duvar boyunca yeri. */
interface Face { i: number; n: Pt; v: number; u0: number; u1: number }
/** Bir dış duvar hattının kaydırması. v: duvar ekseni, t: kalınlık, by: dışa doğru kaydırma. */
export interface Move { n: Pt; v: number; t: number; u0: number; u1: number; by: number }
export interface Edge { n: Pt; by: number }

const dot = (n: Pt, p: Pt) => n[0] * p[0] + n[1] * p[1], cross = (n: Pt, p: Pt) => n[0] * p[1] - n[1] * p[0], len = (w: Wall) => Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]) || 1;
const covers = (f: Floor, x: number, y: number) => f.rects.some(r => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3]);

/** Bir yanı açık havaya bakan duvar parçaları. */
export function faces(m: Model, f: Floor): Face[] {
  const out: Face[] = [], step = 0.2, reach = 0.12;
  m.walls.forEach((w, i) => {
    const l = len(w), d: Pt = [(w.b[0] - w.a[0]) / l, (w.b[1] - w.a[1]) / l], k = Math.max(1, Math.round(l / step));
    for (const s of [1, -1]) {
      const n: Pt = [-d[1] * s, d[0] * s], v = dot(n, w.a) + w.t / 2; let from = -1;
      for (let j = 0; j <= k; j++) {
        const x = w.a[0] + d[0] * (j + 0.5) * l / k, y = w.a[1] + d[1] * (j + 0.5) * l / k, r = w.t / 2 + reach, open = j < k && !covers(f, x + n[0] * r, y + n[1] * r) && covers(f, x - n[0] * r, y - n[1] * r);
        if (open && from < 0) from = j; else if (!open && from >= 0) { const p = [from, j].map(q => cross(n, [w.a[0] + d[0] * q * l / k, w.a[1] + d[1] * q * l / k])); out.push({ i, n, v, u0: Math.min(...p), u1: Math.max(...p) }); from = -1; }
      }
    }
  });
  return out;
}

/** Üst katın alttaki kata tam oturması için gereken küçük kaydırmalar. at: üst planın alttaki plana göre yeri. */
export function fit(lower: Model, lf: Floor, upper: Model, uf: Floor, at: Pt): Move[] {
  const low = faces(lower, lf), done = new Set<number>(), all = faces(upper, uf), out: Move[] = [];
  for (const e of all) {
    if (done.has(e.i)) continue;
    const { n } = e, w0 = upper.walls[e.i], v = e.v - w0.t / 2, span = (w: Wall) => [cross(n, w.a), cross(n, w.b)].sort((a, b) => a - b), line = new Set([e.i]); let [u0, u1] = span(w0);
    // Aynı hizada art arda gelen duvarlar birlikte kayar.
    for (let more = true; more;) { more = false; upper.walls.forEach((w, i) => { if (line.has(i) || Math.abs(dot(n, w.a) - v) > 0.03 || Math.abs(dot(n, w.b) - v) > 0.03) return; const [a, b] = span(w); if (a > u1 + 0.3 || b < u0 - 0.3) return; line.add(i); u0 = Math.min(u0, a); u1 = Math.max(u1, b); more = true; }); }
    line.forEach(i => done.add(i));
    const by = new Map<number, { d: number; l: number }>();
    for (const q of all) {
      if (!line.has(q.i) || dot(q.n, n) < 0.999) continue;
      let best: { d: number; l: number } | null = null; const o = cross(n, at);
      for (const p of low) { if (dot(p.n, n) < 0.999) continue; const d = p.v - q.v - dot(n, at), l = Math.min(p.u1, q.u1 + o) - Math.max(p.u0, q.u0 + o); if (Math.abs(d) <= SLIP + 1e-6 && l > 0.5 && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, l }; }
      if (best) { const k = Math.round(best.d * 100); const c = by.get(k); if (c) c.l += best.l; else by.set(k, best); }
    }
    const d = [...by.values()].sort((a, b) => b.l - a.l)[0]?.d ?? 0;
    const move: Move = { n, v, t: w0.t, u0, u1, by: d }; if (Math.abs(d) > FLUSH && fits(upper, move)) out.push(move);
  }
  return out;
}

const onLine = (q: Move, p: Pt) => Math.abs(dot(q.n, p) - q.v) <= q.t / 2 + 0.05 && cross(q.n, p) > q.u0 - 0.35 && cross(q.n, p) < q.u1 + 0.35;
/** Kaydırma duvarları bozar mı: hatta değen her duvar ya hat boyunca ya da dik olmalı, kısalan duvar yok olmamalı. */
function fits(m: Model, q: Move): boolean {
  return m.walls.every(w => {
    const a = onLine(q, w.a), b = onLine(q, w.b); if (a === b) return true;
    const l = len(w), c = Math.abs(dot(q.n, [(w.b[0] - w.a[0]) / l, (w.b[1] - w.a[1]) / l])); if (c < 0.999) return false;
    const e = a ? w.a : w.b, f = a ? w.b : w.a, grow = Math.sign(dot(q.n, e) - dot(q.n, f)) * q.by; if (l + grow < 0.3) return false;
    return w.openings.every(o => a ? o.s + grow >= 0 : o.s + o.w <= l + grow);
  });
}
/** Kaydırmaları uygular: hattaki duvarlar kayar, dik duvarlar uzar ya da kısalır, duvara dayalı eşya duvarla gider. */
export function slide(m: Model, moves: Move[]): Model {
  if (!moves.length) return m; const r = structuredClone(m);
  for (const q of moves) {
    const go = (p: Pt): Pt => [p[0] + q.n[0] * q.by, p[1] + q.n[1] * q.by];
    for (const w of r.walls) {
      const a = onLine(q, w.a), b = onLine(q, w.b); if (!a && !b) continue;
      const l = len(w); if (a) w.a = go(w.a); if (b) w.b = go(w.b);
      if (a && !b) { const g = len(w) - l; for (const o of w.openings) o.s += g; }
    }
    for (const c of r.columns) if (c.pts.some(p => onLine(q, p))) c.pts = c.pts.map(go);
    for (const it of r.items ?? []) {
      const gap = q.v - q.t / 2 - Math.max(...outline(it).map(p => dot(q.n, p))), u = cross(q.n, it.at);
      if (gap > -0.2 && gap < Math.max(0.35, 0.05 - q.by) && u > q.u0 && u < q.u1) it.at = go(it.at);
    }
  }
  return r;
}
export const back = (moves: Move[]): Move[] => [...moves].reverse().map(q => ({ ...q, v: q.v + q.by, by: -q.by }));

/** Üst katın alttaki katın dışına taşan kenarları: yön başına en büyük taşma, metre. */
export function overhang(lf: Floor, upper: Model, uf: Floor, at: Pt): Edge[] {
  const out: Edge[] = [];
  for (const q of faces(upper, uf)) {
    const d: Pt = [-q.n[1], q.n[0]], k = Math.max(1, Math.round((q.u1 - q.u0) / 0.25)), deep: number[] = [];
    for (let j = 0; j < k; j++) {
      const u = q.u0 + (q.u1 - q.u0) * (j + 0.5) / k; let s = 0;
      for (; s < 3; s += 0.05) { const v = q.v - s - 0.02; if (covers(lf, q.n[0] * v + d[0] * u + at[0], q.n[1] * v + d[1] * u + at[1])) break; }
      if (s > 0.12 && s < 2.99) deep.push(s); // hiç rastlanmıyorsa çıkmanın yan yüzüdür
    }
    if (deep.length * (q.u1 - q.u0) / k < 0.5) continue;
    const by = deep.sort((a, b) => a - b)[deep.length >> 1], old = out.find(e => dot(e.n, q.n) > 0.9); if (!old) out.push({ n: q.n, by }); else old.by = Math.max(old.by, by);
  }
  return out;
}
/** Yönün plandaki adı. */
export const sideOf = (n: Pt) => Math.abs(n[0]) > Math.abs(n[1]) ? (n[0] > 0 ? 'sağ' : 'sol') : n[1] > 0 ? 'üst' : 'alt';
