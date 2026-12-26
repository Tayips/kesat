/**
 * Metraj: oda, duvar, doğrama ve elektrik miktarları. Ölçüler ızgaradan değil duvar kenarlarından hesaplanır:
 * alanlar yatay tarama çizgilerinin kestiği aralıklardan, çevreler duvar kenarlarının açıkta kalan parçalarından gelir.
 */
import type { Pt } from '../scene/geom.ts';
import { corners, type Kind, type Model } from './detect.ts';
import { circuits, LOOSE, WEAK, type Power } from './electric.ts';
import { finishes, floorFor, FLOORS, isFloor, isWall, locator, OUT, WALLS } from './finish.ts';
import { fold, FURN } from './furniture.ts';
import type { Floor } from './rooms.ts';
import { SLAB, type Storey } from './storeys.ts';

export interface RoomRow { name: string; floor: number; ceiling: number; around: number; height: number; gross: number; holes: number; skirting: number; floorMat: string; wallMat: string }
export interface WallRow { t: number; length: number; height: number; gross: number; holes: number }
export interface OpenRow { kind: Kind; outside: boolean; w: number; h: number; sill: number; n: number }
export interface GearRow { name: string; circuit: string; room: string; h: number; drawn: boolean }
export interface CableRow { name: string; flat: number; drop: number; devices: number }
export interface Bill { name: string; height: number; total: number; rooms: RoomRow[]; walls: WallRow[]; facade: { around: number; height: number; holes: number; mat: string }; opens: OpenRow[]; columns: { n: number; area: number; height: number }; gear: GearRow[]; cables: CableRow[]; items: { name: string; n: number }[]; steps: number; single: boolean }

type Span = [number, number];
/** a aralığından cuts'ları çıkarır. */
export function minus(a: Span, cuts: Span[]): Span[] {
  const out: Span[] = []; let from = a[0];
  for (const [p, q] of [...cuts].sort((x, y) => x[0] - y[0])) { if (q <= from) continue; if (p >= a[1]) break; if (p > from + 1e-6) out.push([from, p]); from = Math.max(from, q); }
  if (a[1] > from + 1e-6) out.push([from, a[1]]); return out;
}
/** Doğrunun (p + s·d) dışbükey çokgenin içinde kalan parçası. */
function through(poly: Pt[], p: Pt, d: Pt): Span | null {
  let a = -Infinity, b = Infinity, area = 0; poly.forEach((q, i) => { const r = poly[(i + 1) % poly.length]; area += q[0] * r[1] - r[0] * q[1]; }); const k = area < 0 ? -1 : 1;
  for (let i = 0; i < poly.length; i++) {
    const q = poly[i], r = poly[(i + 1) % poly.length], nx = -(r[1] - q[1]) * k, ny = (r[0] - q[0]) * k, o = (p[0] - q[0]) * nx + (p[1] - q[1]) * ny, v = d[0] * nx + d[1] * ny;
    if (Math.abs(v) < 1e-12) { if (o <= 0) return null; } else if (v > 0) a = Math.max(a, -o / v); else b = Math.min(b, -o / v);
  }
  return b > a + 1e-9 ? [a, b] : null;
}
const near = (where: (p: Pt) => number, at: (e: number) => Pt) => { for (const e of [0.08, 0.04, 0.13, 0.2]) { const r = where(at(e)); if (r !== -1) return r; } return -1; };

