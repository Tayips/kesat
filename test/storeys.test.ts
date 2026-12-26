import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sceneFromDxf } from '../src/load.ts';
import { corners, detect, guessRoles, type Model } from '../src/model/detect.ts';
import { furnish } from '../src/model/furniture.ts';
import { inPlan, plans, rooms, type Label } from '../src/model/rooms.ts';
import { BODY, building, ground, walk } from '../src/model/solid.ts';
import { center, findStairs, frame, type Stair } from '../src/model/stairs.ts';
import { align, build, cut, kotOf, levelOf, type Part } from '../src/model/storeys.ts';
import { back, faces, fit, overhang, sideOf, slide } from '../src/model/seat.ts';
import { tidy } from '../src/model/tidy.ts';
import type { Pt } from '../src/scene/geom.ts';
import { UNITS } from '../src/view/measure.ts';

const load = (f: string) => {
  const s = sceneFromDxf(readFileSync(`public/ornekler/${f}.dxf.txt`)), k = UNITS[s.units][1], full = detect(s, k, guessRoles(s, k));
  full.items = tidy(furnish(s, k, full), full); full.stairs = findStairs(s, k, full);
  const labels: Label[] = s.texts.map(t => ({ text: t.lines[0], at: [t.m[4] * k, t.m[5] * k], size: Math.hypot(t.m[2], t.m[3]) * k })), list = plans(full, labels);
  const part = (i: number): Model => ({ ...full, walls: full.walls.filter(w => corners(w).every(q => inPlan(list[i], q))), columns: [], items: full.items!.filter(q => inPlan(list[i], q.at)), stairs: full.stairs!.filter(q => inPlan(list[i], center(q))) });
  return { full, labels, list, part };
};
/** Karakteri noktadan noktaya yürütür; yolda zemine basar. */
const tour = (S: ReturnType<typeof building>, p: Pt, z: number, to: Pt[]) => {
  for (const t of to) for (let i = 0; i < 400; i++) { const d = Math.hypot(t[0] - p[0], t[1] - p[1]); if (d < 0.05) break; const e = Math.min(d, 0.05); p = walk(S, p, (t[0] - p[0]) / d * e, (t[1] - p[1]) / d * e, z); z = ground(S, p, z); }
  return { p, z };
};
const route = (s: Stair): Pt[] => { const out: Pt[] = [], a = frame(s.flights[0]); out.push(a.at(-0.5, 0)); s.flights.forEach((f, i) => { const F = frame(f); out.push(F.at(0, 0), F.at(F.l, 0)); if (i < s.pads.length) { const G = frame(s.flights[i + 1]); out.push(F.at(F.l + 0.4, 0), G.at(-0.4, 0)); } else out.push(F.at(F.l + 0.5, 0)); }); return out; };

it('kat adından sıra', () => {
  for (const [n, l] of [['Zemin Kat', 0], ['ZEMİN KAT PLANI', 0], ['1. Kat', 1], ['2. KAT PLANI', 2], ['Birinci Kat', 1], ['Bodrum Kat', -1], ['2. Bodrum', -2], ['Çatı Katı', 99], ['First Floor', 1], ['Ground Floor', 0], ['Piano Terra', 0], ['Garaj', null], ['Plan 1', null]] as const) expect(levelOf(n), n).toBe(l);
});

describe('villa', () => {
  const v = load('formdan_mimari_villa'), z = v.part(0), f = v.part(1);
  it('merdiven: iki kol, sekizer basamak, ok yönünde', () => {
    expect(v.full.stairs!.length).toBe(2);
    const s = z.stairs![0]; expect(s.arrow).toBe(true); expect(s.flights.map(q => q.n)).toEqual([8, 8]); expect(s.pads.length).toBe(1);
    expect(s.flights[0].a[0]).toBeCloseTo(-20.45, 1); expect(s.flights[0].a[1]).toBeCloseTo(3.23, 1); expect(s.flights[1].b[0]).toBeCloseTo(-19.35, 1);
  });
  it('kot ve hiza', () => {
    expect([kotOf(v.list[0], v.labels), kotOf(v.list[1], v.labels)]).toEqual([0, 2.75]);
    const o = align(z, f); expect(o[0]).toBeCloseTo(-19.35, 1); expect(o[1]).toBeCloseTo(0, 1);
    const w = align({ ...z, stairs: [] }, { ...f, stairs: [] }); expect(w[0], 'yalnız duvarlardan').toBeCloseTo(o[0], 1); expect(w[1]).toBeCloseTo(o[1], 1);
  });
  it('zeminden birinci kata çıkılır, geri inilir', () => {
    z.height = f.height = 2.75;
    const parts: Part[] = [{ plan: 0, name: 'Zemin', level: 0, model: z, floor: rooms(z, v.labels), at: [0, 0] }, { plan: 1, name: '1', level: 1, model: f, floor: rooms(f, v.labels), at: align(z, f) }];
    const b = build(parts), S = building(b), r = route(b[0].up[0]); expect(b.map(q => q.z)).toEqual([0, 2.75]); expect(b[1].up.length).toBe(0);
    const top = tour(S, r[0], 0, r.slice(1)); expect(top.z).toBeCloseTo(2.75, 2); expect(Math.hypot(top.p[0] - r.at(-1)![0], top.p[1] - r.at(-1)![1])).toBeLessThan(0.1);
    const down = tour(S, top.p, top.z, [...r].reverse().slice(1)); expect(down.z).toBeCloseTo(0, 2); expect(Math.hypot(down.p[0] - r[0][0], down.p[1] - r[0][1])).toBeLessThan(0.1);
    // Boşluğun korkuluklu kenarından düşülmez, üst katta boşluk dışında döşeme var.
    expect(b[1].rail.length).toBeGreaterThan(0);
    const start = frame(b[0].up[0].flights[0]).at(-0.6, 0), stop = tour(S, start, 2.75, [frame(b[0].up[0].flights[0]).at(1, 0)]); expect(stop.z).toBeCloseTo(2.75, 2);
  });
});

