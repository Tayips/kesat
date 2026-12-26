import type { Scene } from './scene/build.ts';
import { inside, type Pt } from './scene/geom.ts';
import { along, corners, detect, guessRoles, opening, within, type Kind, type Model, type Opening, type Role, type Roles, type Wall } from './model/detect.ts';
import { FURN, furnish, outline, type Item } from './model/furniture.ts';
import { clash, fit } from './model/place.ts';
import { center, findStairs, flip, footprint } from './model/stairs.ts';
import { back, fit as seat, overhang, sideOf, slide, SLIP, type Edge, type Move } from './model/seat.ts';
import { align, build, kotOf, levelOf, overlap, type Part, type Storey } from './model/storeys.ts';
import { inPlan, plans, rooms, type Floor, type Label, type Plan } from './model/rooms.ts';
import { finishes, floorFor, locator, setFinish, type Finish } from './model/finish.ts';
import { tangles, tidy } from './model/tidy.ts';
import { mount, wiring, type Wiring } from './model/electric.ts';
import type { View } from './view/view.ts';

export type EditTool = 'select' | 'wall' | 'door' | 'window' | 'column' | 'item';
interface Sel { type: 'wall' | 'opening' | 'column' | 'item' | 'stair'; i: number; o?: Opening }
/** moves: küçük farkı kapatan kaydırmalar. over: çıkma olabilecek büyük taşmalar. loose: ortak duvar az, yer tahmini. */
interface Seat { moves: Move[]; over: Edge[]; loose: boolean }
/** models: elle değiştirilen planlar. level: planın kullanıcı seçtiği katı (null: binaya dahil değil). nudge: hizaya elle eklenen kaydırma. seat: katların birkaç santimlik farkı kapatılsın mı (hiç yoksa eski kayıt). tidy: iç içe eşyalar ayrıldı mı (yoksa eski kayıt). */
interface Place { level: Record<number, number | null>; nudge: Record<number, Pt>; facade?: string; seat?: boolean; tidy?: boolean }
interface Saved { roles: Record<Role, string[]>; plan: number; model?: Model; models?: Record<number, Model>; place?: Place }
interface State { models: Record<number, Model>; roles: Roles; plan: number; place: Place }
interface Drag { kind: 'a' | 'b' | 'opening'; wall: Wall; o?: Opening; grab: number; before: string; moved: boolean }

const ROLE: [Role, string][] = [['wall', 'Duvar'], ['door', 'Kapı'], ['window', 'Pencere'], ['column', 'Kolon']];
const COLOR = { wall: '#1b3f9c', door: '#c2560c', window: '#0a93b8', gap: '#7a6a00', column: '#5d6679', item: '#7d5ba6', stair: '#a8641f', sel: '#e3342f' };
const HINT: Record<EditTool, string> = { select: '', wall: 'Duvarın başına, sonra sonuna tıklayın', door: 'Kapının ortası için duvara tıklayın', window: 'Pencerenin ortası için duvara tıklayın', column: 'Kolonun ortasına tıklayın', item: 'Listeden bir eşya seçin' };
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const el = <K extends keyof HTMLElementTagNameMap>(t: K, text = '', props: Record<string, unknown> = {}): HTMLElementTagNameMap[K] => { const e = document.createElement(t); if (text) e.textContent = text; Object.assign(e, props); return e; };

export const levelName = (l: number) => (l === 99 ? 'Çatı katı' : l === 0 ? 'Zemin kat' : l === -1 ? 'Bodrum' : l < 0 ? `${-l}. bodrum` : `${l}. kat`);

export class Editor {
  model: Model = { height: 2.8, walls: [], columns: [], single: false };
  floor: Floor = { rooms: [], rects: [] };
  tool: EditTool = 'select';
  private scene!: Scene; private k = 1; private key = '';
  private roles: Roles = { wall: [], door: [], window: [], column: [] };
  private wires: Wiring = { marks: [], wires: [] }; private full!: Model; private list: Plan[] = []; plan = 0; private labels: Label[] = [];
  private models: Record<number, Model> = {}; private place: Place = { level: {}, nudge: {}, seat: true, tidy: true }; private high: Record<number, number> = {}; private hit = false;
  private raw = new Map<number, Model>(); private floors = new Map<number, Floor>(); private aligned = new Map<string, Pt>(); private seated: Map<number, Seat> | null = null;
  private undoStack: string[] = []; private sel: Sel | null = null; private drag: Drag | null = null;
  private haul: { i: number; grab: Pt; before: string; moved: boolean; lifted: boolean } | null = null;
  /** Yerleştirilmek üzere seçilen eşya. */ template: Item | null = null; /** Seçim değişince çağrılır. */ selected: () => void = () => {};
  private start0: Pt | null = null; private hover: Pt | null = null;

  constructor(private view: View, private snap: (x: number, y: number, r: number) => Pt, private changed: (refit: boolean) => void, private hint: (s: string) => void) {}

