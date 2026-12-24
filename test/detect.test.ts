import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sceneFromDxf } from '../src/load.ts';
import { detect, guessRoles, type Model } from '../src/model/detect.ts';
import { plans, rooms, type Label } from '../src/model/rooms.ts';
import { solids, walk } from '../src/model/solid.ts';
import { UNITS } from '../src/view/measure.ts';

const run = (bytes: Uint8Array) => {
  const s = sceneFromDxf(bytes), k = UNITS[s.units][1], roles = guessRoles(s, k), m = detect(s, k, roles);
  const labels: Label[] = s.texts.flatMap(t => t.lines.slice(0, 1).map(x => ({ text: x, at: [t.m[4] * k, t.m[5] * k] as [number, number], size: Math.hypot(t.m[2], t.m[3]) * k })));
  return { s, m, roles, labels, f: rooms(m, labels), p: plans(m, labels) };
};
const kinds = (m: Model) => { const o = m.walls.flatMap(w => w.openings); return { door: o.filter(q => q.kind === 'door').length, window: o.filter(q => q.kind === 'window').length, gap: o.filter(q => q.kind === 'gap').length }; };
const report = (n: string, r: ReturnType<typeof run>) => process.env.R && process.stderr.write(`${n} duvar ${r.m.walls.length} tek ${r.m.single} ${JSON.stringify(kinds(r.m))} kolon ${r.m.columns.length} planlar ${JSON.stringify(r.p.map(p => [p.name, Math.round(p.length)]))} kalınlık ${[...new Set(r.m.walls.map(w => w.t.toFixed(2)))]} roller ${JSON.stringify(Object.fromEntries(Object.entries(r.roles).map(([a, b]) => [a, b.map(i => r.s.layers[i].name)])))}\n   ${r.f.rooms.map(q => q.name + ' ' + q.area.toFixed(2)).join(' | ')}\n`);

/** Örnek planlarda oda adının altında yazan alan, algılanan odanın alanıyla karşılaştırılır. */
describe('örnek planlar', () => {
  for (const [f, door, win] of [['ornek_3plus1_mimari', 7, 8], ['formdan_mimari_daire', 10, 9], ['formdan_mimari_villa', 15, 15], ['ornek_2plus1_daire', 6, 6], ['ornek_3plus1_elektrik', 7, 8] /* kapı yayları kırık çizgi */, ['ornek_mustakil_ev', 10, 10]] as const) it(f, () => {
    const r = run(readFileSync(`public/ornekler/${f}.dxf.txt`));
    report(f, r);
    expect(kinds(r.m)).toMatchObject({ door, window: win });
    if (f === 'ornek_3plus1_elektrik') expect(r.m.walls.filter(w => Math.abs(w.a[0] - w.b[0]) < 0.01).flatMap(w => w.openings.filter(o => o.kind === 'door')).length, 'giriş kapısı yan dış duvarda').toBe(1);
    // Karakter her kapıdan iki yöne de geçer, hiçbir pencereden geçemez.
    const S = solids(r.m);
    for (const w of r.m.walls) for (const o of w.openings) {
      const l = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]), d = [(w.b[0] - w.a[0]) / l, (w.b[1] - w.a[1]) / l], c = o.s + o.w / 2, n = w.t / 2 + 0.3;
      for (const k of [1, -1]) {
        const e = walk(S, [w.a[0] + d[0] * c - d[1] * n * k, w.a[1] + d[1] * c + d[0] * n * k], d[1] * 2 * n * k, -d[0] * 2 * n * k, 0), side = ((e[1] - w.a[1]) * d[0] - (e[0] - w.a[0]) * d[1]) * k;
        if (o.kind === 'window') expect(side).toBeGreaterThan(0); else expect(side).toBeLessThan(-w.t / 2);
      }
    }
    // Kapısız ya da penceresiz oda kalmaz. Penceresi olmayan oda yalnız iç koridordur.
    const touch = (kinds: string[]) => new Set(r.m.walls.flatMap(w => w.openings.filter(o => kinds.includes(o.kind)).flatMap(o => {
      const l = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]), d = [(w.b[0] - w.a[0]) / l, (w.b[1] - w.a[1]) / l], c = o.s + o.w / 2;
      return [1, -1].map(k => { const x = w.a[0] + d[0] * c - d[1] * (w.t / 2 + 0.1) * k, y = w.a[1] + d[1] * c + d[0] * (w.t / 2 + 0.1) * k; return r.f.rects.find(q => x >= q[0] && x < q[2] && y >= q[1] && y < q[3])?.[4] ?? -1; });
    })));
    const open = touch(['door', 'gap']), light = touch(['window']);
    expect(r.f.rooms.filter((q, i) => q.area > 1 && !open.has(i)).map(q => q.name), 'kapısız oda').toEqual([]);
    expect(r.f.rooms.filter((q, i) => q.area > 1 && !light.has(i) && !/KORIDOR|HOL|ADP/i.test(q.name)).map(q => q.name), 'penceresiz oda').toEqual([]);
  });
});

