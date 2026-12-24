import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Wall } from '../model/detect.ts';
import { frame, heights } from '../model/stairs.ts';
import { SLAB, type Storey } from '../model/storeys.ts';
import { furnishMesh, FMATS, type FMat } from './furnish.ts';
import type { Pt } from '../scene/geom.ts';

/** Üçgenleri malzemesine göre toplayan basit ağ kurucu. Çizimin x,y'si modelde x,-z olur; y yukarıdır. */
class Mesh3 {
  pos: number[] = [];
  tri(a: number[], b: number[], c: number[]) { this.pos.push(...a, ...b, ...c); }
  quad(a: number[], b: number[], c: number[], d: number[]) { this.tri(a, b, c); this.tri(a, c, d); }
  geometry(): T.BufferGeometry { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(this.pos, 3)); g.computeVertexNormals(); return g; }
}
type Mat = 'wall' | 'cut' | 'floor' | 'wet' | 'glass' | 'frame' | 'door' | 'column' | 'stair' | 'rail' | 'ceil' | FMat;

/** Kapı kanadı: menteşe noktası, kapalı ve açık yönü (plan açısı, radyan), eni ve boyu. */
export interface Leaf { at: Pt; z: number; shut: number; open: number; w: number; h: number }

/** Katların ağları, bina eksenlerinde. Listedeki son katın üstü açıktır. */
export function modelMeshes(list: Storey[]): { mesh: Record<Mat, Mesh3>; leaves: Leaf[] } {
  const leaves: Leaf[] = [];
  const out = {} as Record<Mat, Mesh3>;
  for (const k of ['wall', 'cut', 'floor', 'wet', 'glass', 'frame', 'door', 'column', 'stair', 'rail', 'ceil', ...Object.keys(FMATS)] as Mat[]) out[k] = new Mesh3();
  let dx = 0, dy = 0, z = 0;
  const v3 = ([x, y]: Pt, h: number) => [x + dx, h + z, -y - dy];
  /** Taban çokgeninin (saat yönünün tersine) h0-h1 arası prizması. */
  const prism = (p: Pt[], h0: number, h1: number, side: Mat, top: Mat) => {
    if (h1 - h0 < 0.005) return;
    for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; out[side].quad(v3(a, h0), v3(b, h0), v3(b, h1), v3(a, h1)); }
    const c = T.ShapeUtils.triangulateShape(p.map(q => new T.Vector2(q[0], q[1])), []);
    for (const [i, j, k] of c) { out[top].tri(v3(p[i], h1), v3(p[j], h1), v3(p[k], h1)); if (h0 > 0.01) out[side].tri(v3(p[i], h0), v3(p[k], h0), v3(p[j], h0)); }
  };
  const at = (w: Wall) => {
    const l = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]) || 1, dx = (w.b[0] - w.a[0]) / l, dy = (w.b[1] - w.a[1]) / l;
    return { l, p: (s: number, n: number): Pt => [w.a[0] + dx * s - dy * n, w.a[1] + dy * s + dx * n] };
  };
  for (const f of list) {
  const m = f.model, cap: Mat = f === list[list.length - 1] ? 'cut' : 'wall'; [dx, dy] = f.at; z = f.z;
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
    for (const [i, j, k] of T.ShapeUtils.triangulateShape(V(clean), holes.map(V))) {
      const f = (q: Pt, n: number) => v3(p(q[0], n), q[1]);
      out.wall.tri(f(flat[i], -t), f(flat[j], -t), f(flat[k], -t)); out.wall.tri(f(flat[i], t), f(flat[k], t), f(flat[j], t));
    }
    out[cap].quad(v3(p(0, -t), H), v3(p(l, -t), H), v3(p(l, t), H), v3(p(0, t), H));
    out.wall.quad(v3(p(0, t), 0), v3(p(0, -t), 0), v3(p(0, -t), H), v3(p(0, t), H)); out.wall.quad(v3(p(l, -t), 0), v3(p(l, t), 0), v3(p(l, t), H), v3(p(l, -t), H));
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
  const flat = (mat: Mat, [x0, y0, x1, y1]: ArrayLike<number> & Iterable<number>, h: number) => out[mat].quad(v3([x0, y0], h), v3([x1, y0], h), v3([x1, y1], h), v3([x0, y1], h));
  // Üst katlarda duvar altı döşenmez, cepheden taşardı; kapı eşikleri tek tek döşenir.
  const up = f !== list[0];
  if (up) for (const w of m.walls) for (const o of w.openings) if (o.sill < 0.01) { const { p } = at(w), q = (s: number, n: number): Pt => { const e = p(s, n); return [e[0] + f.at[0], e[1] + f.at[1]]; }, t = w.t / 2 + 0.03; out.floor.quad(v3(q(o.s, -t), 0.003), v3(q(o.s + o.w, -t), 0.003), v3(q(o.s + o.w, t), 0.003), v3(q(o.s, t), 0.003)); }
  for (const c of f.slab) { if (up && c[4] < 0) continue; flat(c[4] >= 0 && /BANYO|WC|DUŞ|TUVALET|ISLAK|ÇAMAŞIR|BATH|TOILET|WET|BAGNO/i.test(f.floor.rooms[c[4]].name.toLocaleUpperCase('tr')) ? 'wet' : 'floor', c, 0.004); if (up) flat('ceil', c, -SLAB); }
  if (cap === 'wall') for (const c of f.roof) if (c[4] >= 0) flat('ceil', c, m.height - SLAB);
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
  return { mesh: out, leaves };
}

