import { expect, it } from 'vitest';
import { opening, type Model } from '../src/model/detect.ts';
import { FURN, outline } from '../src/model/furniture.ts';
import { CATALOG, clash, fit, hitItem, make } from '../src/model/place.ts';
import { itemGroup, furnitureMats } from '../src/view/three.ts';

const all = CATALOG.flatMap(q => q[1]), get = (n: string) => make(all.find(q => q.name === n)!);
const wall = (a: [number, number], b: [number, number]) => ({ a, b, t: 0.1, openings: [] as ReturnType<typeof opening>[] });
const m = (): Model => ({ height: 2.8, single: false, columns: [], items: [], walls: [{ ...wall([0, 0], [5, 0]), openings: [opening('door', 3.5, 0.9)] }, wall([0, 4], [5, 4]), wall([0, 0], [0, 4]), wall([5, 0], [5, 4])] });
const box = (i: ReturnType<typeof get>) => { const p = outline(i); return [Math.min(...p.map(q => q[0])), Math.min(...p.map(q => q[1])), Math.max(...p.map(q => q[0])), Math.max(...p.map(q => q[1]))]; };

it('yatak yakın duvara sırtını yaslar, köşede iki duvara da girmez', () => {
  const b = fit(m(), get('Çift kişilik yatak'), [2.5, 2.9]); expect(Math.sin(b.a)).toBeCloseTo(-1, 6); expect(box(b)[3]).toBeCloseTo(3.945, 2);
  const c = box(fit(m(), get('Gardırop'), [0.3, 3.5])); expect(c[0]).toBeGreaterThanOrEqual(0.05); expect(c[3]).toBeLessThanOrEqual(3.95);
});
it('ortadaki masa olduğu yerde kalır, duvara giren dışarı itilir', () => {
  expect(fit(m(), get('Yemek masası'), [2.5, 2]).at).toEqual([2.5, 2]);
  expect(box(fit(m(), get('Yemek masası'), [0.5, 2]))[0]).toBeCloseTo(0.055, 2);
  const r = { ...get('Üçlü kanepe'), a: 0.6 }, q = fit(m(), r, [2.5, 3.6], false); expect(q.a).toBe(0.6); expect(box(q)[3]).toBeLessThanOrEqual(3.951);
});
it('kapı önü, başka eşya ve dar yer uyarılır; masanın sandalyesi uyarılmaz', () => {
  const r = m(), t = fit(r, get('Yemek masası'), [2, 2]); r.items!.push(t);
  expect(clash(r, fit(r, get('Gardırop'), [3.9, 0.4]))).toMatch(/Kapı/); expect(clash(r, fit(r, get('Koltuk'), [2.3, 2.2]))).toMatch(/çakış/);
  expect(clash(r, fit(r, get('Sandalye'), [2, 1.6]))).toBeNull(); expect(clash(r, t, 0)).toBeNull();
  const thin: Model = { ...m(), walls: [wall([0, 0], [5, 0]), wall([0, 1], [5, 1])] }; expect(clash(thin, fit(thin, get('Çift kişilik yatak'), [2, 0.5]))).toMatch(/sığmıyor/);
});
it('ışın eşyayı bulur', () => {
  const t = fit(m(), get('Yemek masası'), [2, 2]); expect(hitItem(t, [2, 2, 5], [0, 0, -1])).toBeCloseTo(4.25, 6); expect(hitItem(t, [4, 2, 5], [0, 0, -1])).toBe(Infinity);
});
it('listedeki her eşyanın 3B modeli ölçüsünde ve adı tanımlı', () => {
  const mats = furnitureMats();
  for (const q of all) { const g = itemGroup(make(q), mats), n = g.children.length; expect(n, q.name).toBeGreaterThan(0); expect(FURN[q.kind].h).toBeGreaterThan(0); }
  expect(new Set(all.map(q => q.name)).size).toBe(all.length);
});
