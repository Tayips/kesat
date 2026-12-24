import * as T from 'three';
import type { Pt } from '../scene/geom.ts';
import { barriers, control, deviceKey, FAR, isLight, lights, RAYS, scan, type Barriers, type Light } from '../model/light.ts';
import type { Device } from '../model/electric.ts';
import { locator } from '../model/finish.ts';
import type { Storey } from '../model/storeys.ts';

/** Aynı anda hesaplanan lamba sayısı; fazlası varsa bakılan yere yakın olanlar seçilir. */
const MAX = 32;
/** Birlikte yanan lambalar. */
export interface Group { name: string; keys: string[] }

/** Lambaların durumu ve ışığı. Işık, bütün malzemelerin gölgelendiricisine eklenir. */
export class Lamps {
  all: Light[] = []; private lit = new Set<string>(); private b: Barriers = { slabs: [], posts: [] }; private list: Storey[] = []; private rooms: ((p: Pt) => number)[] = []; private wired = new Map<string, Group[]>(); private fed = new Set<string>(); private stands: { key: string; plan: number; level: number; at: Pt; room: number; d: Device }[] = [];
  private data = new Float32Array(MAX * RAYS * 4); private tex = new T.DataTexture(this.data, RAYS, MAX, T.RGBAFormat, T.FloatType); private slots: Light[] = [];
  private u = { lampCount: { value: 0 }, lampAt: { value: Array.from({ length: MAX }, () => new T.Vector4()) }, lampIn: { value: Array.from({ length: MAX }, () => new T.Vector2()) }, lampRays: { value: this.tex } };
  private open: boolean[] = []; private done = new WeakSet<T.Material>();

