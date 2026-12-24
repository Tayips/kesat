import * as T from 'three';
import { circuitColor, type Device } from '../model/electric.ts';
import type { Storey } from '../model/storeys.ts';
import type { Pt } from '../scene/geom.ts';

const MATS = { plastic: [0xf7f7f5, 0.4], grey: [0xc3c8cf, 0.5], dark: [0x262b35, 0.5], red: [0xd23a30, 0.5], glow: [0xfff1c4, 0.6], dim: [0xece8dc, 0.6], shade: [0xf7f3e8, 0.6], brass: [0xb08d4f, 0.35], blue: [0x3aa0e0, 0.5] } as const;
type M = keyof typeof MATS;
/** Tek ağda toplanan kutu ve silindirler. */
class Bag {
  pos: number[] = [];
  private quad(a: number[], b: number[], c: number[], d: number[]) { this.pos.push(...a, ...b, ...c, ...a, ...c, ...d); }
  prism(base: Pt[], z0: number, z1: number) { const n = base.length, v = (i: number, z: number) => [base[i % n][0], z, -base[i % n][1]]; for (let i = 0; i < n; i++) this.quad(v(i, z0), v(i + 1, z0), v(i + 1, z1), v(i, z1)); for (let i = 2; i < n; i++) this.pos.push(...v(0, z1), ...v(i - 1, z1), ...v(i, z1), ...v(0, z0), ...v(i, z0), ...v(i - 1, z0)); }
  /** Yatay a-b arasında kare kesitli boru. */
  tube(a: Pt, b: Pt, z: number, r: number) { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 1e-4) return; const x: Pt = [(b[0] - a[0]) / l * r, (b[1] - a[1]) / l * r], n: Pt = [-x[1], x[0]]; this.prism([[a[0] - x[0] - n[0], a[1] - x[1] - n[1]], [b[0] + x[0] - n[0], b[1] + x[1] - n[1]], [b[0] + x[0] + n[0], b[1] + x[1] + n[1]], [a[0] - x[0] + n[0], a[1] - x[1] + n[1]]], z - r, z + r); }
  mesh(m: T.Material) { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(this.pos, 3)); g.computeVertexNormals(); return new T.Mesh(g, m); }
}
export interface PowerView { on: boolean; lines: boolean; only: string | null }
type Lit = (d: Device, f: Storey) => boolean;

/** Cihazları duvar yüzünde, hatları tavan altında kurar. only: yalnız o linye. */
export class PowerMesh {
  readonly group = new T.Group(); private mats = Object.fromEntries(Object.entries(MATS).map(([k, [c, r]]) => [k, new T.MeshStandardMaterial({ color: c, roughness: r, ...(k === 'glow' ? { emissive: 0xffd98a, emissiveIntensity: 1 } : k === 'shade' ? { emissive: 0xffcf8f, emissiveIntensity: 0.45 } : {}) })])) as unknown as Record<M, T.MeshStandardMaterial>;
  private wire = new Map<string, T.MeshBasicMaterial>();
  build(list: Storey[], v: PowerView, lit: Lit, extra: { f: Storey; d: Device }[]) {
    this.group.traverse(o => { if (o instanceof T.Mesh) (o.geometry as T.BufferGeometry).dispose(); }); this.group.clear(); if (!v.on) return;
    for (const f of list) {
      const own = extra.filter(q => q.f === f).map(q => q.d), p = f.power?.devices.length ? f.power : own.length ? { devices: own, wires: [], top: 0 } : null; if (!p) continue;
      const g = new T.Group(), bags = new Map<M, Bag>(), lines = new Map<string, Bag>(), bag = (m: M) => { let b = bags.get(m); if (!b) bags.set(m, b = new Bag()); return b; }, line = (c: string) => { let b = lines.get(c); if (!b) lines.set(c, b = new Bag()); return b; };
      g.position.set(f.at[0], f.z, -f.at[1]);
      for (const d of p.devices) if (!v.only || d.circuit === v.only || d.kind === 'panel') gear(d, bag, lit(d, f) ? 'glow' : 'dim');
      if (v.lines) {
        // Aynı yoldan giden linyeler üst üste binmesin diye her biri biraz farklı kottadır.
        const names = [...new Set(p.wires.map(w => w.circuit))].sort(), zOf = (c: string) => p.top - 0.02 - names.indexOf(c) * 0.012;
        for (const w of p.wires) if (!v.only || w.circuit === v.only) line(w.circuit).tube(w.a, w.b, zOf(w.circuit), 0.011);
        for (const d of p.devices) if (d.p !== d.at && d.circuit && names.includes(d.circuit) && (!v.only || d.circuit === v.only)) { const c = Math.cos(d.a) * 0.012, s = Math.sin(d.a) * 0.012, x = d.p[0] + c, y = d.p[1] + s, r = 0.011, z = zOf(d.circuit); if (z > d.h) line(d.circuit).prism([[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r]], d.h, z); }
      }
      for (const [m, b] of bags) { const o = b.mesh(this.mats[m]); o.castShadow = m !== 'glow' && m !== 'dim'; g.add(o); }
      for (const [c, b] of lines) { let m = this.wire.get(c); if (!m) this.wire.set(c, m = new T.MeshBasicMaterial({ color: circuitColor(c) })); g.add(b.mesh(m)); }
      this.group.add(g);
    }
  }
}

