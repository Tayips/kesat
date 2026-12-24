/**
 * Lambaların aydınlattığı yer. Her lambanın çevresi plan üzerinde açı açı taranır: ışık duvarda durur, açık kapıdan ve pencereden boşluğun yüksekliği kadar geçer.
 * Sonuç ekran kartına dokunun bir satırı olarak gider; üç boyutlu gölge haritasına gerek kalmaz.
 */
import type { Pt } from '../scene/geom.ts';
import type { Device, Power } from './electric.ts';
import { locator } from './finish.ts';
import { fold } from './furniture.ts';
import type { Storey } from './storeys.ts';

/** Bina eksenlerinde lamba. device yoksa çizimde lamba gösterilmediği için odaya varsayılan lambadır. */
export interface Light { key: string; plan: number; level: number; room: number; at: Pt; y: number; lo: number; hi: number; power: number; device: Device | null }
export const deviceKey = (plan: number, d: Device) => `${plan}:${d.at.map(v => v.toFixed(3))}`;
export const isLight = (d: Device) => d.kind === 'lamp' || d.kind === 'sconce';

export function lights(list: Storey[]): Light[] {
  const out: Light[] = [], any = list.some(f => f.power?.devices.some(isLight));
  list.forEach((f, level) => {
    const base = { plan: f.plan, level, lo: f.z, hi: f.z + f.model.height }, own = (f.power?.devices ?? []).filter(isLight), n = new Map<number, number>();
    for (const d of own) n.set(d.place, (n.get(d.place) ?? 0) + 1);
    for (const d of own) { const area = (f.floor.rooms[d.place]?.area ?? 10) / n.get(d.place)!, lamp = d.kind === 'lamp', e = lamp ? 0 : 0.14; out.push({ ...base, key: deviceKey(f.plan, d), room: d.place, at: [d.p[0] + Math.cos(d.a) * e + f.at[0], d.p[1] + Math.sin(d.a) * e + f.at[1]], y: f.z + d.h - (lamp ? 0.48 : 0), power: lamp ? strength(area) : 3, device: d }); }
    if (any) return;
    const where = locator(f.floor);
    f.floor.rooms.forEach((r, room) => { if (r.area > 1.5 && !/BALKON|TERAS/.test(fold(r.name))) { const at = spots(f, room, r.at, where); at.forEach((p, i) => out.push({ ...base, key: `${f.plan}:oda${room}.${i}`, room, at: [p[0] + f.at[0], p[1] + f.at[1]], y: f.z + f.model.height - 0.72, power: strength(r.area / at.length), device: null })); } });
  });
  return out;
}
/** Odanın ortası; uzun koridorda boyunca eşit aralıklı birkaç yer. */
function spots(f: Storey, room: number, label: Pt, where: (p: Pt) => number): Pt[] {
  const R = f.floor.rects.filter(q => q[4] === room); if (!R.length) return [];
  const x0 = Math.min(...R.map(q => q[0])), y0 = Math.min(...R.map(q => q[1])), x1 = Math.max(...R.map(q => q[2])), y1 = Math.max(...R.map(q => q[3])), w = x1 - x0, h = y1 - y0, n = Math.max(w, h) > 2.5 * Math.min(w, h) ? Math.ceil(Math.max(w, h) / 4) : 1;
  const row = Array.from({ length: n }, (_, i): Pt => { const t = (i + 0.5) / n; return w > h ? [x0 + w * t, (y0 + y1) / 2] : [(x0 + x1) / 2, y0 + h * t]; }).filter(p => where(p) === room); if (row.length) return row;
  const big = R.reduce((a, b) => ((b[2] - b[0]) * (b[3] - b[1]) > (a[2] - a[0]) * (a[3] - a[1]) ? b : a)); return [where(label) === room ? label : [(big[0] + big[2]) / 2, (big[1] + big[3]) / 2]];
}
const strength = (area: number) => Math.min(17, 5 + area * 0.5);