  open(scene: Scene, name: string, k: number) {
    this.scene = scene; this.k = k; this.key = `kesat.model.${name}|${scene.segs.length}|${k}`;
    this.labels = scene.texts.flatMap(t => t.lines.slice(0, 1).map((text): Label => ({ text, at: [t.m[4] * k, t.m[5] * k], size: Math.hypot(t.m[2], t.m[3]) * k })));
    this.wires = wiring(scene, k); this.undoStack = []; this.sel = null; this.models = {}; this.place = { level: {}, nudge: {}, seat: true, tidy: true };
    let saved: Saved | null = null;
    try { saved = JSON.parse(localStorage.getItem(this.key) ?? 'null') as Saved | null; } catch { /* depolama kapalı */ }
    if (saved) {
      const names = saved.roles, ids = (r: Role) => names[r].map(n => scene.layers.findIndex(l => l.name === n)).filter(i => i >= 0);
      this.roles = { wall: ids('wall'), door: ids('door'), window: ids('window'), column: ids('column') };
      this.redetect(); this.plan = Math.min(saved.plan, this.list.length - 1); this.place = saved.place ?? this.place; this.models = saved.models ?? (saved.model ? { [this.plan]: saved.model } : {});
      for (const [i, m] of Object.entries(this.models)) { const r = this.extract(Number(i)); m.items ??= r.items; m.stairs ??= r.stairs; }
      this.renew();
    } else { this.roles = guessRoles(scene, k); this.redetect(); this.plan = this.first(); }
    this.hit = !!saved; this.model = this.get(this.plan); this.commit(true);
  }
  private redetect() {
    this.full = detect(this.scene, this.k, this.roles);
    this.full.items = tidy(furnish(this.scene, this.k, this.full), this.full); this.full.stairs = findStairs(this.scene, this.k, this.full);
    this.list = plans(this.full, this.labels); this.raw.clear(); this.floors.clear(); this.aligned.clear(); this.seated = null;
    // Kat yükseklikleri: ardışık katların kot farkı
    this.high = {}; const s = this.stack(); let last = 0;
    s.forEach(({ plan }, i) => { const a = kotOf(this.list[plan], this.labels), n = s[i + 1], b = n ? kotOf(this.list[n.plan], this.labels) : null, h = a !== null && b !== null ? Math.round((b - a) * 100) / 100 : 0; if (h >= 2.2 && h <= 6.5) last = this.high[plan] = h; else if (last && !n) this.high[plan] = last; });
  }
  /** İlk gösterilecek plan: binanın zemin katı, bina yoksa en çok duvarı olan. */
  private first() { const s = this.stack(), g = s.find(q => q.level >= 0) ?? s[0]; return g ? g.plan : this.list.reduce((b, p, i) => (b < 0 || p.length > this.list[b].length ? i : b), -1); }
  /** Binayı oluşturan planlar, alttan üste. Aynı kat iki kez çizilmişse duvarı çok olan alınır. */
  stack(): { plan: number; level: number; name: string }[] {
    const by = new Map<number, number>();
    this.list.forEach((p, i) => { const own = this.place.level[i], l = own !== undefined ? own : levelOf(p.name); if (l === null) return; const j = by.get(l); if (j === undefined || (this.place.level[j] === undefined && (own !== undefined || p.length > this.list[j].length))) by.set(l, i); });
    return by.size < 2 ? [] : [...by].sort((a, b) => a[0] - b[0]).map(([level, plan]) => ({ level, plan, name: this.list[plan].name || levelName(level) }));
  }
  private get(i: number): Model { return this.models[i] ?? structuredClone(this.extract(i)); }
  private offset(a: number, b: number): Pt { const k = `${a},${b}`; let o = this.aligned.get(k); if (!o) this.aligned.set(k, o = align(this.drawn(a), this.drawn(b))); return o; }
  /** Binanın katlarının alttakine oturması için gereken kaydırmalar ve kalan uyarılar. */
  private seats(): Map<number, Seat> {
    if (this.seated) return this.seated; const out = this.seated = new Map<number, Seat>(), s = this.stack(), on = this.place.seat !== false;
    let low = s.length ? this.drawn(s[0].plan) : null, lf = low && rooms(low, []);
    for (let i = 1; i < s.length; i++) {
      const p = s[i].plan, at = this.offset(s[i - 1].plan, p), own = this.drawn(p), f = rooms(own, []), moves = seat(low!, lf!, own, f, at), now = on ? slide(own, moves) : own, nf = on && moves.length ? rooms(now, []) : f;
      out.set(p, { moves, over: overhang(lf!, now, nf, at).filter(e => e.by > SLIP + 0.02), loose: overlap(low!, own, at) < 0.25 * own.walls.reduce((n, w) => n + Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]), 0) }); low = now; lf = nf;
    }
    return out;
  }
  /** Eski sürümde kaydedilmiş projelerde elle değiştirilen katları da oturtur, iç içe eşyaları ayırır. */
  private renew() {
    if (!this.place.tidy) { this.place.tidy = true; for (const m of Object.values(this.models)) m.items = tidy(m.items ?? [], m); }
    if (this.place.seat !== undefined) return; this.place.seat = true; const s = this.stack();
    for (let i = 1; i < s.length; i++) { const p = s[i].plan, m = this.models[p]; if (!m || this.place.nudge[p]) continue; const low = this.get(s[i - 1].plan); this.models[p] = slide(m, seat(low, rooms(low, []), m, rooms(m, []), this.offset(s[i - 1].plan, p))); }
  }
  /** Küçük farkları kapatmayı açar ya da çizimdeki ölçülere döner. */
  private reseat(on: boolean) {
    const keep = this.model === this.models[this.plan]; this.remember(); if (!keep) delete this.models[this.plan];
    for (const [p, { moves }] of this.seats()) if (this.models[p]) this.models[p] = slide(this.models[p], on ? moves : back(moves));
    this.place.seat = on; this.seated = null; this.floors.clear(); this.model = this.get(this.plan); this.sel = null; this.commit(false);
  }
  /** 3B'de gösterilecek katlar. Seçili plan binanın parçası değilse yalnız o plan. */
  storeys(items = true): Storey[] {
    const s = this.stack(), list = s.some(q => q.plan === this.plan) ? s : [{ plan: this.plan, level: 0, name: this.list[this.plan]?.name ?? '' }]; return this.assemble(list, items);
  }
  /** Metrajı çıkarılabilecek planlar. use: başlangıçta seçili; binanın katları ve odası adlandırılmış ayrı yapılar (garaj gibi). */
  sections(): { plan: number; name: string; use: boolean; storey: Storey }[] {
    const s = this.stack(), inside = s.some(q => q.plan === this.plan), rest = this.list.map((_, i) => i).filter(i => !s.some(q => q.plan === i)), row = (f: Storey, name: string, use: boolean) => ({ plan: f.plan, name, use, storey: f });
    if (this.plan < 0 || !this.list.length) return this.assemble([{ plan: this.plan, level: 0, name: '' }], true).map(f => row(f, 'Bütün çizim', true));
    return [...(s.length ? this.assemble(s, true) : []).map((f, i) => row(f, s[i].name, inside)), ...rest.flatMap(i => this.assemble([{ plan: i, level: 0, name: '' }], true).map(f => { const own = f.floor.rooms.filter(r => r.name), p = this.list[i], big = own.find(r => /GARAJ|GARAGE|DEPO/i.test(r.name)) ?? own[0]; return row(f, p.name || (rest.length + s.length > 1 && big ? big.name : `Plan ${i + 1}`), i === this.plan || (inside && own.length > 0 && this.place.level[i] === undefined && levelOf(p.name) === null)); }))];
  }
  private assemble(list: { plan: number; level: number; name: string }[], items: boolean): Storey[] {
    const at: Pt = [0, 0];
    return build(list.map((q, i): Part => {
      if (i) { const o = this.offset(list[i - 1].plan, q.plan), n = this.place.nudge[q.plan] ?? [0, 0]; at[0] += o[0] + n[0]; at[1] += o[1] + n[1]; }
      let model = q.plan === this.plan ? this.model : this.get(q.plan); const h = this.haul; if (h?.lifted && q.plan === this.plan) model = { ...model, items: model.items!.filter((_, j) => j !== h.i) }; let floor = q.plan === this.plan ? this.floor : this.floors.get(q.plan);
      if (!floor) this.floors.set(q.plan, floor = rooms(model, this.labels));
      return { ...q, model: items ? model : { ...model, items: [] }, floor, at: [at[0], at[1]] };
    })).map(f => ({ ...f, facade: this.place.facade, ...(this.wires.marks.length ? { power: mount(this.wires, f.model, f.floor, this.list[f.plan]?.box ?? null) } : {}) }));
  }
  // --- eşya ---
  /** Seçili eşyanın sırası, yoksa -1. */
  get item(): number { return this.sel?.type === 'item' && this.model.items?.[this.sel.i] ? this.sel.i : -1; }
  select(i: number) { if (i < 0 && this.sel?.type !== 'item') return; this.sel = i < 0 ? null : { type: 'item', i }; this.inspector(); this.view.draw(); }
  fitted(t: Item, p: Pt) { return fit(this.model, t, p); }
  add(it: Item) { this.remember(); (this.model.items ??= []).push(it); this.template = null; this.sel = { type: 'item', i: this.model.items.length - 1 }; if (this.tool === 'item') this.setTool('select'); this.sel = { type: 'item', i: this.model.items.length - 1 }; this.commit(false); }
  change(i: number, q: Partial<Item>) { this.remember(); const it = this.model.items![i]; Object.assign(it, q); if (q.kind || q.w || q.d) it.marks = []; if (q.kind) delete it.on; Object.assign(it, fit(this.model, it, it.at, false)); this.commit(false); }
  turn(i: number, by: number) { const it = this.model.items![i]; this.change(i, { a: it.a + by }); }
  /** Seçili eşyayı 3B'de kaldırır; bırakınca up() yerine koyar. */
  lift() { this.haul = { i: this.item, grab: [0, 0], before: this.state(), moved: true, lifted: true }; this.changed(false); }
  carry(p: Pt) { const h = this.haul; if (!h) return; const it = this.model.items![h.i]; Object.assign(it, fit(this.model, it, p)); h.moved = true; }
  get facade() { return this.place.facade; }
  finishOf(room: number): Finish | undefined { return finishes(this.model, locator(this.floor)).get(room); }
  /** Seçili plandaki odaların zeminini ya da boyasını değiştirir. */
  finish(rooms: number[], what: 'floor' | 'wall', id: string | null) { this.remember(); setFinish(this.model, this.floor, rooms, what, id); this.commit(false); }
  /** Odanın zemin ve boyasını aynı plandaki bütün odalara verir. */
  finishAll(room: number) {
    this.remember(); const f = this.finishOf(room), all = this.floor.rooms.map((_, i) => i);
    setFinish(this.model, this.floor, all, 'floor', f?.floor ?? floorFor(this.floor.rooms[room].name)); setFinish(this.model, this.floor, all, 'wall', f?.wall ?? null); this.commit(false);
  }
  paintFacade(id: string | null) { this.remember(); if (id) this.place.facade = id; else delete this.place.facade; this.commit(false); }
  get canUndo() { return this.undoStack.length > 0; }
  setPlan(i: number) { if (i === this.plan) return; this.floors.set(this.plan, this.floor); this.plan = i; this.model = this.get(i); this.sel = null; this.commit(true); }
  /** Planın düzenlemeye başlanacak hali: çizimden okunan, gerekiyorsa alttaki kata oturtulmuş. */
  private extract(i: number): Model { const m = this.seats().get(i)?.moves; return m?.length && this.place.seat !== false ? slide(this.drawn(i), m) : this.drawn(i); }
  private drawn(i: number): Model {
    const old = this.raw.get(i); if (old) return old;
    const p = this.list[i], m = structuredClone({ ...this.full, height: this.high[i] ?? 2.8, walls: p ? this.full.walls.filter(w => corners(w).every(q => inPlan(p, q))) : this.full.walls, columns: p ? this.full.columns.filter(c => c.pts.some(q => inPlan(p, q))) : this.full.columns, items: p ? this.full.items!.filter(q => inPlan(p, q.at)) : this.full.items, stairs: p ? this.full.stairs!.filter(q => inPlan(p, center(q))) : this.full.stairs });
    this.raw.set(i, m); return m;
  }
  private remember(before = this.state()) { this.undoStack.push(before); if (this.undoStack.length > 100) this.undoStack.shift(); this.models[this.plan] = this.model; }
  private state() { return JSON.stringify({ models: this.models, roles: this.roles, plan: this.plan, place: this.place } satisfies State); }
  undo() {
    const s = this.undoStack.pop(); if (!s) return;
    const p = JSON.parse(s) as State, same = JSON.stringify(p.roles) === JSON.stringify(this.roles);
    this.roles = p.roles; this.models = p.models; this.place = p.place; if (!same) this.redetect(); this.floors.clear(); this.seated = null;
    this.plan = p.plan; this.model = this.get(p.plan); this.sel = null; this.commit(false);
  }
  /** Değişikliği odalara, panele, 3B'ye ve tarayıcı belleğine yansıtır. */
  private commit(refit: boolean) {
    this.floor = rooms(this.model, this.labels);
    const n = (r: Role) => this.roles[r].map(i => this.scene.layers[i].name);
    try { if (this.undoStack.length || this.hit) localStorage.setItem(this.key, JSON.stringify({ roles: { wall: n('wall'), door: n('door'), window: n('window'), column: n('column') }, plan: this.plan, models: this.models, place: this.place } satisfies Saved)); else localStorage.removeItem(this.key); } catch { /* yer yok ya da kapalı */ }
    this.panel(); this.changed(refit); this.view.draw();
  }
  /** Seçili planın çizim birimindeki sınırı. */
  bounds(): [number, number, number, number] | null {
    const p = this.model.walls.flatMap(corners); if (!p.length) return null;
    const x = p.map(q => q[0] / this.k), y = p.map(q => q[1] / this.k);
    return [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)];
  }

  setTool(t: EditTool) {
    this.tool = t; this.start0 = null; this.hover = null; if (t !== 'select') this.sel = null; if (t !== 'item') this.template = null;
    document.querySelectorAll<HTMLElement>('[data-edit]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.edit === t)));
    this.hint(HINT[t]); this.inspector(); this.view.draw();
  }
  cancel() { if (this.start0) { this.start0 = null; this.view.draw(); } else this.setTool('select'); }

  // --- işaretçi ---
  private m(p: Pt): Pt { return [p[0] * this.k, p[1] * this.k]; }
  private s(p: Pt): Pt { return this.view.toScreen([p[0] / this.k, p[1] / this.k]); }
  private wallAt(p: Pt, tol: number): number {
    let best = -1, d = Infinity;
    this.model.walls.forEach((w, i) => { if (!within(w, p, tol)) return; const n = Math.abs(along(w, p).n) + (within(w, p) ? 0 : tol); if (n < d) { d = n; best = i; } });
    return best;
  }
  private tol(r: number) { return r / this.view.scale * this.k; }

  /** true: kaydırma yerine düzenleme başladı. */
  down(x: number, y: number, r: number): boolean {
    if (this.tool !== 'select' || !this.sel) return false;
    if (this.item >= 0) { const it = this.model.items![this.item], p = this.m(this.view.toWorld(x, y)); if (!inside(outline(it), p[0], p[1])) return false; this.haul = { i: this.item, grab: [it.at[0] - p[0], it.at[1] - p[1]], before: this.state(), moved: false, lifted: false }; return true; }
    const w = this.model.walls[this.sel.i]; if ((this.sel.type !== 'wall' && this.sel.type !== 'opening') || !w) return false;
    const near = (p: Pt) => { const q = this.s(p); return Math.hypot(q[0] - x, q[1] - y) < r; };
    const p = this.m(this.view.toWorld(x, y)), before = this.state();
    if (this.sel.type === 'wall') { const kind = near(w.a) ? 'a' : near(w.b) ? 'b' : null; if (!kind) return false; this.drag = { kind, wall: w, grab: 0, before, moved: false }; return true; }
    const o = this.sel.o!, q = along(w, p);
    if (Math.abs(q.n) > w.t / 2 + this.tol(r) || q.s < o.s || q.s > o.s + o.w) return false;
    this.drag = { kind: 'opening', wall: w, o, grab: q.s - o.s, before, moved: false };
    return true;
  }
  move(x: number, y: number, r: number, ortho: boolean) {
    const g = this.drag, h = this.haul;
    if (h) { const p = this.m(this.view.toWorld(x, y)), at = this.model.items![h.i].at, q: Pt = [p[0] + h.grab[0], p[1] + h.grab[1]]; if (!h.moved && Math.hypot(q[0] - at[0], q[1] - at[1]) < this.tol(5)) return; this.carry(q); this.hint(clash(this.model, this.model.items![h.i], h.i) ?? ''); this.view.draw(); return; }
    if (!g) { if (this.tool !== 'select') { this.hover = this.at(x, y, r, ortho, this.start0); this.view.draw(); } return; }
    g.moved = true;
    if (g.kind === 'opening') { const q = along(g.wall, this.m(this.view.toWorld(x, y))); g.o!.s = Math.max(0, Math.min(q.l - g.o!.w, Math.round((q.s - g.grab) * 100) / 100)); }
    else {
      const other = g.kind === 'a' ? g.wall.b : g.wall.a, p = this.at(x, y, r, ortho, other);
      if (Math.hypot(p[0] - other[0], p[1] - other[1]) < 0.05) return;
      if (g.kind === 'a') { const l0 = along(g.wall, g.wall.b).l; g.wall.a = p; const l1 = along(g.wall, g.wall.b).l; for (const o of g.wall.openings) o.s = Math.max(0, o.s + l1 - l0); } else g.wall.b = p;
    }
    this.view.draw();
  }
  up() {
    const h = this.haul; if (h) { this.haul = null; this.hint(''); if (h.moved) { this.remember(h.before); this.commit(false); } return; }
    const g = this.drag; if (!g) return; this.drag = null;
    if (g.moved) { this.remember(g.before); this.commit(false); }
  }
  /** Çizim noktalarına ya da var olan duvar eksenlerine yapışan nokta (metre). Duvar çizerken 3° içindeyse yatay/dikey olur. */
  private at(x: number, y: number, r: number, ortho: boolean, from: Pt | null): Pt {
    const p = this.m(this.view.toWorld(x, y)), t = this.tol(r);
    if (this.tool === 'wall' || this.drag) {
      let best: Pt | null = null, d = t;
      for (const w of this.model.walls) { if (w === this.drag?.wall) continue; for (const e of [w.a, w.b]) { const q = Math.hypot(e[0] - p[0], e[1] - p[1]); if (q < d) { d = q; best = e; } } }
      if (!best) for (const w of this.model.walls) { if (w === this.drag?.wall) continue; const q = along(w, p); if (q.s > 0 && q.s < q.l && Math.abs(q.n) < Math.min(d, w.t)) { d = Math.abs(q.n); const u = q.s / q.l; best = [w.a[0] + (w.b[0] - w.a[0]) * u, w.a[1] + (w.b[1] - w.a[1]) * u]; } }
      let out: Pt = best ? [best[0], best[1]] : this.m(this.snap(x, y, r));
      if (from) { const dx = Math.abs(out[0] - from[0]), dy = Math.abs(out[1] - from[1]); if (dy < dx * 0.05 || (ortho && dy < dx)) out = [out[0], from[1]]; else if (dx < dy * 0.05 || ortho) out = [from[0], out[1]]; }
      return out;
    }
    return p;
  }
  click(x: number, y: number, r: number, ortho: boolean) {
    const p = this.m(this.view.toWorld(x, y)), tol = this.tol(r * 0.6);
    if (this.tool === 'select') {
      const c = this.model.columns.findIndex(q => inside(q.pts, p[0], p[1])), i = this.wallAt(p, tol);
      const items = this.model.items ?? [], hit = items.map((q, j) => ({ j, s: q.w * q.d, in: inside(outline(q), p[0], p[1]) })).filter(q => q.in).sort((a, b) => a.s - b.s)[0];
      if (c >= 0) this.sel = { type: 'column', i: c };
      else if (hit && (i < 0 || !within(this.model.walls[i], p))) this.sel = { type: 'item', i: hit.j };
      else if (i < 0) { const st = (this.model.stairs ?? []).findIndex(q => footprint(q).some(f => inside(f, p[0], p[1]))); this.sel = st < 0 ? null : { type: 'stair', i: st }; }
      else { const w = this.model.walls[i], q = along(w, p), o = w.openings.find(z => q.s >= z.s && q.s <= z.s + z.w); this.sel = o ? { type: 'opening', i, o } : { type: 'wall', i }; }
      this.inspector(); this.view.draw(); return;
    }
    if (this.tool === 'wall') {
      const q = this.at(x, y, r, ortho, this.start0);
      if (!this.start0) { this.start0 = q; this.view.draw(); return; }
      if (Math.hypot(q[0] - this.start0[0], q[1] - this.start0[1]) < 0.1) { this.start0 = null; this.view.draw(); return; }
      this.remember();
      const t = this.model.walls.map(w => w.t).sort((a, b) => a - b);
      this.model.walls.push({ a: this.start0, b: q, t: t.length ? t[t.length >> 1] : 0.15, openings: [] });
      this.start0 = q; this.commit(false); return;
    }
    if (this.tool === 'item') { if (this.template) this.add(this.fitted(this.template, p)); return; }
    if (this.tool === 'column') { this.remember(); const h = 0.15; this.model.columns.push({ pts: [[p[0] - h, p[1] - h], [p[0] + h, p[1] - h], [p[0] + h, p[1] + h], [p[0] - h, p[1] + h]] }); this.commit(false); return; }
    const o = this.ghost(p, tol);
    if (!o) return this.hint('Önce bir duvarın üzerine gelin');
    this.remember(); this.model.walls[o.i].openings.push(o.o); this.model.walls[o.i].openings.sort((a, b) => a.s - b.s);
    this.setTool('select'); this.sel = { type: 'opening', i: o.i, o: o.o }; this.commit(false);
  }
  private ghost(p: Pt, tol: number): { i: number; o: Opening } | null {
    const i = this.wallAt(p, tol); if (i < 0) return null;
    const q = along(this.model.walls[i], p), kind: Kind = this.tool === 'window' ? 'window' : 'door', w = Math.min(kind === 'window' ? 1.4 : 0.9, q.l);
    return { i, o: opening(kind, Math.max(0, Math.min(q.l - w, q.s - w / 2)), w) };
  }
  remove() {
    if (!this.sel) return; this.remember();
    if (this.sel.type === 'column') this.model.columns.splice(this.sel.i, 1);
    else if (this.sel.type === 'item') this.model.items!.splice(this.sel.i, 1);
    else if (this.sel.type === 'stair') this.model.stairs!.splice(this.sel.i, 1);
    else if (this.sel.type === 'wall') this.model.walls.splice(this.sel.i, 1);
    else { const w = this.model.walls[this.sel.i]; w.openings = w.openings.filter(o => o !== this.sel!.o); }
    this.sel = null; this.commit(false);
  }

  // --- plan üzerindeki çizim ---
  overlay(c: CanvasRenderingContext2D) {
    const shape = (p: Pt[], fill: string, stroke = '', w = 1.5) => { c.beginPath(); p.forEach((q, i) => { const [x, y] = this.s(q); if (i) c.lineTo(x, y); else c.moveTo(x, y); }); c.closePath(); if (fill) { c.fillStyle = fill; c.fill(); } if (stroke) { c.strokeStyle = stroke; c.lineWidth = w; c.stroke(); } };
    const piece = (w: Wall, s0: number, s1: number, grow = 0): Pt[] => { const l = along(w, w.a).l, u = (s: number): Pt => [w.a[0] + (w.b[0] - w.a[0]) * s / l, w.a[1] + (w.b[1] - w.a[1]) * s / l]; return corners({ ...w, a: u(s0), b: u(s1), t: Math.max(w.t + grow, 4 / this.view.scale * this.k) }); };
    (this.model.stairs ?? []).forEach((q, i) => {
      const on = this.sel?.type === 'stair' && this.sel.i === i;
      for (const f of footprint(q)) shape(f, COLOR.stair + (on ? '70' : '30'), on ? COLOR.sel : COLOR.stair, on ? 3 : 1.5);
      // Çıkış yönü: ilk kolun altından son kolun üstüne ok
      const pts = q.flights.flatMap((f): Pt[] => [f.a, f.b]).map(p => this.s(p)), [x, y] = pts[pts.length - 1], [u, v] = pts[pts.length - 2], a = Math.atan2(y - v, x - u);
      c.beginPath(); pts.forEach((p, j) => (j ? c.lineTo(...p) : c.moveTo(...p))); for (const e of [2.6, -2.6]) { c.moveTo(x, y); c.lineTo(x + Math.cos(a + e) * 13, y + Math.sin(a + e) * 13); }
      c.strokeStyle = on ? COLOR.sel : COLOR.stair; c.lineWidth = 3; c.stroke();
    });
    (this.model.items ?? []).forEach((q, i) => { const on = this.sel?.type === 'item' && this.sel.i === i; shape(outline(q), COLOR.item + (on ? '80' : '38'), on ? COLOR.sel : COLOR.item, on ? 3 : 1.5); });
    this.model.walls.forEach((w, i) => {
      const l = along(w, w.a).l, on = this.sel?.type === 'wall' && this.sel.i === i;
      let s = 0;
      for (const o of [...w.openings].sort((a, b) => a.s - b.s)) { if (o.s > s) shape(piece(w, s, o.s), COLOR.wall + 'b0', COLOR.wall); s = Math.max(s, o.s + o.w); }
      if (s < l) shape(piece(w, s, l), COLOR.wall + 'b0', COLOR.wall);
      for (const o of w.openings) shape(piece(w, o.s, Math.min(l, o.s + o.w), 0.04), COLOR[o.kind] + 'c8', this.sel?.o === o ? COLOR.sel : COLOR[o.kind], this.sel?.o === o ? 3 : 1.5);
      if (on) shape(corners(w), '', COLOR.sel, 3);
    });
    this.model.columns.forEach((k, i) => shape(k.pts, COLOR.column + 'c0', this.sel?.type === 'column' && this.sel.i === i ? COLOR.sel : COLOR.column, 2));
    const dot = (p: Pt) => { const [x, y] = this.s(p); c.beginPath(); c.arc(x, y, 7, 0, 7); c.fillStyle = '#fff'; c.fill(); c.strokeStyle = COLOR.sel; c.lineWidth = 3; c.stroke(); };
    if (this.sel?.type === 'wall') { const w = this.model.walls[this.sel.i]; dot(w.a); dot(w.b); }
    if (this.start0) { dot(this.start0); if (this.hover) { const [a, b] = [this.s(this.start0), this.s(this.hover)]; c.beginPath(); c.moveTo(...a); c.lineTo(...b); c.strokeStyle = COLOR.sel; c.lineWidth = 3; c.stroke(); } }
    if (this.hover && this.tool === 'item' && this.template) { const q = this.fitted(this.template, this.hover); shape(outline(q), clash(this.model, q) ? COLOR.sel + '60' : COLOR.item + '80', clash(this.model, q) ? COLOR.sel : COLOR.item, 2.5); }
    if (this.hover && (this.tool === 'door' || this.tool === 'window')) { const g = this.ghost(this.hover, this.tol(8)); if (g) shape(piece(this.model.walls[g.i], g.o.s, g.o.s + g.o.w, 0.06), '', COLOR.sel, 3); }
  }

  // --- panel ---
  private panel() {
    const sel = $<HTMLSelectElement>('plan');
    sel.replaceChildren(...this.list.map((p, i) => new Option(p.name || `Plan ${i + 1}`, String(i))), new Option('Bütün çizim', '-1'));
    sel.value = String(this.plan);
    sel.onchange = () => this.setPlan(Number(sel.value));
    const lv = $<HTMLSelectElement>('level'), S = this.stack(), pos = S.findIndex(q => q.plan === this.plan), own = this.place.level[this.plan], cur = own !== undefined ? own : levelOf(this.list[this.plan]?.name ?? '');
    lv.replaceChildren(new Option('Binaya dahil değil', ''), ...[-3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 99].concat(cur !== null && (cur < -3 || (cur > 10 && cur !== 99)) ? [cur] : []).map(v => new Option(levelName(v), String(v)))); lv.value = cur === null ? '' : String(cur); lv.disabled = this.plan < 0;
    lv.onchange = () => { this.remember(); this.place.level[this.plan] = lv.value === '' ? null : Number(lv.value); this.seated = null; this.floors.clear(); this.commit(true); };
    $('shift').hidden = pos < 1;
    ([['dx', 0], ['dy', 1]] as const).forEach(([id, a]) => {
      const e = $<HTMLInputElement>(id), v = this.place.nudge[this.plan] ?? [0, 0]; e.value = String(Math.round(v[a] * 100));
      e.onchange = () => { const q = Number(e.value) / 100; if (!Number.isFinite(q)) return; this.remember(); const w: Pt = [...(this.place.nudge[this.plan] ?? [0, 0])]; w[a] = q; this.place.nudge[this.plan] = w; this.commit(false); };
    });
    const h = $<HTMLInputElement>('height'); h.value = String(Math.round(this.model.height * 100));
    h.onchange = () => { const v = Number(h.value) / 100; if (v >= 2 && v <= 10) { this.remember(); this.model.height = v; this.commit(false); } else h.value = String(Math.round(this.model.height * 100)); };
    const n = (k: Kind) => this.model.walls.reduce((s, w) => s + w.openings.filter(o => o.kind === k).length, 0), R = this.floor.rooms.filter(r => r.area > 0.8);
    $('stats').textContent = `${this.model.walls.length} duvar, ${n('door')} kapı, ${n('window')} pencere` + (this.model.columns.length ? `, ${this.model.columns.length} kolon` : '') + (this.model.items?.length ? `, ${this.model.items.length} eşya` : '') + (this.model.stairs?.length ? `, ${this.model.stairs.length} merdiven` : '') + (R.length ? `. ${R.length} kapalı oda, ${R.reduce((s, r) => s + r.area, 0).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} m².` : '.');
    const warn = !this.model.walls.length ? 'Duvar bulunamadı. Aşağıdan duvarların çizildiği katmanı seçin ya da duvarları elle çizin.' : !R.length ? 'Kapalı oda yok: duvarlarda açık kalan yerler olabilir.' : this.model.single ? 'Duvarlar tek çizgi çizilmiş. Kalınlık 10 cm varsayıldı.' : '', crash = tangles(this.model.items ?? [], 0.05), clashes = crash.length ? `İç içe duran eşya: ${crash.slice(0, 3).map(q => q.map(o => FURN[o.kind].name).join(' ve ')).join(', ')}${crash.length > 3 ? ` ve ${crash.length - 3} yer daha` : ''}. Düzenle ekranında ya da 3B'de tutup kaydırabilirsiniz.` : '';
    $('warn').textContent = [warn, clashes].filter(Boolean).join(' '); $('warn').hidden = !warn && !clashes; this.seatNote();
    $<HTMLButtonElement>('undo').disabled = !this.undoStack.length;
    $('roles').replaceChildren(...ROLE.map(([r, name]) => {
      const row = el('div'), add = el('select', '', { ariaLabel: `${name} katmanı ekle` });
      row.append(el('b', name));
      for (const i of this.roles[r]) { const b = el('button', this.scene.layers[i].name, { title: 'Bu katmanı çıkar' }); b.onclick = () => this.role(r, this.roles[r].filter(q => q !== i)); row.append(b); }
      add.append(new Option('+ katman', ''), ...this.scene.layers.map((l, i) => ({ l, i })).filter(({ l, i }) => !this.roles[r].includes(i) && l.count).sort((a, b) => a.l.name.localeCompare(b.l.name, 'tr')).map(({ l, i }) => new Option(l.name, String(i))));
      add.onchange = () => this.role(r, [...this.roles[r], Number(add.value)]);
      row.append(add); return row;
    }));
    $('reset').onclick = () => { this.remember(); const f = this.model.finish, own = (this.model.items ?? []).filter(q => q.own); delete this.models[this.plan]; this.model = this.get(this.plan); if (f || own.length) { if (f) this.model.finish = f; this.model.items!.push(...own); this.models[this.plan] = this.model; } this.sel = null; this.commit(true); };
    this.inspector();
  }
  /** Katların birbirine oturup oturmadığını anlatan kutu. */
  private seatNote() {
    const box = $('seat'), on = this.place.seat !== false, s = this.stack(), here = s.some(q => q.plan === this.plan), cm = (v: number) => v < 1 ? `${Math.round(v * 100)} cm` : `${v.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m`, lines: string[] = []; let moved = false;
    if (here) for (const { plan, name } of s) {
      const q = this.seats().get(plan); if (!q) continue; const seen = q.moves.filter(m => Math.abs(m.by) >= 0.01); moved ||= seen.length > 0;
      if (seen.length) lines.push(`${name}: ` + seen.map(m => on ? `${sideOf(m.n)} dış duvar ${cm(Math.abs(m.by))} ${m.by < 0 ? 'içeri' : 'dışarı'} alındı` : `${sideOf(m.n)} dış duvar alttaki kattan ${cm(Math.abs(m.by))} ${m.by < 0 ? 'dışarıda' : 'içeride'}`).join(', ') + (on ? '. Böylece alttaki kata tam oturdu.' : '.'));
      if (this.place.nudge[plan]) continue;
      if (q.loose) lines.push(`${name}: alttaki katla ortak duvar az, yeri yaklaşık bulundu. Gerekirse bu katı seçip aşağıdan kaydırın.`);
      else if (q.over.length) lines.push(`${name}: ` + q.over.map(e => `${sideOf(e.n)} kenar ${cm(e.by)}`).join(', ') + ' dışarı taşıyor. Çıkma değilse bu katı seçip aşağıdan kaydırın.');
    }
    box.replaceChildren(...lines.map(t => el('p', t))); box.hidden = !lines.length;
    if (moved) { const b = el('button', on ? 'Çizimdeki ölçüye dön' : 'Katları oturt'); b.onclick = () => this.reseat(!on); box.append(b); }
  }
  private role(r: Role, ids: number[]) {
    this.remember();
    for (const [q] of ROLE) if (q !== r) this.roles[q] = this.roles[q].filter(i => !ids.includes(i));
    this.roles[r] = ids; const at = this.list[this.plan]?.box; const kept = Object.values(this.models).flatMap(m => m.finish ?? []), mine = Object.values(this.models).flatMap(m => (m.items ?? []).filter(q => q.own)); this.models = {}; this.redetect();
    this.list.forEach((p, i) => { const f = kept.filter(q => inPlan(p, q.at)), g = mine.filter(q => inPlan(p, q.at)); if (f.length || g.length) { const m = this.get(i); this.models[i] = { ...m, finish: f, items: [...m.items ?? [], ...g] }; } });
    // Katmanlar değişince plan sırası değişebilir: aynı yerdeki planda kal.
    const mid: Pt = at ? [(at[0] + at[2]) / 2, (at[1] + at[3]) / 2] : [0, 0], j = at ? this.list.findIndex(p => inPlan(p, mid)) : -1; this.plan = j >= 0 ? j : this.first(); this.model = this.get(this.plan); this.sel = null; this.commit(true);
  }
  private inspector() {
    const box = $('inspect'), s = this.sel; box.replaceChildren(); box.hidden = !s || s.type === 'item'; this.selected(); if (!s || s.type === 'item') return;
    const num = (name: string, get: () => number, set: (v: number) => void, min: number, max: number) => {
      const l = el('label', name), i = el('input', '', { type: 'number', value: String(Math.round(get() * 100)), min: String(min * 100), max: String(max * 100) });
      i.onchange = () => { const v = Number(i.value) / 100; if (!(v >= min && v <= max)) { i.value = String(Math.round(get() * 100)); return; } this.remember(); set(v); this.commit(false); };
      l.append(i, ' cm'); box.append(l);
    };
    const act = (name: string, f: () => void, cls = '') => { const b = el('button', name, { className: cls }); b.onclick = f; box.append(b); };
    if (s.type === 'column') box.append(el('h3', 'Kolon'));
    else if (s.type === 'stair') {
      const q = this.model.stairs![s.i]; box.append(el('h3', `Merdiven, ${q.flights.reduce((n, f) => n + f.n, 0)} basamak`));
      if (!q.arrow) box.append(el('p', 'Çizimde çıkış oku yok, yön varsayıldı.'));
      act('Çıkış yönünü çevir', () => { this.remember(); this.model.stairs![s.i] = { ...flip(q), arrow: true }; this.commit(false); });
    }
    else {
      const w = this.model.walls[s.i], l = along(w, w.a).l;
      if (s.type === 'wall') {
        box.append(el('h3', `Duvar, ${l.toLocaleString('tr-TR', { maximumFractionDigits: 2 })} m`));
        num('Kalınlık', () => w.t, v => { w.t = v; }, 0.03, 1.5); num('Yükseklik', () => w.h ?? this.model.height, v => { w.h = v; }, 0.1, 15);
      } else {
        const o = s.o!; box.append(el('h3', o.kind === 'window' ? 'Pencere' : o.kind === 'door' ? 'Kapı' : 'Geçit'));
        const t = el('select', '', { ariaLabel: 'Tür' }); t.append(new Option('Kapı', 'door'), new Option('Pencere', 'window'), new Option('Geçit (kapısız)', 'gap')); t.value = o.kind;
        t.onchange = () => { this.remember(); const q = opening(t.value as Kind, o.s, o.w); Object.assign(o, { kind: q.kind, sill: q.sill, head: q.head }); this.commit(false); }; box.append(t);
        num('Genişlik', () => o.w, v => { o.s = Math.max(0, Math.min(l - v, o.s + (o.w - v) / 2)); o.w = Math.min(v, l); }, 0.2, 12);
        if (o.kind === 'window') num('Parapet', () => o.sill, v => { o.sill = v; }, 0, 5);
        num('Üst kot', () => o.head, v => { o.head = v; }, 0.5, 10);
        if (o.kind === 'door') { act('Menteşeyi değiştir', () => { this.remember(); o.hinge = o.hinge ? 0 : 1; this.commit(false); }); act('Açılış yönünü çevir', () => { this.remember(); o.side = o.side === 1 ? -1 : 1; this.commit(false); }); }
      }
    }
    act('Sil', () => this.remove(), 'del');
  }
}
