/** Metrajın Excel sayfaları. Toplamlar formüldür: bir ölçü elle değişince Keşif sayfası da değişir. */
import type { Cell, Sheet, Style } from '../xlsx.ts';
import { cableKind, type Bill } from './takeoff.ts';
import { SLAB } from './storeys.ts';

const t = (v: string, s: Style = 'text'): Cell => ({ v, s }), n = (v: number, s: Style = 'num'): Cell => ({ v: s === 'int' || s === 'sumInt' ? v : Math.round(v * 1000) / 1000, s }), head = (...v: string[]) => v.map(q => t(q, /, m[²³]?$|^(Adet|Cihaz sayısı|Miktar|Fire|Fireli miktar|Birim fiyat|Tutar)$/.test(q) ? 'headNum' : 'head'));
const KIND = { door: 'Kapı', gap: 'Kapısız geçiş', window: 'Pencere' };
/** Satırları yazarken formülün gösterdiği değerleri de tutar; Keşif aynı veriden toplar. */
class Table {
  rows: (Cell | null)[][]; first: number;
  constructor(title: string, private names: string[]) { this.rows = [[t(title, 'title')], [], head(...names)]; this.first = 4; }
  get next() { return this.rows.length + 1; }
  add(r: (Cell | null)[]) { this.rows.push(r); }
  val(r: number, c: number) { return Number(this.rows[r][c]?.v ?? 0); }
  range(c: string) { return `$${c}$${this.first}:$${c}$${Math.max(this.first, this.last)}`; }
  last = 3;
  /** Toplam satırı. sums: toplanacak sütunlar. */
  end(sums: number[]) { this.last = this.rows.length; if (this.last < this.first) return; this.rows.push(this.names.map((_, c) => { if (!sums.includes(c)) return t(c ? '' : 'Toplam', 'sumText'); const L = String.fromCharCode(65 + c); let v = 0; for (let r = this.first - 1; r < this.last; r++) v += this.val(r, c); return { v, s: this.rows[this.first - 1][c]?.s === 'int' ? 'sumInt' : 'sum', f: `SUM(${L}${this.first}:${L}${this.last})` }; })); }
}