/** Odaların, duvarların ve kolonların plan alanı. Üst üste gelen yer kolona, sonra kalın duvara sayılır. */
export function areas(m: Model, f: Floor): { rooms: number[]; walls: number[]; columns: number[] } {
  const where = locator(f), rooms = f.rooms.map(() => 0), walls = m.walls.map(() => 0), columns = m.columns.map(() => 0), len = (i: number) => Math.hypot(m.walls[i].b[0] - m.walls[i].a[0], m.walls[i].b[1] - m.walls[i].a[1]);
  const polys = [...m.columns.map((c, i) => ({ p: c.pts, add: (v: number) => { columns[i] += v; } })), ...m.walls.map((_, i) => i).sort((a, b) => m.walls[b].t - m.walls[a].t || len(b) - len(a)).map(i => ({ p: corners(m.walls[i]), add: (v: number) => { walls[i] += v; } }))].map(q => ({ ...q, lo: Math.min(...q.p.map(z => z[1])), hi: Math.max(...q.p.map(z => z[1])) }));
  if (!polys.length) return { rooms, walls, columns };
  const ys = [...new Set(polys.flatMap(q => q.p.map(z => Math.round(z[1] * 1e6) / 1e6)))].sort((a, b) => a - b);
  for (let i = 1; i < ys.length; i++) {
    const n = Math.max(1, Math.ceil((ys[i] - ys[i - 1]) / 0.1)), h = (ys[i] - ys[i - 1]) / n; if (h < 1e-7) continue;
    for (let j = 0; j < n; j++) {
      const y = ys[i - 1] + (j + 0.5) * h, used: Span[] = [];
      for (const q of polys) { if (y <= q.lo || y >= q.hi) continue; const s = through(q.p, [0, y], [1, 0]); if (!s) continue; for (const [a, b] of minus(s, used)) q.add((b - a) * h); used.push(s); }
      if (!used.length) continue;
      for (const [a, b] of minus([Math.min(...used.map(s => s[0])), Math.max(...used.map(s => s[1]))], used)) for (const t of [0.5, 0.25, 0.75, 0.1, 0.9]) { const r = where([a + (b - a) * t, y]); if (r === -1) continue; if (r >= 0) rooms[r] += (b - a) * h; break; }
    }
  }
  return { rooms, walls, columns };
}

/** Açıkta kalan duvar ve kolon kenarları, baktıkları odayla. */
export function faces(m: Model, f: Floor): { room: number; l: number; h: number }[] {
  const where = locator(f), polys = [...m.columns.map(c => ({ p: c.pts, h: c.h ?? Infinity })), ...m.walls.map(w => ({ p: corners(w), h: w.h ?? Infinity }))], out: { room: number; l: number; h: number }[] = [], done: { a: Pt; d: Pt; l: number }[] = [];
  polys.forEach(({ p, h }, i) => {
    let area = 0; p.forEach((q, j) => { const r = p[(j + 1) % p.length]; area += q[0] * r[1] - r[0] * q[1]; }); const k = area < 0 ? -1 : 1;
    p.forEach((a, j) => {
      const b = p[(j + 1) % p.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 1e-6) return; const d: Pt = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], n: Pt = [d[1] * k, -d[0] * k], at = (s: number, e: number): Pt => [a[0] + d[0] * s + n[0] * e, a[1] + d[1] * s + n[1] * e];
      const cuts: Span[] = []; polys.forEach((q, e) => { if (e === i) return; const s = through(q.p, at(0, 0.001), d); if (s) cuts.push(s); });
      // Aynı yüzü paylaşan üst üste iki duvar bir kez sayılır.
      for (const e of done) { if (Math.abs(e.d[0] * d[1] - e.d[1] * d[0]) > 0.01 || e.d[0] * d[0] + e.d[1] * d[1] < 0) continue; const x = e.a[0] - a[0], y = e.a[1] - a[1]; if (Math.abs(y * d[0] - x * d[1]) < 0.002) { const s = x * d[0] + y * d[1]; cuts.push([s, s + e.l]); } }
      for (const [u, v] of minus([0, l], cuts)) if (v - u > 0.002) out.push({ room: near(where, e => at((u + v) / 2, e)), l: v - u, h });
      done.push({ a, d: [d[0], d[1]], l });
    });
  });
  return out;
}

