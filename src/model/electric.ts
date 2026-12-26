/**
 * Elektrik tesisatı: priz, anahtar, lamba gibi semboller blok adından tanınır; linye ve montaj yüksekliği öznitelik yazılarından gelir.
 * Cihazlar en yakın duvar yüzüne ya da tavana oturur, hatlar çizildiği yoldan tavanın altından gider.
 */
import type { Scene } from '../scene/build.ts';
import type { Pt } from '../scene/geom.ts';
import type { Model } from './detect.ts';
import { locator } from './finish.ts';
import { fold } from './furniture.ts';
import type { Floor } from './rooms.ts';
import { SLAB } from './storeys.ts';

export type Gear = 'socket' | 'switch' | 'lamp' | 'sconce' | 'panel' | 'vent' | 'load' | 'data' | 'wifi' | 'rack' | 'camera' | 'intercom' | 'detector' | 'button' | 'siren' | 'firepanel' | 'ac';
/** h: yazmıyorsa kullanılan montaj yüksekliği (orta nokta, metre); 0: tavanda. */
export const GEAR: Record<Gear, { name: string; h: number }> = {
  socket: { name: 'Priz', h: 0.3 }, switch: { name: 'Anahtar', h: 1.1 }, lamp: { name: 'Tavan lambası', h: 0 }, sconce: { name: 'Aplik', h: 2 }, panel: { name: 'Elektrik panosu', h: 1.5 }, vent: { name: 'Aspiratör', h: 2.2 }, load: { name: 'Özel yük', h: 1.4 }, data: { name: 'Data prizi', h: 0.3 }, wifi: { name: 'Wi-Fi', h: 0 },
  rack: { name: 'Data kabini', h: 1.8 }, camera: { name: 'Kamera', h: 2.5 }, intercom: { name: 'Diafon', h: 1.5 }, detector: { name: 'Dedektör', h: 0 }, button: { name: 'İhbar butonu', h: 1.4 }, siren: { name: 'Siren', h: 2.3 }, firepanel: { name: 'Yangın paneli', h: 1.5 }, ac: { name: 'Klima', h: 2.2 },
};
/** Sıra önemli: "YANGIN PANEL" panodan, "DATA PRIZ" prizden önce gelir. null: tek hat şeması gibi evde yeri olmayan sembol. */
const NAMES: [Gear | null, RegExp][] = [
  [null, /\bTH\b|TEK HAT|KOFRA|SAYAC|SIGORTA|\bKAK\b|KUZEY|ANTET/], ['firepanel', /YANGIN PAN|FIRE PANEL|FIRE ALARM PANEL/], ['button', /IHBAR|BUTON\b|CALL POINT/], ['siren', /SIREN/], ['detector', /DUMAN|\bISI\b|DEDEKTOR|DETECTOR|SMOKE|RILEVATORE/],
  ['camera', /KAMERA|CCTV|CAMERA(?! DA)/], ['intercom', /DIAFON|INTERCOM|INTERFON|CITOFONO|ZIL PAN/], ['wifi', /WI ?FI|ACCESS POINT/], ['rack', /\bRACK|KABINET/], ['data', /\bDATA|\bCAT\b|\bRJ\b|TV PRIZ|TELEFON|ETHERNET|\bPRIZ TV/],
  ['load', /OZEL YUK|\bSARJ|CHARGER/], ['socket', /PRIZ|SOCKET|OUTLET|RECEPT|STECKDOSE|\bPRESA/], ['switch', /ANAHTAR|KOMUTATOR|VAVIEN|SWITCH|SCHALTER|INTERRUTTORE|DIMMER/], ['sconce', /APLIK|WALL ?(LIGHT|LAMP)|SCONCE|APPLIQUE/],
  ['lamp', /AYDINLATMA|ARMATUR|\bLAMBA|AVIZE|\bSPOT|LIGHT|LUMIN|LEUCHTE|LAMPADA|DOWNLIGHT/], ['vent', /ASPIRATOR|\bFAN\b|VENTIL|EXHAUST/], ['panel', /\bPANO\b|\bPANEL ?BOARD|QUADRO|DISTRIBUTION BOARD|ELECTRICAL PANEL/],
];
export function gearOf(name: string): Gear | null { const n = fold(name); return NAMES.find(([, r]) => r.test(n))?.[0] ?? null; }