export class View3 {
  readonly r: T.WebGLRenderer; readonly scene = new T.Scene(); readonly cam = new T.PerspectiveCamera(45, 1, 0.1, 2000);
  private ctl: OrbitControls; private sky = new T.HemisphereLight(0xf4f7ff, 0xd9d0c2, 2.6); private groundColor = 0xcfdaf2; private fill = new T.DirectionalLight(0xdfe8ff, 0); private ceiling: T.Mesh | null = null; private roof: T.BufferGeometry | null = null;
  leaves: { leaf: Leaf; o: T.Object3D; k: number }[] = []; walking = false;
  private sun = new T.DirectionalLight(0xfff4e2, 2.2); private group = new T.Group(); private ground: T.Mesh;
  private mats: Record<Mat, T.MeshStandardMaterial>; private tags: { el: HTMLElement; at: T.Vector3 }[] = [];
  private raf = 0; private box = new T.Box3(); showNames = true;

  constructor(readonly host: HTMLElement, private labels: HTMLElement) {
    this.r = new T.WebGLRenderer({ antialias: true });
    this.r.setPixelRatio(Math.min(2, devicePixelRatio || 1));
    this.r.shadowMap.enabled = true; this.r.shadowMap.type = T.PCFSoftShadowMap; this.r.shadowMap.autoUpdate = false;
    host.prepend(this.r.domElement);
    const mat = (color: number, o: Partial<T.MeshStandardMaterialParameters> = {}) => new T.MeshStandardMaterial({ color, roughness: 0.9, ...o });
    this.mats = { wall: mat(0xfbf9f4), cut: mat(0x1b3f9c), floor: mat(0xd2ab7c, { side: T.DoubleSide }), wet: mat(0xb9cdd6, { side: T.DoubleSide }), glass: mat(0x9fd3ea, { transparent: true, opacity: 0.35, roughness: 0.1, depthWrite: false }), frame: mat(0xffffff, { roughness: 0.5 }), door: mat(0x9a6236, { roughness: 0.6 }), column: mat(0x9aa2b1), stair: mat(0xe2ddd2), rail: mat(0x3a4150, { roughness: 0.5 }), ceil: mat(0xfbfaf7, { roughness: 1, side: T.DoubleSide }), ...Object.fromEntries(Object.entries(FMATS).map(([k, [c, r]]) => [k, mat(c, { roughness: r })])) as Record<FMat, T.MeshStandardMaterial> };
    this.scene.add(this.sky, this.sun, this.sun.target, this.fill, this.group); this.fill.position.set(0.8, 0.5, 0.35);
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -0.0005; this.sun.shadow.normalBias = 0.03;
    this.ground = new T.Mesh(new T.CircleGeometry(1, 64), mat(0xffffff)); this.ground.rotation.x = -Math.PI / 2; this.ground.position.y = -0.03; this.ground.receiveShadow = true; this.scene.add(this.ground);
    this.ctl = new OrbitControls(this.cam, this.r.domElement);
    this.ctl.maxPolarAngle = Math.PI / 2 - 0.02; this.ctl.zoomToCursor = true; this.ctl.addEventListener('change', () => { if (!this.walking) this.draw(); });
    new ResizeObserver(() => this.size()).observe(host);
  }
  private size() { const w = this.host.clientWidth, h = this.host.clientHeight; if (!w || !h) return; this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.render(); }

