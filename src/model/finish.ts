/** Oda oda zemin malzemesi ve duvar boyası: seçenekler, odaya bağlama ve duvar yüzünü odalara bölme. */
import type { Pt } from '../scene/geom.ts';
import type { Model, Wall } from './detect.ts';
import { fold } from './furniture.ts';
import type { Floor } from './rooms.ts';

/** at: odanın içinde bir nokta; duvarlar düzenlenince de aynı odayı gösterir. Boş alan varsayılan demektir. */
export interface Finish { at: Pt; floor?: string; wall?: string }
export const FLOORS: [string, string][] = [['mese', 'Meşe parke'], ['ceviz', 'Ceviz parke'], ['gri', 'Gri parke'], ['bej', 'Bej seramik'], ['antrasit', 'Koyu seramik'], ['mermer', 'Mermer'], ['beton', 'Beton'], ['hali', 'Gri halı'], ['mavihali', 'Mavi halı']];
export const WALLS: [string, string][] = [['#fbf9f4', 'Kırık beyaz'], ['#f2e6cc', 'Krem'], ['#d9c3a0', 'Kum'], ['#b9c7ab', 'Adaçayı'], ['#b5cfe0', 'Gök mavisi'], ['#ebc8c0', 'Pudra'], ['#c8775a', 'Kiremit'], ['#33507c', 'Gece mavisi'], ['#555a61', 'Antrasit'], ['tugla', 'Tuğla'], ['karo', 'Beyaz karo'], ['lambri', 'Ahşap lambri'], ['siva', 'Beton']];
export const OUT = -2;
export const isFloor = (id: string | undefined): id is string => FLOORS.some(f => f[0] === id);
export const isWall = (id: string | undefined): id is string => !!id && (/^#[0-9a-f]{6}$/i.test(id) || WALLS.some(w => w[0] === id));

/** Seçim yapılmamış odanın zemini adından bellidir. */
export function floorFor(name: string): string {
  const n = fold(name);
  if (/BANYO|\bWC\b|DUS|TUVALET|ISLAK|CAMASIR|MUTFAK|BATH|TOILET|WET|KITCHEN|BAGNO|CUCINA/.test(n)) return 'bej';
  return /GARAJ|BALKON|TERAS|DEPO|KAZAN|SIGINAK|GARAGE|BALCON|TERRA/.test(n) ? 'beton' : 'mese';
}

/** Noktanın odasını bulur: -1 duvar altı, OUT bina dışı. */
export function locator(f: Floor): (p: Pt) => number {
  const grid = new Map<string, Floor['rects']>();
  for (const r of f.rects) for (let i = Math.floor(r[0]); i <= Math.floor(r[2]); i++) for (let j = Math.floor(r[1]); j <= Math.floor(r[3]); j++) { const k = `${i},${j}`, q = grid.get(k); if (q) q.push(r); else grid.set(k, [r]); }
  return ([x, y]) => { for (const r of grid.get(`${Math.floor(x)},${Math.floor(y)}`) ?? []) if (x >= r[0] && x < r[2] && y >= r[1] && y < r[3]) return r[4]; return OUT; };
}
/** Odanın en geniş parçasının ortası. */
export function pointIn(f: Floor, room: number): Pt | null {
  let best: Pt | null = null, area = 0;
  for (const [a, b, c, d, r] of f.rects) if (r === room && Math.min(c - a, d - b) * (c - a) * (d - b) > area) { area = Math.min(c - a, d - b) * (c - a) * (d - b); best = [(a + c) / 2, (b + d) / 2]; }
  return best;
}
/** Oda sırasına göre seçimler. */
export function finishes(m: Model, at: (p: Pt) => number): Map<number, Finish> {
  const out = new Map<number, Finish>();
  for (const q of m.finish ?? []) { const r = at(q.at); if (r >= 0) out.set(r, { ...out.get(r), ...q }); }
  return out;
}
/** Odanın seçimini değiştirir; null varsayılana döndürür. */
export function setFinish(m: Model, f: Floor, rooms: number[], what: 'floor' | 'wall', id: string | null): void {
  const at = locator(f), had = finishes(m, at);
  for (const r of rooms) {
    const p = pointIn(f, r); if (!p) continue;
    const q: Finish = { ...had.get(r), at: p }; if (id === null) delete q[what]; else q[what] = id;
    m.finish = (m.finish ?? []).filter(z => at(z.at) !== r); if (q.floor || q.wall) m.finish.push(q);
  }
}

/** Duvarın bir yüzünün (side ±1) baktığı odalar. Sınır, araya giren dik duvarın ortasındadır.
 *  Yüzün başka duvara gömülü uçları, ucun baktığı yerin boyasını alır; yoksa o duvarda ince çizgi gibi görünür. */
export function facing(w: Wall, side: number, at: (p: Pt) => number): { s0: number; s1: number; room: number }[] {
  const l = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]) || 1, d: Pt = [(w.b[0] - w.a[0]) / l, (w.b[1] - w.a[1]) / l], off = side * (w.t / 2 + 0.08), n = Math.max(1, Math.ceil(l / 0.05));
  const out: { s0: number; s1: number; room: number }[] = []; let first = -1;
  for (let i = 0; i < n; i++) {
    const s = (i + 0.5) * l / n, room = at([w.a[0] + d[0] * s - d[1] * off, w.a[1] + d[1] * s + d[0] * off]); if (room === -1) continue;
    const s0 = i * l / n, s1 = (i + 1) * l / n, last = out.at(-1); if (first < 0) first = s0;
    if (last?.room === room) last.s1 = s1; else { const mid = last ? (last.s1 + s0) / 2 : 0; if (last) last.s1 = mid; out.push({ s0: mid, s1, room }); }
  }
  if (!out.length) return [{ s0: 0, s1: l, room: -1 }];
  const head = first / 2, tail = (l + out[out.length - 1].s1) / 2;
  if (head > 0) { out[0].s0 = head; out.unshift({ s0: 0, s1: head, room: facingEnd(w, 0, at) }); }
  if (tail < l) { out[out.length - 1].s1 = tail; out.push({ s0: tail, s1: l, room: facingEnd(w, 1, at) }); }
  return out;
}
/** Duvar ucunun baktığı oda. */
export const facingEnd = (w: Wall, end: 0 | 1, at: (p: Pt) => number): number => { const l = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]) || 1, e = end ? w.b : w.a, k = (end ? 0.08 : -0.08) / l; return at([e[0] + (w.b[0] - w.a[0]) * k, e[1] + (w.b[1] - w.a[1]) * k]); };
/** Üçgenin s0-s1 arasında kalan parçası. */
export function clip(tri: Pt[], s0: number, s1: number): Pt[] {
  let p = tri;
  for (const [v, k] of [[s0, 1], [s1, -1]]) {
    const out: Pt[] = [];
    p.forEach((a, i) => { const b = p[(i + 1) % p.length], u = (a[0] - v) * k, w = (b[0] - v) * k; if (u >= 0) out.push(a); if ((u > 0 && w < 0) || (u < 0 && w > 0)) out.push([v, a[1] + (b[1] - a[1]) * u / (u - w)]); });
    p = out;
  }
  return p.length > 2 ? p : [];
}