/** Blok adından cihazın tam adı. */
function titleOf(kind: Gear, n: string): string {
  if (kind === 'switch') return /KRUVAZE|INTERMEDIATE/.test(n) ? 'Kruvaze anahtar' : /VAVIEN|VAVIYEN|TWO WAY/.test(n) ? 'Vaviyen anahtar' : /KOMUTATOR|DOUBLE|IKILI/.test(n) ? 'Komütatör anahtar' : /\bADI\b|SINGLE/.test(n) ? 'Adi anahtar' : 'Anahtar';
  if (kind === 'detector') return /DUMAN|SMOKE/.test(n) ? 'Duman dedektörü' : /\bISI\b|HEAT/.test(n) ? 'Isı dedektörü' : 'Dedektör';
  if (kind === 'intercom') return /\bDIS\b/.test(n) ? 'Diafon, dış ünite' : /\bIC\b/.test(n) ? 'Diafon, iç ünite' : 'Diafon';
  return GEAR[kind].name;
}

/** Çizimdeki sembol, metre. up: bloğun kendi +y yönü; duvara asılan sembollerde duvardan odaya bakar. */
export interface Mark { kind: Gear; at: Pt; up: Pt; h: number | null; circuit: string; label: string; gangs: number; /** Sembolün türü: vaviyen anahtar, duman dedektörü gibi. */ title: string }
export interface Wire { a: Pt; b: Pt; circuit: string }
export interface Wiring { marks: Mark[]; wires: Wire[] }
export const WEAK = 'Zayıf akım', LOOSE = 'Diğer';
const LINE = /LINYE|KABLO|CABLE|WIRE|WIRING|CIRCUIT|TESISAT|\bHAT\b/, NOT_LINE = /TEK HAT|LEJANT|LEGEND|YAZI|TEXT/, WEAK_LAYER = /\bZA\b|ZAYIF|DATA|CCTV|WEAK|\bLOW V/;
const metres = (s: string): number | null => { const m = /^\s*h\s*[=:]?\s*(\d+(?:[.,]\d+)?)\s*(cm|mm|m)?\s*$/i.exec(s); if (!m) return null; const v = parseFloat(m[1].replace(',', '.')), u = m[2]?.toLowerCase(); const h = u === 'mm' ? v / 1000 : u === 'cm' ? v / 100 : u === 'm' || v < 10 ? v : v < 400 ? v / 100 : v / 1000; return h > 0 && h < 12 ? h : null; };

