/** Kat planlarını üst üste dizer: kat sırası adından, yeri merdivenden ya da duvarlardan, yüksekliği kot yazılarından bulunur. */
import { inside, type Pt } from '../scene/geom.ts';
import type { Model } from './detect.ts';
import { fold } from './furniture.ts';
import { inPlan, type Floor, type Label, type Plan } from './rooms.ts';
import { center, footprint, frame, shift, type Stair } from './stairs.ts';
import type { Power } from './electric.ts';
import type { Block } from './solid.ts';

export type Rect = [number, number, number, number];
/** Döşeme parçası ve ait olduğu oda. */
export type Cell = [number, number, number, number, number];
/** Döşeme kalınlığı: üst katın döşemesi alt katın yüksekliğinin içindedir. */
export const SLAB = 0.15;
/** Üst üste dizilmiş bir kat. facade: dış cephe boyası. at: planın kaydırması, z: döşeme üst kotu. slab ve roof: merdiven boşluğu çıkarılmış döşeme ve tavan. up: bu kattan yukarı çıkan merdivenler. rail: boşluk korkulukları. */
export interface Storey { plan: number; name: string; model: Model; floor: Floor; at: Pt; z: number; slab: Cell[]; roof: Cell[]; holes: Pt[][]; up: Stair[]; rail: { a: Pt; b: Pt }[]; top: boolean; facade?: string; power?: Power }

const ORD: [RegExp, number][] = [[/\b(BIRINCI|FIRST|PRIMO|ERSTES|PREMIER)\b/, 1], [/\b(IKINCI|SECOND|SECONDO|ZWEITES|DEUXIEME)\b/, 2], [/\b(UCUNCU|THIRD|TERZO|DRITTES|TROISIEME)\b/, 3], [/\b(DORDUNCU|FOURTH|QUARTO)\b/, 4], [/\b(BESINCI|FIFTH|QUINTO)\b/, 5]];
/** Adından kat numarası: bodrum -1, zemin 0, 1. kat 1, çatı 99. Anlaşılmıyorsa null. */
export function levelOf(name: string): number | null {
  const n = fold(name), num = /(\d+)/.exec(name), d = num ? Number(num[1]) : 0;
  if (/BODRUM|BASEMENT|INTERRATO|KELLER|SOUS SOL/.test(n)) return -(d || 1);
  if (/ZEMIN|GROUND|PIANO TERRA|ERDGESCHOSS|REZ DE/.test(n)) return 0;
  if (/CATI|ATTIC|ROOF|SOTTOTETTO|DACHGESCHOSS|MANSARDA/.test(n)) return 99;
  if (!/\bKAT|FLOOR|LEVEL|STOREY|PIANO|ETAGE|\bOG\b|OBERGESCHOSS/.test(n)) return null;
  const o = ORD.find(([r]) => r.test(n)); if (o) return o[1];
  return num && d < 60 ? d : null;
}
/** Planın içindeki döşeme kotu yazısı, metre. */
export function kotOf(p: Plan, labels: Label[]): number | null {
  const by = new Map<number, number>();
  for (const l of labels) { const t = l.text.trim(); if (/^[±+\-−]\s*\d{1,3}[.,]\d{2,3}$/.test(t) && inPlan(p, l.at)) { const v = parseFloat(t.replace(',', '.').replace(/^±\s*/, '').replace(/^−\s*/, '-').replace(/\s/g, '')); by.set(v, (by.get(v) ?? 0) + 1); } }
  return [...by].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** at kadar kaydırılan b planının a duvarlarıyla üst üste gelen duvar uzunluğu. */
export function overlap(a: Model, b: Model, [dx, dy]: Pt): number {
  let sum = 0;
  for (const w of b.walls) {
    const l = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]) || 1, d: Pt = [(w.b[0] - w.a[0]) / l, (w.b[1] - w.a[1]) / l]; let got = 0;
    for (const q of a.walls) {
      const u = [q.a, q.b].map((p): Pt => { const x = p[0] - w.a[0] - dx, y = p[1] - w.a[1] - dy; return [x * d[0] + y * d[1], y * d[0] - x * d[1]]; });
      if (Math.abs(u[0][1]) > 0.08 || Math.abs(u[1][1]) > 0.08) continue;
      got += Math.max(0, Math.min(l, Math.max(u[0][0], u[1][0])) - Math.max(0, Math.min(u[0][0], u[1][0])));
    }
    sum += Math.min(l, got);
  }
  return sum;
}
/** Kabaca bulunan yeri duvar duvara inceltir: her iki yönde en uzun ortak duvar boyunu tam çakıştıran birkaç santimlik düzeltme. */
function refine(a: Model, b: Model, at: Pt): Pt {
  const w0 = b.walls.reduce((p, w) => Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]) > Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]) ? w : p), l0 = Math.hypot(w0.b[0] - w0.a[0], w0.b[1] - w0.a[1]) || 1, d: Pt = [(w0.b[0] - w0.a[0]) / l0, (w0.b[1] - w0.a[1]) / l0]; let o = at;
  for (const n of [[-d[1], d[0]], d] as Pt[]) {
    const v = (p: Pt) => p[0] * n[0] + p[1] * n[1], u = (p: Pt) => p[0] * n[1] - p[1] * n[0], by: { d: number; l: number }[] = [];
    for (const w of b.walls) for (const q of a.walls) {
      if (Math.abs(v(w.a) - v(w.b)) > 0.02 || Math.abs(v(q.a) - v(q.b)) > 0.02) continue;
      const e = v(q.a) - v(w.a) - v(o), l = Math.min(Math.max(u(q.a), u(q.b)), Math.max(u(w.a), u(w.b)) + u(o)) - Math.max(Math.min(u(q.a), u(q.b)), Math.min(u(w.a), u(w.b)) + u(o));
      if (Math.abs(e) < 0.13 && l > 0.3) by.push({ d: e, l });
    }
    const sum = (x: number) => by.reduce((s, q) => s + (Math.abs(q.d - x) < 0.006 ? q.l : 0), 0); let best = 0, top = sum(0) + 1e-6;
    for (const q of by) { const s = sum(q.d); if (s > top) { top = s; best = q.d; } }
    o = [o[0] + n[0] * best, o[1] + n[1] * best];
  }
  return o;
}

