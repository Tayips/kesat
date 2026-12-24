import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { sceneFromDxf } from '../src/load.ts';
import { detect, guessRoles, type Model } from '../src/model/detect.ts';
import { mount, wiring } from '../src/model/electric.ts';
import { barriers, control, lights, RAYS, scan, sees } from '../src/model/light.ts';
import { plans, rooms, type Label } from '../src/model/rooms.ts';
import { build } from '../src/model/storeys.ts';
import { UNITS } from '../src/view/measure.ts';

const powers = (f: string) => {
  const s = sceneFromDxf(readFileSync(`public/ornekler/${f}.dxf.txt`)), k = UNITS[s.units][1], m = detect(s, k, guessRoles(s, k)), labels: Label[] = s.texts.map(t => ({ text: t.lines[0], at: [t.m[4] * k, t.m[5] * k], size: Math.hypot(t.m[2], t.m[3]) * k })), w = wiring(s, k), fl = rooms(m, labels);
  return plans(m, labels).map(q => mount(w, m, fl, q.box));
};
const table = (f: string) => powers(f).flatMap(p => [...control(p)].map(([s, g]) => `${s.room}>${g.map(q => `${q[0].room}${q.length}`).join('+')}`)).sort();
it('2+1: her anahtar kendi odasının lambasını yakar', () => expect(table('ornek_2plus1_daire')).toEqual(['Koridor>Banyo2', 'Koridor>Koridor3', 'Koridor>Koridor3', 'Koridor>Koridor3', 'Mutfak>Mutfak1', 'Salon>Salon1+Salon1', 'Yatak Odası>Yatak Odası1', 'Çocuk Odası>Çocuk Odası1']));
it('3+1 ve müstakil ev: hiçbir lamba anahtarsız kalmaz', () => {
  for (const f of ['ornek_3plus1_elektrik', 'ornek_mustakil_ev']) for (const p of powers(f)) { const c = control(p), fed = new Set([...c.values()].flat(2)); expect(c.size).toBe(p.devices.filter(d => d.kind === 'switch').length); expect(p.devices.filter(d => (d.kind === 'lamp' || d.kind === 'sconce') && !fed.has(d)).map(d => d.room)).toEqual([]); }
  expect(table('ornek_3plus1_elektrik')).toContain('Koridor>WC2');
});
it('lamba çizilmemiş planda her odaya, uzun koridora birkaç tane konur', () => {
  const s = sceneFromDxf(readFileSync('public/ornekler/ornek_3plus1_mimari.dxf.txt')), k = UNITS[s.units][1], m = detect(s, k, guessRoles(s, k)), fl = rooms(m, s.texts.map(t => ({ text: t.lines[0], at: [t.m[4] * k, t.m[5] * k], size: Math.hypot(t.m[2], t.m[3]) * k }))), L = lights(build([{ plan: 0, name: '', at: [0, 0], model: m, floor: fl } as never]));
  expect(fl.rooms.map((_, i) => L.filter(q => q.room === i).length).sort()).toEqual([1, 1, 1, 1, 1, 1, 3]);
});
it('ışık duvarda durur, açık kapıdan ve pencereden yüksekliği kadar geçer', () => {
  const o = { hinge: 0 as const, side: 1 as const }, m: Model = { height: 2.8, single: false, columns: [], walls: [{ a: [0, 0], b: [8, 0], t: 0.2, openings: [] }, { a: [8, 0], b: [8, 4], t: 0.2, openings: [{ kind: 'window', s: 1.5, w: 1, sill: 0.9, head: 2.1, ...o }] }, { a: [8, 4], b: [0, 4], t: 0.2, openings: [] }, { a: [0, 4], b: [0, 0], t: 0.2, openings: [] }, { a: [4, 0], b: [4, 4], t: 0.1, openings: [{ kind: 'door', s: 1.5, w: 1, sill: 0, head: 2.1, ...o }] }] };
  const f = build([{ plan: 0, name: '', at: [0, 0], model: m, floor: rooms(m, []) } as never]), L = lights(f); expect(L.length).toBe(2);
  const b = barriers(f, [{ at: [4, 1.5], z: 0 }]), q = { ...L[0], at: [2, 2] as [number, number] }, row = new Float32Array(RAYS * 4), see = (x: number, y: number, h: number, open = true) => { scan(b, q, () => open, row); return sees(row, q, [x, y], h); };
  expect([see(1, 1, 0), see(6, 2, 0), see(6, 2, 0, false), see(6, 0.5, 0), see(6, 2, 2.7), see(2, 5, 1)]).toEqual([true, true, false, false, false, false]);
  const r = { ...L[0], at: [6, 2] as [number, number] }; scan(b, r, () => false, row); expect([sees(row, r, [9, 2], 0), sees(row, r, [10.5, 2], 0), sees(row, r, [9, 3.8], 0)]).toEqual([false, true, false]);
});
