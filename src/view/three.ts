import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Wall } from '../model/detect.ts';
import { frame, heights } from '../model/stairs.ts';
import { SLAB, type Storey } from '../model/storeys.ts';
import { clip, facing, facingEnd, finishes, floorFor, isFloor, isWall, locator, OUT } from '../model/finish.ts';
import { finishMat } from './finish.ts';
import type { Device } from '../model/electric.ts';
import { PowerMesh, type PowerView } from './electric.ts';
import { deviceKey, isLight } from '../model/light.ts';
import { Lamps } from './lamps.ts';
import { outline, type Item } from '../model/furniture.ts';
import { hitItem } from '../model/place.ts';
import { furnishMesh, FMATS, type FMat } from './furnish.ts';
import type { Pt } from '../scene/geom.ts';

/** Üçgenleri malzemesine göre toplayan basit ağ kurucu. Çizimin x,y'si modelde x,-z olur; y yukarıdır. */
class Mesh3 {
  pos: number[] = [];
  tri(a: number[], b: number[], c: number[]) { this.pos.push(...a, ...b, ...c); }
  quad(a: number[], b: number[], c: number[], d: number[]) { this.tri(a, b, c); this.tri(a, c, d); }
  /** Dokulu yüzeyler için koordinat metre cinsinden konumdan gelir; bitişik parçalarda desen kesilmez. */
  mapped(): T.BufferGeometry {
    const g = this.geometry(), p = this.pos, n = g.getAttribute('normal'), uv = new Float32Array(p.length / 3 * 2);
    for (let i = 0; i < n.count; i++) { const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2]; if (Math.abs(n.getY(i)) > 0.7) uv.set([x, -z], i * 2); else uv.set([x * n.getZ(i) - z * n.getX(i), y], i * 2); }
    g.setAttribute('uv', new T.BufferAttribute(uv, 2)); return g;
  }
  geometry(): T.BufferGeometry { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(this.pos, 3)); g.computeVertexNormals(); return g; }
}
type Mat = 'wall' | 'cut' | 'floor' | 'glass' | 'frame' | 'door' | 'column' | 'stair' | 'rail' | 'ceil' | FMat;

/** Taban çokgeninin (saat yönünün tersine) h0-h1 arası prizması. */
function prismInto(side: Mesh3, top: Mesh3, v3: (p: Pt, h: number) => number[], p: Pt[], h0: number, h1: number) {
  if (h1 - h0 < 0.005) return;
  for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; side.quad(v3(a, h0), v3(b, h0), v3(b, h1), v3(a, h1)); }
  const c = T.ShapeUtils.triangulateShape(p.map(q => new T.Vector2(q[0], q[1])), []);
  for (const [i, j, k] of c) { top.tri(v3(p[i], h1), v3(p[j], h1), v3(p[k], h1)); if (h0 > 0.01) side.tri(v3(p[i], h0), v3(p[k], h0), v3(p[j], h0)); }
}
export const furnitureMats = () => Object.fromEntries(Object.entries(FMATS).map(([k, [c, r]]) => [k, new T.MeshStandardMaterial({ color: c, roughness: r })])) as Record<FMat, T.MeshStandardMaterial>;
/** Tek eşyanın modeli, kendi planının ekseninde. */
export function itemGroup(it: Item, mats: Record<FMat, T.Material> | T.Material, shade = true): T.Group {
  const by = new Map<FMat, Mesh3>(), to = (m: FMat) => { let q = by.get(m); if (!q) by.set(m, q = new Mesh3()); return q; }, v3 = ([x, y]: Pt, h: number) => [x, h, -y], g = new T.Group();
  furnishMesh(it, (p, h0, h1, side, top) => prismInto(to(side), to(top), v3, p, h0, h1));
  for (const [k, b] of by) if (b.pos.length) { const o = new T.Mesh(b.geometry(), mats instanceof T.Material ? mats : mats[k]); o.castShadow = o.receiveShadow = shade; g.add(o); }
  return g;
}

/** Kapı kanadı: menteşe noktası, kapalı ve açık yönü (plan açısı, radyan), eni ve boyu. */
export interface Leaf { at: Pt; z: number; shut: number; open: number; w: number; h: number }