export function wiring(s: Scene, k: number): Wiring {
  const names = s.layers.map(l => fold(l.name)), marks: Mark[] = [];
  const notes = s.texts.flatMap(t => { const h = metres(t.lines[0] ?? ''); return h === null ? [] : [{ h, at: [t.m[4] * k, t.m[5] * k] as Pt }]; });
  for (const b of s.blocks) {
    if (/LEJANT|LEGEND/.test(names[b.layer] ?? '')) continue;
    let kind = gearOf(b.name); if (!kind) continue;
    const at: Pt = [b.m[4] * k, b.m[5] * k], l = Math.hypot(b.m[2], b.m[3]) || 1, circuit = b.tags.find(t => /^[A-ZÇĞİÖŞÜ]{1,3}[ -]?\d{1,3}$/.test(t.trim()))?.trim() ?? '', label = b.tags.find(t => t.trim() !== circuit && metres(t) === null && /\p{L}{2}/u.test(t))?.trim() ?? '';
    let h = b.tags.map(metres).find(q => q !== null) ?? null;
    if (h === null && !b.tags.length) { let d = 0.45; for (const n of notes) { const e = Math.hypot(n.at[0] - at[0], n.at[1] - at[1]); if (e < d) { d = e; h = n.h; } } }
    if (kind === 'socket' && /KLIMA|\bA C\b|AIR COND/.test(fold(label))) kind = 'ac';
    marks.push({ kind, at, up: [b.m[2] / l, b.m[3] / l], h, circuit: circuit || (/^(data|wifi|rack|camera|intercom|detector|button|siren|firepanel)$/.test(kind) ? WEAK : ''), label, gangs: /KOMUTATOR|DOUBLE|IKILI/.test(fold(b.name)) ? 2 : 1, title: titleOf(kind, fold(b.name)) });
  }
  // Hatlar: birbirini izleyen parçalar tek çizgi nesnesidir (kol). Farklı linyeler aynı noktadan geçebildiği için kesişen kollar birleştirilmez; kol adını ucundaki cihazdan alır.
  interface Run { layer: number; pts: Pt[]; circuit: string }
  const runs: Run[] = [], ok = names.map(n => LINE.test(n) && !NOT_LINE.test(n)), weak = names.map(n => WEAK_LAYER.test(n)), same = (a: Pt, b: Pt, d = 1e-6) => Math.hypot(a[0] - b[0], a[1] - b[1]) < d, starts = new Map<string, Pt[]>(), key = (l: number, p: Pt) => `${l}/${Math.round(p[0] * 1e4)},${Math.round(p[1] * 1e4)}`;
  const link = (l: number, a: Pt, b: Pt) => { const q = starts.get(key(l, a)); if (q) q.push(b); else starts.set(key(l, a), [b]); };
  let n = 0, chain = false;
  for (let i = 0; i < s.segs.length && n < 20000; i += 5) { const layer = s.segs[i + 4]; if (!ok[layer]) { chain = false; continue; } n++; const a: Pt = [s.segs[i] * k, s.segs[i + 1] * k], b: Pt = [s.segs[i + 2] * k, s.segs[i + 3] * k]; link(layer, a, b); link(layer, b, a); const last = runs.at(-1); if (chain && last?.layer === layer && same(last.pts.at(-1)!, a)) last.pts.push(b); else runs.push({ layer, pts: [a, b], circuit: '' }); chain = true; }
  for (const q of s.arcs) if (ok[q.layer] && n < 20000) {
    const c: Pt = [q.c[0] * k, q.c[1] * k], p0: Pt = [q.p0[0] * k, q.p0[1] * k], p1: Pt = [q.p1[0] * k, q.p1[1] * k], r = Math.hypot(p0[0] - c[0], p0[1] - c[1]);
    // Çoklu çizginin yayı zaten kirişleriyle gelir; yalnız ayrı çizilmiş yaylar eklenir.
    if ([p0, p1].some(p => starts.get(key(q.layer, p))?.some(z => Math.abs(Math.hypot(z[0] - c[0], z[1] - c[1]) - r) < r * 1e-3))) continue;
    const m = Math.max(1, Math.ceil(q.sweep / 0.3)), a0 = Math.atan2(p0[1] - c[1], p0[0] - c[0]), miss = (w: number) => Math.hypot(c[0] + Math.cos(a0 + w) * r - p1[0], c[1] + Math.sin(a0 + w) * r - p1[1]), sweep = miss(q.sweep) <= miss(-q.sweep) ? q.sweep : -q.sweep; n += m;
    runs.push({ layer: q.layer, circuit: '', pts: Array.from({ length: m + 1 }, (_, i): Pt => (i === 0 ? p0 : i === m ? p1 : [c[0] + Math.cos(a0 + sweep * i / m) * r, c[1] + Math.sin(a0 + sweep * i / m) * r])) });
  }
  const named = marks.filter(m => m.circuit), hubs = marks.filter(m => m.kind === 'panel' || m.kind === 'rack' || m.kind === 'firepanel'), mark = (r: Run, p: Pt) => named.find(m => (m.circuit === WEAK) === weak[r.layer] && same(m.at, p, 0.05))?.circuit ?? '';
  for (const r of runs) { r.circuit = mark(r, r.pts.at(-1)!) || mark(r, r.pts[0]); if (!r.circuit) for (const p of r.pts) if ((r.circuit = mark(r, p))) break; }
  // Ucunda cihaz olmayan kol, ucuna değen adı belli kolun linyesindendir. Panoda bütün linyeler buluştuğu için oradan geçilmez.
  const at = new Map<string, Run[]>(), cell = (r: Run, p: Pt) => `${r.layer}/${Math.round(p[0] / 0.02)},${Math.round(p[1] / 0.02)}`, tips = (r: Run) => [r.pts[0], r.pts.at(-1)!].filter(p => !hubs.some(h => same(h.at, p, 0.05)));
  for (const r of runs) for (const p of r.pts) { const c = cell(r, p), q = at.get(c); if (q) q.push(r); else at.set(c, [r]); }
  for (let todo = runs.filter(r => !r.circuit), moved = true; moved && todo.length;) { moved = false; const next: Run[] = []; for (const r of todo) { const q = tips(r).flatMap(p => at.get(cell(r, p)) ?? []).find(z => z.circuit); if (q) { r.circuit = q.circuit; moved = true; } else next.push(r); } todo = next; }
  return { marks, wires: runs.flatMap(r => r.pts.slice(1).map((b, i): Wire => ({ a: r.pts[i], b, circuit: r.circuit || (weak[r.layer] ? WEAK : LOOSE) }))) };
}

