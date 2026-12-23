import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Model, Wall } from '../model/detect.ts';
import type { Floor } from '../model/rooms.ts';
import type { Pt } from '../scene/geom.ts';

/** Üçgenleri malzemesine göre toplayan basit ağ kurucu. Çizimin x,y'si modelde x,-z olur; y yukarıdır. */
class Mesh3 {
  pos: number[] = [];
  tri(a: number[], b: number[], c: number[]) { this.pos.push(...a, ...b, ...c); }
  quad(a: number[], b: number[], c: number[], d: number[]) { this.tri(a, b, c); this.tri(a, c, d); }
  geometry(): T.BufferGeometry { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(this.pos, 3)); g.computeVertexNormals(); return g; }
}
type Mat = 'wall' | 'cut' | 'floor' | 'wet' | 'glass' | 'frame' | 'door' | 'column';
const v3 = ([x, y]: Pt, h: number) => [x, h, -y];

export function modelMeshes(m: Model, floor: Floor): Record<Mat, Mesh3> {
  const out = {} as Record<Mat, Mesh3>;
  for (const k of ['wall', 'cut', 'floor', 'wet', 'glass', 'frame', 'door', 'column'] as Mat[]) out[k] = new Mesh3();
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
    out.cut.quad(v3(p(0, -t), H), v3(p(l, -t), H), v3(p(l, t), H), v3(p(0, t), H));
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
        // Kanat, plandaki gibi 90° açık durur.
        const leaf = (s: number, w: number) => { const e = o.side * t, z = o.side * (t + w); box(s - 0.02, s + 0.02, Math.min(e, z), Math.max(e, z), 0.01, head - f, 'door', 'door'); };
        const width = s1 - s0 - 2 * f;
        if (o.double) { leaf(s0 + f + 0.02, width / 2); leaf(s1 - f - 0.02, width / 2); } else leaf(o.hinge ? s1 - f - 0.02 : s0 + f + 0.02, width);
      }
    }
  }
  for (const c of m.columns) prism(T.ShapeUtils.isClockWise(c.pts.map(q => new T.Vector2(q[0], q[1]))) ? [...c.pts].reverse() : c.pts, 0, (c.h ?? m.height) + 0.01, 'column', 'cut');
  for (const [x0, y0, x1, y1, r] of floor.rects) out[r >= 0 && /BANYO|WC|DUŞ|TUVALET|ISLAK|ÇAMAŞIR|BATH|TOILET|WET/i.test(floor.rooms[r].name.toLocaleUpperCase('tr')) ? 'wet' : 'floor'].quad([x0, 0, -y0], [x1, 0, -y0], [x1, 0, -y1], [x0, 0, -y1]);
  return out;
}

export class View3 {
  private r: T.WebGLRenderer; private scene = new T.Scene(); private cam = new T.PerspectiveCamera(45, 1, 0.1, 2000);
  private ctl: OrbitControls; private sun = new T.DirectionalLight(0xfff4e2, 2.2); private group = new T.Group(); private ground: T.Mesh;
  private mats: Record<Mat, T.MeshStandardMaterial>; private tags: { el: HTMLElement; at: T.Vector3 }[] = [];
  private raf = 0; private box = new T.Box3(); showNames = true;

  constructor(private host: HTMLElement, private labels: HTMLElement) {
    this.r = new T.WebGLRenderer({ antialias: true });
    this.r.setPixelRatio(Math.min(2, devicePixelRatio || 1));
    this.r.shadowMap.enabled = true; this.r.shadowMap.type = T.PCFSoftShadowMap; this.r.shadowMap.autoUpdate = false;
    host.prepend(this.r.domElement);
    const mat = (color: number, o: Partial<T.MeshStandardMaterialParameters> = {}) => new T.MeshStandardMaterial({ color, roughness: 0.9, ...o });
    this.mats = { wall: mat(0xfbf9f4), cut: mat(0x1b3f9c), floor: mat(0xd2ab7c, { side: T.DoubleSide }), wet: mat(0xb9cdd6, { side: T.DoubleSide }), glass: mat(0x9fd3ea, { transparent: true, opacity: 0.35, roughness: 0.1, depthWrite: false }), frame: mat(0xffffff, { roughness: 0.5 }), door: mat(0x9a6236, { roughness: 0.6 }), column: mat(0x9aa2b1) };
    this.scene.add(new T.HemisphereLight(0xf4f7ff, 0xd9d0c2, 2.6), this.sun, this.sun.target, this.group);
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -0.0005; this.sun.shadow.normalBias = 0.03;
    this.ground = new T.Mesh(new T.CircleGeometry(1, 64), mat(0xffffff)); this.ground.rotation.x = -Math.PI / 2; this.ground.position.y = -0.03; this.ground.receiveShadow = true; this.scene.add(this.ground);
    this.ctl = new OrbitControls(this.cam, this.r.domElement);
    this.ctl.maxPolarAngle = Math.PI / 2 - 0.02; this.ctl.zoomToCursor = true; this.ctl.addEventListener('change', () => this.draw());
    new ResizeObserver(() => this.size()).observe(host);
  }
  private size() { const w = this.host.clientWidth, h = this.host.clientHeight; if (!w || !h) return; this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.render(); }

