import { readFileSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { sceneFromDxf } from '../src/load.ts';
import { billbook } from '../src/model/billbook.ts';
import { detect, guessRoles, type Model } from '../src/model/detect.ts';
import { mount, wiring } from '../src/model/electric.ts';
import { plans, rooms, type Label } from '../src/model/rooms.ts';
import { build } from '../src/model/storeys.ts';
import { bill } from '../src/model/takeoff.ts';
import { UNITS } from '../src/view/measure.ts';
import { crc32, workbook } from '../src/xlsx.ts';

const o = { hinge: 0 as const, side: 1 as const };
/** 8,2 × 4,2 m dıştan dışa, 20 cm dış ve 10 cm iç duvarlı iki oda; a: döndürme. */
const house = (a: number) => {
  const r = ([x, y]: [number, number]): [number, number] => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
  const m: Model = { height: 2.85, single: false, columns: [], walls: [{ a: [-0.1, 0], b: [8.1, 0], t: 0.2, openings: [] }, { a: [8, 0], b: [8, 4], t: 0.2, openings: [{ kind: 'window', s: 1.5, w: 1, sill: 0.9, head: 2.1, ...o }] }, { a: [8.1, 4], b: [-0.1, 4], t: 0.2, openings: [] }, { a: [0, 4], b: [0, 0], t: 0.2, openings: [] }, { a: [4, 0], b: [4, 4], t: 0.1, openings: [{ kind: 'door', s: 1.5, w: 0.9, sill: 0, head: 2.1, ...o }] }].map(w => ({ ...w, a: r(w.a as [number, number]), b: r(w.b as [number, number]) })) as Model['walls'] };
  return bill(build([{ plan: 0, name: '', level: 0, at: [0, 0], model: m, floor: rooms(m, [{ text: 'Salon', at: r([2, 2]), size: 0.2 }, { text: 'Banyo', at: r([6, 2]), size: 0.2 }]) }])[0], 'Zemin');
};
it('elle hesaplanan ev, düz ve 17 derece dönük', () => {
  for (const [b, tol] of [[house(0), 4], [house(0.3), 1]] as const) {
    const [s, w] = ['Salon', 'Banyo'].map(n => b.rooms.find(r => r.name === n)!);
    expect(s.floor).toBeCloseTo(3.85 * 3.8, tol); expect(s.around).toBeCloseTo(15.3, tol); expect(s.gross).toBeCloseTo(15.3 * 2.7, tol); expect(s.holes).toBeCloseTo(1.89, 6); expect(s.skirting).toBeCloseTo(14.4, tol);
    expect(w.holes).toBeCloseTo(1.89 + 1.2, 6); expect(w.skirting).toBe(0); expect(b.total).toBeCloseTo(8.2 * 4.2, tol); expect(b.facade.around).toBeCloseTo(24.8, tol); expect(b.facade.holes).toBeCloseTo(1.2, 6);
    expect(b.walls.map(q => [q.t, Math.round(q.length * 10) / 10])).toEqual([[0.2, 24], [0.1, 3.8]]); expect(b.opens.map(q => [q.kind, q.outside, q.n])).toEqual([['door', false, 1], ['window', true, 1]]);
  }
});
const bills = (f: string) => {
  const s = sceneFromDxf(readFileSync(`public/ornekler/${f}.dxf.txt`)), k = UNITS[s.units][1], m = detect(s, k, guessRoles(s, k)), labels: Label[] = s.texts.map(t => ({ text: t.lines[0], at: [t.m[4] * k, t.m[5] * k], size: Math.hypot(t.m[2], t.m[3]) * k })), w = wiring(s, k), fl = rooms(m, labels);
  const f0 = build([{ plan: 0, name: f, level: 0, at: [0, 0], model: m, floor: fl }])[0]; f0.power = mount(w, m, fl, plans(m, labels)[0].box); return bill(f0, f);
};
it('2+1 elektrik: odalar, cihazlar ve hatlar', () => {
  const b = bills('ornek_2plus1_daire'), n = (r: RegExp) => b.gear.filter(g => r.test(g.name)).length;
  expect([n(/^Tavan/), n(/^Priz$/), n(/Klima/), n(/Adi/), n(/Vaviyen/), n(/Kruvaze/), n(/Komüt/)]).toEqual([9, 18, 3, 4, 2, 1, 1]); expect(b.rooms.length).toBe(6); expect(b.rooms[0].name).toMatch(/salon/i);
  const c = b.cables.find(q => q.name === 'OP5')!; expect(c.flat).toBeGreaterThan(5); expect(c.drop).toBeGreaterThan(0.5); expect(c.drop).toBeLessThan(3); expect(b.cables.reduce((s, q) => s + q.flat, 0)).toBeLessThan(250);
});
it('Excel dosyası geçerli bir zip, formüller doğru sayfaları gösterir', () => {
  const S = billbook('Deneme & "proje"', '26.12.2026', [bills('ornek_2plus1_daire')]), z = workbook(S); if (process.env.METRAJ) for (const f of ['ornek_2plus1_daire', 'ornek_3plus1_elektrik', 'formdan_mimari_villa']) writeFileSync(`${process.env.METRAJ}/${f}.xlsx`, workbook(billbook(f, '26.12.2026', [bills(f)])));
  expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926); expect([z[0], z[1], z.at(-22), z.at(-21)]).toEqual([0x50, 0x4b, 0x50, 0x4b]); expect(S.map(s => s.name)).toEqual(['Keşif', 'Odalar', 'Duvarlar', 'Dış cephe', 'Kapı ve pencere', 'Elektrik', 'Kablolar', ...(S.length > 7 ? ['Eşyalar'] : [])]);
  for (const s of S) for (const r of s.rows) for (const c of r) for (const q of c?.f?.matchAll(/'([^']+)'!/g) ?? []) expect(S.some(x => x.name === q[1])).toBe(true);
});