/** Katların ağları, bina eksenlerinde. Listedeki son katın üstü açıktır. */
export function modelMeshes(list: Storey[]): { mesh: Record<Mat, Mesh3>; floors: Map<string, Mesh3>; walls: Map<string, Mesh3>; leaves: Leaf[] } {
  const floors = new Map<string, Mesh3>(), walls = new Map<string, Mesh3>(), into = (m: Map<string, Mesh3>, id: string) => { let q = m.get(id); if (!q) m.set(id, q = new Mesh3()); return q; };
  const leaves: Leaf[] = [];
  const out = {} as Record<Mat, Mesh3>;
  for (const k of ['wall', 'cut', 'floor', 'glass', 'frame', 'door', 'column', 'stair', 'rail', 'ceil', ...Object.keys(FMATS)] as Mat[]) out[k] = new Mesh3();
  let dx = 0, dy = 0, z = 0;
  const v3 = ([x, y]: Pt, h: number) => [x + dx, h + z, -y - dy];
  const prism = (p: Pt[], h0: number, h1: number, side: Mat, top: Mat) => prismInto(out[side], out[top], v3, p, h0, h1);
  const at = (w: Wall) => {
    const l = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]) || 1, dx = (w.b[0] - w.a[0]) / l, dy = (w.b[1] - w.a[1]) / l;
    return { l, p: (s: number, n: number): Pt => [w.a[0] + dx * s - dy * n, w.a[1] + dy * s + dx * n] };
  };
  for (const f of list) {
  const m = f.model, cap: Mat = f === list[list.length - 1] ? 'cut' : 'wall'; [dx, dy] = f.at; z = f.z;
  const where = locator(f.floor), chosen = finishes(m, where), facade = isWall(f.facade) ? f.facade : '', painted = !!facade || [...chosen.values()].some(q => isWall(q.wall));
  const paintOf = (room: number) => { const id = room === OUT ? facade : chosen.get(room)?.wall; return id && isWall(id) ? into(walls, id) : out.wall; };
  for (const w of m.walls) {
    const { l, p } = at(w), H = w.h ?? m.height, t = w.t / 2;
    const box = (s0: number, s1: number, n0: number, n1: number, h0: number, h1: number, side: Mat, top: Mat) => { if (s1 - s0 > 0.002) prism([p(s0, n0), p(s1, n0), p(s1, n1), p(s0, n1)], h0, h1, side, top); };
    // Duvarın iki yüzü boşlukları delinmiş tek parça kesilir; parçalı kutularda ek yerleri çizgi gibi görünüyordu.
    const E = 0.005, holes: Pt[][] = [], floorCuts: { s0: number; s1: number; head: number }[] = [];
    const cuts: { o: Wall['openings'][number]; s0: number; s1: number; sill: number; head: number }[] = [];
    let from = 0;
    for (const o of [...w.openings].sort((a, b) => a.s - b.s)) {
      const s0 = Math.max(from, o.s), s1 = Math.min(l, o.s + o.w), head = Math.min(o.head, H - 0.02), sill = Math.max(0, Math.min(o.sill, head - 0.05));
      if (s1 - s0 < 0.02) continue;
      from = s1; cuts.push({ o, s0, s1, sill, head });
      const a = Math.max(s0, E), b = Math.min(s1, l - E);
      if (sill < E) floorCuts.push({ s0: a, s1: b, head }); else holes.push([[a, sill], [a, head], [b, head], [b, sill]]);
    }
    const edge: Pt[] = [[0, 0]];
    for (const c of floorCuts) edge.push([c.s0, 0], [c.s0, c.head], [c.s1, c.head], [c.s1, 0]);
    edge.push([l, 0], [l, H], [0, H]);
    const clean = edge.filter((q, i) => { const z = edge[(i + 1) % edge.length]; return Math.hypot(q[0] - z[0], q[1] - z[1]) > 1e-6; });
    const flat = clean.concat(...holes), V = (q: Pt[]) => q.map(z => new T.Vector2(z[0], z[1]));
    // Yüz tek boyaysa bölünmez; birden çok odaya bakıyorsa üçgenler oda sınırlarından kesilir.
    const faces = ([-1, 1] as const).map(side => {
      const list: { s0: number; s1: number; to: Mesh3 }[] = [];
      if (painted) for (const q of facing(w, side, where)) { const to = paintOf(q.room), last = list.at(-1); if (last?.to === to) last.s1 = q.s1; else list.push({ s0: q.s0, s1: q.s1, to }); }
      else list.push({ s0: 0, s1: l, to: out.wall });
      return { n: side * t, list };
    });
    for (const [i, j, k] of T.ShapeUtils.triangulateShape(V(clean), holes.map(V))) for (const { n, list } of faces) for (const { s0, s1, to } of list) {
      const tri = [flat[i], flat[j], flat[k]], c = (list.length > 1 ? clip(tri, s0, s1) : tri).map(q => v3(p(q[0], n), q[1]));
      for (let e = 2; e < c.length; e++) if (n < 0) to.tri(c[0], c[e - 1], c[e]); else to.tri(c[0], c[e], c[e - 1]);
    }
    out[cap].quad(v3(p(0, -t), H), v3(p(l, -t), H), v3(p(l, t), H), v3(p(0, t), H));
    const ends = ([0, 1] as const).map(e => (painted ? paintOf(facingEnd(w, e, where)) : out.wall));
    ends[0].quad(v3(p(0, t), 0), v3(p(0, -t), 0), v3(p(0, -t), H), v3(p(0, t), H)); ends[1].quad(v3(p(l, -t), 0), v3(p(l, t), 0), v3(p(l, t), H), v3(p(l, -t), H));
    for (const { o, s0, s1, sill, head } of cuts) {
      out.wall.quad(v3(p(s0, -t), sill), v3(p(s0, t), sill), v3(p(s0, t), head), v3(p(s0, -t), head)); out.wall.quad(v3(p(s1, t), sill), v3(p(s1, -t), sill), v3(p(s1, -t), head), v3(p(s1, t), head));
      if (sill > E) out.wall.quad(v3(p(s0, -t), sill), v3(p(s1, -t), sill), v3(p(s1, t), sill), v3(p(s0, t), sill));
      out.wall.quad(v3(p(s0, t), head), v3(p(s1, t), head), v3(p(s1, -t), head), v3(p(s0, -t), head));
      if (o.kind === 'gap') continue;
      const f = 0.05, d = Math.min(t + 0.01, 0.08), kind: Mat = o.kind === 'window' ? 'frame' : 'door';
      box(s0, s0 + f, -d, d, sill, head, kind, kind); box(s1 - f, s1, -d, d, sill, head, kind, kind); box(s0 + f, s1 - f, -d, d, head - f, head, kind, kind);
      if (o.kind === 'window') {
        box(s0 + f, s1 - f, -d, d, sill, sill + f, kind, kind);
        const n = Math.max(1, Math.round((s1 - s0) / 0.9));
        for (let i = 1; i < n; i++) { const c = s0 + (s1 - s0) * i / n; box(c - 0.02, c + 0.02, -0.03, 0.03, sill + f, head - f, kind, kind); }
        box(s0 + f, s1 - f, -0.008, 0.008, sill + f, head - f, 'glass', 'glass');
      } else {
        const ang = Math.atan2(w.b[1] - w.a[1], w.b[0] - w.a[0]), leaf = (s: number, width: number, end: boolean) => { const shut = ang + (end ? Math.PI : 0), open = shut + (end ? -1 : 1) * o.side * Math.PI / 2; const q = p(s, o.side * Math.max(0, t - 0.02)); leaves.push({ at: [q[0] + dx, q[1] + dy], z, shut, open, w: width, h: head - f - 0.01 }); };
        const width = s1 - s0 - 2 * f;
        if (o.double) { leaf(s0 + f, width / 2, false); leaf(s1 - f, width / 2, true); } else leaf(o.hinge ? s1 - f : s0 + f, width, !!o.hinge);
      }
    }
  }
  for (const c of m.columns) prism(T.ShapeUtils.isClockWise(c.pts.map(q => new T.Vector2(q[0], q[1]))) ? [...c.pts].reverse() : c.pts, 0, (c.h ?? m.height) + (cap === 'cut' ? 0.01 : 0), 'column', cap);
  for (const i of m.items ?? []) furnishMesh(i, prism);
  // Buradan sonrası bina eksenlerinde: döşeme, tavan, merdiven, korkuluk
  dx = dy = 0;
  const flat = (to: Mesh3, [x0, y0, x1, y1]: ArrayLike<number> & Iterable<number>, h: number) => to.quad(v3([x0, y0], h), v3([x1, y0], h), v3([x1, y1], h), v3([x0, y1], h));
  const ids = f.floor.rooms.map((r, i) => { const id = chosen.get(i)?.floor; return isFloor(id) ? id : floorFor(r.name); }), floorOf = (room: number) => into(floors, ids[room]);
  // Üst katlarda duvar altı döşenmez, cepheden taşardı; kapı eşikleri tek tek döşenir.
  const up = f !== list[0];
  if (up) for (const w of m.walls) for (const o of w.openings) if (o.sill < 0.01) { const { p } = at(w), q = (s: number, n: number): Pt => { const e = p(s, n); return [e[0] + f.at[0], e[1] + f.at[1]]; }, t = w.t / 2 + 0.03; out.floor.quad(v3(q(o.s, -t), 0.003), v3(q(o.s + o.w, -t), 0.003), v3(q(o.s + o.w, t), 0.003), v3(q(o.s, t), 0.003)); }
  for (const c of f.slab) { if (up && c[4] < 0) continue; flat(c[4] >= 0 ? floorOf(c[4]) : out.floor, c, 0.004); if (up) flat(out.ceil, c, -SLAB); }
  if (cap === 'wall') for (const c of f.roof) if (c[4] >= 0) flat(out.ceil, c, m.height - SLAB);
  for (const h of f.holes) h.forEach((a, i) => { const b = h[(i + 1) % h.length]; out.ceil.quad(v3(a, -SLAB), v3(b, -SLAB), v3(b, 0.004), v3(a, 0.004)); });
  /** İki nokta arasında düşey dikmeler ve eğimli küpeşte. */
  const rail = (a: Pt, b: Pt, h0: number, h1: number, gap: number) => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, d: Pt = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], pt = (s: number, n: number): Pt => [a[0] + d[0] * s - d[1] * n, a[1] + d[1] * s + d[0] * n], n = Math.max(1, Math.round(l / gap));
    for (let i = 0; i <= n; i++) { const s = Math.min(l - 0.01, Math.max(0.01, l * i / n)), h = h0 + (h1 - h0) * s / l; prism([pt(s - 0.01, -0.01), pt(s + 0.01, -0.01), pt(s + 0.01, 0.01), pt(s - 0.01, 0.01)], h, h + 0.9, 'rail', 'rail'); }
    const e = 0.025, q = (s: number, k: number, up: number) => v3(pt(s, k * e), h0 + (h1 - h0) * s / l + 0.9 + up);
    out.wood.quad(q(0, -1, 0.05), q(l, -1, 0.05), q(l, 1, 0.05), q(0, 1, 0.05)); out.wood.quad(q(0, 1, 0), q(l, 1, 0), q(l, -1, 0), q(0, -1, 0));
    out.wood.quad(q(0, -1, 0), q(l, -1, 0), q(l, -1, 0.05), q(0, -1, 0.05)); out.wood.quad(q(l, 1, 0), q(0, 1, 0), q(0, 1, 0.05), q(l, 1, 0.05));
    out.wood.quad(q(0, 1, 0), q(0, -1, 0), q(0, -1, 0.05), q(0, 1, 0.05)); out.wood.quad(q(l, -1, 0), q(l, 1, 0), q(l, 1, 0.05), q(l, -1, 0.05));
  };
  for (const r of f.rail) rail(r.a, r.b, 0, 0, 0.12);
  const near = (p: Pt) => m.walls.some(w => { const e = at(w), x = p[0] - f.at[0] - w.a[0], y = p[1] - f.at[1] - w.a[1], d = [(w.b[0] - w.a[0]) / e.l, (w.b[1] - w.a[1]) / e.l], s = x * d[0] + y * d[1]; return s > -0.1 && s < e.l + 0.1 && Math.abs(y * d[0] - x * d[1]) < w.t / 2 + 0.12; });
  for (const s of f.up) {
    const h = heights(s, m.height);
    s.flights.forEach((q, i) => {
      const F = frame(q), { z0, r, n } = h[i], g = F.l / n, w = q.w / 2;
      for (let k = 0; k < n; k++) { const top = z0 + (k + 1) * r; prism([F.at(k * g, -w), F.at((k + 1) * g, -w), F.at((k + 1) * g, w), F.at(k * g, w)], Math.max(0, top - r - 0.12), top, 'stair', 'wood'); }
      if (q.w > 0.7) for (const e of [-1, 1]) if (!near(F.at(F.l / 2, e * w))) rail(F.at(g / 2, e * (w - 0.02)), F.at(F.l - g / 2, e * (w - 0.02)), z0 + r, z0 + n * r, g);
    });
    s.pads.forEach((p, i) => prism(p, Math.max(0, h[i].z1 - SLAB), h[i].z1, 'stair', 'wood'));
  }
  }
  return { mesh: out, floors, walls, leaves };
}

