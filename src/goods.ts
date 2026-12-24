import type { Editor } from './edit.ts';
import { FURN, type Furn } from './model/furniture.ts';
import { CATALOG, clash, make, type Goods } from './model/place.ts';
import { coverBy } from './paint.ts';
import type { View3 } from './view/three.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const el = <K extends keyof HTMLElementTagNameMap>(t: K, text = '', cls = ''): HTMLElementTagNameMap[K] => { const e = document.createElement(t); if (text) e.textContent = text; if (cls) e.className = cls; return e; };
/** Eşya kartı: listeden seçme, seçili eşyanın ölçüsü ve yönü. Planda ve 3B'de ortaktır; 3B'deki dokunuşları da yorumlar. */
export class GoodsCard {
  private open = false; private thumbs: Map<Goods, string> | null = null; private asked = false; private press: { x: number; y: number; moved: boolean; dx: number; dy: number } | null = null; private shown = '';
  constructor(private editor: Editor, private v3: () => View3 | null, private mode: () => 'edit' | '3d' | null, private hint: (s: string) => void, private began: () => void) {
    $('goodsClose').onclick = () => this.close(); $('goodsBtn').onclick = () => (this.open ? this.close() : this.start());
  }
  get active() { return this.open || this.editor.item >= 0; }
  /** Listeyi açar. */
  start() { this.began(); this.open = true; this.editor.select(-1); this.editor.template = null; if (this.mode() === 'edit') this.editor.setTool('item'); this.sync(); }
  close() { this.stop(); this.editor.select(-1); if (this.mode() === 'edit') this.editor.setTool('select'); this.sync(); }
  stop() { this.open = false; this.editor.template = null; this.v3()?.ghost(null); this.hint(''); }
  /** Editörde seçim değişti. */
  selected() { if (this.editor.item >= 0) { this.open = false; this.began(); } this.sync(); }
  private choose(q: Goods) { this.editor.template = make(q); this.hint(`${q.name}: koymak istediğiniz yere ${matchMedia('(pointer:coarse)').matches ? 'dokunun' : 'tıklayın'}`); this.sync(); }

  // --- 3B'deki işaretçi ---
  hover(x: number, y: number) { const v = this.v3(), t = this.editor.template, p = t && v?.floorAt(x, y); if (!v || !t || !p) return; const q = this.editor.fitted(t, p); v.ghost(q, !!clash(this.editor.model, q)); }
  /** true: dokunuş eşyaya aitti. */
  click(x: number, y: number): boolean {
    const v = this.v3()!, t = this.editor.template;
    if (t) { const p = v.floorAt(x, y); if (p) { v.ghost(null); this.hint(''); this.editor.add(this.editor.fitted(t, p)); } return true; }
    const i = v.itemAt(x, y); this.editor.select(i); return i >= 0;
  }
  /** Seçili eşyanın üstünde basıldıysa kamera yerine eşya taşınır. */
  grab(x: number, y: number): boolean {
    const v = this.v3()!, i = this.editor.item; if (i < 0 || this.editor.template || v.itemAt(x, y) !== i) return false;
    const p = v.floorAt(x, y), at = this.editor.model.items![i].at; this.press = { x, y, moved: false, dx: p ? at[0] - p[0] : 0, dy: p ? at[1] - p[1] : 0 }; return true;
  }
  drag(x: number, y: number) {
    const g = this.press, v = this.v3(), i = this.editor.item; if (!g || !v || i < 0) return;
    if (!g.moved) { if (Math.hypot(x - g.x, y - g.y) < 5) return; g.moved = true; this.editor.lift(); }
    const p = v.floorAt(x, y); if (!p) return; this.editor.carry([p[0] + g.dx, p[1] + g.dy]);
    const q = this.editor.model.items![i], c = clash(this.editor.model, q, i); v.ghost(q, !!c); this.hint(c ?? '');
  }
  drop() { const g = this.press; this.press = null; if (!g?.moved) return; this.v3()?.ghost(null); this.hint(''); this.editor.up(); }