  load(list: Storey[], leaves: { at: Pt; z: number }[]) {
    this.list = list; this.all = lights(list); this.b = barriers(list, leaves); this.open = leaves.map(() => true); this.rooms = list.map(f => locator(f.floor)); this.wired.clear(); this.fed.clear(); this.stands = [];
    list.forEach((f, level) => { if (!f.power) return; for (const [s, g] of control(f.power)) {
      const key = deviceKey(f.plan, s); this.stands.push({ key, plan: f.plan, level, at: [s.p[0] + f.at[0], s.p[1] + f.at[1]], room: s.place, d: s });
      this.wired.set(key, g.map((q, i) => ({ name: `${q[0].room || 'Oda'}${g.length > 1 ? ` ${i + 1}. ışık` : ' ışığı'}`, keys: q.map(d => deviceKey(f.plan, d)) }))); for (const d of g.flat()) this.fed.add(deviceKey(f.plan, d));
    } });
    this.pack();
  }
  isOn(keys: string[]) { return keys.some(k => this.lit.has(k)); }
  get any() { return this.lit.size > 0; }
  toggle(keys: string[]) { const on = !this.isOn(keys); for (const k of keys) if (on) this.lit.add(k); else this.lit.delete(k); this.pack(); }
  every(on: boolean) { this.lit = new Set(on ? this.all.map(q => q.key) : []); this.pack(); }
  /** Cihazın yaktığı ya da birlikte yandığı lambalar. */
  of(plan: number, d: Device): Group[] {
    const key = deviceKey(plan, d); if (d.kind === 'switch') return this.wired.get(key) ?? []; if (!isLight(d)) return [];
    const g = [...this.wired.values()].flat().find(q => q.keys.includes(key)); return [g ?? { name: `${d.room || 'Oda'} ışığı`, keys: [key] }];
  }
  /** Gezerken elin yetiştiği anahtar; odanın lambasını yakan anahtar çizimde yoksa odanın kendisi. */
  near(p: Pt, z: number): { groups: Group[]; at: Pt | null } {
    let level = 0; this.list.forEach((f, i) => { if (f.z <= z + 0.35) level = i; }); const f = this.list[level]; if (!f) return { groups: [], at: null };
    const room = this.rooms[level]([p[0] - f.at[0], p[1] - f.at[1]]); let best = 1.5, got: Lamps['stands'][number] | null = null;
    for (const s of this.stands) { if (s.level !== level || (room >= 0 && s.room !== room)) continue; const e = Math.hypot(s.at[0] - p[0], s.at[1] - p[1]); if (e < best) { best = e; got = s; } }
    if (got) return { groups: this.wired.get(got.key)!, at: got.at };
    const keys = this.all.filter(q => q.level === level && q.room === room && room >= 0 && !this.fed.has(q.key)).map(q => q.key); return { groups: keys.length ? [{ name: `${f.floor.rooms[room].name || 'Oda'} ışığı`, keys }] : [], at: null };
  }
  private isOpen = (i: number) => this.open[i];
  /** Kapı açılıp kapanınca çevresindeki lambalar yeniden taranır. */
  door(i: number, open: boolean, at: Pt): boolean {
    if (this.open[i] === open) return false; this.open[i] = open; let any = false;
    this.slots.forEach((q, n) => { if (Math.hypot(q.at[0] - at[0], q.at[1] - at[1]) < 14) { scan(this.b, q, this.isOpen, this.data, n * RAYS * 4); any = true; } }); if (any) this.tex.needsUpdate = true; return any;
  }
  private eye: Pt = [0, 0];
  /** Lamba çoksa yakındakiler öne alınır. */
  focus(p: Pt) { if (this.lit.size <= MAX || Math.hypot(p[0] - this.eye[0], p[1] - this.eye[1]) < 2) return; this.eye = p; this.pack(); }
  private pack() {
    const far = (q: Light) => Math.hypot(q.at[0] - this.eye[0], q.at[1] - this.eye[1]); let on = this.all.filter(q => this.lit.has(q.key)); if (on.length > MAX) on = on.sort((a, b) => far(a) - far(b)).slice(0, MAX);
    this.slots = on; this.u.lampCount.value = on.length;
    on.forEach((q, i) => { scan(this.b, q, this.isOpen, this.data, i * RAYS * 4); this.u.lampAt.value[i].set(q.at[0], q.y, -q.at[1], q.power); this.u.lampIn.value[i].set(q.lo, q.hi); }); this.tex.needsUpdate = true;
  }
  /** Yeni gelen malzemelere lamba ışığını öğretir. */
  teach(root: T.Object3D) { root.traverse(o => { if (o instanceof T.Mesh) for (const m of [o.material].flat()) if (m instanceof T.MeshStandardMaterial && !this.done.has(m)) { this.done.add(m); m.onBeforeCompile = s => this.patch(s); m.customProgramCacheKey = () => 'lamba'; m.needsUpdate = true; } }); }
  private patch(s: T.WebGLProgramParametersWithUniforms) {
    Object.assign(s.uniforms, this.u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLamp;').replace('#include <project_vertex>', '#include <project_vertex>\nvLamp = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vLamp; uniform int lampCount; uniform vec4 lampAt[${MAX}]; uniform vec2 lampIn[${MAX}]; uniform highp sampler2D lampRays;
float lampSee(int i, int c, float d, vec2 y) {
  vec4 r = texelFetch(lampRays, ivec2((c + ${RAYS}) % ${RAYS}, i), 0);
  if (d <= r.x + 0.08) return step(lampIn[i].x - 0.06, y.y) * step(y.y, lampIn[i].y + 0.06);
  if (d > r.w + 0.08) return 0.0;
  float h = mix(y.x, y.y, r.x / d);
  return smoothstep(r.y - 0.02, r.y + 0.04, h) * (1.0 - smoothstep(r.z - 0.04, r.z + 0.02, h)) * max(step(lampIn[i].x - 0.06, y.y), step(lampIn[i].x + 0.3, r.y));
}`).replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
if (lampCount > 0) {
  vec3 lampN = inverseTransformDirection(normal, viewMatrix), lampSum = vec3(0.0);
  for (int i = 0; i < ${MAX}; i++) {
    if (i >= lampCount) break;
    vec3 L = lampAt[i].xyz - vLamp; float d2 = dot(L, L); if (d2 > ${(FAR / 3) ** 2 | 0}.0) continue;
    float f = dot(lampN, L) / sqrt(d2 + 1e-4), e = max(f, 0.0) * (lampN.y < -0.5 ? 0.45 : 1.0) + 0.2 * smoothstep(-0.7, 0.1, f); if (e <= 0.0) continue;
    float d = length(L.xz), a = fract(atan(L.z, -L.x) / 6.2831853) * ${RAYS}.0; int c = int(floor(a)); vec2 y = vec2(lampAt[i].y, vLamp.y);
    float side = fract(a), seen = mix(mix(lampSee(i, c - 1, d, y), lampSee(i, c, d, y), 0.5 + min(side, 0.5)), lampSee(i, c + 1, d, y), max(0.0, side - 0.5));
    lampSum += vec3(1.0, 0.8, 0.58) * (lampAt[i].w * e * seen / (d2 + 1.0));
  }
  lampSum /= 1.0 + 0.13 * max(lampSum.r, 0.0); // lambanın dibindeki yüzey bembeyaz olmasın
  reflectedLight.directDiffuse += lampSum * BRDF_Lambert(material.diffuseColor);
}`);
  }
}