/** Duvar ve boşlukları. leaf: boşluğu kapatan kanadın sırası; yoksa -1. */
interface Hole { s0: number; s1: number; sill: number; head: number; leaf: number }
interface Slab { a: Pt; u: Pt; l: number; t: number; top: number; holes: Hole[] }
export interface Barriers { slabs: Slab[][]; posts: [Pt, Pt][][] }
export function barriers(list: Storey[], leaves: { at: Pt; z: number }[]): Barriers {
  return {
    slabs: list.map(f => f.model.walls.map(w => {
      const l = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]) || 1, u: Pt = [(w.b[0] - w.a[0]) / l, (w.b[1] - w.a[1]) / l], a: Pt = [w.a[0] + f.at[0], w.a[1] + f.at[1]];
      const jamb = (s: number, q: { at: Pt; z: number }) => Math.abs(q.z - f.z) < 0.1 && Math.hypot(a[0] + u[0] * s - q.at[0], a[1] + u[1] * s - q.at[1]) < w.t / 2 + 0.12;
      return { a, u, l, t: w.t, top: w.h ? f.z + w.h : Infinity, holes: w.openings.map(o => ({ s0: o.s, s1: o.s + o.w, sill: f.z + o.sill, head: f.z + Math.min(o.head, f.model.height), leaf: o.kind === 'door' ? leaves.findIndex(q => jamb(o.s, q) || jamb(o.s + o.w, q)) : -1 })) };
    })),
    posts: list.map(f => f.model.columns.flatMap(c => c.pts.map((p, i): [Pt, Pt] => { const q = c.pts[(i + 1) % c.pts.length]; return [[p[0] + f.at[0], p[1] + f.at[1]], [q[0] + f.at[0], q[1] + f.at[1]]]; }))),
  };
}

export const RAYS = 720, FAR = 40;
/** row: her açı için ilk engele uzaklık, oradaki boşluğun altı ve üstü, boşluktan geçen ışığın duracağı uzaklık. */
export function scan(b: Barriers, q: Pick<Light, 'at' | 'level'>, open: (leaf: number) => boolean, row: Float32Array, from = 0) {
  const slabs = b.slabs[q.level].filter(w => { const x = q.at[0] - w.a[0], y = q.at[1] - w.a[1], s = Math.max(0, Math.min(w.l, x * w.u[0] + y * w.u[1])); return Math.hypot(x - w.u[0] * s, y - w.u[1] * s) < FAR; });
  for (let i = 0; i < RAYS; i++) {
    const g = (i + 0.5) / RAYS * Math.PI * 2, dx = Math.cos(g), dy = Math.sin(g); let stop = FAR, d1 = FAR, sill = 0, head = 0, d2 = FAR;
    for (const w of slabs) {
      const x = q.at[0] - w.a[0], y = q.at[1] - w.a[1], s = x * w.u[0] + y * w.u[1], n = y * w.u[0] - x * w.u[1], ds = dx * w.u[0] + dy * w.u[1], dn = dy * w.u[0] - dx * w.u[1], h = w.t / 2;
      let t0 = -Infinity, t1 = Infinity;
      for (const [o, d, lo, hi] of [[s, ds, 0, w.l], [n, dn, -h, h]]) if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) t0 = Infinity; } else { const p = (lo - o) / d, r = (hi - o) / d; t0 = Math.max(t0, Math.min(p, r)); t1 = Math.min(t1, Math.max(p, r)); }
      if (t0 > t1 || t1 <= 0 || t0 >= stop) continue; if (t0 < 0) t0 = 0;
      const e0 = s + ds * t0, e1 = s + ds * t1, hole = w.holes.find(o => Math.min(e0, e1) > o.s0 && Math.max(e0, e1) < o.s1 && (o.leaf < 0 || open(o.leaf))), gap = hole ?? (w.top < Infinity ? { sill: w.top, head: 1e4 } : null);
      if (!gap) stop = t0; else if (t0 < d1) { d2 = d1; d1 = t0; sill = gap.sill; head = gap.head; } else d2 = Math.min(d2, t0);
    }
    for (const [p, r] of b.posts[q.level]) { const ex = r[0] - p[0], ey = r[1] - p[1], den = dx * ey - dy * ex; if (Math.abs(den) < 1e-9) continue; const px = p[0] - q.at[0], py = p[1] - q.at[1], t = (px * ey - py * ex) / den, k = (px * dy - py * dx) / den; if (t > 0 && k >= 0 && k <= 1 && t < stop) stop = t; }
    if (d1 >= stop) { d1 = d2 = stop; sill = head = 0; } else d2 = Math.min(d2, stop);
    row.set([d1, sill, head, d2], from + i * 4);
  }
}
/** Ekran kartındaki hesabın aynısı: lamba o noktayı görüyor mu? */
export function sees(row: Float32Array, q: Light, p: Pt, y: number): boolean {
  const x = p[0] - q.at[0], z = p[1] - q.at[1], d = Math.hypot(x, z), i = Math.floor(((Math.atan2(z, x) / Math.PI / 2 + 1) % 1) * RAYS) * 4, [d1, sill, head, d2] = row.subarray(i, i + 4);
  if (d <= d1 + 0.08) return y > q.lo - 0.06 && y < q.hi + 0.06; if (d > d2 + 0.08) return false;
  const h = q.y + (y - q.y) * d1 / d; return h > sill && h < head && (y > q.lo - 0.06 || sill > q.lo + 0.3);
}