/** Cihazın modeli: x duvar boyunca, y odaya doğru, z cihazın ortasından yukarı. */
function gear(d: Device, bag: (m: M) => Bag, bulb: M) {
  const c = Math.cos(d.a), s = Math.sin(d.a), at = (x: number, y: number): Pt => [d.p[0] + s * x + c * y, d.p[1] - c * x + s * y];
  const box = (m: M, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => bag(m).prism([at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)], d.h + z0, d.h + z1);
  const cyl = (m: M, r: number, z0: number, z1: number, y = 0, x = 0) => bag(m).prism(Array.from({ length: 20 }, (_, i) => at(x + Math.cos(i * Math.PI / 10) * r, y + Math.sin(i * Math.PI / 10) * r)), d.h + z0, d.h + z1);
  switch (d.kind) {
    case 'socket': case 'data': box('plastic', -0.045, 0.045, 0, 0.012, -0.045, 0.045); box(d.kind === 'data' ? 'blue' : 'grey', -0.03, 0.03, 0.012, 0.015, -0.03, 0.03); if (d.kind === 'data') box('dark', -0.012, 0.012, 0.015, 0.017, -0.01, 0.01); else for (const x of [-0.013, 0.013]) box('dark', x - 0.005, x + 0.005, 0.015, 0.017, -0.005, 0.005); break;
    case 'switch': box('plastic', -0.045, 0.045, 0, 0.012, -0.045, 0.045); for (let i = 0; i < d.gangs; i++) { const w = 0.066 / d.gangs, x = -0.033 + i * w; box('grey', x + 0.002, x + w - 0.002, 0.012, 0.02, -0.033, 0.033); } break;
    case 'lamp': cyl('brass', 0.05, -0.02, 0.03); cyl('dark', 0.005, -0.32, -0.02); cyl(bulb === 'glow' ? 'shade' : 'plastic', 0.17, -0.46, -0.34); cyl(bulb, 0.145, -0.475, -0.46); cyl('brass', 0.03, -0.34, -0.31); break;
    case 'sconce': box('brass', -0.04, 0.04, 0, 0.03, -0.07, 0.07); cyl(bulb, 0.065, -0.08, 0.1, 0.1); break;
    case 'panel': box('grey', -0.2, 0.2, 0, 0.05, -0.28, 0.28); box('plastic', -0.18, 0.18, 0.05, 0.06, -0.26, 0.26); box('dark', -0.14, 0.14, 0.06, 0.064, 0.02, 0.09); box('dark', -0.14, 0.14, 0.06, 0.064, -0.13, -0.06); break;
    case 'vent': box('plastic', -0.1, 0.1, 0, 0.04, -0.1, 0.1); for (let i = 0; i < 4; i++) box('dark', -0.07, 0.07, 0.04, 0.043, -0.066 + i * 0.04, -0.054 + i * 0.04); break;
    case 'load': box('grey', -0.16, 0.16, 0, 0.12, -0.22, 0.22); box('dark', -0.1, 0.1, 0.12, 0.124, 0.04, 0.14); box('red', -0.02, 0.02, 0.12, 0.13, -0.1, -0.06); break;
    case 'wifi': cyl('plastic', 0.1, -0.035, 0.03); cyl('blue', 0.02, -0.04, -0.035); break;
    case 'detector': cyl('plastic', 0.055, -0.04, 0.03); cyl('red', 0.01, -0.044, -0.04, 0.03); break;
    case 'rack': box('dark', -0.3, 0.3, 0, 0.4, -0.3, 0.3); for (let i = 0; i < 4; i++) box('blue', -0.24, 0.24, 0.4, 0.404, -0.2 + i * 0.12, -0.18 + i * 0.12); break;
    case 'camera': box('plastic', -0.03, 0.03, 0, 0.06, -0.02, 0.05); box('plastic', -0.035, 0.035, 0.06, 0.24, -0.04, 0.03); box('dark', -0.025, 0.025, 0.24, 0.245, -0.03, 0.02); break;
    case 'intercom': box('plastic', -0.09, 0.09, 0, 0.025, -0.11, 0.11); box('dark', -0.07, 0.07, 0.025, 0.028, -0.01, 0.09); break;
    case 'button': box('red', -0.045, 0.045, 0, 0.045, -0.045, 0.045); box('plastic', -0.025, 0.025, 0.045, 0.048, -0.025, 0.025); break;
    case 'siren': box('red', -0.07, 0.07, 0, 0.07, -0.05, 0.05); break;
    case 'firepanel': box('red', -0.16, 0.16, 0, 0.08, -0.13, 0.13); box('dark', -0.1, 0.06, 0.08, 0.084, 0, 0.09); break;
    case 'ac': box('plastic', -0.42, 0.42, 0, 0.2, -0.14, 0.14); box('grey', -0.38, 0.38, 0.2, 0.204, -0.12, -0.08); break;
  }
}