/** b planını a planının üstüne getiren kaydırma. Aynı ölçüdeki merdiven en güçlü ipucudur, sonra çakışan duvarlar gelir. */
export function align(a: Model, b: Model): Pt {
  const ends = (m: Model) => m.walls.flatMap(w => [w.a, w.b]), A = ends(a), B = ends(b); if (!A.length || !B.length) return [0, 0];
  for (const p of a.stairs ?? []) for (const q of b.stairs ?? []) {
    const c = center(p), e = center(q), o: Pt = [c[0] - e[0], c[1] - e[1]], P = footprint(p).flat(), Q = footprint(q).flat();
    if (P.length === Q.length && P.every(x => Q.some(y => Math.hypot(x[0] - y[0] - o[0], x[1] - y[1] - o[1]) < 0.12))) return refine(a, b, o);
  }
  const votes = new Map<string, { at: Pt; n: number }>();
  for (const p of A) for (const q of B) { const o: Pt = [p[0] - q[0], p[1] - q[1]], key = `${Math.round(o[0] / 0.06)},${Math.round(o[1] / 0.06)}`, v = votes.get(key); if (v) v.n++; else votes.set(key, { at: o, n: 1 }); }
  // Dışarı taşan yerleşim, duvarları aynı ölçüde tutan ama taşmayandan sonra gelir.
  const E = bbox(A), F = bbox(B), out = ([x, y]: Pt) => [E[0] - F[0] - x, E[1] - F[1] - y, F[2] + x - E[2], F[3] + y - E[3]].reduce((s, q) => s + Math.min(1, Math.max(0, q)), 0);
  let best: Pt = [0, 0], top = -Infinity;
  for (const v of [...votes.values()].sort((x, y) => y.n - x.n).slice(0, 60)) { const s = overlap(a, b, v.at) - 2 * out(v.at); if (s > top + 1e-6) { top = s; best = v.at; } }
  return refine(a, b, best);
}

const bbox = (p: Pt[]): Rect => [Math.min(...p.map(q => q[0])), Math.min(...p.map(q => q[1])), Math.max(...p.map(q => q[0])), Math.max(...p.map(q => q[1]))];
/** Merdivenin üst döşemede açtığı boşluk: paralel kollarda tek dikdörtgen, dönen kollarda parça parça. */
export function opening(s: Stair): Pt[][] {
  const { d, at } = frame(s.flights[0]), par = s.flights.every(f => Math.abs(frame(f).d[0] * d[1] - frame(f).d[1] * d[0]) < 0.05);
  if (!par) return footprint(s);
  const o = s.flights[0].a, u = footprint(s).flat().map((p): Pt => [(p[0] - o[0]) * d[0] + (p[1] - o[1]) * d[1], (p[1] - o[1]) * d[0] - (p[0] - o[0]) * d[1]]), [a, b, c, e] = bbox(u);
  return [[at(a, b), at(c, b), at(c, e), at(a, e)]];
}
/** Dikdörtgenlerden çokgenleri çıkarır. Eksene paralel olmayan boşluk 10 cm'lik karelerle yaklaşık kesilir. */
export function cut<R extends Rect | Cell>(rects: R[], holes: Pt[][]): R[] {
  let list = rects;
  for (const h of holes) {
    const [x0, y0, x1, y1] = bbox(h), straight = h.length === 4 && h.every(p => (Math.abs(p[0] - x0) < 0.01 || Math.abs(p[0] - x1) < 0.01) && (Math.abs(p[1] - y0) < 0.01 || Math.abs(p[1] - y1) < 0.01));
    list = list.flatMap((r): R[] => {
      const [a, b, c, d] = r; if (c <= x0 || a >= x1 || d <= y0 || b >= y1) return [r];
      const p = Math.max(a, x0), q = Math.min(c, x1), u = Math.max(b, y0), v = Math.min(d, y1), out: Rect[] = [[a, b, c, u], [a, v, c, d], [a, u, p, v], [q, u, c, v]];
      if (!straight) { const nx = Math.ceil((q - p) / 0.1), ny = Math.ceil((v - u) / 0.1); for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const e: Rect = [p + (q - p) * i / nx, u + (v - u) * j / ny, p + (q - p) * (i + 1) / nx, u + (v - u) * (j + 1) / ny]; if (!inside(h, (e[0] + e[2]) / 2, (e[1] + e[3]) / 2)) out.push(e); } }
      return out.filter(e => e[2] - e[0] > 1e-4 && e[3] - e[1] > 1e-4).map(e => [...e, ...r.slice(4)] as unknown as R);
    });
  }
  return list;
}