  dark(on: boolean) { const c = on ? 0x0d1a3a : 0xe4ebfa; this.scene.background = new T.Color(c); this.scene.fog = null; this.groundColor = on ? 0x1a2c5c : 0xcfdaf2; if (!this.walking) (this.ground.material as T.MeshStandardMaterial).color.set(this.groundColor); this.draw(); }

  load(list: Storey[], refit: boolean) {
    const last = list[list.length - 1], floor = last.floor;
    for (const o of this.group.children) o.traverse(q => { if (q instanceof T.Mesh) (q.geometry as T.BufferGeometry).dispose(); });
    this.group.clear(); this.leaves = [];
    const built = modelMeshes(list);
    for (const [k, b] of Object.entries(built.mesh) as [Mat, Mesh3][]) if (b.pos.length) {
      const o = new T.Mesh(b.geometry(), this.mats[k]); o.receiveShadow = k !== 'glass'; o.castShadow = k !== 'glass' && k !== 'floor' && k !== 'wet'; this.group.add(o);
    }
    for (const leaf of built.leaves) {
      const o = new T.Group(), g = new T.BoxGeometry(leaf.w, leaf.h, 0.04).translate(leaf.w / 2, leaf.h / 2 + 0.01, 0), b = new T.Mesh(g, this.mats.door); b.castShadow = b.receiveShadow = true;
      for (const z of [-0.045, 0.045]) { const k = new T.Mesh(new T.BoxGeometry(0.11, 0.018, 0.018).translate(leaf.w - 0.11, 1.02, z), this.mats.frame); o.add(k); }
      o.add(b); o.position.set(leaf.at[0], leaf.z, -leaf.at[1]); this.group.add(o); this.leaves.push({ leaf, o, k: 1 });
    }
    this.swing(() => 1, 1);
    const top = last.z + last.model.height - 0.06, roof = new Mesh3(); // duvar tepesinden az aşağıda: birleşimden güneş sızmasın
    for (const [x0, y0, x1, y1] of last.roof) roof.quad([x0, top, -y0], [x1, top, -y0], [x1, top, -y1], [x0, top, -y1]);
    this.roof = roof.pos.length ? roof.geometry() : null;
    this.labels.replaceChildren();
    this.tags = floor.rooms.filter(r => r.area > 1.5).map(r => { const el = document.createElement('span'), b = document.createElement('b'); b.textContent = r.name || 'Oda'; el.append(b, ` ${r.area.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} m²`); this.labels.append(el); return { el, at: new T.Vector3(r.at[0] + last.at[0], last.z + 0.05, -r.at[1] - last.at[1]) }; });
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
    if (moved) this.r.shadowMap.needsUpdate = true;
  }
  /** Gezinti: tavan kapanır, kamera kumandası karaktere geçer. */
  indoor(on: boolean) {
    if (on && !this.walking) this.saved = { p: this.cam.position.clone(), near: this.cam.near, far: this.cam.far };
    this.walking = on; this.ctl.enabled = !on; this.labels.hidden = on;
    this.cam.fov = on ? 62 : 45; this.cam.near = 0.05; this.cam.far = 500; this.cam.updateProjectionMatrix(); this.fill.intensity = on ? 0.9 : 0; this.sun.intensity = on ? 1.9 : 2.2; this.sky.intensity = on ? 2.2 : 2.6;
    (this.ground.material as T.MeshStandardMaterial).color.set(on ? 0x8fa67c : this.groundColor);
    if (this.ceiling) { this.scene.remove(this.ceiling); this.ceiling.geometry.dispose(); this.ceiling = null; }
    if (on && this.roof) { this.ceiling = new T.Mesh(this.roof.clone(), new T.MeshStandardMaterial({ color: 0xffffff, roughness: 1, side: T.DoubleSide })); this.ceiling.castShadow = this.ceiling.receiveShadow = true; this.scene.add(this.ceiling); }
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
