import { expect, it } from 'vitest';
import type { Model } from '../src/model/detect.ts';
import { clip, facing, facingEnd, finishes, floorFor, locator, OUT, pointIn, setFinish } from '../src/model/finish.ts';
import { rooms } from '../src/model/rooms.ts';
import { build } from '../src/model/storeys.ts';
import { modelMeshes } from '../src/view/three.ts';

// 8×4 m, x=4'te bölünmüş iki oda; alt ve üst duvarlar iki odaya birden bakar
const wall = (a: [number, number], b: [number, number]) => ({ a, b, t: 0.1, openings: [] });
const make = (): Model => ({ height: 2.8, single: false, columns: [], walls: [wall([-0.05, 0], [8.05, 0]), wall([-0.05, 4], [8.05, 4]), wall([0, -0.05], [0, 4.05]), wall([8, -0.05], [8, 4.05]), wall([4, -0.05], [4, 4.05])] });
const labels = [{ text: 'Salon', at: [2, 2] as [number, number], size: 0.2 }, { text: 'Banyo', at: [6, 2] as [number, number], size: 0.2 }, { text: 'ADP', at: [6, 1] as [number, number], size: 0.4 }];
const area = (p: number[]) => { let s = 0; for (let i = 0; i < p.length; i += 9) { const [a, b, c, d, e, f, g, h, k] = p.slice(i, i + 9), u = [d - a, e - b, f - c], v = [g - a, h - b, k - c]; s += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2; } return s; };

it('uzun duvarın iki yüzünü odalara böler', () => {
  const m = make(), at = locator(rooms(m, labels)), f = facing(m.walls[0], 1, at);
  expect(f.map(q => q.room)).toEqual([OUT, at([2, 2]), at([6, 2]), OUT]); expect(f[0].s1).toBeLessThan(0.1); expect(f[1].s1).toBeCloseTo(4.05, 1); expect(f[2].s1).toBeGreaterThan(8); expect(f[3].s1).toBeCloseTo(8.1, 6);
  expect(facing(m.walls[0], -1, at)).toEqual([{ s0: 0, s1: expect.closeTo(8.1, 6), room: OUT }]);
  expect(facingEnd(m.walls[4], 0, at)).toBe(OUT);
});
it('boya yalnız o odanın duvarlarına gelir, toplam yüzey değişmez', () => {
  const m = make(), f = rooms(m, labels), draw = (facade?: string) => modelMeshes(build([{ plan: 0, name: '', level: 0, model: m, floor: f, at: [0, 0] }]).map(s => ({ ...s, facade })));
  const before = area(draw().mesh.wall.pos); expect(draw().walls.size).toBe(0);
  setFinish(m, f, [locator(f)([2, 2])], 'wall', '#b9c7ab');
  const b = draw('#33507c'), green = area(b.walls.get('#b9c7ab')!.pos), blue = area(b.walls.get('#33507c')!.pos);
  expect(green).toBeGreaterThan(2 * (3.9 + 3.9) * 2.8 - 0.01); expect(green).toBeLessThan(2 * (4.1 + 4.1) * 2.8);
  expect(green + blue + area(b.mesh.wall.pos)).toBeCloseTo(before, 4);
});
it('zemin varsayılanı oda adından gelir, seçim duvar taşınınca odada kalır, geri alınınca silinir', () => {
  const m = make(), f = rooms(m, labels), wet = f.rooms.findIndex(r => r.name === 'Banyo'), dry = f.rooms.findIndex(r => r.name === 'Salon');
  expect([floorFor('Banyo'), floorFor('Yatak Odası 1'), floorFor('GARAJ'), floorFor('Çamaşır')]).toEqual(['bej', 'mese', 'beton', 'bej']);
  setFinish(m, f, [wet, dry], 'floor', 'mermer'); setFinish(m, f, [wet], 'wall', 'karo');
  m.walls[4] = wall([3, -0.05], [3, 4.05]); const g = rooms(m, labels), got = finishes(m, locator(g));
  expect(got.get(g.rooms.findIndex(r => r.name === 'Banyo'))).toMatchObject({ floor: 'mermer', wall: 'karo' }); expect(got.size).toBe(2);
  setFinish(m, g, g.rooms.map((_, i) => i), 'floor', null); expect(m.finish).toHaveLength(1); expect(m.finish![0].floor).toBeUndefined();
  expect(locator(g)(pointIn(g, 0)!)).toBe(0);
});
it('üçgeni sınırdan keser', () => { expect(clip([[0, 0], [2, 0], [0, 2]], 0, 1)).toHaveLength(4); expect(clip([[0, 0], [2, 0], [0, 2]], 3, 4)).toEqual([]); });
