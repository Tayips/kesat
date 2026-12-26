import { expect, it } from 'vitest';
import type { Model } from '../src/model/detect.ts';
import { FURN, type Furn, type Item } from '../src/model/furniture.ts';
import { tangles, tidy } from '../src/model/tidy.ts';

const room: Model = { height: 2.8, single: false, columns: [], walls: [[0, 0, 6, 0], [6, 0, 6, 5], [6, 5, 0, 5], [0, 5, 0, 0]].map(([a, b, c, d]) => ({ a: [a, b], b: [c, d], t: 0.2, openings: [] })) };
const put = (kind: Furn, x: number, y: number, w: number, d: number, a = Math.PI / 2, more: Partial<Item> = {}): Item => ({ kind, at: [x, y], a, w, d, h: FURN[kind].h, ...more });
const of = (l: Item[], k: Furn) => l.filter(q => q.kind === k);

it('tezgâhın ucundaki buzdolabı: tezgâh dolabın yanında biter, dolap duvara dayanır', () => {
  const mark = { x: -1, y: 0, w: 0.4, d: 0.4, round: false }, r = tidy([put('fridge', 0.5, 0.45, 0.5, 0.5), put('counter', 2.1, 0.4, 3.8, 0.6, Math.PI / 2, { marks: [mark] }), put('stove', 2, 0.45, 0.5, 0.5, Math.PI / 2, { on: true })], room), [c] = of(r, 'counter'), [f] = of(r, 'fridge');
  expect(r.length).toBe(3); expect(tangles(r, 0.001)).toEqual([]); expect(c.at[0] - c.w / 2).toBeCloseTo(0.75); expect(c.at[0] + c.w / 2).toBeCloseTo(4);
  expect([f.at[0], f.at[1] - f.d / 2, f.w]).toEqual([expect.closeTo(0.5), expect.closeTo(0.1), expect.closeTo(0.5)]); expect(f.h).toBe(1.85);
  expect(c.at[0] + Math.sin(c.a) * c.marks![0].x, 'evye gözü yerinde kalır').toBeCloseTo(1.1);
});
it('ortadaki buzdolabı tezgâhı ikiye böler, dört yönde de', () => {
  for (const a of [0, 1, 2, 3, 0.4].map(q => q * Math.PI / 2)) { const r = tidy([put('counter', 3, 2.5, 3, 0.6, a), put('fridge', 3, 2.5, 0.7, 0.7, a)], room); expect(of(r, 'counter').map(q => q.w)).toEqual([expect.closeTo(1.15), expect.closeTo(1.15)]); expect(tangles(r, 0.001)).toEqual([]); }
});
it('L mutfakta köşede çakışan tezgâhların kısası kesilir', () => {
  const r = tidy([put('counter', 0.4, 1.1, 2, 0.6, 0), put('counter', 1.6, 0.4, 3, 0.6)], room); expect(of(r, 'counter').map(q => +q.w.toFixed(2)).sort()).toEqual([1.4, 3]); expect(tangles(r, 0.001)).toEqual([]);
});
it('az değen eşyalar aralanır, çift çizilen teke iner', () => {
  const r = tidy([put('chair', 3, 2, 0.44, 0.44), put('chair', 3.37, 2, 0.44, 0.44), put('bed', 1, 4, 1.6, 1.8), put('bed', 1, 4, 1.6, 1.8)], room);
  expect(of(r, 'chair').length).toBe(2); expect(of(r, 'bed').length).toBe(1); expect(tangles(r, 0.001)).toEqual([]);
});
it('masaya giren sandalye, tezgâha oturan evye ve kullanıcının eşyası değişmez', () => {
  const l = [put('table', 3, 2.5, 1.6, 0.9), put('chair', 3, 2, 0.45, 0.5), put('counter', 2, 0.4, 2, 0.6), put('sink', 2, 0.4, 0.8, 0.5, Math.PI / 2, { on: true })];
  expect(tidy(l, room).map(q => [q.kind, q.w, ...q.at]).sort()).toEqual(l.map(q => [q.kind, q.w, ...q.at]).sort());
  const own = [put('counter', 2, 0.4, 2, 0.6, Math.PI / 2, { own: true }), put('fridge', 2, 0.4, 0.6, 0.6, Math.PI / 2, { own: true })]; expect(of(tidy(own, room), 'counter')[0].w).toBe(2);
  expect(tangles([put('bed', 2, 2, 1.6, 2), put('wardrobe', 2, 2, 1.8, 0.6)]).length).toBe(1);
});