const DEF_FLOOR: Record<string, string> = { mese: 'Parke (varsayılan)', bej: 'Seramik (varsayılan)', beton: 'Beton (varsayılan)' };
export const wallName = (id: string | undefined) => { if (!isWall(id)) return 'Boya (renk seçilmedi)'; const n = WALLS.find(w => w[0] === id)?.[1]; return id[0] === '#' ? `Boya, ${n?.toLocaleLowerCase('tr') ?? id.toUpperCase()}` : n!; };
const WET = /BANYO|\bWC\b|DUS|TUVALET|BATH|TOILET|BAGNO/, OPEN_AIR = /BALKON|TERAS|BALCON|TERRA/;

export function bill(f: Storey, name: string): Bill {
  const m = f.model, where = locator(f.floor), H = m.height, net = H - SLAB, A = areas(m, f.floor), F = faces(m, f.floor), chosen = finishes(m, where), sum = (v: number[]) => v.reduce((s, q) => s + q, 0);
  const size = (r: ArrayLike<number>) => (r[2] - r[0]) * (r[3] - r[1]), grid = f.floor.rooms.map(() => 0), slab = [...grid], roof = [...grid]; for (const [to, from] of [[grid, f.floor.rects], [slab, f.slab], [roof, f.roof]] as const) for (const r of from) if (r[4] >= 0) to[r[4]] += size(r);
  const gaps = f.floor.rooms.map(() => ({ area: 0, wide: 0 })), opens = new Map<string, OpenRow>(), walls = new Map<string, WallRow>(); let outside = 0;
  m.walls.forEach((w, i) => {
    const l = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]) || 1, d: Pt = [(w.b[0] - w.a[0]) / l, (w.b[1] - w.a[1]) / l], h = Math.min(w.h ?? Infinity, net), key = `${Math.round(w.t * 100)}/${Math.round(h * 100)}`; let W = walls.get(key); if (!W) walls.set(key, W = { t: Math.round(w.t * 100) / 100, length: 0, height: h, gross: 0, holes: 0 });
    W.length += A.walls[i] / w.t;
    for (const o of w.openings) {
      const wide = Math.min(l, o.s + o.w) - Math.max(0, o.s), area = Math.max(0, wide) * Math.max(0, Math.min(o.head, h) - o.sill); W.holes += area; let out = false;
      for (const e of [1, -1]) { const r = near(where, x => { const s = o.s + o.w / 2, n = e * (w.t / 2 + x); return [w.a[0] + d[0] * s - d[1] * n, w.a[1] + d[1] * s + d[0] * n]; }); if (r >= 0) { gaps[r].area += area; if (o.sill < 0.01) gaps[r].wide += wide; } else if (r === OUT) { out = true; outside += area; } }
      const q: OpenRow = { kind: o.kind, outside: out, w: Math.round(o.w * 100) / 100, h: Math.round((o.head - o.sill) * 100) / 100, sill: Math.round(o.sill * 100) / 100, n: 1 }, k = [q.kind, q.outside, q.w, q.h, q.sill].join(), had = opens.get(k); if (had) had.n++; else opens.set(k, q);
    }
  });
  for (const w of walls.values()) w.gross = w.length * w.height;
  const rooms = f.floor.rooms.map((r, i): RoomRow => {
    const mine = F.filter(q => q.room === i), around = sum(mine.map(q => q.l)), c = chosen.get(i), n = fold(r.name), def = floorFor(r.name);
    return { name: r.name || 'Oda', floor: Math.max(0, A.rooms[i] - (grid[i] - slab[i])), ceiling: OPEN_AIR.test(n) ? 0 : Math.max(0, A.rooms[i] - (grid[i] - roof[i])), around, height: net, gross: sum(mine.map(q => q.l * Math.min(q.h, net))), holes: gaps[i].area, skirting: WET.test(n) || OPEN_AIR.test(n) ? 0 : Math.max(0, around - gaps[i].wide), floorMat: isFloor(c?.floor) ? FLOORS.find(q => q[0] === c.floor)![1] : DEF_FLOOR[def] ?? def, wallMat: wallName(c?.wall) };
  }).filter(r => r.floor > 0.3 || r.ceiling > 0.3).sort((a, b) => b.floor - a.floor);
  const count = new Map<string, number>(); for (const i of m.items ?? []) { const n = FURN[i.kind].name; count.set(n, (count.get(n) ?? 0) + 1); }
  const p = f.power, rank: Kind[] = ['door', 'gap', 'window'];
  return {
    name, height: H, total: sum(A.rooms) + sum(A.walls) + sum(A.columns), rooms, walls: [...walls.values()].filter(w => w.length > 0.01).sort((a, b) => b.t - a.t || b.height - a.height),
    facade: { around: sum(F.filter(q => q.room === OUT).map(q => q.l)), height: H, holes: outside, mat: wallName(f.facade) }, opens: [...opens.values()].sort((a, b) => rank.indexOf(a.kind) - rank.indexOf(b.kind) || a.w - b.w || a.h - b.h || Number(b.outside) - Number(a.outside)),
    columns: { n: m.columns.length, area: sum(A.columns), height: net }, gear: (p?.devices ?? []).map(d => ({ name: gearName(d.title, d.label), circuit: d.circuit, room: d.room, h: d.h, drawn: d.drawn || d.h >= p!.top - 1e-6 })).sort((a, b) => a.name.localeCompare(b.name, 'tr') || a.room.localeCompare(b.room, 'tr')),
    cables: p ? cables(p) : [], items: [...count].map(([name, n]) => ({ name, n })).sort((a, b) => a.name.localeCompare(b.name, 'tr')), steps: f.top && f.z > 0 ? 0 : f.up.reduce((n, s) => n + s.flights.reduce((q, g) => q + g.n, 0), 0), single: m.single,
  };
}

