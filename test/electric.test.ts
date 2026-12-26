import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { sceneFromDxf } from '../src/load.ts';
import { detect, guessRoles } from '../src/model/detect.ts';
import { circuits, gearOf, mount, wiring, LOOSE, WEAK } from '../src/model/electric.ts';
import { plans, rooms, type Label } from '../src/model/rooms.ts';
import { UNITS } from '../src/view/measure.ts';

const load = (f: string) => {
  const s = sceneFromDxf(readFileSync(`public/ornekler/${f}.dxf.txt`)), k = UNITS[s.units][1], m = detect(s, k, guessRoles(s, k)), labels: Label[] = s.texts.map(t => ({ text: t.lines[0], at: [t.m[4] * k, t.m[5] * k], size: Math.hypot(t.m[2], t.m[3]) * k })), w = wiring(s, k), fl = rooms(m, labels);
  return { m, w, fl, p: plans(m, labels).map(q => mount(w, m, fl, q.box)) };
};
const count = (p: { devices: { kind: string }[] }[]) => p.flatMap(q => q.devices).reduce((o: Record<string, number>, d) => { o[d.kind] = (o[d.kind] ?? 0) + 1; return o; }, {});

it('2+1 daire: lejant ve tek hat dışındaki bütün semboller, yazan yükseklikte ve duvar yüzünde', () => {
  const { m, p } = load('ornek_2plus1_daire'), c = count(p);
  expect(c).toEqual({ panel: 1, lamp: 9, socket: 23, ac: 3, switch: 8, sconce: 1, vent: 1 });
  for (const d of p[0].devices) {
    if (d.kind === 'lamp') { expect(d.h).toBe(p[0].top); continue; }
    const gap = Math.min(...m.walls.map(w => { const l = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]), x = d.p[0] - w.a[0], y = d.p[1] - w.a[1], u: [number, number] = [(w.b[0] - w.a[0]) / l, (w.b[1] - w.a[1]) / l], s = x * u[0] + y * u[1]; return s < -0.01 || s > l + 0.01 ? 9 : Math.abs(Math.abs(y * u[0] - x * u[1]) - w.t / 2); }));
    expect(gap, d.kind + d.at).toBeLessThan(1e-6); expect(Math.hypot(d.p[0] - d.at[0], d.p[1] - d.at[1])).toBeLessThan(0.6);
  }
  expect(new Set(p[0].devices.filter(d => d.kind === 'switch').map(d => d.h))).toEqual(new Set([1.1])); expect(p[0].devices.filter(d => d.kind === 'ac').every(d => d.h === 2.2 && /Klima/.test(d.label))).toBe(true);
});
it('müstakil ev: cihazlar katlara ayrılır, hatların linyesi bulunur', () => {
  const { p } = load('ornek_mustakil_ev'), c = count(p); expect(c).toMatchObject({ lamp: 21, sconce: 2, switch: 14, panel: 1, camera: 4, detector: 8, load: 6 }); expect(c.socket + c.ac).toBe(31);
  const all = p.flatMap(q => q.wires); expect(all.length).toBeGreaterThan(200); expect(all.filter(q => q.circuit === LOOSE).length / all.length).toBeLessThan(0.05);
  const names = circuits(p).map(q => q.name); expect(names.slice(0, 5)).toEqual(['L1', 'L2', 'L3', 'L4', 'L5']); expect(names).toContain('OY3'); expect(names).toContain(WEAK);
});
it('her linyenin hattı kendi cihazlarına ulaşır ve boyu çizimdekinden uzun değildir', () => {
  for (const f of ['ornek_2plus1_daire', 'ornek_3plus1_elektrik', 'ornek_mustakil_ev']) {
    const { w } = load(f), lone = w.marks.filter(m => m.circuit && m.circuit !== WEAK && !w.wires.some(q => q.circuit === m.circuit && [q.a, q.b].some(p => Math.hypot(p[0] - m.at[0], p[1] - m.at[1]) < 0.05))); expect(lone.map(m => `${m.kind} ${m.circuit} ${m.at}`), f).toEqual([]);
const L = (r: RegExp) => w.wires.filter(q => r.test(q.circuit)).reduce((t, q) => t + Math.hypot(q.a[0] - q.b[0], q.a[1] - q.b[1]), 0); // Beklenen boylar DXF çoklu çizgilerinden ayrıca hesaplandı.
    const want: Record<string, number[]> = { ornek_2plus1_daire: [68.23, 55.1, 53.76], ornek_3plus1_elektrik: [81.69, 68.19, 65.08] }; if (want[f]) [/^L/, /^P/, /^OP/].forEach((r, i) => expect(L(r)).toBeCloseTo(want[f][i], 1)); else expect(L(/./)).toBeCloseTo(143.43 + 89.99 + 72.89 + 73.95 + L(/^Zayıf/), 0);
  }
});
it('hatların köşeleri iki yönde de düzgün döner', () => {
  // Ters çizilen yay keskin açı yapar. Açı tam sıfırsa hat cihaza girip aynı yoldan döner, bu çizimde vardır.
  const { w } = load('ornek_2plus1_daire'), at = new Map<string, [number, number][]>(), key = (p: number[]) => p.map(v => v.toFixed(3)).join();
  for (const q of w.wires) for (const [p, o] of [[q.a, q.b], [q.b, q.a]]) { const l = Math.hypot(o[0] - p[0], o[1] - p[1]); if (l > 1e-4) at.set(key(p), [...(at.get(key(p)) ?? []), [(o[0] - p[0]) / l, (o[1] - p[1]) / l]]); }
  const joints = [...at.values()].filter(v => v.length === 2), sharp = joints.filter(([p, q]) => { const c = p[0] * q[0] + p[1] * q[1]; return c > 0.1 && c < 0.999; }); expect(joints.length).toBeGreaterThan(100); expect(sharp.length).toBe(0);
});
it('mimari planda tesisat yoktur, 3+1 elektrikte vardır', () => { expect(load('ornek_3plus1_mimari').p[0].devices).toEqual([]); expect(count(load('ornek_3plus1_elektrik').p)).toMatchObject({ lamp: 12, switch: 9, panel: 1 }); });
it('blok adları', () => { expect(['Duplex Outlet', 'ANAHTAR_VAVIEN', 'YANGIN_PANEL', 'ELK_TH_SIGORTA', 'Wall Light', 'KAPI_90'].map(gearOf)).toEqual(['socket', 'switch', 'firepanel', null, 'sconce', null]); });