  sync() {
    const m = this.mode(), card = $('goods'), i = this.editor.item, on = !!m && this.active; card.hidden = !on; $('goodsBtn').setAttribute('aria-pressed', String(on && this.open));
    const v = this.v3(); v?.outline(on && m === '3d' && i >= 0 && v.top === this.editor.plan ? this.editor.model.items![i] : null); coverBy(v);
    if (!on) { this.shown = ''; return; }
    if (this.open) this.list(); else this.detail(i);
    coverBy(v);
  }
  private list() {
    $('goodsTitle').textContent = 'Eşya ekle';
    if (!this.thumbs && !this.asked) { this.asked = true; void import('./view/thumbs.ts').then(m => { this.thumbs = m.thumbs(CATALOG.flatMap(q => q[1])); this.shown = ''; this.sync(); }); }
    const t = this.editor.template, box = $('goodsBody');
    if (this.shown !== 'list') {
      this.shown = 'list'; box.replaceChildren(...CATALOG.flatMap(([name, list]) => { const grid = el('div', '', 'goods'); grid.append(...list.map(q => { const b = el('button'), img = el('img'); img.alt = ''; const src = this.thumbs?.get(q); if (src) img.src = src; b.append(img, q.name); b.dataset.name = q.name; b.onclick = () => this.choose(q); return b; })); return [el('h3', name), grid]; }));
    }
    const now = t && CATALOG.flatMap(q => q[1]).find(q => q.kind === t.kind && q.w === t.w && q.d === t.d && !!q.round === !!t.round)?.name;
    box.querySelectorAll<HTMLElement>('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.name === now)));
  }
  private detail(i: number) {
    this.shown = 'item'; const e = this.editor, q = e.model.items![i], box = $('goodsBody'), warn = clash(e.model, q, i); $('goodsTitle').textContent = FURN[q.kind].name;
    const kind = el('select'); kind.setAttribute('aria-label', 'Tür'); kind.append(...Object.entries(FURN).map(([v, f]) => new Option(f.name, v))); kind.value = q.kind;
    kind.onchange = () => e.change(i, { kind: kind.value as Furn, h: FURN[kind.value as Furn].h });
    const row = (label: string, input: HTMLElement, unit = '') => { const l = el('label', label), s = el('span'); s.append(input, unit); l.append(s); return l; };
    const num = (label: string, k: 'w' | 'd' | 'h', min: number, max: number) => { const n = el('input'); n.type = 'number'; n.min = String(min * 100); n.max = String(max * 100); n.value = String(Math.round(q[k] * 100)); n.onchange = () => { const v = Number(n.value) / 100; if (v >= min && v <= max) e.change(i, { [k]: v }); else n.value = String(Math.round(q[k] * 100)); }; return row(label, n, ' cm'); };
    const act = (name: string, f: () => void, cls = '') => { const b = el('button', name, cls); b.type = 'button'; b.onclick = f; return b; }, turn = el('div', '', 'foot'), more = el('div', '', 'foot');
    turn.append(act('Sola döndür', () => e.turn(i, Math.PI / 4)), act('Sağa döndür', () => e.turn(i, -Math.PI / 4)));
    more.append(act('Geri al', () => e.undo()), act('Sil', () => e.remove(), 'del'));
    box.replaceChildren(...(warn ? [el('p', warn, 'warn')] : []), turn, more, row('Tür', kind), num('Genişlik', 'w', 0.1, 9), num('Derinlik', 'd', 0.1, 9), num('Yükseklik', 'h', 0.05, 5), act('Başka eşya ekle', () => this.start(), 'wide'), el('p', 'Taşımak için eşyayı sürükleyin.'));
    more.querySelector('button')!.disabled = !e.canUndo;
  }
}
