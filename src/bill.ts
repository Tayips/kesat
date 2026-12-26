import type { Editor } from './edit.ts';
import { billbook } from './model/billbook.ts';
import { bill, type Bill } from './model/takeoff.ts';
import { coverBy } from './paint.ts';
import type { View3 } from './view/three.ts';
import { workbook } from './xlsx.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const el = <K extends keyof HTMLElementTagNameMap>(t: K, text = '', cls = ''): HTMLElementTagNameMap[K] => { const e = document.createElement(t); if (text) e.textContent = text; if (cls) e.className = cls; return e; };
const nf = (v: number) => v.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
/** Metraj kartı: hangi katların sayılacağı, özet miktarlar ve Excel dosyası. */
export class BillCard {
  private open = false; private picked = new Map<number, boolean>(); private bills: Bill[] = [];
  constructor(private editor: Editor, private v3: () => View3 | null, private here: () => boolean, private project: () => string, private began: () => void) {
    $('billBtn').onclick = () => { this.began(); document.body.classList.remove('sheet'); this.picked.clear(); this.open = true; this.sync(); }; $('billClose').onclick = () => this.hide(); $('billSave').onclick = () => this.save();
  }
  get shown() { return this.open; }
  hide() { if (!this.open) return; this.open = false; this.sync(); }
  sync() {
    const card = $('bill'), was = !card.hidden; card.hidden = !this.open || !this.here(); if (card.hidden) { if (was) coverBy(this.v3()); return; }
    const parts = this.editor.sections(), use = parts.filter(p => this.picked.get(p.plan) ?? p.use);
    $('billParts').replaceChildren(...(parts.length > 1 ? parts : []).map(p => { const l = el('label', '', 'tick'), i = el('input'); i.type = 'checkbox'; i.checked = use.includes(p); i.onchange = () => { this.picked.set(p.plan, i.checked); this.sync(); }; l.append(i, p.name); return l; }));
    this.bills = use.map(p => bill(p.storey, p.name)); $<HTMLButtonElement>('billSave').disabled = !this.bills.length;
    const B = this.bills, sum = (f: (b: Bill) => number) => B.reduce((s, b) => s + f(b), 0), rooms = B.flatMap(b => b.rooms), count = (k: string) => sum(b => b.opens.reduce((s, o) => s + (o.kind === k ? o.n : 0), 0));
    const table = (title: string, rows: [string, string][]) => { if (!rows.length) return []; const t = el('table'); for (const [a, b] of rows) { const r = el('tr'); r.append(el('td', a), el('td', b)); t.append(r); } return [el('h3', title), t]; };
    const wire = sum(b => b.cables.reduce((s, c) => s + c.flat + c.drop, 0)), gear = sum(b => b.gear.length);
    $('billBody').replaceChildren(...(B.length ? [
      ...table('Özet', [['Brüt alan (duvarlar dahil)', `${nf(sum(b => b.total))} m²`], ['Net zemin alanı', `${nf(rooms.reduce((s, r) => s + r.floor, 0))} m²`], ['Örülecek duvar', `${nf(sum(b => b.walls.reduce((s, w) => s + w.gross - w.holes, 0)))} m²`], ['İç duvar boyası', `${nf(rooms.reduce((s, r) => s + r.gross - r.holes, 0))} m²`], ['Tavan', `${nf(rooms.reduce((s, r) => s + r.ceiling, 0))} m²`], ['Dış cephe', `${nf(sum(b => b.facade.around * b.facade.height - b.facade.holes))} m²`], ['Kapı', `${count('door')} adet`], ['Pencere', `${count('window')} adet`], ...(gear ? [['Elektrik cihazı', `${gear} adet`] as [string, string]] : []), ...(wire > 0.1 ? [['Elektrik hattı', `${nf(wire)} m`] as [string, string]] : [])]),
      ...table('Odalar', B.flatMap(b => b.rooms.map((r): [string, string] => [B.length > 1 && !b.name.includes(r.name) ? `${r.name}, ${b.name}` : r.name, `${nf(r.floor)} m²`]))),
    ] : [el('p', 'Metrajı çıkarılacak en az bir kat seçin.', 'warn')])); coverBy(this.v3());
  }
  private save() {
    const name = this.project() || 'Plan', url = URL.createObjectURL(new Blob([workbook(billbook(name, new Date().toLocaleDateString('tr-TR'), this.bills))], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })), a = el('a');
    a.href = url; a.download = `${name.replace(/\.(dwg|dxf)$/i, '').replace(/[\\/:*?"<>|]+/g, ' ').trim()} metraj.xlsx`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
}