export function billbook(project: string, date: string, B: Bill[]): Sheet[] {
  const rooms = new Table('Odalar', ['Kat', 'Oda', 'Zemin alanı, m²', 'Tavan alanı, m²', 'Çevre, m', 'Net yükseklik, m', 'Duvar brüt, m²', 'Kapı ve pencere, m²', 'Duvar net, m²', 'Süpürgelik, m', 'Zemin kaplaması', 'Duvar kaplaması']);
  for (const b of B) for (const r of b.rooms) { const i = rooms.next, a = n(r.around), h = n(r.height), low = Math.abs(r.gross - r.around * r.height) > 0.01, g: Cell = low ? n(r.gross) : { v: Number(a.v) * Number(h.v), f: `E${i}*F${i}`, s: 'num' }, o = n(r.holes); rooms.add([t(b.name), t(r.name), n(r.floor), n(r.ceiling), a, h, g, o, { v: Number(g.v) - Number(o.v), f: `G${i}-H${i}`, s: 'num' }, n(r.skirting), t(r.floorMat), t(r.wallMat)]); }
  rooms.end([2, 3, 4, 6, 7, 8, 9]);
  const walls = new Table('Duvarlar', ['Kat', 'Duvar', 'Kalınlık, m', 'Net uzunluk, m', 'Yükseklik, m', 'Brüt alan, m²', 'Kapı ve pencere, m²', 'Net alan, m²', 'Hacim, m³']);
  const thick = (v: number) => `${(v * 100).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} cm duvar`;
  for (const b of B) for (const w of b.walls) { const i = walls.next, c = [w.t, w.length, w.height].map(v => n(v)), g = Number(c[1].v) * Number(c[2].v), o = n(w.holes), net = g - Number(o.v); walls.add([t(b.name), t(thick(w.t)), c[0], c[1], c[2], { v: g, f: `D${i}*E${i}`, s: 'num' }, o, { v: net, f: `F${i}-G${i}`, s: 'num' }, { v: net * Number(c[0].v), f: `H${i}*C${i}`, s: 'num' }]); }
  walls.end([3, 5, 6, 7, 8]);
  const face = new Table('Dış cephe', ['Kat', 'Kaplama', 'Dış çevre, m', 'Kat yüksekliği, m', 'Brüt alan, m²', 'Kapı ve pencere, m²', 'Net alan, m²']);
  for (const b of B) if (b.facade.around > 0.1) { const i = face.next, a = n(b.facade.around), h = n(b.facade.height), o = n(b.facade.holes), g = Number(a.v) * Number(h.v); face.add([t(b.name), t(b.facade.mat), a, h, { v: g, f: `C${i}*D${i}`, s: 'num' }, o, { v: g - Number(o.v), f: `E${i}-F${i}`, s: 'num' }]); }
  face.end([2, 4, 5, 6]);
  const opens = new Table('Kapı ve pencereler', ['Kat', 'Tür', 'Yer', 'Genişlik, m', 'Yükseklik, m', 'Parapet, m', 'Adet', 'Toplam alan, m²', 'Tanım']);
  const what = (o: Bill['opens'][number]) => `${o.kind === 'door' ? (o.outside ? 'Dış kapı' : 'İç kapı') : KIND[o.kind]} ${Math.round(o.w * 100)}×${Math.round(o.h * 100)} cm`;
  for (const b of B) for (const o of b.opens) { const i = opens.next; opens.add([t(b.name), t(KIND[o.kind]), t(o.outside ? 'Dış' : 'İç'), n(o.w), n(o.h), n(o.sill), n(o.n, 'int'), { v: o.w * o.h * o.n, f: `D${i}*E${i}*G${i}`, s: 'num' }, t(what(o))]); }
  opens.end([6, 7]);
  const gear = new Table('Elektrik cihazları', ['Kat', 'Oda', 'Cihaz', 'Linye', 'Yükseklik, m', 'Yükseklik kaynağı', 'Adet']);
  for (const b of B) for (const g of b.gear) gear.add([t(b.name), t(g.room), t(g.name), t(g.circuit), n(g.h), t(g.drawn ? 'Çizim' : 'Varsayılan'), n(1, 'int')]);
  gear.end([6]);
  const cable = new Table('Kablo hatları', ['Kat', 'Linye', 'Hat türü', 'Yatay, m', 'Düşey ve iniş, m', 'Toplam, m', 'Cihaz sayısı']);
  for (const b of B) for (const c of b.cables) { const i = cable.next, x = n(c.flat), y = n(c.drop); cable.add([t(b.name), t(c.name), t(cableKind(c.name)), x, y, { v: Number(x.v) + Number(y.v), f: `D${i}+E${i}`, s: 'num' }, n(c.devices, 'int')]); }
  cable.end([3, 4, 5, 6]);
  const goods = new Table('Eşyalar', ['Kat', 'Eşya', 'Adet']); for (const b of B) for (const q of b.items) goods.add([t(b.name), t(q.name), n(q.n, 'int')]); goods.end([2]);

  // --- Keşif ---
  const K: (Cell | null)[][] = [[t('Metraj ve keşif', 'title')], [t(project, 'note')], [t(`${date} · ${B.map(b => b.name).join(', ')}`, 'note')], [], head('İş kalemi', 'Birim', 'Miktar', 'Fire', 'Fireli miktar', 'Birim fiyat', 'Tutar')], sumRows: string[] = [];
  const section = (name: string) => K.push([t(name, 'section'), ...Array.from({ length: 6 }, () => t('', 'section'))]);
  const line = (name: string, unit: string, v: number, f: string, waste: number) => { const i = K.length + 1, whole = unit === 'adet'; K.push([t(name), t(unit), { v, f, s: whole ? 'int' : 'num' }, n(waste, 'percent'), { v: v * (1 + waste), f: `C${i}*(1+D${i})`, s: whole ? 'int' : 'num' }, { v: '', s: 'input' }, { v: 0, f: `E${i}*F${i}`, s: 'num' }]); sumRows.push(`G${i}`); };
  /** Tablonun key sütunundaki her değer için value sütununu toplar. */
  const group = (tab: Table, sheet: string, key: number, value: number, unit: string, waste: number, name = (s: string) => s) => {
    const by = new Map<string, number>(); for (let r = tab.first - 1; r < tab.last; r++) { const k = String(tab.rows[r][key]!.v); by.set(k, (by.get(k) ?? 0) + tab.val(r, value)); }
    const L = (c: number) => String.fromCharCode(65 + c), q = `'${sheet}'!`; for (const [k, v] of by) if (v > 0.005) line(name(k), unit, v, `SUMIF(${q}${tab.range(L(key))},"${k.replace(/"/g, '""')}",${q}${tab.range(L(value))})`, waste);
  };
  const whole = (tab: Table, sheet: string, value: number, name: string, unit: string, waste: number) => { let v = 0; for (let r = tab.first - 1; r < tab.last; r++) v += tab.val(r, value); const L = String.fromCharCode(65 + value); if (v > 0.005) line(name, unit, v, `SUM('${sheet}'!${tab.range(L)})`, waste); };
  const D = 0.05, CABLE = 0.1;
  if (walls.last >= 4) { section('Duvar'); group(walls, 'Duvarlar', 1, 7, 'm²', D, s => `${s} örülmesi`); }
  const cols = B.filter(b => b.columns.n); if (cols.length) line('Kolon betonu', 'm³', cols.reduce((s, b) => s + b.columns.area * b.columns.height, 0), cols.map(b => `${n(b.columns.area).v}*${n(b.columns.height).v}`).join('+'), D);
  if (rooms.last >= 4) { section('Kaplama ve boya'); group(rooms, 'Odalar', 10, 2, 'm²', D, s => `Zemin: ${s}`); whole(rooms, 'Odalar', 9, 'Süpürgelik', 'm', D); group(rooms, 'Odalar', 11, 8, 'm²', D, s => `İç duvar: ${s}`); whole(rooms, 'Odalar', 3, 'Tavan boyası', 'm²', D); group(face, 'Dış cephe', 1, 6, 'm²', D, s => `Dış cephe: ${s}`); }
  if (opens.last >= 4) { section('Kapı ve pencere'); group(opens, 'Kapı ve pencere', 8, 6, 'adet', 0); }
  const steps = B.reduce((s, b) => s + b.steps, 0); if (steps) { section('Merdiven'); line('Basamak', 'adet', steps, B.filter(b => b.steps).map(b => b.steps).join('+'), 0); }
  if (gear.last >= 4) { section('Elektrik cihazları'); group(gear, 'Elektrik', 2, 6, 'adet', 0); }
  if (cable.last >= 4) { section('Elektrik hatları'); group(cable, 'Kablolar', 2, 5, 'm', CABLE); }
  const end = K.length; K.push([t('Genel toplam', 'sumText'), ...Array.from({ length: 5 }, () => t('', 'sumText')), { v: 0, f: `SUM(G6:G${end})`, s: 'sum' }]);
  const notes = [
    'Sarı hücreler sizindir: fire oranını ve birim fiyatı yazın, tutarlar kendiliğinden hesaplanır. Fire oranları (genel %5, kablo %10) başlangıç değeridir.',
    `Net yükseklik, kat yüksekliğinden ${SLAB * 100} cm döşeme düşülerek bulundu. Kat yüksekliği: ${B.map(b => `${b.name} ${b.height.toLocaleString('tr-TR', { minimumFractionDigits: 2 })} m`).join(', ')}.`,
    'Kapı ve pencere boşlukları duvar alanından tam düşüldü. Boşlukların yan yüzleri (söve) ve kapı altındaki zemin sayılmadı.',
    'Süpürgelik banyo, WC, balkon ve terasta sayılmadı. Kapı genişlikleri düşüldü.',
    ...(B.some(b => b.single) ? ['Duvarlar çizimde tek çizgi olduğu için kalınlık varsayımdır. Oda alanları da bu kalınlığa göre değişir.'] : []),
    ...(opens.last >= 4 ? ['Plan kapı ve pencere yüksekliğini çoğunlukla göstermez. Elle değiştirilmediyse yükseklik ve parapet varsayılan değerdir.'] : []),
    ...(cable.last >= 4 ? ['Hat boyu çizilen yolun uzunluğudur: tavan altından gidiş ve cihaza iniş. Kablo kesiti, damar sayısı ve pano içi pay dahil değildir. Katlar arası dikey hat çizimde olmadığı için sayılmadı.'] : []),
    'Bu tablo çizimden otomatik çıkarıldı. Sipariş ya da teklif öncesinde kontrol edin.',
  ];
  K.push([], [t('Notlar', 'section')]); const from = K.length; for (const q of notes) K.push([t(q, 'note')]);
  const heights: Record<number, number> = {}; notes.forEach((q, i) => { heights[from + i] = q.length > 115 ? 30 : 16; });
  const out: Sheet[] = [{ name: 'Keşif', cols: [44, 8, 13, 9, 15, 14, 15], rows: K, freeze: 5, merge: notes.map((_, i) => `A${from + i + 1}:G${from + i + 1}`), heights }];
  const put = (tab: Table, name: string, cols: number[]) => { if (tab.last >= tab.first) out.push({ name, cols, rows: tab.rows, freeze: 3, heights: { 2: 32 } }); };
  put(rooms, 'Odalar', [16, 20, 12, 12, 10, 12, 12, 13, 12, 12, 24, 26]); put(walls, 'Duvarlar', [16, 18, 12, 13, 12, 12, 13, 12, 12]); put(face, 'Dış cephe', [16, 26, 13, 14, 13, 13, 13]); put(opens, 'Kapı ve pencere', [16, 16, 8, 12, 12, 11, 8, 13, 28]);
  put(gear, 'Elektrik', [16, 20, 34, 13, 12, 16, 8]); put(cable, 'Kablolar', [16, 14, 26, 11, 14, 11, 9]); put(goods, 'Eşyalar', [16, 24, 8]);
  for (const s of out) for (const r of s.rows) for (const c of r) if (c && typeof c.v === 'number') c.v = Math.round(c.v * 1e6) / 1e6;
  return out;
}