/** Elle kurulan, gerçek çizimlerdeki alışkanlıkları taklit eden plan: 8×5 m bina, 20 cm dış, 10 cm iç duvar, bir kapı, bir pencere. */
function plan(o: { unit: number; code: number; wall: string; rot?: number; door?: string; win?: string }): Uint8Array {
  const a = (o.rot ?? 0) * Math.PI / 180, q = (x: number, y: number) => [((x * Math.cos(a) - y * Math.sin(a)) / o.unit), ((x * Math.sin(a) + y * Math.cos(a)) / o.unit)];
  let e = '';
  const line = (l: string, x: number, y: number, z: number, w: number) => { const [p, r] = [q(x, y), q(z, w)]; e += `0\nLINE\n8\n${l}\n10\n${p[0]}\n20\n${p[1]}\n11\n${r[0]}\n21\n${r[1]}\n`; };
  const W = o.wall;
  // dış yüz; alt duvarda 2-3,5 m arası pencere
  line(W, 0, 0, 2, 0); line(W, 3.5, 0, 8, 0); line(W, 8, 0, 8, 5); line(W, 8, 5, 0, 5); line(W, 0, 5, 0, 0);
  line(W, 0.2, 0.2, 2, 0.2); line(W, 3.5, 0.2, 5, 0.2); line(W, 5.1, 0.2, 7.8, 0.2); line(W, 7.8, 0.2, 7.8, 4.8); line(W, 7.8, 4.8, 5.1, 4.8); line(W, 5, 4.8, 0.2, 4.8); line(W, 0.2, 4.8, 0.2, 0.2);
  line(W, 2, 0, 2, 0.2); line(W, 3.5, 0, 3.5, 0.2);
  // iç duvar x=5..5,1; y 1-1,9 arası kapı
  line(W, 5, 0.2, 5, 1); line(W, 5.1, 0.2, 5.1, 1); line(W, 5, 1.9, 5, 4.8); line(W, 5.1, 1.9, 5.1, 4.8); line(W, 5, 1, 5.1, 1); line(W, 5, 1.9, 5.1, 1.9);
  for (const y of [0, 0.1, 0.2]) line(o.win ?? 'PENCERE', 2, y, 3.5, y);
  line(o.door ?? 'KAPI', 5.1, 1, 6, 1);
  const c = q(5.1, 1); e += `0\nARC\n8\n${o.door ?? 'KAPI'}\n10\n${c[0]}\n20\n${c[1]}\n40\n${0.9 / o.unit}\n50\n${o.rot ?? 0}\n51\n${90 + (o.rot ?? 0)}\n`;
  return new TextEncoder().encode(`0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n${o.code}\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n${e}0\nENDSEC\n0\nEOF\n`);
}
describe('çift çizgili plan', () => {
  for (const [n, o] of Object.entries({
    'cm': { unit: 0.01, code: 5, wall: 'DUVAR' }, 'mm, 30° dönük': { unit: 0.001, code: 4, wall: 'A-WALL', rot: 30 },
    'katman adı ipucu vermiyor': { unit: 1, code: 6, wall: 'Layer1', door: 'Layer2', win: 'Layer3' },
  })) it(n, () => {
    const r = run(plan(o));
    report(n, r);
    expect(r.m.single).toBe(false);
    expect(kinds(r.m)).toEqual({ door: 1, window: 1, gap: 0 });
    expect(r.m.walls.length).toBe(5);
    expect(r.f.rooms.map(q => q.area).sort((a, b) => a - b).map(q => Math.round(q))).toEqual([12, 22]);
    const d = r.m.walls.flatMap(w => w.openings).find(q => q.kind === 'door')!;
    expect(d.w).toBeCloseTo(0.9, 2);
  });
});