/** Boşluğun duvara değmeyen, merdivene giriş ya da çıkış olmayan kenarları korkuluk alır. */
function rails(holes: Pt[][], doors: { p: Pt; q: Pt }[], m: Model, at: Pt): { a: Pt; b: Pt }[] {
  const out: { a: Pt; b: Pt }[] = [], near = (p: Pt, a: Pt, b: Pt) => { const x = b[0] - a[0], y = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / (x * x + y * y || 1))); return Math.hypot(p[0] - a[0] - x * t, p[1] - a[1] - y * t); };
  for (const h of holes) h.forEach((a, i) => {
    const b = h[(i + 1) % h.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]), d: Pt = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], n = Math.max(1, Math.round(l / 0.1)); let from = -1;
    const pt = (s: number): Pt => [a[0] + d[0] * s, a[1] + d[1] * s];
    for (let j = 0; j <= n; j++) {
      const c = pt((j + 0.5) * l / n), open = j < n && !holes.some(q => q !== h && [1, -1].some(e => inside(q, c[0] - d[1] * 0.06 * e, c[1] + d[0] * 0.06 * e))) && !doors.some(q => near(c, q.p, q.q) < 0.06)
        && !m.walls.some(w => near([c[0] - at[0], c[1] - at[1]], w.a, w.b) < w.t / 2 + 0.2);
      if (open && from < 0) from = j; else if (!open && from >= 0) { if ((j - from) * l / n > 0.25) out.push({ a: pt(from * l / n), b: pt(j * l / n) }); from = -1; }
    }
  });
  return out;
}

export interface Part { plan: number; name: string; level: number; model: Model; floor: Floor; at: Pt }
/** Kat sırasına dizilmiş planlardan bina kurar; ilk eleman en alttaki kattır. Zemin kat 0 kotundadır. */
export function build(parts: Part[]): Storey[] {
  const p = [...parts].sort((a, b) => a.level - b.level), base = Math.max(0, p.findIndex(q => q.level >= 0)), z = p.map(() => 0);
  for (let i = base + 1; i < p.length; i++) z[i] = z[i - 1] + p[i - 1].model.height;
  for (let i = base - 1; i >= 0; i--) z[i] = z[i + 1] - p[i].model.height;
  const world = p.map(q => (q.model.stairs ?? []).map(s => shift(s, q.at[0], q.at[1])));
  const hits = (s: Stair, list: Stair[]) => list.find(q => { const c = center(q), e = center(s); return Math.hypot(c[0] - e[0], c[1] - e[1]) < 1 || footprint(q).some(f => inside(f, e[0], e[1])); });
  const steps = (s: Stair) => s.flights.reduce((n, f) => n + f.n, 0);
  // Kat arasını bağlayan merdiven alt katın planından alınır; üst planda daha eksiksiz çizilmişse ondan. Alt katta hiç yoksa üst plandaki kullanılır.
  const up = p.map((_, i) => { if (i === p.length - 1) return p.length === 1 ? world[0] : []; const own = world[i].map(s => { const q = hits(s, world[i + 1]); return q && steps(q) > steps(s) ? q : s; }); return own.length ? own : world[i + 1]; });
  return p.map((q, i): Storey => {
    const [dx, dy] = q.at, rects = q.floor.rects.map(([a, b, c, d, r]): Cell => [a + dx, b + dy, c + dx, d + dy, r]), below = i ? up[i - 1].flatMap(opening) : [], above = i < p.length - 1 ? up[i].flatMap(opening) : [];
    const edge = (f: Stair['flights'][number], top: boolean) => { const F = frame(f), s = top ? F.l : 0; return { p: F.at(s, -f.w / 2), q: F.at(s, f.w / 2) }; };
    const doors = [...(i ? up[i - 1].map(s => edge(s.flights[s.flights.length - 1], true)) : []), ...up[i].map(s => edge(s.flights[0], false))];
    return { plan: q.plan, name: q.name, model: q.model, floor: q.floor, at: q.at, z: z[i], holes: below, slab: cut(rects, below), roof: cut(rects, above), up: up[i], rail: rails(below, doors, q.model, q.at), top: i === p.length - 1 };
  });
}
export const railBlock = (r: { a: Pt; b: Pt }, z: number): Block => { const l = Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1]) || 1; return { a: r.a, d: [(r.b[0] - r.a[0]) / l, (r.b[1] - r.a[1]) / l], s0: 0, s1: l, t: 0.025, h0: z, h1: z + 1 }; };