/** Yerine oturmuş cihaz. p: duvar yüzündeki ya da tavandaki nokta, a: odaya bakan yön, h: orta kot. */
export interface Device { kind: Gear; at: Pt; p: Pt; a: number; h: number; circuit: string; label: string; gangs: number; title: string; drawn: boolean; room: string; /** Odanın sırası; dışarısı -2. */ place: number }
export interface Power { devices: Device[]; wires: Wire[]; top: number }
/** Sembolleri verilen katın duvarlarına asar. box: planın sınırı; dışarıdaki lejant ve şemalar alınmaz. */
export function mount(w: Wiring, m: Model, f: Floor, box: ArrayLike<number> | null): Power {
  const top = m.height - SLAB - 0.04, M = 0.9, near = ([x, y]: Pt) => !box || (x > box[0] - M && y > box[1] - M && x < box[2] + M && y < box[3] + M), where = locator(f), devices: Device[] = [];
  for (const q of w.marks) {
    if (!near(q.at)) continue;
    const here = where(q.at), ceiling = GEAR[q.kind].h === 0; if (here === -2 && ceiling) continue;
    let h = ceiling ? top : Math.min(q.h ?? GEAR[q.kind].h, top - 0.1), p = q.at, a = Math.atan2(q.up[1], q.up[0]), room = here;
    if (!ceiling) {
      const reach = here === -2 ? 2.2 : 0.75; // kamera çoğu kez evin köşesinin dışına çizilir
      let best = reach;
      for (const v of m.walls) {
        const l = Math.hypot(v.b[0] - v.a[0], v.b[1] - v.a[1]) || 1, d: Pt = [(v.b[0] - v.a[0]) / l, (v.b[1] - v.a[1]) / l], x = q.at[0] - v.a[0], y = q.at[1] - v.a[1], s = x * d[0] + y * d[1], n = y * d[0] - x * d[1];
        for (const e of [1, -1]) {
          const off = n * e - v.t / 2, over = Math.max(0, -s, s - l), N: Pt = [-d[1] * e, d[0] * e]; if (off < -v.t - 0.03 || over > (here === -2 ? 1 : 0.1)) continue;
          let u = Math.max(0.05, Math.min(l - 0.05, s));
          // Kapı ya da pencere boşluğuna denk gelirse kenarına kayar.
          for (const o of v.openings) if (h > o.sill - 0.08 && h < o.head + 0.08 && u > o.s - 0.08 && u < o.s + o.w + 0.08) u = u - o.s < o.s + o.w - u ? o.s - 0.1 : o.s + o.w + 0.1;
          if (u < 0.02 || u > l - 0.02) continue;
          const face: Pt = [v.a[0] + d[0] * u + N[0] * v.t / 2, v.a[1] + d[1] * u + N[1] * v.t / 2], r = where([face[0] + N[0] * 0.08, face[1] + N[1] * 0.08]);
          if (r === -1 || (here !== -1 && r !== here)) continue;
          const cost = Math.abs(off) + over + Math.abs(u - s) * 0.5 - (N[0] * q.up[0] + N[1] * q.up[1] > 0.9 ? 0.12 : 0) + (r === -2 && here === -1 ? 0.3 : 0) - (here === -1 && r >= 0 && /KORIDOR|\bHOL|ANTRE|GIRIS/.test(fold(f.rooms[r].name)) ? 0.05 : 0);
          if (cost < best) { best = cost; p = face; a = Math.atan2(N[1], N[0]); room = r; }
        }
      }
      if (best === reach && here === -2) continue;
    }
    if (!Number.isFinite(h)) h = 1;
    devices.push({ kind: q.kind, at: q.at, p, a, h, circuit: q.circuit, label: q.label, gangs: q.gangs, title: q.title, drawn: q.h !== null, place: room, room: room >= 0 ? f.rooms[room].name : room === -2 ? 'Dışarı' : '' });
  }
  if (!devices.length) return { devices, wires: [], top };
  const wires = w.wires.filter(q => near(q.a) && near(q.b));
  // Hattın ulaştığı cihaza tavandan iniş yapılır; inişin yatay parçası da hattın linyesindendir.
  for (const d of devices) if (d.p !== d.at && w.wires.some(q => Math.min(Math.hypot(q.a[0] - d.at[0], q.a[1] - d.at[1]), Math.hypot(q.b[0] - d.at[0], q.b[1] - d.at[1])) < 0.05)) wires.push({ a: d.at, b: d.p, circuit: d.circuit || LOOSE });
  return { devices, wires, top };
}
/** Sıralı linye listesi. */
export function circuits(list: Power[]): { name: string; devices: number }[] {
  const by = new Map<string, number>();
  for (const p of list) { for (const q of p.wires) if (!by.has(q.circuit)) by.set(q.circuit, 0); for (const d of p.devices) if (d.circuit) by.set(d.circuit, (by.get(d.circuit) ?? 0) + 1); }
  const rank = (n: string) => (n === LOOSE ? 9 : n === WEAK ? 8 : /^L/.test(n) ? 1 : /^P/.test(n) ? 2 : /^OP/.test(n) ? 3 : 4);
  return [...by].map(([name, devices]) => ({ name, devices })).sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name, 'tr', { numeric: true }));
}
/** Linye rengi: aydınlatma turuncu, priz kırmızı, özel priz mor, özel yük eflatun, zayıf akım mavi. */
export function circuitColor(n: string): string {
  if (n === WEAK) return '#1893d8'; if (n === LOOSE) return '#7a8194';
  const i = (Number(/\d+/.exec(n)?.[0] ?? 1) - 1) % 7, [h, s] = /^L/.test(n) ? [38, 92] : /^P/.test(n) ? [2, 78] : /^OP/.test(n) ? [305, 62] : [265, 60], l = [50, 40, 60, 34, 66, 46, 55][i], H = h + [0, -8, 6, 10, -4, 14, -12][i];
  const f = (k: number) => { const c = (k + H / 30 + 12) % 12, a = s / 100 * Math.min(l / 100, 1 - l / 100); return Math.round(255 * (l / 100 - a * Math.max(-1, Math.min(c - 3, 9 - c, 1)))).toString(16).padStart(2, '0'); };
  return `#${f(0)}${f(8)}${f(4)}`;
}