  dark(on: boolean) { const c = on ? 0x0d1a3a : 0xe4ebfa; this.scene.background = new T.Color(c); this.scene.fog = null; (this.ground.material as T.MeshStandardMaterial).color.set(on ? 0x1a2c5c : 0xcfdaf2); this.draw(); }

  load(m: Model, floor: Floor, refit: boolean) {
    for (const o of this.group.children) (o as T.Mesh).geometry.dispose();
    this.group.clear();
    for (const [k, b] of Object.entries(modelMeshes(m, floor)) as [Mat, Mesh3][]) if (b.pos.length) {
      const o = new T.Mesh(b.geometry(), this.mats[k]); o.receiveShadow = k !== 'glass'; o.castShadow = k !== 'glass' && k !== 'floor' && k !== 'wet'; this.group.add(o);
    }
    this.labels.replaceChildren();
    this.tags = floor.rooms.filter(r => r.area > 1.5).map(r => { const el = document.createElement('span'), b = document.createElement('b'); b.textContent = r.name || 'Oda'; el.append(b, ` ${r.area.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} m²`); this.labels.append(el); return { el, at: new T.Vector3(r.at[0], 0.05, -r.at[1]) }; });
    if (this.group.children.length) this.box.setFromObject(this.group);
    const c = this.box.getCenter(new T.Vector3()), s = this.box.getSize(new T.Vector3()), R = Math.max(4, Math.hypot(s.x, s.z) / 2);
    this.ground.position.set(c.x, -0.03, c.z); this.ground.scale.setScalar(R * 12);
    this.sun.position.set(c.x - R * 0.9, R * 1.7, c.z + R * 0.7); this.sun.target.position.copy(c);
    const k = this.sun.shadow.camera; k.left = k.bottom = -R * 1.25; k.right = k.top = R * 1.25; k.near = 0.1; k.far = R * 5; k.updateProjectionMatrix();
    this.r.shadowMap.needsUpdate = true;
    if (refit) this.fit(); else this.draw();
  }
  fit(top = false) {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (w && h) { this.r.setSize(w, h, false); this.cam.aspect = w / h; }
    const c = this.box.getCenter(new T.Vector3()), s = this.box.getSize(new T.Vector3()), dir = (top ? new T.Vector3(0, 1, 0.0005) : new T.Vector3(0.23, 0.78, 0.62)).normalize();
    c.y = 0; this.ctl.target.copy(c);
    // Kutunun sekiz köşesi de ekranda kalana dek uzaklaş; altta araç çubuğu payı bırak.
    let d = Math.max(3, Math.hypot(s.x, s.z) * 0.4);
    const q = new T.Vector3(), foot = Math.min(0.3, 190 / (this.host.clientHeight || 800));
    for (let i = 0; i < 80; i++, d *= 1.05) {
      this.cam.position.copy(c).addScaledVector(dir, d); this.cam.near = d / 200; this.cam.far = d * 40; this.cam.updateProjectionMatrix(); this.cam.lookAt(c); this.cam.updateMatrixWorld();
      let ok = true;
      for (let k = 0; k < 8 && ok; k++) { q.set(k & 1 ? this.box.max.x : this.box.min.x, k & 2 ? this.box.max.y : 0, k & 4 ? this.box.max.z : this.box.min.z).project(this.cam); ok = Math.abs(q.x) < 0.94 && q.y < 0.95 && q.y > -1 + foot && q.z < 1; }
      if (ok) break;
    }
    this.ctl.update(); this.draw();
  }
  draw() { if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.render(); }); }
  render() {
    this.r.render(this.scene, this.cam);
    const w = this.host.clientWidth, h = this.host.clientHeight, p = new T.Vector3(), used: [number, number][] = [];
    for (const t of this.tags) {
      p.copy(t.at).project(this.cam);
      const x = (p.x + 1) / 2 * w, y = (1 - p.y) / 2 * h, clash = used.some(q => Math.abs(q[0] - x) < 78 && Math.abs(q[1] - y) < 34);
      const show = this.showNames && p.z < 1 && !clash; if (show) used.push([x, y]);
      t.el.style.display = show ? '' : 'none'; t.el.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%)`;
    }
  }
}
