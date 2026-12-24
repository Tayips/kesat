import { inside, type Pt } from '../scene/geom.ts';
import type { Model } from './detect.ts';
import { outline, type Item } from './furniture.ts';
import { flightBox, frame, heights } from './stairs.ts';
import { railBlock, SLAB, type Cell, type Rect, type Storey } from './storeys.ts';

/** Duvarın dolu bir parçası: a'dan d yönünde s0-s1, yarı kalınlık t, h0-h1 kotları arası. Ölçüler metre. */
export interface Block { a: Pt; d: Pt; s0: number; s1: number; t: number; h0: number; h1: number }
/** step: üstüne bu kadar yüksekten çıkılabilir (merdiven basamağı). flat: yalnız engeldir, üstünde durulacak yüzeyi rampa verir. */
export interface Post { pts: Pt[]; h0?: number; h1: number; step?: number; flat?: boolean }
/** Yatay döşeme: z üst, under alt kotu. */
export interface Slab { z: number; under: number; rects: (Rect | Cell)[]; box: Rect }
/** Merdiven kolu ya da sahanlık: a'dan d yönünde l boyunca z0'dan z1'e. lead: basamak burnuna göre pay. */
export interface Ramp { pts: Pt[]; a: Pt; d: Pt; l: number; z0: number; z1: number; lead: number }
/** pits: bodrumun üstü; orada arazi yoktur. */
export interface Solids { blocks: Block[]; posts: Post[]; slabs?: Slab[]; ramps?: Ramp[]; pits?: Rect[] }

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

const CLIMB = 0.5, SOFFIT = 0.2;
/** Üst üste dizilmiş katların tamamı, bina eksenlerinde. */
export function building(list: Storey[]): Solids {
  const out: Required<Solids> = { blocks: [], posts: [], slabs: [], ramps: [], pits: [] };
  const box = (r: Cell[]): Rect => r.reduce((b: Rect, q): Rect => [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[2]), Math.max(b[3], q[3])], [Infinity, Infinity, -Infinity, -Infinity]);
  for (const f of list) {
    const s = solids(f.model), [dx, dy] = f.at, z = f.z, H = f.model.height, mv = (p: Pt): Pt => [p[0] + dx, p[1] + dy];
    for (const b of s.blocks) out.blocks.push({ ...b, a: mv(b.a), h0: b.h0 + z, h1: b.h1 + z });
    for (const p of s.posts) out.posts.push({ pts: p.pts.map(mv), h0: z, h1: p.h1 + z });
    for (const r of f.rail) out.blocks.push(railBlock(r, z));
    if (f.slab.length) out.slabs.push({ z, under: z - SLAB, rects: f.slab, box: box(f.slab) });
    if (f.top && f.roof.length) out.slabs.push({ z: z + H + 0.05, under: z + H - 0.06, rects: f.roof, box: box(f.roof) });
    if (z < -0.1) out.pits.push(...f.floor.rects.map(([a, b, c, d]): Rect => [a + dx, b + dy, c + dx, d + dy]));
    for (const st of f.up) {
      const h = heights(st, H);
      st.flights.forEach((q, i) => {
        const F = frame(q), { z0, z1, r, n } = h[i], g = F.l / n;
        out.ramps.push({ pts: flightBox(q), a: q.a, d: F.d, l: F.l, z0: z + z0, z1: z + z1, lead: 0.5 / n });
        for (let k = 0; k < n; k++) {
          const top = z + z0 + (k + 1) * r, w = q.w / 2, blocked = f.top && top + BODY.height > z + H; // tek katlı planda tavana çıkan basamaklar kapalıdır
          out.posts.push({ pts: [F.at(k * g, -w), F.at((k + 1) * g, -w), F.at((k + 1) * g, w), F.at(k * g, w)], h0: Math.max(z, top - r - SOFFIT), h1: blocked ? z + H : top, step: blocked ? 0 : CLIMB, flat: true });
          if (q.w > 0.7) for (const e of [-1, 1]) out.blocks.push({ a: F.at(0, e * (w - 0.02)), d: F.d, s0: k * g, s1: (k + 1) * g, t: 0.015, h0: top - r, h1: top + 0.9 });
        }
      });
      st.pads.forEach((p, i) => { const top = z + h[i].z1, blocked = f.top && top + BODY.height > z + H; out.ramps.push({ pts: p, a: p[0], d: [1, 0], l: 1, z0: top, z1: top, lead: 0 }); out.posts.push({ pts: p, h0: Math.max(z, top - SLAB), h1: top, step: blocked ? 0 : CLIMB, flat: true }); });
    }
  }
  return out;
}
const onSlab = (s: Slab, x: number, y: number) => x >= s.box[0] && x <= s.box[2] && y >= s.box[1] && y <= s.box[3] && s.rects.some(r => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3]);
/** Başın çarpacağı ilk döşemenin alt kotu. */
export function ceiling(s: Solids, [x, y]: Pt, z: number): number {
  let low = Infinity;
  for (const q of s.slabs ?? []) if (q.under > z + 0.5 && q.under < low && onSlab(q, x, y)) low = q.under;
  return low;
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
      if (c.h1 <= z + (c.step ?? BODY.step) + 1e-6 || (c.h0 ?? -Infinity) >= z + BODY.height) continue;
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
  let top = s.slabs ? -Infinity : 0;
  if (s.slabs && z + BODY.step >= 0 && !s.pits?.some(r => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3])) top = 0;
  for (const q of s.slabs ?? []) if (q.z > top && q.z <= z + BODY.step && onSlab(q, x, y)) top = q.z;
  for (const r of s.ramps ?? []) if (inside(r.pts, x, y)) { const t = ((x - r.a[0]) * r.d[0] + (y - r.a[1]) * r.d[1]) / r.l, h = r.z0 + (r.z1 - r.z0) * Math.max(0, Math.min(1, t + r.lead)); if (h > top && h <= z + CLIMB) top = h; }
  if (top === -Infinity) top = Math.min(0, ...(s.slabs ?? []).map(q => q.z));
  for (const p of s.posts) if (!p.flat && p.h1 > top && p.h1 <= z + BODY.step && inside(p.pts, x, y)) top = p.h1;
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
    const h = from[2] + dir[2] * t; if (t >= 0 && t < best && u >= 0 && u <= 1 && h <= c.h1 && h >= (c.h0 ?? -Infinity)) best = Math.max(0, t - pad);
  }
  for (const q of s.slabs ?? []) for (const z of [q.z, q.under]) {
    if (Math.abs(dir[2]) < 1e-6) break;
    const t = (z - from[2]) / dir[2]; if (t > 0 && t < best && onSlab(q, from[0] + dir[0] * t, from[1] + dir[1] * t)) best = Math.max(0, t - pad);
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
