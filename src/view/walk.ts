import * as T from 'three';
import { corners } from '../model/detect.ts';
import { footprint } from '../model/stairs.ts';
import type { Storey } from '../model/storeys.ts';
import { BODY, building, ceiling, clearance, ground, ray, resolve, walk, type Solids } from '../model/solid.ts';
import { outline } from '../model/furniture.ts';
import { inside, type Pt } from '../scene/geom.ts';
import type { View3 } from './three.ts';

const WALK = 1.9, RUN = 4.6, JUMP = 3.6, G = 10;
/** Bundan dar geçişler kırmızı gösterilir. */
const NARROW = 0.9;
const nf = (v: number, d = 2) => v.toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });

/** 1,75 m boyunda, baretli şantiye görevlisi. Kollar ve bacaklar yürüyüşe göre sallanır. */
class Avatar {
  root = new T.Group(); private body = new T.Group(); private legs: T.Group[] = []; private knees: T.Group[] = []; private arms: T.Group[] = []; private elbows: T.Group[] = [];
  private shadow: T.Mesh; private phase = 0; private amp = 0;
  constructor() {
    const mat = (c: number, r = 0.8) => new T.MeshStandardMaterial({ color: c, roughness: r });
    const vest = mat(0xff7a1a), shirt = mat(0x24427e), pants = mat(0x2b3040), skin = mat(0xd9a27c), boot = mat(0x4a3423), hat = mat(0xffd21f, 0.35), band = mat(0xf4f6da, 0.4);
    const add = (p: T.Object3D, g: T.BufferGeometry, m: T.Material, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) => { const o = new T.Mesh(g, m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); p.add(o); return o; };
    const joint = (p: T.Object3D, x: number, y: number) => { const g = new T.Group(); g.position.set(x, y, 0); p.add(g); return g; };
    this.root.add(this.body); // -z ileri
    add(this.body, new T.CapsuleGeometry(0.165, 0.3, 6, 16), vest, 0, 1.18, 0, 1.12, 1, 0.74);
    add(this.body, new T.CylinderGeometry(0.187, 0.187, 0.045, 20), band, 0, 1.12, 0, 1, 1, 0.68); add(this.body, new T.CylinderGeometry(0.187, 0.187, 0.045, 20), band, 0, 1.24, 0, 1, 1, 0.68);
    add(this.body, new T.CapsuleGeometry(0.14, 0.06, 4, 14), pants, 0, 0.91, 0, 1.08, 0.9, 0.78);
    add(this.body, new T.CylinderGeometry(0.05, 0.055, 0.1, 12), skin, 0, 1.47, 0);
    add(this.body, new T.SphereGeometry(0.108, 20, 16), skin, 0, 1.59, 0, 0.92, 1.12, 1);
    add(this.body, new T.SphereGeometry(0.135, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), hat, 0, 1.63, 0, 1, 0.95, 1.12); add(this.body, new T.CylinderGeometry(0.15, 0.155, 0.018, 20), hat, 0, 1.632, -0.03, 1, 1, 1.15);
    for (const x of [-1, 1]) {
      const hip = joint(this.body, x * 0.092, 0.9), knee = joint(hip, 0, -0.42); this.legs.push(hip); this.knees.push(knee);
      add(hip, new T.CapsuleGeometry(0.078, 0.3, 4, 12), pants, 0, -0.2, 0); add(knee, new T.CapsuleGeometry(0.062, 0.28, 4, 12), pants, 0, -0.18, 0); add(knee, new T.BoxGeometry(0.1, 0.09, 0.25), boot, 0, -0.435, -0.04);
      const sh = joint(this.body, x * 0.225, 1.38), el = joint(sh, 0, -0.27); this.arms.push(sh); this.elbows.push(el);
      add(sh, new T.CapsuleGeometry(0.052, 0.2, 4, 10), shirt, 0, -0.12, 0); add(el, new T.CapsuleGeometry(0.043, 0.18, 4, 10), shirt, 0, -0.11, 0); add(el, new T.SphereGeometry(0.048, 10, 8), skin, 0, -0.26, 0);
    }
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d')!, g = x.createRadialGradient(32, 32, 4, 32, 32, 31); g.addColorStop(0, '#0008'); g.addColorStop(1, '#0000'); x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    this.shadow = new T.Mesh(new T.PlaneGeometry(0.85, 0.85), new T.MeshBasicMaterial({ map: new T.CanvasTexture(c), transparent: true, depthWrite: false })); this.shadow.rotation.x = -Math.PI / 2; this.root.add(this.shadow);
  }
  pose(speed: number, z: number, dt: number) {
    const run = Math.min(1, Math.max(0, (speed - WALK) / (RUN - WALK))), air = z > 0.02;
    this.amp += ((speed > 0.1 ? 0.5 + run * 0.4 : 0) - this.amp) * Math.min(1, dt * 10);
    this.phase += dt * speed * (4.3 - run * 1.9);
    const s = Math.sin(this.phase), a = this.amp;
    [s, -s].forEach((v, i) => {
      this.legs[i].rotation.x = air ? (i ? 0.7 : -0.2) : v * a; this.knees[i].rotation.x = air ? -0.9 : -Math.max(0, Math.sin(this.phase + (i ? Math.PI : 0) + 2.1)) * a * (1.2 + run);
      this.arms[i].rotation.x = air ? 0.5 : -v * a * 0.85; this.arms[i].rotation.z = (i ? 1 : -1) * 0.09; this.elbows[i].rotation.x = 0.18 + run * 1.2 + a * 0.2;
    });
    this.body.rotation.x = -run * 0.13 * Math.min(1, a * 2); this.body.position.y = Math.abs(Math.cos(this.phase)) * a * 0.045 - a * 0.02;
    this.shadow.position.y = 0.015 - z;
  }
  visible(on: boolean) { this.body.visible = on; }
}

