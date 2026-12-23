import { expect, it } from 'vitest';
import { opening, type Model } from '../src/model/detect.ts';
import { BODY, clearance, ray, resolve, solids, walk } from '../src/model/solid.ts';

// 4×4 m oda; alt duvarda x=1-1,9 kapı, üst duvarda x=1-2 pencere, ortada kolon
const door = opening('door', 1, 0.9), win = opening('window', 1, 1);
const m: Model = { height: 2.8, single: false, walls: [
  { a: [0, 0], b: [4, 0], t: 0.1, openings: [door] }, { a: [0, 4], b: [4, 4], t: 0.1, openings: [win] },
  { a: [0, 0], b: [0, 4], t: 0.1, openings: [] }, { a: [4, 0], b: [4, 4], t: 0.1, openings: [] }], columns: [{ pts: [[2.8, 2.8], [3.2, 2.8], [3.2, 3.2], [2.8, 3.2]] }] };
const s = solids(m), R = BODY.radius;

it('koşarken duvardan geçmez, boyunca kayar', () => {
  const p = walk(s, [3, 1], 1, -20, 0);
  expect(p[1]).toBeCloseTo(0.05 + R, 3);
  expect(p[0]).toBeCloseTo(4 - 0.05 - R, 1);
});
it('kapıdan geçer, pencereden geçmez', () => {
  expect(walk(s, [1.45, 1], 0, -3, 0)[1]).toBeCloseTo(-2, 5);
  expect(walk(s, [1.5, 3], 0, 3, 0)[1]).toBeCloseTo(4 - 0.05 - R, 3);
});
it('kapının üst kotu boydan alçaksa geçilmez', () => {
  door.head = 1.6; const low = solids(m); door.head = 2.1;
  expect(walk(low, [1.45, 1], 0, -3, 0)[1]).toBeCloseTo(0.05 + R, 3);
});
it('kolonun içinden ve duvarın içinden dışarı itilir', () => {
  const p = resolve(s, [3.05, 3], 0); expect(Math.max(Math.abs(p[0] - 3), Math.abs(p[1] - 3))).toBeGreaterThanOrEqual(0.2 + R - 1e-6);
  expect(Math.abs(resolve(s, [0.01, 2], 0)[0])).toBeCloseTo(0.05 + R, 6);
});
it('ışın duvarda durur, kapı üstündeki lentoyu görür', () => {
  expect(ray(s, [2, 2, 1], [-1, 0, 0], 10)).toBeCloseTo(1.95, 6);
  expect(ray(s, [1.45, 2, 1], [0, -1, 0], 10)).toBe(10);
  expect(ray(s, [1.45, 2, 2.4], [0, -1, 0], 10)).toBeCloseTo(1.95, 6);
});
it('kapı aralığında geçiş genişliğini verir', () => expect(clearance(s, [1.45, 0])).toBeCloseTo(0.9, 2));