it('müstakil ev: koridordan merdivenle üst koridora çıkılır, geri inilir', () => {
  const v = load('ornek_mustakil_ev'), i = v.list.findIndex(p => levelOf(p.name) === 0), j = v.list.findIndex(p => levelOf(p.name) === 1), z = v.part(i), f = v.part(j), at = align(z, f);
  expect([z.stairs!.length, f.stairs!.length]).toEqual([1, 1]); expect(z.stairs![0].arrow).toBe(true);
  const b = build([{ plan: i, name: '', level: 0, model: z, floor: rooms(z, v.labels), at: [0, 0] }, { plan: j, name: '', level: 1, model: f, floor: rooms(f, v.labels), at }]), S = building(b), [a, e] = [b[0].up[0].flights[0].a, b[0].up[0].flights[0].b];
  const go: Pt[] = [[a[0] - 0.5, a[1]], a, e, [e[0] + 0.45, e[1]], [e[0] + 0.45, e[1] + 1.15]], top = tour(S, [a[0] - 0.5, a[1] + 1.15], 0, go);
  expect(top.z).toBeCloseTo(2.8, 2); expect(Math.hypot(top.p[0] - go[4][0], top.p[1] - go[4][1])).toBeLessThan(0.1);
  const low = tour(S, top.p, top.z, [...go.slice(0, 4).reverse(), [a[0] - 0.5, a[1] + 1.15]]); expect(low.z).toBeCloseTo(0, 2); expect(low.p[1]).toBeCloseTo(a[1] + 1.15, 1);
});

it('bodrum, L merdiven ve oksuz plan', () => {
  const wall = (a: Pt, b: Pt) => ({ a, b, t: 0.2, openings: [] }), room = (): Model => ({ height: 3, single: false, columns: [], walls: [wall([0, 0], [8, 0]), wall([8, 0], [8, 6]), wall([8, 6], [0, 6]), wall([0, 6], [0, 0])] });
  const L: Stair = { arrow: false, flights: [{ a: [2, 1.6], b: [4.4, 1.6], w: 1, n: 8 }, { a: [4.9, 2.1], b: [4.9, 4.5], w: 1, n: 8 }], pads: [[[4.4, 1.1], [5.4, 1.1], [5.4, 2.1], [4.4, 2.1]]] };
  const lo = { ...room(), stairs: [L] }, hi = room(), b = build([{ plan: 0, name: 'Bodrum', level: -1, model: lo, floor: rooms(lo, []), at: [0, 0] }, { plan: 1, name: 'Zemin', level: 0, model: hi, floor: rooms(hi, []), at: [0, 0] }]), S = building(b), r = route(L);
  expect(b.map(q => q.z)).toEqual([-3, 0]);
  const top = tour(S, r[0], -3, r.slice(1)); expect(top.z).toBeCloseTo(0, 2);
  expect(tour(S, top.p, 0, [...r].reverse().slice(1)).z).toBeCloseTo(-3, 2);
  expect(ground(S, [-3, -3], 0)).toBe(0); expect(BODY.height).toBeLessThan(3);
});

it('döşemeden boşluk çıkarma alanı korur', () => {
  const a = (l: number[][]) => l.reduce((s, r) => s + (r[2] - r[0]) * (r[3] - r[1]), 0);
  expect(a(cut([[0, 0, 4, 4]], [[[1, 1], [2, 1], [2, 3], [1, 3]]]))).toBeCloseTo(14);
  expect(a(cut([[0, 0, 4, 4]], [[[2, 1], [3, 2], [2, 3], [1, 2]]]))).toBeCloseTo(14, 0);
});