/** Anahtarın yaktığı lambalar. Anahtardan çıkan hat ilk lambaya kadar izlenir; o odanın lambaları birlikte yanar, ikili anahtarda ikiye bölünür. */
export function control(p: Power): Map<Device, Device[][]> {
  const cell = (q: Pt) => `${Math.round(q[0] / 0.02)},${Math.round(q[1] / 0.02)}`, out = new Map<Device, Device[][]>(), lamps = p.devices.filter(isLight), sw = p.devices.filter(d => d.kind === 'switch');
  const next = new Map<string, { to: string; l: number }[]>(), put = (a: string, to: string, l: number) => { const q = next.get(a); if (q) q.push({ to, l }); else next.set(a, [{ to, l }]); }, spot = new Map<string, Device>();
  // Sembole 5 cm'den yakın hat uçları o cihaza bağlı sayılır.
  const stands = p.devices.filter(d => d.kind === 'switch' || isLight(d) || d.kind === 'panel');
  const node = (q: Pt) => { const d = stands.find(e => Math.hypot(e.at[0] - q[0], e.at[1] - q[1]) < 0.05), c = d ? cell(d.at) : cell(q); if (d) spot.set(c, d); return c; };
  for (const w of p.wires) { const a = node(w.a), b = node(w.b), l = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]); if (a !== b) { put(a, b, l); put(b, a, l); } }
  const reach = (s: Device, through: boolean): Device | null => {
    const seen = new Map([[cell(s.at), 0]]), todo = [cell(s.at)];
    while (todo.length) {
      todo.sort((a, b) => seen.get(a)! - seen.get(b)!); const c = todo.shift()!, d = spot.get(c); if (d && isLight(d)) return d; if (d && d !== s && (d.kind === 'panel' || !through)) continue;
      for (const e of next.get(c) ?? []) { const l = seen.get(c)! + e.l; if (l < (seen.get(e.to) ?? Infinity)) { seen.set(e.to, l); if (!todo.includes(e.to)) todo.push(e.to); } }
    }
    return null;
  };
  for (const s of sw) {
    const ok = (d: Device) => !s.circuit || !d.circuit || d.circuit === s.circuit, far = (d: Device) => Math.hypot(d.at[0] - s.at[0], d.at[1] - s.at[1]);
    const near = lamps.filter(d => ok(d) && far(d) < 5).sort((a, b) => far(a) - far(b)), first = reach(s, false) ?? reach(s, true) ?? near.find(d => d.place === s.place) ?? near[0]; if (!first) continue;
    const all = first.place < 0 ? [first] : lamps.filter(d => d.place === first.place && ok(d)).sort((a, b) => far(a) - far(b)), half = Math.ceil(all.length / 2);
    out.set(s, s.gangs > 1 && all.length > 1 ? [all.slice(0, half), all.slice(half)] : [all]);
  }
  return out;
}
