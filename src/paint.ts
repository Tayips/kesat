import type { Editor } from './edit.ts';
import { FLOORS, floorFor, isFloor, isWall, locator, OUT, pointIn, WALLS } from './model/finish.ts';
import type { View3 } from './view/three.ts';
import type { Pt } from './scene/geom.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
/** Açık kartın örttüğü yer kadar modeli kaydırır. */
export function coverBy(v: View3 | null) {
  const card = [$('paint'), $('goods'), $('power'), $('bill')].find(c => !c.hidden); document.body.classList.toggle('carded', !!card);
  if (!card) v?.cover(0, 0); else if (matchMedia('(max-width: 600px)').matches) v?.cover(0, card.offsetHeight + 8); else v?.cover(card.offsetWidth + 16, 0);
}
/** 3B'de seçili odanın zemin ve duvar seçenekleri. Seçim odanın içindeki bir noktayla tutulur. */
export class Palette {
  private open = false; private sel: Pt | 'out' | null = null; private swatch: ((id: string) => string) | null = null;
  constructor(private editor: Editor, private v3: () => View3 | null, private pickPlan: (plan: number) => void, private began: () => void) {
    $('paintClose').onclick = () => this.show(false);
    $('paintBtn').onclick = () => this.show(!this.open);
    $<HTMLSelectElement>('paintRoom').onchange = e => this.select(Number((e.target as HTMLSelectElement).value));
    $('paintUndo').onclick = () => editor.undo();
    $('paintAll').onclick = () => { const r = this.room(); if (r >= 0) editor.finishAll(r); };
    $<HTMLInputElement>('paintColor').onchange = e => this.wall((e.target as HTMLInputElement).value);
  }
  private room(): number { return this.sel === 'out' ? OUT : this.sel ? locator(this.editor.floor)(this.sel) : -1; }
  private select(room: number) { this.sel = room === OUT ? 'out' : pointIn(this.editor.floor, room); this.sync(true); }
  private biggest() { const R = this.editor.floor.rooms; return R.reduce((b, r, i) => (b < 0 || r.area > R[b].area ? i : b), -1); }
  /** 3B'de bir odaya ya da cepheye tıklandı. */
  pick(plan: number, room: number) { this.began(); this.open = true; if (room >= 0 && plan !== this.editor.plan) this.pickPlan(plan); this.select(room); }
  show(on: boolean) {
    const v = this.v3(), top = v?.top ?? -1; if (on) this.began(); this.open = on;
    // Düğmeyle açılınca ekranda görünen katın odaları gelir.
    if (on && this.sel !== 'out' && top !== this.editor.plan && this.editor.stack().some(q => q.plan === top)) { this.sel = null; this.pickPlan(top); }
    this.sync(true); }
  reset() { this.sel = null; this.open = false; }
  private wall(id: string) { const r = this.room(); if (r === OUT) this.editor.paintFacade(id === WALLS[0][0] ? null : id); else if (r >= 0) this.editor.finish([r], 'wall', id === WALLS[0][0] ? null : id); }
  /** Kartı seçili odaya göre yeniler. */
  sync(on: boolean) {
    const card = $('paint'), v = this.v3(); card.hidden = !on || !this.open; $('paintBtn').setAttribute('aria-pressed', String(this.open));
    if (card.hidden) { v?.mark(-1); coverBy(v); return; }
    if (!this.swatch) { void import('./view/finish.ts').then(m => { this.swatch = m.swatch; this.sync(on); }); return; }
    let r = this.room();
    // Kat değişince ya da duvar silinince oda kaybolabilir: en büyüğüne geç.
    if (r < 0 && this.sel !== 'out') { r = this.biggest(); this.sel = r < 0 ? 'out' : pointIn(this.editor.floor, r); if (r < 0) r = OUT; }
    const e = this.editor, R = e.floor.rooms, own = r >= 0 ? e.finishOf(r) : undefined, wall = (r === OUT ? e.facade : own?.wall) ?? WALLS[0][0], floor = r >= 0 ? (isFloor(own?.floor) ? own.floor : floorFor(R[r].name)) : '';
    const s = $<HTMLSelectElement>('paintRoom'), count = new Map<string, number>();
    s.replaceChildren(...R.map((q, i) => ({ q, i })).filter(({ q, i }) => q.area > 1 || i === r).map(({ q, i }) => { const n = q.name || 'Oda', k = (count.get(n) ?? 0) + 1; count.set(n, k); return new Option(k > 1 ? `${n} (${k})` : n, String(i)); }), new Option('Dış cephe', String(OUT)));
    s.value = String(r); v?.mark(v.top === e.plan ? r : -1);
    const fill = (id: string, list: [string, string][], now: string, set: (v: string) => void) => $(id).replaceChildren(...list.map(([v, name]) => { const b = document.createElement('button'); b.style.background = this.swatch!(v); b.style.backgroundSize = 'cover'; b.title = name; b.setAttribute('aria-label', name); b.setAttribute('aria-pressed', String(v === now)); b.onclick = () => { set(v); [...$(id).children].find((q): q is HTMLElement => q.getAttribute('aria-label') === name && q instanceof HTMLElement)?.focus({ preventScroll: true }); }; return b; }));
    $('paintFloorBox').hidden = $('paintAll').hidden = r === OUT;
    if (r >= 0) { fill('paintFloor', FLOORS, floor, id => e.finish([r], 'floor', id === floorFor(R[r].name) ? null : id)); $('floorName').textContent = FLOORS.find(q => q[0] === floor)![1]; }
    const w = isWall(wall) ? wall : WALLS[0][0], known = WALLS.find(q => q[0] === w);
    fill('paintWall', WALLS, w, id => this.wall(id)); $('wallName').textContent = known ? known[1] : 'Özel renk';
    if (w[0] === '#') $<HTMLInputElement>('paintColor').value = w; $('paintCustom').classList.toggle('on', !known);
    $<HTMLButtonElement>('paintUndo').disabled = !e.canUndo;
    coverBy(v);
  }
}
