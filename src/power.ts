import { circuitColor, circuits, GEAR, type Device } from './model/electric.ts';
import { coverBy } from './paint.ts';
import type { View3 } from './view/three.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const el = <K extends keyof HTMLElementTagNameMap>(t: K, text = '', cls = ''): HTMLElementTagNameMap[K] => { const e = document.createElement(t); if (text) e.textContent = text; if (cls) e.className = cls; return e; };
/** Elektrik kartı: cihazlar, hatlar, linye seçimi ve tıklanan cihazın bilgisi. */
export class PowerCard {
  private open = false; private device: { plan: number; at: string } | null = null;
  constructor(private v3: () => View3 | null, private began: () => void) {
    $('powerBtn').onclick = () => this.show(!this.open); $('powerClose').onclick = () => this.show(false);
    const box = (id: string, k: 'on' | 'lines') => { $<HTMLInputElement>(id).onchange = e => { this.v3()?.setPower({ [k]: (e.target as HTMLInputElement).checked }); this.sync(true); }; }; box('powerOn', 'on'); box('powerLines', 'lines');
  }
  show(on: boolean) { if (on) { this.began(); this.v3()?.setPower({ on: true, lines: true }); } else this.v3()?.setPower({ only: null }); this.open = on; this.device = null; this.sync(true); }
  hide() { if (this.open) this.show(false); }
  /** true: bir cihaza tıklandı. */
  click(x: number, y: number): boolean {
    const v = this.v3(), hit = v?.power.on ? v.deviceAt(x, y) : null; if (!v || !hit) return false;
    if (!this.open) { this.began(); this.open = true; } this.device = { plan: hit.plan, at: String(hit.d.at) }; this.sync(true); return true;
  }
  sync(on: boolean) {
    const v = this.v3(), list = v?.shown ?? [], power = list.flatMap(f => (f.power?.devices.length ? [f.power] : [])), all = power.flatMap(p => p.devices), card = $('power');
    $('powerBtn').hidden = !all.length; if (!all.length) this.open = false; card.hidden = !on || !this.open; $('powerBtn').setAttribute('aria-pressed', String(this.open)); coverBy(v); if (card.hidden || !v) { v?.point(null); return; }
    const C = circuits(power).filter(q => q.devices); if (v.power.only && !C.some(q => q.name === v.power.only)) v.setPower({ only: null });
    $<HTMLInputElement>('powerOn').checked = v.power.on; $<HTMLInputElement>('powerLines').checked = v.power.lines; $<HTMLInputElement>('powerLines').disabled = !v.power.on;
    const f = list.find(q => q.plan === this.device?.plan), d = f?.power?.devices.find(q => String(q.at) === this.device?.at && v.power.on && (!v.power.only || q.circuit === v.power.only)), info = $('powerInfo'); info.hidden = !d; v.point(d && f ? { d, f } : null);
    if (d && f) info.replaceChildren(el('b', d.label || GEAR[d.kind].name), ...this.lines(d).map(t => el('span', t)), ...v.lamps.of(f.plan, d).map(g => { const b = el('button', `${g.name}: ${v.lamps.isOn(g.keys) ? 'açık, kapat' : 'kapalı, aç'}`); b.onclick = () => { v.light(g.keys); this.sync(true); }; return b; }));
    const lit = v.lamps.any; $('powerAll').hidden = !v.lamps.all.length; $('powerAll').textContent = lit ? 'Bütün lambaları söndür' : 'Bütün lambaları yak'; $('powerAll').onclick = () => { v.light(!lit); this.sync(true); };
    const n = new Map<string, number>(); for (const q of all) n.set(GEAR[q.kind].name, (n.get(GEAR[q.kind].name) ?? 0) + 1);
    $('powerCount').textContent = [...n].sort((a, b) => b[1] - a[1]).map(([k, c]) => `${c} ${k.toLocaleLowerCase('tr').replace('wi-fi', 'Wi-Fi')}`).join(', ');
    $('circuits').replaceChildren(...C.map(q => { const b = el('button'), i = el('i'); i.style.background = circuitColor(q.name); b.append(i, q.name, el('small', String(q.devices))); b.title = `${q.name}: ${q.devices} cihaz`; b.setAttribute('aria-pressed', String(v.power.only === q.name)); b.onclick = () => { v.setPower({ on: true, lines: true, only: v.power.only === q.name ? null : q.name }); this.sync(true); }; return b; }));
    coverBy(v);
  }
  private lines(d: Device): string[] {
    const h = `${Math.round(d.h * 100)} cm`;
    return [d.label ? GEAR[d.kind].name : '', d.room, d.circuit && `Linye ${d.circuit}`.replace('Linye Zayıf', 'Zayıf'), GEAR[d.kind].h === 0 ? 'Tavanda' : d.drawn ? `Yükseklik ${h}` : `Yükseklik ${h}, çizimde yazmıyor, varsayıldı`].filter(Boolean);
  }
}
