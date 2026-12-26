import { tidy } from '../src/model/tidy.ts';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { sceneFromDxf } from '../src/load.ts';
import { detect, guessRoles, type Model } from '../src/model/detect.ts';
import { furnish, kindOf, outline, type Item } from '../src/model/furniture.ts';
import { ground, resolve, solids, walk } from '../src/model/solid.ts';
import { inside } from '../src/scene/geom.ts';
import { UNITS } from '../src/view/measure.ts';

const load = (f: string) => { const s = sceneFromDxf(readFileSync(`public/ornekler/${f}.dxf.txt`)), k = UNITS[s.units][1], m = detect(s, k, guessRoles(s, k)); return { m, items: tidy(furnish(s, k, m), m) }; };

it('blok adından tür', () => {
  const t: [string, string | null | undefined][] = [['M_YATAK_160', 'bed'], ['LETTO_MATR', 'bed'], ['COMODINO', 'nightstand'], ['TAVOLINO', 'coffee'], ['TAVOLO_110', 'table'], ['M_ÇALIŞMA_MASASI', 'desk'], ['Çamaşır M.', 'washer'], ['Buzdolabı', 'fridge'], ['M_DOLAP_120', 'wardrobe'],
    ['LAVABO', 'basin'], ['LAVATRICE', 'washer'], ['WC', 'toilet'], ['DUŞ_90', 'shower'], ['Sofa-3 Seat', 'sofa'], ['Office Chair', 'chair'], ['A_KAPI_900', null], ['MERDIVEN', null], ['*U12', undefined], ['Bedroom door', null]];
  for (const [n, k] of t) expect(kindOf(n), n).toBe(k);
});

it('villa: her eşya duvarların dışında, sandalyeler masaya, dolaplar odaya bakar', () => {
  const { m, items } = load('formdan_mimari_villa'), n = (k: string) => items.filter(i => i.kind === k).length, S = solids({ ...m, items: [] });
  expect([n('bed'), n('sofa'), n('toilet'), n('basin'), n('car'), n('shower'), n('counter')]).toEqual([3, 1, 3, 3, 1, 2, 1]);
  expect(items.some(i => i.kind === 'other')).toBe(false);
  for (const i of items) if (i.kind !== 'car') expect(Math.hypot(...resolve(S, i.at, 0, 0.1).map((v, k) => v - i.at[k])), i.kind).toBeLessThan(0.01);
  const boards = items.filter(i => i.kind === 'table' || i.kind === 'desk');
  for (const c of items.filter(i => i.kind === 'chair')) expect(boards.some(b => inside(outline(b), c.at[0] + Math.cos(c.a) * 0.6, c.at[1] + Math.sin(c.a) * 0.6))).toBe(true);
  // Dolabın önünde duracak yer var, arkasında duvar.
  for (const w of items.filter(i => i.kind === 'wardrobe')) { const f = [Math.cos(w.a), Math.sin(w.a)], p: [number, number] = [w.at[0] + f[0] * 0.6, w.at[1] + f[1] * 0.6]; expect(resolve(S, p, 0)).toEqual(p); }
});

it('eşya yolu keser, üstüne zıplanır', () => {
  const bed: Item = { kind: 'bed', at: [0, 0], a: 0, w: 1.6, d: 2, h: 0.5 }, m: Model = { height: 2.8, walls: [], columns: [], single: false, items: [bed] }, S = solids(m);
  expect(walk(S, [0, -2], 0, 2, 0)[1]).toBeLessThan(-1);
  expect(walk(S, [0, -2], 0, 2, 0.5)[1]).toBeCloseTo(0);
  expect(ground(S, [0, 0], 0.5)).toBe(0.5); expect(ground(S, [0, 0], 0)).toBe(0); expect(ground(S, [0, 2], 0.5)).toBe(0);
  expect(inside(outline(bed), 0.95, 0)).toBe(true); expect(inside(outline(bed), 0, 0.95)).toBe(false);
});