describe('üst katın alttakine oturması', () => {
  const wall = (a: Pt, b: Pt, t = 0.2, openings: Model['walls'][0]['openings'] = []) => ({ a, b, t, openings });
  /** Dış ölçüsü x0..x1, y0..y1 olan, ortasında bölme duvarı bulunan kat. */
  const house = (x0: number, y0: number, x1: number, y1: number): Model => { const h = 0.1; return { height: 3, single: false, columns: [], walls: [
    wall([x0 + h, y0 + h], [x1 - h, y0 + h], 0.2, [{ kind: 'window', s: 1, w: 1.5, sill: 0.9, head: 2.4, hinge: 0, side: 1 }]), wall([x1 - h, y0 + h], [x1 - h, y1 - h]), wall([x1 - h, y1 - h], [x0 + h, y1 - h]),
    wall([x0 + h, y0 + h], [x0 + h, y1 - h], 0.2, [{ kind: 'window', s: 2, w: 1, sill: 0.9, head: 2.4, hinge: 0, side: 1 }]), wall([4, y0 + h], [4, y1 - h], 0.1), wall([x0 + h, 3], [x1 - h, 3], 0.1)] }; };
  const moves = (a: Model, b: Model, at: Pt = [0, 0]) => fit(a, rooms(a, []), b, rooms(b, []), at);
  const ground0 = house(0, 0, 10, 8);

  it('20 cm taşan duvar geri çekilir, pencere yerinde kalır, eşya duvarla gider', () => {
    const up = house(0, -0.2, 10, 8), bed = { kind: 'bed' as const, at: [2, 0.95] as Pt, a: Math.PI / 2, w: 1.6, d: 2, h: 0.5 }; up.items = [bed];
    const m = moves(ground0, up); expect(m.length).toBe(1); expect(m[0].by).toBeCloseTo(-0.2, 3); expect(sideOf(m[0].n)).toBe('alt');
    const r = slide(up, m); expect(r.walls[0].a[1]).toBeCloseTo(0.1, 3); expect(r.walls[4].a[1]).toBeCloseTo(0.1, 3); expect(r.walls[4].b[1]).toBeCloseTo(7.9, 3);
    expect(r.walls[3].a[1] + r.walls[3].openings[0].s, 'yan pencere').toBeCloseTo(up.walls[3].a[1] + 2, 3); expect(r.walls[0].openings[0].s).toBe(1);
    expect(r.items![0].at[1]).toBeCloseTo(1.15, 3); expect(moves(ground0, r)).toEqual([]); expect(rooms(r, []).rooms.length).toBe(4);
    const q = slide(r, back(m)); expect(q.walls[0].a[1]).toBeCloseTo(-0.1, 6); expect(q.walls[3].openings[0].s).toBeCloseTo(2, 6); expect(q.items![0].at[1]).toBeCloseTo(0.95, 6);
  });
  it('dört yönde ayrı fark, kaydırılmış plan', () => {
    const up = house(20.12, -0.08, 30.25, 7.9); up.walls[4].a[0] = up.walls[4].b[0] = 24;
    const m = moves(ground0, up, [-20, 0]), r = slide(up, m), f = faces(r, rooms(r, []));
    expect(m.length).toBe(4); for (const q of f) { const v = Math.abs(q.n[0]) > 0.5 ? q.v - 20 * q.n[0] : q.v, want = q.n[0] > 0.5 ? 10 : q.n[1] > 0.5 ? 8 : 0; expect(v).toBeCloseTo(want, 3); }
  });
  it('gerçek çıkma ve geri çekilme korunur, taşma ölçülür', () => {
    const up = house(0, -1.2, 9, 8); expect(moves(ground0, up)).toEqual([]);
    const o = overhang(rooms(ground0, []), up, rooms(up, []), [0, 0]); expect(o.length).toBe(1); expect(o[0].by).toBeCloseTo(1.2, 1); expect(sideOf(o[0].n)).toBe('alt');
  });
  it('döndürülmüş binada da çalışır', () => {
    const c = Math.cos(0.5), s = Math.sin(0.5), turn = (m: Model): Model => ({ ...m, walls: m.walls.map(w => ({ ...w, a: [w.a[0] * c - w.a[1] * s, w.a[0] * s + w.a[1] * c] as Pt, b: [w.b[0] * c - w.b[1] * s, w.b[0] * s + w.b[1] * c] as Pt })) });
    const a = turn(ground0), b = turn(house(0, -0.2, 10, 8)), m = moves(a, b); expect(m.length).toBe(1); expect(m[0].by).toBeCloseTo(-0.2, 3); expect(moves(a, slide(b, m))).toEqual([]);
  });
  it('merdivensiz planlar birkaç santim farkla değil tam çakışır', () => {
    const up = house(50.03, 0.02, 60.03, 8.02); up.walls[4].a[0] = up.walls[4].b[0] = 54.03; up.walls[5].a[1] = up.walls[5].b[1] = 3.02;
    const o = align(ground0, up); expect(o[0]).toBeCloseTo(-50.03, 3); expect(o[1]).toBeCloseTo(-0.02, 3);
  });
  it('örneklerin üst katları taşmaz, küçük fark kalmaz', () => {
    for (const n of ['formdan_mimari_villa', 'ornek_mustakil_ev']) {
      const v = load(n), a = v.part(v.list.findIndex(p => levelOf(p.name) === 0)), b = v.part(v.list.findIndex(p => levelOf(p.name) === 1)), at = align(a, b);
      expect(moves(a, b, at), n).toEqual([]); expect(overhang(rooms(a, []), b, rooms(b, []), at), n).toEqual([]);
    }
  });
});
