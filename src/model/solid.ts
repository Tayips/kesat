import { inside, type Pt } from '../scene/geom.ts';
import type { Model } from './detect.ts';
import { outline, type Item } from './furniture.ts';

/** Duvarın dolu bir parçası: a'dan d yönünde s0-s1, yarı kalınlık t, h0-h1 kotları arası. Ölçüler metre. */
export interface Block { a: Pt; d: Pt; s0: number; s1: number; t: number; h0: number; h1: number }
export interface Post { pts: Pt[]; h1: number }
export interface Solids { blocks: Block[]; posts: Post[] }

/** Duş teknesi gibi alçak şeylerin üstünden yürünür; tezgâhın içindeki evye ayrıca engel değildir. */
const solidItem = (i: Item) => !i.on && i.kind !== 'plant';

export const BODY = { radius: 0.24, height: 1.75, step: 0.2 };

export function solids(m: Model): Solids {
  const blocks: Block[] = [];
  for (const w of m.walls) {
    const l = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]); if (l < 1e-6) continue;
    const d: Pt = [(w.b[0] - w.a[0]) / l, (w.b[1] - w.a[1]) / l], H = w.h ?? m.height, add = (s0: number, s1: number, h0: number, h1: number) => { if (s1 - s0 > 1e-4 && h1 - h0 > 1e-3) blocks.push({ a: w.a, d, s0, s1, t: w.t / 2, h0, h1 }); };
    let from = 0;
    for (const o of [...w.openings].sort((p, q) => p.s - q.s)) {
      const s0 = Math.max(from, o.s), s1 = Math.min(l, o.s + o.w); if (s1 <= s0) continue;
      add(from, s0, 0, H);
      if (o.kind === 'window') add(s0, s1, 0, H); // cam da geçirmez
      else { add(s0, s1, 0, o.sill); add(s0, s1, Math.min(o.head, H), H); }
      from = s1;
    }
    add(from, l, 0, H);
  }
  return { blocks, posts: [...m.columns.map(c => ({ pts: c.pts, h1: c.h ?? m.height })), ...(m.items ?? []).filter(solidItem).map(i => ({ pts: outline(i), h1: Math.min(i.h, m.height) }))] };
}

/** z kotunda duran daireyi engellerin dışına iter. */
export function resolve(s: Solids, p: Pt, z: number, r = BODY.radius): Pt {
  let [x, y] = p;
  for (let pass = 0; pass < 4; pass++) {
    let hit = false;
    for (const b of s.blocks) {
      if (b.h1 <= z + BODY.step || b.h0 >= z + BODY.height) continue;
      const dx = x - b.a[0], dy = y - b.a[1], u = dx * b.d[0] + dy * b.d[1], v = dy * b.d[0] - dx * b.d[1];
      const cu = Math.max(b.s0, Math.min(b.s1, u)), cv = Math.max(-b.t, Math.min(b.t, v));
      let nu = u - cu, nv = v - cv, d = Math.hypot(nu, nv), push: number;
      if (d >= r) continue;
      if (d < 1e-9) { // merkez duvarın içinde: en yakın yüzden çıkar
        const e = [b.t - v, v + b.t, b.s1 - u, u - b.s0], k = e.indexOf(Math.min(...e));
        [nu, nv] = [[0, 1], [0, -1], [1, 0], [-1, 0]][k]; push = e[k] + r; d = 1;
      } else push = r - d;
      nu /= d; nv /= d;
      x += (nu * b.d[0] - nv * b.d[1]) * push; y += (nu * b.d[1] + nv * b.d[0]) * push; hit = true;
    }
    for (const c of s.posts) {
      if (c.h1 <= z + BODY.step) continue;
      let best = Infinity, qx = 0, qy = 0;
      for (let i = 0, j = c.pts.length - 1; i < c.pts.length; j = i++) {
        const [ax, ay] = c.pts[j], ex = c.pts[i][0] - ax, ey = c.pts[i][1] - ay, t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1))), px = ax + ex * t, py = ay + ey * t, d = Math.hypot(x - px, y - py);
        if (d < best) { best = d; qx = px; qy = py; }
      }
      const inn = inside(c.pts, x, y);
      if ((!inn && best >= r) || best < 1e-9) continue;
      const k = inn ? -(r + best) / best : (r - best) / best;
      x += (x - qx) * k; y += (y - qy) * k; hit = true;
    }
    if (!hit) break;
  }
  return [x, y];
}

/** Ayağın basacağı kot: zemin ya da z'den en çok bir adım yüksekteki eşyanın üstü. */
export function ground(s: Solids, [x, y]: Pt, z: number): number {
  let top = 0;
  for (const p of s.posts) if (p.h1 > top && p.h1 <= z + BODY.step && inside(p.pts, x, y)) top = p.h1;
  return top;
}

/** Küçük adımlarla ilerler, hızlı koşarken ince duvarı atlamaz. Duvara eğik gelince boyunca kayar. */
export function walk(s: Solids, p: Pt, dx: number, dy: number, z: number): Pt {
  const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 0.04));
  for (let i = 0; i < n; i++) p = resolve(s, [p[0] + dx / n, p[1] + dy / n], z);
  return p;
}

/** Işının (from, dir birim) ilk engele uzaklığı; engel yoksa max. */
export function ray(s: Solids, from: [number, number, number], dir: [number, number, number], max: number, pad = 0): number {
  let best = max;
  const slab = (o: number, d: number, lo: number, hi: number, r: [number, number]): boolean => {
    if (Math.abs(d) < 1e-9) return o >= lo && o <= hi;
    const a = (lo - o) / d, b = (hi - o) / d; r[0] = Math.max(r[0], Math.min(a, b)); r[1] = Math.min(r[1], Math.max(a, b)); return r[0] <= r[1];
  };
  for (const b of s.blocks) {
    const dx = from[0] - b.a[0], dy = from[1] - b.a[1], r: [number, number] = [0, best];
    if (slab(dx * b.d[0] + dy * b.d[1], dir[0] * b.d[0] + dir[1] * b.d[1], b.s0 - pad, b.s1 + pad, r) && slab(dy * b.d[0] - dx * b.d[1], dir[1] * b.d[0] - dir[0] * b.d[1], -b.t - pad, b.t + pad, r) && slab(from[2], dir[2], b.h0 - pad, b.h1 + pad, r)) best = r[0];
  }
  for (const c of s.posts) for (let i = 0, j = c.pts.length - 1; i < c.pts.length; j = i++) {
    const [ax, ay] = c.pts[j], ex = c.pts[i][0] - ax, ey = c.pts[i][1] - ay, k = dir[0] * ey - dir[1] * ex; if (Math.abs(k) < 1e-9) continue;
    const t = ((ax - from[0]) * ey - (ay - from[1]) * ex) / k, u = ((ax - from[0]) * dir[1] - (ay - from[1]) * dir[0]) / k;
    if (t >= 0 && t < best && u >= 0 && u <= 1 && from[2] + dir[2] * t <= c.h1) best = Math.max(0, t - pad);
  }
  return best;
}

/** Bulunulan yerdeki en dar geçiş: karşılıklı iki yöndeki engellerin arası. */
export function clearance(s: Solids, [x, y]: Pt, z = 0.3, max = 6): number {
  let best = Infinity;
  for (let i = 0; i < 18; i++) {
    const a = i * Math.PI / 18, c = Math.cos(a), n = Math.sin(a), p = ray(s, [x, y, z], [c, n, 0], max), q = ray(s, [x, y, z], [-c, -n, 0], max);
    if (p < max && q < max) best = Math.min(best, p + q);
  }
  return best;
}