export class View3 {
  readonly r: T.WebGLRenderer; readonly scene = new T.Scene(); readonly cam = new T.PerspectiveCamera(45, 1, 0.1, 2000);
  private ctl: OrbitControls; private sky = new T.HemisphereLight(0xf4f7ff, 0xd9d0c2, 2.6); private groundColor = 0xcfdaf2; private fill = new T.DirectionalLight(0xdfe8ff, 0); private ceiling: T.Mesh | null = null; private roof: T.BufferGeometry | null = null;
  leaves: { leaf: Leaf; o: T.Object3D; k: number }[] = []; walking = false;
  private sun = new T.DirectionalLight(0xfff4e2, 2.2); private group = new T.Group(); private ground: T.Mesh;
  private mats: Record<Mat, T.MeshStandardMaterial>; private tags: { el: HTMLElement; at: T.Vector3; room: number }[] = [];
  private surfaces: T.Mesh[] = []; private list: Storey[] = []; /** Odaya tıklanınca: kat planı ve oda (OUT: dış cephe). */ picked: (plan: number, room: number) => void = () => {};
  private raf = 0; private box = new T.Box3(); showNames = true;

  constructor(readonly host: HTMLElement, private labels: HTMLElement) {
    this.r = new T.WebGLRenderer({ antialias: true });
    this.r.setPixelRatio(Math.min(2, devicePixelRatio || 1));
    this.r.shadowMap.enabled = true; this.r.shadowMap.type = T.PCFShadowMap; this.r.shadowMap.autoUpdate = false;
    host.prepend(this.r.domElement);
    const mat = (color: number, o: Partial<T.MeshStandardMaterialParameters> = {}) => new T.MeshStandardMaterial({ color, roughness: 0.9, ...o });
    this.mats = { wall: mat(0xfbf9f4), cut: mat(0x1b3f9c), floor: mat(0xd2ab7c, { side: T.DoubleSide }), glass: mat(0x9fd3ea, { transparent: true, opacity: 0.35, roughness: 0.1, depthWrite: false }), frame: mat(0xffffff, { roughness: 0.5 }), door: mat(0x9a6236, { roughness: 0.6 }), column: mat(0x9aa2b1), stair: mat(0xe2ddd2), rail: mat(0x3a4150, { roughness: 0.5 }), ceil: mat(0xfbfaf7, { roughness: 1, side: T.DoubleSide }), ...furnitureMats() };
    this.scene.add(this.sky, this.sun, this.sun.target, this.fill, this.group); this.fill.position.set(0.8, 0.5, 0.35);
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -0.0005; this.sun.shadow.normalBias = 0.03;
    this.ground = new T.Mesh(new T.CircleGeometry(1, 64), mat(0xffffff)); this.ground.rotation.x = -Math.PI / 2; this.ground.position.y = -0.03; this.ground.receiveShadow = true; this.scene.add(this.ground);
    this.ctl = new OrbitControls(this.cam, this.r.domElement);
    this.ctl.maxPolarAngle = Math.PI / 2 - 0.02; this.ctl.zoomToCursor = true; this.ctl.addEventListener('change', () => { if (!this.walking) this.draw(); });
    // Yakalama aşamasında dinlenir: eşya taşınırken kamera dönmez.
    let from: { x: number; y: number; id: number } | null = null, held = -1; const el = this.r.domElement, mine = (e: PointerEvent) => e.target === el && !this.walking;
    host.addEventListener('pointerdown', e => {
      if (!mine(e)) return; from = e.isPrimary && e.button === 0 ? { x: e.clientX, y: e.clientY, id: e.pointerId } : null;
      if (from && this.input.grab(e.clientX, e.clientY)) { held = e.pointerId; el.setPointerCapture(held); e.stopPropagation(); }
    }, true);
    host.addEventListener('pointermove', e => { if (e.pointerId === held) { e.stopPropagation(); this.input.drag(e.clientX, e.clientY); } else if (mine(e) && !e.buttons) this.input.hover(e.clientX, e.clientY); }, true);
    host.addEventListener('pointerup', e => {
      if (e.pointerId === held) { held = -1; from = null; e.stopPropagation(); this.input.drop(); return; }
      if (mine(e) && from?.id === e.pointerId && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 5 && !this.input.click(e.clientX, e.clientY)) this.pick(e.clientX, e.clientY); from = null;
    }, true);
    host.addEventListener('pointercancel', e => { if (e.pointerId === held) { held = -1; this.input.drop(); } from = null; }, true);
    new ResizeObserver(() => this.size()).observe(host);
  }
  /** Eşya yerleştirme bu olayları dinler; true dönerse dokunuş tüketilmiştir. */
  input = { grab: (_x: number, _y: number): boolean => false, drag: (_x: number, _y: number) => {}, drop: () => {}, hover: (_x: number, _y: number) => {}, click: (_x: number, _y: number): boolean => false };
  private ray(cx: number, cy: number): T.Raycaster { const r = this.r.domElement.getBoundingClientRect(), ray = new T.Raycaster(); ray.setFromCamera(new T.Vector2((cx - r.left) / r.width * 2 - 1, 1 - (cy - r.top) / r.height * 2), this.cam); return ray; }
  /** Ekrandaki noktanın üst kat zeminindeki yeri, plan ekseninde. Odanın içine bakan duvar yüzü gösterildiyse o duvarın dibi; öndeki dış duvar yok sayılır. */
  floorAt(cx: number, cy: number): Pt | null {
    const f = this.list.at(-1), ray = this.ray(cx, cy), { origin: o, direction: d } = ray.ray; if (!f) return null;
    const t = d.y < -0.02 ? (f.z - o.y) / d.y : Infinity, where = locator(f.floor);
    for (const h of ray.intersectObjects(this.surfaces, false)) {
      if (h.distance >= t - 1e-3 || h.point.y < f.z) break; const n = h.face!.normal; if (Math.abs(n.y) > 0.5) continue;
      const p: Pt = [h.point.x + n.x * 0.1 - f.at[0], -h.point.z - n.z * 0.1 - f.at[1]]; if (where(p) >= 0) return p;
    }
    return t > 0 && t < Infinity ? [o.x + d.x * t - f.at[0], -o.z - d.z * t - f.at[1]] : null;
  }
  /** Üst kattaki eşyanın sırası; yoksa ya da önünde duvar varsa -1. */
  itemAt(cx: number, cy: number): number {
    const f = this.list.at(-1), ray = this.ray(cx, cy), { origin: o, direction: d } = ray.ray; if (!f) return -1;
    let best = (ray.intersectObjects(this.surfaces, false)[0]?.distance ?? Infinity) + 0.02, i = -1;
    (f.model.items ?? []).forEach((q, k) => { const t = hitItem(q, [o.x - f.at[0], -o.z - f.at[1], o.y - f.z], [d.x, -d.z, d.y]); if (t < best) { best = t; i = k; } });
    return i;
  }
  private extra = new T.Group(); private rim = new T.Group(); private ok = new T.MeshStandardMaterial({ color: 0x3f7bff, transparent: true, opacity: 0.75, roughness: 0.8 }); private bad = new T.MeshStandardMaterial({ color: 0xe3342f, transparent: true, opacity: 0.75, roughness: 0.8 }); private line = new T.LineBasicMaterial({ color: 0x1b5cff, depthTest: false });
  private put(g: T.Group, o: T.Object3D | null) { g.traverse(q => { if (q instanceof T.Mesh || q instanceof T.LineSegments) (q.geometry as T.BufferGeometry).dispose(); }); g.clear(); const f = this.list.at(-1); if (o && f) { g.position.set(f.at[0], f.z, -f.at[1]); g.add(o); } if (!g.parent) this.scene.add(g); this.draw(); }
  /** Elde tutulan eşya; bad: sorunlu yer. */
  ghost(it: Item | null, bad = false) { this.put(this.extra, it && itemGroup(it, bad ? this.bad : this.ok, false)); }
  /** Seçili eşyanın çerçevesi. */
  outline(it: Item | null) {
    if (!it) { if (this.rim.children.length) this.put(this.rim, null); return; }
    const p = outline({ ...it, round: false }), pos: number[] = [], top = it.h + 0.03;
    p.forEach((a, i) => { const b = p[(i + 1) % 4]; pos.push(a[0], 0.02, -a[1], b[0], 0.02, -b[1], a[0], top, -a[1], b[0], top, -b[1], a[0], 0.02, -a[1], a[0], top, -a[1]); });
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); const o = new T.LineSegments(g, this.line); o.renderOrder = 5; this.put(this.rim, o);
  }
  /** Tıklanan zeminin ya da duvar yüzünün odası. Camın arkası da seçilir. */
  private pick(cx: number, cy: number) {
    const hit = this.ray(cx, cy).intersectObjects(this.surfaces, false)[0]; if (!hit?.face) return;
    const n = hit.face.normal, h = hit.point.y; let i = 0; this.list.forEach((f, k) => { if (f.z <= h + 0.02) i = k; });
    const f = this.list[i], side = Math.abs(n.y) < 0.5 ? 0.1 : 0, room = locator(f.floor)([hit.point.x + n.x * side - f.at[0], -hit.point.z - n.z * side - f.at[1]]);
    if (room !== -1) this.picked(f.plan, room);
  }
  private wiring = new PowerMesh(); private spot = new T.Mesh(new T.SphereGeometry(0.16, 20, 14), new T.MeshBasicMaterial({ color: 0x1b5cff, transparent: true, opacity: 0.35, depthTest: false }));
  readonly power: PowerView = { on: true, lines: false, only: null };
  get shown(): Storey[] { return this.list; }
  setPower(q: Partial<PowerView>) { Object.assign(this.power, q); this.rewire(); this.draw(); }
  readonly lamps = new Lamps(); night = false; private isDark = false;
  /** Lambaları yakar ya da söndürür. */
  light(keys: string[] | boolean) { if (typeof keys === 'boolean') this.lamps.every(keys); else this.lamps.toggle(keys); this.rewire(); this.draw(); }
  /** Gece olunca bütün lambalar yanar, gündüz olunca söner; sonra anahtarlarla tek tek değişir. */
  setNight(on: boolean) { this.night = on; this.mood(); this.light(on); }
  private mood() {
    const n = this.night, w = this.walking, c = n ? 0x0a1128 : this.isDark ? 0x0d1a3a : 0xe4ebfa; this.scene.background = new T.Color(c);
    this.sky.color.set(n ? 0x7f95e0 : 0xf4f7ff); this.sky.groundColor.set(n ? 0x39436b : 0xd9d0c2); this.sky.intensity = n ? (w ? 0.35 : 0.6) : w ? 2.2 : 2.6;
    this.sun.color.set(n ? 0x9db2ff : 0xfff4e2); this.sun.intensity = n ? 0.45 : w ? 1.9 : 2.2; this.fill.intensity = w ? (n ? 0.06 : 0.9) : 0;
    (this.ground.material as T.MeshStandardMaterial).color.set(w ? 0x8fa67c : n ? 0x8c95b0 : this.groundColor); this.draw();
  }
  private rewire() {
    // Çizimde lamba yoksa odalara varsayılan lambalar yalnız yandıklarında görünür.
    const extra = this.lamps.all.flatMap(q => { const f = this.list[q.level]; return q.device || !(this.night || this.lamps.isOn([q.key])) ? [] : [{ f, d: { kind: 'lamp' as const, at: [q.at[0] - f.at[0], q.at[1] - f.at[1]] as Pt, p: [q.at[0] - f.at[0], q.at[1] - f.at[1]] as Pt, a: 0, h: q.y - q.lo + 0.48, circuit: '', label: q.key, gangs: 1, title: '', drawn: false, room: '', place: q.room } }]; });
    this.wiring.build(this.list, this.walking ? { ...this.power, only: null } : this.power, (d, f) => isLight(d) && this.lamps.isOn([d.label.includes(':oda') ? d.label : deviceKey(f.plan, d)]), extra); this.lamps.teach(this.scene); if (!this.wiring.group.parent) this.scene.add(this.wiring.group); this.r.shadowMap.needsUpdate = true; }
  private where(d: Device, f: Storey) { return new T.Vector3(d.p[0] + Math.cos(d.a) * 0.03 + f.at[0], f.z + d.h - (d.kind === 'lamp' ? 0.4 : 0), -d.p[1] - Math.sin(d.a) * 0.03 - f.at[1]); }
  /** Ekrandaki noktaya en yakın, duvar arkasında kalmayan cihaz. */
  deviceAt(cx: number, cy: number): { d: Device; plan: number } | null {
    const r = this.r.domElement.getBoundingClientRect(), p = new T.Vector3(), near: { d: Device; f: Storey; e: number }[] = [];
    for (const f of this.list) for (const d of f.power?.devices ?? []) { if (this.power.only && d.circuit !== this.power.only) continue; p.copy(this.where(d, f)).project(this.cam); const e = Math.hypot((p.x + 1) / 2 * r.width + r.left - cx, (1 - p.y) / 2 * r.height + r.top - cy); if (p.z < 1 && e < 15) near.push({ d, f, e }); }
    for (const { d, f } of near.sort((a, b) => a.e - b.e)) { const at = this.where(d, f), dir = at.clone().sub(this.cam.position), l = dir.length(), hit = new T.Raycaster(this.cam.position.clone(), dir.normalize()).intersectObjects(this.surfaces, false)[0]; if (!hit || hit.distance > l - 0.05) return { d, plan: f.plan }; }
    return null;
  }
  /** Seçili cihazı işaretler. */
  point(q: { d: Device; f: Storey } | null) { this.spot.visible = !!q; if (q) { this.spot.position.copy(this.where(q.d, q.f)); this.spot.renderOrder = 6; if (!this.spot.parent) this.scene.add(this.spot); } this.draw(); }
  /** Gösterilen en üst katın planı. */
  get top(): number { return this.list.at(-1)?.plan ?? -1; }
  /** Seçili odanın adı mavi görünür. */
  mark(room: number) { this.tags.forEach(t => t.el.classList.toggle('on', t.room === room)); }
  /** Açık kartın örttüğü sağ ve alt pay (piksel): model kalan alana ortalanır. */
  private inset: Pt = [0, 0];
  cover(right: number, bottom: number) { if (right === this.inset[0] && bottom === this.inset[1]) return; this.inset = [right, bottom]; this.shift(); this.draw(); }
  private shift() { const w = this.host.clientWidth, h = this.host.clientHeight, [r, b] = this.walking ? [0, 0] : this.inset; if (!w || !h) return; if (r || b) this.cam.setViewOffset(w, h, r / 2, b / 2, w, h); else this.cam.clearViewOffset(); }
  private size() { const w = this.host.clientWidth, h = this.host.clientHeight; if (!w || !h) return; this.r.setSize(w, h, false); this.cam.aspect = w / h; this.shift(); this.cam.updateProjectionMatrix(); this.render(); }

  dark(on: boolean) { this.isDark = on; this.groundColor = on ? 0x1a2c5c : 0xcfdaf2; this.mood(); }

  load(list: Storey[], refit: boolean) {
    const last = list[list.length - 1], floor = last.floor;
    for (const o of this.group.children) o.traverse(q => { if (q instanceof T.Mesh) (q.geometry as T.BufferGeometry).dispose(); });
    this.group.clear(); this.leaves = []; this.surfaces = []; this.list = list;
    const built = modelMeshes(list);
    for (const [k, b] of Object.entries(built.mesh) as [Mat, Mesh3][]) if (b.pos.length) {
      const o = new T.Mesh(b.geometry(), this.mats[k]); o.receiveShadow = k !== 'glass'; o.castShadow = k !== 'glass' && k !== 'floor'; if (k === 'wall' || k === 'floor' || k === 'cut') this.surfaces.push(o); this.group.add(o);
    }
    const aniso = Math.min(8, this.r.capabilities.getMaxAnisotropy());
    for (const [m, cast] of [[built.floors, false], [built.walls, true]] as const) for (const [id, b] of m) if (b.pos.length) { const o = new T.Mesh(b.mapped(), finishMat(id, aniso)); o.receiveShadow = true; o.castShadow = cast; this.surfaces.push(o); this.group.add(o); }
    for (const leaf of built.leaves) {
      const o = new T.Group(), g = new T.BoxGeometry(leaf.w, leaf.h, 0.04).translate(leaf.w / 2, leaf.h / 2 + 0.01, 0), b = new T.Mesh(g, this.mats.door); b.castShadow = b.receiveShadow = true;
      for (const z of [-0.045, 0.045]) { const k = new T.Mesh(new T.BoxGeometry(0.11, 0.018, 0.018).translate(leaf.w - 0.11, 1.02, z), this.mats.frame); o.add(k); }
      o.add(b); o.position.set(leaf.at[0], leaf.z, -leaf.at[1]); this.group.add(o); this.leaves.push({ leaf, o, k: 1 });
    }
    this.lamps.load(list, built.leaves); if (refit) this.lamps.every(this.night); this.rewire(); this.swing(() => 1, 1);
    const top = last.z + last.model.height - 0.06, roof = new Mesh3(); // duvar tepesinden az aşağıda: birleşimden güneş sızmasın
    for (const [x0, y0, x1, y1] of last.roof) roof.quad([x0, top, -y0], [x1, top, -y0], [x1, top, -y1], [x0, top, -y1]);
    this.roof = roof.pos.length ? roof.geometry() : null;
    this.labels.replaceChildren();
    this.tags = floor.rooms.map((r, room) => ({ ...r, room })).filter(r => r.area > 1.5).map(r => { const el = document.createElement('span'), b = document.createElement('b'); b.textContent = r.name || 'Oda'; el.append(b, ` ${r.area.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} m²`); this.labels.append(el); return { el, room: r.room, at: new T.Vector3(r.at[0] + last.at[0], last.z + 0.05, -r.at[1] - last.at[1]) }; });
    if (this.group.children.length) this.box.setFromObject(this.group);
    const c = this.box.getCenter(new T.Vector3()), s = this.box.getSize(new T.Vector3()), R = Math.max(4, Math.hypot(s.x, s.z) / 2);
    this.land(list, c, R);
    this.sun.position.set(c.x - R * 0.9, R * 1.7, c.z + R * 0.7); this.sun.target.position.copy(c);
    const k = this.sun.shadow.camera; k.left = k.bottom = -R * 1.25; k.right = k.top = R * 1.25; k.near = 0.1; k.far = R * 5; k.updateProjectionMatrix();
    this.r.shadowMap.needsUpdate = true;
    if (refit) this.fit(); else this.draw();
  }
  /** Arazi. Bodrumun üstü delik kalır; yalnız bodrum gösterilirken arazi onun altına iner. */
  private land(list: Storey[], c: T.Vector3, R: number) {
    const last = list[list.length - 1], shape = new T.Shape(); shape.absarc(0, 0, R * 12, 0, Math.PI * 2);
    const r = last.z < -0.1 ? [] : list.filter(f => f.z < -0.1).flatMap(f => f.floor.rects.map(q => [q[0] + f.at[0], q[1] + f.at[1], q[2] + f.at[0], q[3] + f.at[1]]));
    if (r.length) { const [a, b, d, e] = [Math.min(...r.map(q => q[0])) - c.x, Math.min(...r.map(q => q[1])) + c.z, Math.max(...r.map(q => q[2])) - c.x, Math.max(...r.map(q => q[3])) + c.z], h = new T.Path(); h.moveTo(a, b); h.lineTo(a, e); h.lineTo(d, e); h.lineTo(d, b); h.closePath(); shape.holes.push(h); }
    this.ground.geometry.dispose(); this.ground.geometry = new T.ShapeGeometry(shape, 48); this.ground.position.set(c.x, Math.min(0, last.z) - 0.03, c.z);
  }
  /** Gezintiden dönünce modele kaldığı yerden bakar. */
  private saved: { p: T.Vector3; near: number; far: number } | null = null;
  back() { if (this.saved) { this.cam.position.copy(this.saved.p); this.cam.near = this.saved.near; this.cam.far = this.saved.far; this.cam.updateProjectionMatrix(); this.saved = null; this.ctl.update(); } this.draw(); }
  fit(top = false) {
    this.saved = null;
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (w && h) { this.r.setSize(w, h, false); this.cam.aspect = w / h; }
    const c = this.box.getCenter(new T.Vector3()), s = this.box.getSize(new T.Vector3()), dir = (top ? new T.Vector3(0, 1, 0.0005) : new T.Vector3(0.23, 0.78, 0.62)).normalize();
    c.y = (this.box.min.y + this.box.max.y) * (this.box.max.y - Math.min(0, this.box.min.y) > 4 ? 0.35 : 0); this.ctl.target.copy(c);
    // Kutunun sekiz köşesi de ekranda kalana dek uzaklaş; altta araç çubuğu payı bırak.
    let d = Math.max(3, Math.hypot(s.x, s.z) * 0.4);
    const q = new T.Vector3(), foot = Math.min(0.3, 190 / (this.host.clientHeight || 800));
    for (let i = 0; i < 80; i++, d *= 1.05) {
      this.cam.position.copy(c).addScaledVector(dir, d); this.cam.near = d / 200; this.cam.far = d * 40; this.cam.updateProjectionMatrix(); this.cam.lookAt(c); this.cam.updateMatrixWorld();
      let ok = true;
      for (let k = 0; k < 8 && ok; k++) { q.set(k & 1 ? this.box.max.x : this.box.min.x, k & 2 ? this.box.max.y : Math.min(0, this.box.min.y), k & 4 ? this.box.max.z : this.box.min.z).project(this.cam); ok = Math.abs(q.x) < 0.94 && q.y < 0.95 && q.y > -1 + foot && q.z < 1; }
      if (ok) break;
    }
    this.ctl.update(); this.draw();
  }
  /** Kanatları istenen açıklığa (0 kapalı, 1 açık) en çok step kadar yaklaştırır. */
  swing(want: (l: Leaf) => number, step: number) {
    let moved = false;
    for (const l of this.leaves) { const w = want(l.leaf), k = l.k + Math.max(-step, Math.min(step, w - l.k)); if (k !== l.k || step >= 1) { l.k = k; moved = true; const e = k * k * (3 - 2 * k); l.o.rotation.y = l.leaf.shut + (l.leaf.open - l.leaf.shut) * e; } }
    this.leaves.forEach((l, i) => this.lamps.door(i, l.k > 0.35, l.leaf.at));
    if (moved) this.r.shadowMap.needsUpdate = true;
  }
  /** Gezinti: tavan kapanır, kamera kumandası karaktere geçer. */
  indoor(on: boolean) {
    if (on && !this.walking) this.saved = { p: this.cam.position.clone(), near: this.cam.near, far: this.cam.far };
    this.walking = on; this.extra.visible = this.rim.visible = !on; this.spot.visible = false; this.rewire(); this.shift(); this.ctl.enabled = !on; this.labels.hidden = on;
    this.cam.fov = on ? 62 : 45; this.cam.near = 0.05; this.cam.far = 500; this.cam.updateProjectionMatrix(); this.mood();
    if (this.ceiling) { this.scene.remove(this.ceiling); this.ceiling.geometry.dispose(); this.ceiling = null; }
    if (on && this.roof) { this.ceiling = new T.Mesh(this.roof.clone(), new T.MeshStandardMaterial({ color: 0xffffff, roughness: 1, side: T.DoubleSide })); this.ceiling.castShadow = this.ceiling.receiveShadow = true; this.scene.add(this.ceiling); this.lamps.teach(this.ceiling); }
    if (!on) this.swing(() => 1, 1);
    this.r.shadowMap.needsUpdate = true;
  }
  draw() { if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.render(); }); }
  render() {
    this.r.render(this.scene, this.cam);
    if (this.walking) return;
    const w = this.host.clientWidth, h = this.host.clientHeight, p = new T.Vector3(), used: [number, number][] = [];
    for (const t of this.tags) {
      p.copy(t.at).project(this.cam);
      const x = (p.x + 1) / 2 * w, y = (1 - p.y) / 2 * h, clash = used.some(q => Math.abs(q[0] - x) < 78 && Math.abs(q[1] - y) < 34);
      const show = this.showNames && p.z < 1 && !clash; if (show) used.push([x, y]);
      t.el.style.display = show ? '' : 'none'; t.el.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%)`;
    }
  }
}