/** "Klima (OP4)" gibi etiketten linye atılır; tür adını yineleyen etiket yazılmaz. */
const gearName = (title: string, label: string) => { const l = label.replace(/\s*\([^)]*\)\s*$/, '').trim(); return l && fold(l) !== fold(title) && l !== 'ADP' ? `${title}, ${l}` : title; };
/** Linye boyları: çizilen yatay yol ve cihaza iniş. Hat bir cihaza kaç kez girip çıkıyorsa iniş o kadar sayılır. */
export function cables(p: Power): CableRow[] {
  const feet = new Set<Pt>(p.devices.filter(d => d.p !== d.at).map(d => d.p)), own = p.wires.filter(w => !feet.has(w.b)), rows = new Map(circuits([p]).map(c => [c.name, { name: c.name, flat: 0, drop: 0, devices: c.devices }])), R = 0.06;
  for (const w of own) rows.get(w.circuit)!.flat += Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);
  for (const d of p.devices) {
    const out = (q: Pt) => Math.hypot(q[0] - d.at[0], q[1] - d.at[1]) > R, one = Math.hypot(d.p[0] - d.at[0], d.p[1] - d.at[1]) + Math.max(0, p.top - d.h); if (one < 0.01) continue; const hub = d.kind === 'panel' || d.kind === 'rack' || d.kind === 'firepanel';
    for (const w of own) if ((hub || w.circuit === d.circuit) && out(w.a) !== out(w.b)) rows.get(w.circuit)!.drop += one;
  }
  return [...rows.values()].filter(r => r.flat > 0.01 || r.devices);
}
/** Linyenin toplamda sayıldığı iş kalemi. */
export const cableKind = (n: string) => (n === WEAK ? 'Zayıf akım hattı' : n === LOOSE ? 'Linyesi bulunamayan hat' : /^L/.test(n) ? 'Aydınlatma hattı' : /^P/.test(n) ? 'Priz hattı' : /^OP/.test(n) ? 'Özel priz hattı' : 'Özel yük hattı');