export class Walker {
  pos: Pt = [0, 0]; private z = 0; private vz = 0; private yaw = 0; private pitch = -0.2; private face = 0; private speed = 0;
  private dist = 3; private near = 3; private first = false;
  private keys = new Set<string>(); private stick: Pt = [0, 0]; private raf = 0; private last = 0; private tick = 0;
  private av = new Avatar(); private solid: Solids = { blocks: [], posts: [] }; private list: Storey[] = []; private cur = 0; private home: { p: Pt; z: number; yaw: number } = { p: [0, 0], z: 0, yaw: 0 };
  private map: { x: number; y: number; k: number; bg: HTMLCanvasElement } | null = null; private range = 100; private floorZ = 0;

  constructor(private v: View3, private hud: { room: HTMLElement; gap: HTMLElement; map: HTMLCanvasElement; stick: HTMLElement; jump: HTMLElement; help: HTMLElement; level: (i: number) => void; lights: HTMLElement }) {
    const el = v.r.domElement, drags = new Map<number, Pt>();
    const look = (dx: number, dy: number, k: number) => { this.yaw -= dx * k; this.pitch = Math.max(-1.2, Math.min(1.1, this.pitch - dy * k)); };
    el.addEventListener('pointerdown', e => { if (!this.on) return; el.setPointerCapture(e.pointerId); drags.set(e.pointerId, [e.clientX, e.clientY]); });
    el.addEventListener('pointermove', e => {
      if (!this.on) return;
      if (document.pointerLockElement === el) { look(e.movementX, e.movementY, 0.0025); return; }
      const p = drags.get(e.pointerId); if (!p) return;
      look(e.clientX - p[0], e.clientY - p[1], 0.0055); drags.set(e.pointerId, [e.clientX, e.clientY]);
    });
    for (const t of ['pointerup', 'pointercancel'] as const) el.addEventListener(t, e => drags.delete(e.pointerId));
    // Fareyi kilitlemek her yerde serbest değil; olmazsa sürükleyerek bakılır.
    el.addEventListener('dblclick', () => { if (!this.on) return; try { void Promise.resolve(el.requestPointerLock()).catch(() => {}); } catch { /* izin yok */ } });
    el.addEventListener('wheel', e => { if (!this.on) return; e.preventDefault(); this.first = false; this.dist = Math.max(1.2, Math.min(7, this.dist * Math.exp(e.deltaY * 0.001))); }, { passive: false });
    addEventListener('keydown', e => { if (!this.on || e.ctrlKey || e.metaKey || e.altKey || e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement) return; if (/^(Key[WASD]|Arrow|Space|Shift)/.test(e.code)) { e.preventDefault(); this.keys.add(e.code); this.hud.help.classList.add('seen'); } else if (e.code === 'KeyV' && !e.repeat) this.toggleView(); else if ((e.code === 'KeyF' || e.code === 'KeyG') && !e.repeat) this.press(e.code === 'KeyF' ? 0 : 1); });
    addEventListener('keyup', e => this.keys.delete(e.code)); addEventListener('blur', () => this.keys.clear());
    // Dokunmatik kol
    const pad = hud.stick, knob = pad.firstElementChild as HTMLElement; let id = -1;
    const set = (e: PointerEvent) => { const r = pad.getBoundingClientRect(), R = r.width / 2; let x = (e.clientX - r.left - R) / R, y = (e.clientY - r.top - R) / R; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } this.stick = [x, -y]; knob.style.transform = `translate(${x * R * 0.6}px,${y * R * 0.6}px)`; };
    pad.addEventListener('pointerdown', e => { id = e.pointerId; pad.setPointerCapture(id); set(e); hud.help.classList.add('seen'); }); pad.addEventListener('pointermove', e => { if (e.pointerId === id) set(e); });
    for (const t of ['pointerup', 'pointercancel'] as const) pad.addEventListener(t, () => { id = -1; this.stick = [0, 0]; knob.style.transform = ''; });
    hud.jump.addEventListener('pointerdown', () => this.jump());
    hud.map.addEventListener('click', e => { const m = this.map; if (!m) return; const r = hud.map.getBoundingClientRect(); this.go([m.x + (e.clientX - r.left) * hud.map.width / r.width / m.k, m.y - (e.clientY - r.top) * hud.map.height / r.height / m.k]); });
  }
  /** Yakındaki anahtarın düğmeleri. */
  private keysNear: string[][] = []; private shown = '';
  private switches() {
    const { groups, at } = this.v.lamps.near(this.pos, this.z), box = this.hud.lights, seen = !at || ray(this.solid, [...this.pos, this.z + 1.1], ((d: Pt, l: number) => [d[0] / l, d[1] / l, 0] as [number, number, number])([at[0] - this.pos[0], at[1] - this.pos[1]], Math.hypot(at[0] - this.pos[0], at[1] - this.pos[1]) || 1), 3) > Math.hypot(at[0] - this.pos[0], at[1] - this.pos[1]) - 0.15, g = seen ? groups : [], text = g.map(q => `${q.name}${this.v.lamps.isOn(q.keys) ? 'nı kapat' : 'nı aç'}`.replace('ışıknı', 'ışığı')).join('|');
    this.keysNear = g.map(q => q.keys); if (text === this.shown) return; this.shown = text; box.hidden = !text;
    box.replaceChildren(...(text ? text.split('|') : []).map((t, i) => { const b = document.createElement('button'), k = document.createElement('kbd'); k.textContent = 'FG'[i]; b.append(k, t); b.onclick = () => { b.blur(); this.press(i); }; return b; }));
  }
  private press(i: number) { const k = this.keysNear[i]; if (!k) return; this.v.light(k); this.switches(); }
  get on() { return this.raf !== 0; }
  toggleView() { this.first = !this.first; }
  private jump() { if (this.z <= ground(this.solid, this.pos, this.z) + 1e-3 && this.vz <= 0) this.vz = JUMP; }
  /** Bir noktaya ışınlar; duvarın içine denk gelirse yanına koyar. */
  go(p: Pt, z = this.list[this.cur].z) { this.pos = resolve(this.solid, p, z); this.z = ground(this.solid, this.pos, z); this.vz = 0; this.storey(); }
  reset() { this.pos = [...this.home.p]; this.yaw = this.face = this.home.yaw; this.pitch = -0.2; this.z = this.home.z; this.vz = 0; this.near = this.dist; this.storey(); }
  /** Seçilen katın en geniş yerine geçer. */
  level(i: number) { const s = this.spawn(i); this.pos = s.p; this.z = s.z; this.vz = 0; this.yaw = this.face = s.yaw; this.near = this.dist; this.storey(); }
  /** Bulunulan kat değişince harita da değişir. */
  private storey(force = false) { let i = 0; this.list.forEach((f, k) => { if (f.z <= this.z + 0.35) i = k; }); if (i === this.cur && !force) return; this.cur = i; this.drawMap(); this.hud.level(i); }

  start(list: Storey[], fresh: boolean) {
    this.stop(); this.list = list; this.solid = building(list); this.cur = Math.min(this.cur, list.length - 1);
    this.v.indoor(true); this.v.scene.add(this.av.root);
    if (fresh) { this.home = this.spawn(Math.max(0, list.findIndex(f => f.z >= 0))); this.reset(); } else this.go(this.pos, this.z);
    this.storey(true); this.shown = '-';
    this.last = performance.now(); this.v.swing(() => 0, 1);
    const loop = (t: number) => { this.raf = requestAnimationFrame(loop); const dt = Math.min(0.05, (t - this.last) / 1000); this.last = t; if (!document.hidden) this.step(dt); };
    this.raf = requestAnimationFrame(loop);
  }
  stop() { if (!this.raf) return; cancelAnimationFrame(this.raf); this.raf = 0; this.keys.clear(); this.stick = [0, 0]; this.v.scene.remove(this.av.root); this.v.indoor(false); if (document.pointerLockElement) document.exitPointerLock(); }

  /** En büyük odanın eşyasız en geniş yerinde, en uzun görüşe dönük başlar. */
  private spawn(level: number): { p: Pt; z: number; yaw: number } {
    const f = this.list[level], R = f.floor.rooms, z = f.z, big = R.reduce((b, r, i) => (b < 0 || r.area > R[b].area ? i : b), -1);
    let p: Pt = [0, 0], best = -1;
    for (const [x0, y0, x1, y1, r] of f.slab) if (big < 0 || r === big) for (let x = x0 + Math.min(0.25, (x1 - x0) / 2); x < x1; x += 0.5) for (let y = y0 + Math.min(0.25, (y1 - y0) / 2); y < y1; y += 0.5) {
      if (this.solid.posts.some(q => q.h1 > z + 0.05 && (q.h0 ?? 0) < z + BODY.height && inside(q.pts, x, y))) continue;
      let s = 4; for (let i = 0; i < 12 && s > best; i++) s = Math.min(s, ray(this.solid, [x, y, z + 0.3], [Math.cos(i * Math.PI / 6), Math.sin(i * Math.PI / 6), 0], s));
      if (s > best) { best = s; p = [x, y]; }
    }
    if (big < 0 && f.model.walls.length) { const c = f.model.walls.flatMap(corners); p = [Math.min(...c.map(q => q[0])) - 2, Math.min(...c.map(q => q[1])) - 2]; }
    p = resolve(this.solid, p, z);
    let yaw = 0, far = -1;
    for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8, l = ray(this.solid, [p[0], p[1], z + 1.5], [-Math.sin(a), Math.cos(a), 0], 30); if (l > far + 0.01) { far = l; yaw = a; } }
    return { p, z, yaw };
  }
  private room(): number { const f = this.list[this.cur], x = this.pos[0] - f.at[0], y = this.pos[1] - f.at[1], r = f.floor.rects.find(q => x >= q[0] && x < q[2] && y >= q[1] && y < q[3]); return r ? r[4] : -2; }

  step(dt: number) {
    const k = (a: string, b: string) => (this.keys.has(a) || this.keys.has(b) ? 1 : 0);
    let f = k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown') + this.stick[1], r = k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft') + this.stick[0];
    const mag = Math.min(1, Math.hypot(f, r)); if (mag > 0.05) { const l = Math.hypot(f, r); f /= l; r /= l; }
    const fast = k('ShiftLeft', 'ShiftRight') || Math.hypot(...this.stick) > 0.95, goal = mag > 0.05 ? (fast ? RUN : WALK * mag) : 0;
    this.speed += (goal - this.speed) * Math.min(1, dt * 9);
    if (this.keys.has('Space')) this.jump();
    // yaw 0: planda yukarı (+y). İleri = (-sin, cos), sağ = (cos, sin)
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    let real = 0;
    if (mag > 0.05) {
      const dx = -s * f + c * r, dy = c * f + s * r, to = Math.atan2(-dx, dy), d = Math.atan2(Math.sin(to - this.face), Math.cos(to - this.face));
      this.face += d * Math.min(1, dt * 12);
      const old = this.pos; this.pos = walk(this.solid, old, dx * this.speed * dt, dy * this.speed * dt, this.z);
      this.pos = [Math.max(-this.range, Math.min(this.range, this.pos[0])), Math.max(-this.range, Math.min(this.range, this.pos[1]))];
      real = dt ? Math.hypot(this.pos[0] - old[0], this.pos[1] - old[1]) / dt : 0;
    }
    const was = this.floorZ, floor = this.floorZ = ground(this.solid, this.pos, this.z);
    if (this.vz <= 0 && this.z <= was + 0.02 && this.z > floor && this.z - floor < 0.3) this.z = floor; // basamaktan inerken yere basılı kalır
    if (this.z > floor || this.vz > 0) { this.vz -= G * dt; this.z += this.vz * dt; const top = ceiling(this.solid, this.pos, this.z) - BODY.height - 0.05; if (this.z > top) { this.z = Math.max(floor, top); this.vz = Math.min(0, this.vz); } if (this.z <= floor) { this.z = floor; this.vz = 0; } } else this.z = floor;
    this.storey();
    const [x, y] = this.pos;
    this.av.root.position.set(x, this.z, -y); this.av.root.rotation.y = this.face; this.av.pose(Math.min(real, this.speed), this.z - floor, dt);
    this.v.swing(l => { const m = [l.at[0] + Math.cos(l.shut) * l.w / 2, l.at[1] + Math.sin(l.shut) * l.w / 2]; return Math.hypot(m[0] - x, m[1] - y) < 1.5 && Math.abs(l.z - this.z) < 1.2 ? 1 : 0; }, dt * 2.6);
    this.camera(dt); this.v.render();
    this.tick += dt; if (this.tick > 0.1) { this.tick = 0; this.info(); this.switches(); this.v.lamps.focus(this.pos); }
    this.marker();
  }
  private camera(dt: number) {
    const [x, y] = this.pos, s = Math.sin(this.yaw), c = Math.cos(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch), eye = this.z + 1.6;
    const look: [number, number, number] = [-s * cp, c * cp, sp], cam = this.v.cam;
    if (this.first) { this.av.visible(false); cam.position.set(x, eye, -y); cam.lookAt(x + look[0], eye + look[2], -(y + look[1])); return; }
    // Omuz üstü bakış: kamera sağa kayar, duvara gelince karaktere yaklaşır.
    const side = Math.max(0, Math.min(0.32, ray(this.solid, [x, y, eye], [c, s, 0], 0.6, 0.02) - 0.15)), px = x + c * side, py = y + s * side, back: [number, number, number] = [-look[0], -look[1], -look[2]];
    let d = Math.max(0.05, ray(this.solid, [px, py, eye], back, this.dist + 0.1, 0.1) - 0.1);
    if (back[2] < 0) d = Math.min(d, (eye - (this.z < -0.1 ? this.list[0].z : 0) - 0.15) / -back[2]);
    this.near = d < this.near ? d : this.near + (d - this.near) * Math.min(1, dt * 5);
    this.av.visible(this.near > 0.55);
    cam.position.set(px + back[0] * this.near, eye + back[2] * this.near, -(py + back[1] * this.near)); cam.lookAt(px + look[0] * 4, eye + look[2] * 4, -(py + look[1] * 4));
  }
  private info() {
    const id = this.room(), r = id >= 0 ? this.list[this.cur].floor.rooms[id] : null, g = clearance(this.solid, this.pos, this.z + 0.3);
    this.hud.room.textContent = r ? `${r.name || 'Oda'}, ${nf(r.area, 1)} m²` : id === -1 ? 'Kapı aralığı' : 'Dışarısı';
    this.hud.gap.textContent = g < 2 ? `Geçiş genişliği ${nf(g)} m` : ''; this.hud.gap.classList.toggle('bad', g < NARROW - 0.005);
  }
  private drawMap() {
    const S = this.list[this.cur], M = S.model, [ox, oy] = S.at, c = this.hud.map, p = this.list.flatMap(f => f.model.walls.flatMap(corners).concat(f.model.columns.flatMap(q => q.pts)).map((q): Pt => [q[0] + f.at[0], q[1] + f.at[1]])); if (!p.length) { this.map = null; return; }
    const xs = p.map(q => q[0]), ys = p.map(q => q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), k = Math.min(c.width / (x1 - x0 + 2.4), c.height / (y1 - y0 + 2.4));
    this.range = Math.max(...[x0, x1, y0, y1].map(Math.abs)) + 40;
    const bg = document.createElement('canvas'); bg.width = c.width; bg.height = c.height;
    const m = this.map = { x: (x0 + x1) / 2 - c.width / 2 / k, y: (y0 + y1) / 2 + c.height / 2 / k, k, bg }, g = bg.getContext('2d')!;
    const poly = (w: Pt[], f: string) => { const q = w.map((v): Pt => [v[0] + ox, v[1] + oy]); g.fillStyle = f; g.beginPath(); q.forEach(([x, y], i) => (i ? g.lineTo((x - m.x) * k, (m.y - y) * k) : g.moveTo((x - m.x) * k, (m.y - y) * k))); g.fill(); };
    g.fillStyle = '#ffffff'; for (const [a, b, d, e] of S.slab) g.fillRect((a - m.x) * k, (m.y - e) * k, (d - a) * k + 0.6, (e - b) * k + 0.6);
    for (const i of M.items ?? []) if (!i.on) poly(outline(i), '#cfd6e4');
    for (const s of S.up) for (const q of footprint(s)) poly(q.map((v): Pt => [v[0] - ox, v[1] - oy]), '#e9c79a');
    for (const w of M.walls) { poly(corners({ ...w, t: Math.max(w.t, 2 / k) }), '#1b3f9c'); const l = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]); for (const o of w.openings) { const u = (s: number): Pt => [w.a[0] + (w.b[0] - w.a[0]) * s / l, w.a[1] + (w.b[1] - w.a[1]) * s / l]; poly(corners({ ...w, a: u(o.s), b: u(o.s + o.w), t: Math.max(w.t, 2 / k) + 0.02 }), o.kind === 'window' ? '#7fd0e8' : '#ffffff'); } }
    for (const q of M.columns) poly(q.pts, '#5d6679');
  }
  private marker() {
    const m = this.map, c = this.hud.map, g = c.getContext('2d')!; g.clearRect(0, 0, c.width, c.height); if (!m) return;
    g.drawImage(m.bg, 0, 0); g.save(); g.translate((this.pos[0] - m.x) * m.k, (m.y - this.pos[1]) * m.k); g.rotate(-this.yaw);
    g.fillStyle = '#e3342f'; g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, -15); g.lineTo(10, 11); g.lineTo(0, 5); g.lineTo(-10, 11); g.closePath(); g.stroke(); g.fill(); g.restore();
  }
}
