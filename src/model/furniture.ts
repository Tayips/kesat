/**
 * Çizimdeki mobilya ve armatürler. Tür, bloğun adından (yoksa öznitelik yazısından) anlaşılır; ölçü ve yön çizimden gelir.
 * Yön: arkalık, yastık, rezervuar, batarya gibi izlerden; iz yoksa en yakın duvardan bulunur.
 */
import type { Scene } from '../scene/build.ts';
import { apply, area2, inside, type Pt } from '../scene/geom.ts';
import type { Model } from './detect.ts';
import { ray, solids } from './solid.ts';

export type Furn = 'bed' | 'sofa' | 'armchair' | 'chair' | 'table' | 'coffee' | 'desk' | 'wardrobe' | 'shelf' | 'dresser' | 'nightstand' | 'tv' | 'counter' | 'sink' | 'stove' | 'fridge' | 'washer' | 'toilet' | 'bidet' | 'basin' | 'bath' | 'shower' | 'car' | 'plant' | 'other';
/** own: kullanıcı ekledi. at: merkez. a: ön yönün plan açısı (radyan). w: ene, d: derinliğe, metre. h: üst kot. */
export interface Item { kind: Furn; at: Pt; a: number; w: number; d: number; h: number; round?: boolean; on?: boolean; marks?: Mark[]; own?: boolean }
/** Tezgâhın üstündeki göz ya da ocak: tezgâhın kendi ekseninde merkez ve ölçü. */
export interface Mark { x: number; y: number; w: number; d: number; round: boolean }

export const FURN: Record<Furn, { name: string; h: number }> = {
  bed: { name: 'Yatak', h: 0.5 }, sofa: { name: 'Kanepe', h: 0.42 }, armchair: { name: 'Koltuk', h: 0.42 }, chair: { name: 'Sandalye', h: 0.45 }, table: { name: 'Masa', h: 0.75 }, coffee: { name: 'Sehpa', h: 0.42 }, desk: { name: 'Çalışma masası', h: 0.75 },
  wardrobe: { name: 'Dolap', h: 2.2 }, shelf: { name: 'Raf', h: 1.9 }, dresser: { name: 'Şifonyer', h: 0.85 }, nightstand: { name: 'Komodin', h: 0.5 }, tv: { name: 'TV ünitesi', h: 0.45 }, counter: { name: 'Tezgâh', h: 0.9 }, sink: { name: 'Evye', h: 0.9 }, stove: { name: 'Ocak', h: 0.9 }, fridge: { name: 'Buzdolabı', h: 1.85 },
  washer: { name: 'Çamaşır makinesi', h: 0.85 }, toilet: { name: 'Klozet', h: 0.42 }, bidet: { name: 'Bide', h: 0.4 }, basin: { name: 'Lavabo', h: 0.85 }, bath: { name: 'Küvet', h: 0.56 }, shower: { name: 'Duş', h: 0.08 }, car: { name: 'Otomobil', h: 1.45 }, plant: { name: 'Bitki', h: 1.1 }, other: { name: 'Eşya', h: 0.75 },
};

/** Sıra önemli: "TAVOLINO" sehpadır, "TAVOLO" masa; "ÇALIŞMA MASASI" masadan önce gelir. Adlar aksansız büyük harfe çevrilip aranır. */
const NAMES: [Furn | null, RegExp][] = [
  [null, /KAPI|PENCERE|DOOR|WINDOW|FINESTR|MERDIVEN|STAIR|ASPIRATOR|DAVLUMBAZ|\bHOOD|KUZEY|NORTH|\bAKS\b|ANTET|KLIMA|PRIZ|SOCKET|ANAHTAR|\bLAMBA|LIGHT|HAVLUPAN|\bKOMBI\b|ANKASTRE FIRIN|HALI\b|\bRUG|CARPET/],
  ['nightstand', /KOMODIN|COMODINO|NIGHT|BEDSIDE|NACHTTISCH|CHEVET/], ['bed', /YATAK|KARYOLA|LETTO|\bBED(?! ?ROOM)|\bBETT|\bLIT\b|\bCAMA\b/],
  ['armchair', /BERJER|TEKLI|POLTRONA|ARMCHAIR|SESSEL|FAUTEUIL|SILLON/], ['sofa', /KANEPE|KOLTUK|DIVANO?\b|DIVANO|SOFA|COUCH|CANAPE|CEKYAT/],
  ['coffee', /SEHPA|TAVOLINO|COFFEE|COUCHTISCH|END ?TABLE|TABLE ?BASSE/], ['desk', /CALISMA|SCRIVANIA|\bDESK|SCHREIBTISCH|\bBUREAU/],
  ['tv', /\bTV|TELEVI/], ['chair', /SANDALYE|TABURE|SEDIA|CHAIR|STUHL|CHAISE|\bSILLA|SGABELLO|STOOL/],
  ['fridge', /BUZDOLABI|FRIGO|FRIDGE|REFRIG|KUHLSCHRANK/], ['washer', /CAMASIR|BULASIK|KURUTMA|LAVATRICE|LAVASTOVIGLIE|WASHER|WASHING|DISHWASH|DRYER|WASCHMASCH/],
  ['stove', /\bOCAK|\bFIRIN|FORNELL|\bSTOVE|\bOVEN|COOKTOP|\bHOB\b|\bRANGE|\bFORNO/], ['sink', /EVYE|LAVELLO|KITCHEN ?SINK|SINK.*(KIT|DOUBLE)|SPULE/],
  ['basin', /LAVABO|\bSINK|\bBASIN|WASCHBECKEN|VANITY|LAVATORY/], ['counter', /TEZGAH|MUTFAK|CUCINA|COUNTER|KITCHEN|KUCHE|BANKO/],
  ['toilet', /KLOZET|TUVALET|ALATURKA|\bWC\b|TOILET|WATER ?CLOSET/], ['bidet', /\bBIDE/], ['bath', /KUVET|JAKUZI|VASCA|BATH ?TUB|\bTUB\b|BADEWANNE|BAIGNOIRE/], ['shower', /\bDUS|DOCCIA|SHOWER|DUSCHE|DOUCHE/],
  ['shelf', /\bRAF|KITAPLIK|LIBRERIA|SHELF|SHELV|BOOKCASE|REGAL/], ['dresser', /SIFONYER|KONSOL|BUFE|CASSETT|DRESSER|CREDENZA|SIDEBOARD|KOMMODE/],
  ['wardrobe', /DOLAP|GARDIROP|GARDROP|VESTIYER|PORTMANTO|ARMADIO|WARDROBE|CLOSET|CABINET|SCHRANK|ARMOIRE/], ['table', /MASA(?!J)|YEMEK|TAVOLO|\bTABLE|\bTISCH|\bMESA\b/],
  ['car', /OTOMOBIL|ARABA|\bOTO\b|\bARAC\b|\bCAR\b|\bAUTO\b|VEHICLE/], ['plant', /BITKI|\bAGAC|SAKSI|PIANTA|\bPLANT|\bTREE|PFLANZE/],
];
const FURN_LAYER = /FURN|MOBIL|MOB[_-]|TEFRIS|ESYA|ARRED|FIXT|VITRIFIYE|MOEBEL/, NOT_LAYER = /IDEN|ANNO|TEXT|YAZI|DIM|PATT|TARAMA/;
export const fold = (s: string) => s.replace(/ı/g, 'i').normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().replace(/ß/g, 'SS').replace(/[^A-Z]+/g, ' ').trim();
/** undefined: tanınmadı, null: tanındı ama mobilya değil. */
export function kindOf(name: string): Furn | null | undefined { const n = fold(name); return NAMES.find(([, r]) => r.test(n))?.[0]; }

/** Ölçüsü bu sınırların dışındaki eşleşme yanlış addır (metre: en kısa, en uzun kenar). */
const SIZE: Partial<Record<Furn, [number, number]>> = { chair: [0.25, 1], nightstand: [0.2, 0.9], toilet: [0.25, 1], bidet: [0.25, 0.9], basin: [0.2, 3], sink: [0.25, 1.8], bed: [0.6, 2.6], car: [1.2, 6.5], washer: [0.4, 1], fridge: [0.4, 1.4], stove: [0.25, 1.3], shower: [0.6, 2.5], bath: [0.5, 2.6], counter: [0.25, 9], armchair: [0.45, 1.5] };
const STRIP = new Set<Furn>(['sofa', 'armchair', 'chair', 'bed']), WALL_FIRST = new Set<Furn>(['wardrobe', 'shelf', 'dresser', 'nightstand', 'tv', 'counter', 'sink', 'stove', 'fridge', 'washer', 'desk', 'bidet']), LONG = new Set<Furn>(['bed', 'toilet', 'bidet', 'car']);

/** Eksenleri U (en) ve V olan yerel parça; bütün noktalar parçanın merkezine göre metre. */
interface Part { c: Pt; U: Pt; V: Pt; hw: number; hd: number; shapes: Pt[][]; segs: [Pt, Pt][] }
const box = (p: Pt[]) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const [x, y] of p) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return { x: (a + c) / 2, y: (b + d) / 2, w: c - a, d: d - b }; };
const isRound = (p: Pt[]) => { const b = box(p); return p.length > 11 && Math.abs(Math.abs(area2(p)) / 2 / (b.w * b.d) - Math.PI / 4) < 0.03; };

export function furnish(s: Scene, k: number, m: Model): Item[] {
  const out: Item[] = [], S = solids({ ...m, items: [] }), names = s.layers.map(l => fold(l.name));
  const used = new Uint8Array(s.shapes.length);
  const place = (kind: Furn, p: Part) => {
    const lo = Math.min(p.hw, p.hd) * 2, hi = Math.max(p.hw, p.hd) * 2, lim = SIZE[kind] ?? [0.15, 7];
    if (!(lo >= lim[0] && hi <= lim[1])) return;
    const f = front(kind, p, S), across = Math.abs(f[0]) > 0.5; // f: U,V ekseninde ön yön
    const w = (across ? p.hd : p.hw) * 2, d = (across ? p.hw : p.hd) * 2, dir: Pt = [p.U[0] * f[0] + p.V[0] * f[1], p.U[1] * f[0] + p.V[1] * f[1]];
    const it: Item = { kind, at: p.c, a: Math.atan2(dir[1], dir[0]), w, d, h: FURN[kind].h };
    const outer = p.shapes.find(q => { const b = box(q); return b.w > p.hw * 1.9 && b.d > p.hd * 1.9; });
    if (outer && isRound(outer) && (kind === 'table' || kind === 'coffee' || kind === 'chair' || kind === 'other')) it.round = true;
    if (kind === 'counter' || kind === 'sink') {
      // Öğenin ekseni: x sağ, y ön
      const r: Pt = [dir[1], -dir[0]], X = [r[0] * p.U[0] + r[1] * p.U[1], r[0] * p.V[0] + r[1] * p.V[1]];
      it.marks = p.shapes.filter(q => q !== outer).map((q): Mark => { const b = box(q), t = { x: b.x * X[0] + b.y * X[1], y: b.x * f[0] + b.y * f[1] }; return { ...t, w: across ? b.d : b.w, d: across ? b.w : b.d, round: isRound(q) }; }).filter(q => Math.min(q.w, q.d) > 0.1 && Math.max(q.w, q.d) < 0.95 && Math.abs(q.x) + q.w / 2 < w / 2 && Math.abs(q.y) + q.d / 2 < d / 2);
      if (it.marks.length > 8) it.marks = [];
    }
    out.push(it);
  };

  const local = (c: Pt, U: Pt, V: Pt) => (q: Pt): Pt => { const x = q[0] * k - c[0], y = q[1] * k - c[1]; return [x * U[0] + y * U[1], x * V[0] + y * V[1]]; };
  const claim = (a: number, b: number) => { for (let i = a; i < b; i++) used[i] = 1; };
  for (let i = 0; i < s.blocks.length; i++) {
    const b = s.blocks[i], layer = names[b.layer] ?? '';
    let kind = kindOf(b.name); if (kind === undefined) for (const t of b.tags) { kind = kindOf(t); if (kind !== undefined) break; }
    if (kind === null) { claim(...b.shapes); i = b.end - 1; continue; }
    const [x0, y0, x1, y1] = b.box, sx = Math.hypot(b.m[0], b.m[1]), sy = Math.hypot(b.m[2], b.m[3]), hw = (x1 - x0) * sx * k / 2, hd = (y1 - y0) * sy * k / 2;
    if (!(hw > 0.05 && hd > 0.05)) continue;
    // Tanınmayan blok: içinde tanınan blok varsa ona bakılır, yoksa ve mobilya katmanındaysa sade bir kutu olur.
    if (kind === undefined) { if (b.end > i + 1 || !FURN_LAYER.test(layer) || NOT_LAYER.test(layer) || Math.max(hw, hd) > 1.75 || Math.min(hw, hd) < 0.12) continue; kind = 'other'; }
    else if (Math.max(hw, hd) > 4.6) continue; // bütün katı içeren blok: içindekilere bak
    const g = apply(b.m, (x0 + x1) / 2, (y0 + y1) / 2), c: Pt = [g[0] * k, g[1] * k], U: Pt = [b.m[0] / sx, b.m[1] / sx], flip = b.m[0] * b.m[3] - b.m[1] * b.m[2] < 0 ? -1 : 1, V: Pt = [-U[1] * flip, U[0] * flip], L = local(c, U, V);
    const shapes = s.shapes.slice(...b.shapes).map(q => q.pts.map(L)), segs: [Pt, Pt][] = [];
    for (let j = b.segs[0]; j < b.segs[1]; j += 5) segs.push([L([s.segs[j], s.segs[j + 1]]), L([s.segs[j + 2], s.segs[j + 3]])]);
    claim(...b.shapes); i = b.end - 1;
    for (const p of split(kind, { c, U, V, hw, hd, shapes, segs })) place(...p);
  }
  // Blok yapılmadan çizilmiş kapalı şekiller: yalnız katman adı türü söylüyorsa.
  s.shapes.forEach((q, i) => {
    if (used[i]) return;
    const n = names[q.layer] ?? '', kind = NOT_LAYER.test(n) || /ODA|ROOM|MAHAL|CAMERA|DUVAR|WALL/.test(n) ? undefined : kindOf(n); if (!kind || kind === 'plant' || (kind === 'counter' && !/TEZGAH|COUNTER/.test(n))) return;
    let e = 0, U: Pt = [1, 0];
    if (!isRound(q.pts)) q.pts.forEach((a, j) => { const b = q.pts[(j + 1) % q.pts.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l > e + 1e-6) { e = l; U = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; } });
    const V: Pt = [-U[1], U[0]], b = box(q.pts.map(local([0, 0], U, V))), c: Pt = [U[0] * b.x + V[0] * b.y, U[1] * b.x + V[1] * b.y];
    if (out.some(o => Math.hypot(o.at[0] - c[0], o.at[1] - c[1]) < 0.3)) return;
    place(kind, { c, U, V, hw: b.w / 2, hd: b.d / 2, shapes: [q.pts.map(local(c, U, V))], segs: [] });
  });

  // Sandalye yanındaki masaya bakar; bloktaki sırt çizgisi her zaman doğru yönde değildir.
  const boards = out.filter(o => o.kind === 'table' || o.kind === 'desk');
  for (const o of out) if (o.kind === 'chair') {
    let near = o.w / 2 + 0.55, a = o.a;
    for (const t of boards) { const c = Math.cos(t.a), n = Math.sin(t.a), dx = o.at[0] - t.at[0], dy = o.at[1] - t.at[1], x = n * dx - c * dy, y = c * dx + n * dy, ex = x - Math.max(-t.w / 2, Math.min(t.w / 2, x)), ey = y - Math.max(-t.d / 2, Math.min(t.d / 2, y)), d = Math.hypot(ex, ey);
      if (d < near && d > 1e-6) { near = d; a = Math.atan2(-(ey * n - ex * c), -(ey * c + ex * n)); } }
    if (a !== o.a) { const q = Math.round((a - o.a) / (Math.PI / 2)); o.a += q * Math.PI / 2; if (q % 2) [o.w, o.d] = [o.d, o.w]; }
  }

  // Tezgâhın içindeki evye ve ocak tezgâhın üstüne oturur; altına giren makineler görünmez.
  const tops = out.filter(o => o.kind === 'counter');
  return out.filter(o => {
    if (o.kind === 'counter' || !tops.some(t => inside(outline(t), o.at[0], o.at[1]))) return true;
    if (o.kind === 'sink' || o.kind === 'stove' || o.kind === 'basin') { o.on = true; return true; }
    return o.kind !== 'washer';
  });
}

/** Masa ve sandalyeleri, kanepe ve sehpası tek blokta çizilmişse parçalara ayırır. */
function split(kind: Furn, p: Part): [Furn, Part][] {
  if (kind !== 'table' && kind !== 'desk' && kind !== 'sofa' && kind !== 'coffee') return [[kind, p]];
  const b = p.shapes.map(q => ({ q, ...box(q) })).filter(q => Math.min(q.w, q.d) > 0.2);
  const cover = (a: typeof b[number], c: typeof b[number]) => a !== c && a.w * a.d > c.w * c.d * 1.0001 && Math.abs(a.x - c.x) + c.w / 2 <= a.w / 2 + 0.03 && Math.abs(a.y - c.y) + c.d / 2 <= a.d / 2 + 0.03;
  const outer = b.filter((c, i) => !b.some(a => cover(a, c)) && !b.some((a, j) => j < i && Math.abs(a.x - c.x) + Math.abs(a.y - c.y) + Math.abs(a.w - c.w) + Math.abs(a.d - c.d) < 0.02));
  if (outer.length < 2 || outer.length > 30) return [[kind, p]];
  const main = outer.reduce((a, c) => (c.w * c.d > a.w * a.d ? c : a));
  // Asıl parça belirgin değilse (ör. kolları ayrı çizilmiş kanepe) blok bütün kalır.
  if (kind === 'sofa' && main.w * main.d < p.hw * p.hd * 4 * 0.3) return [[kind, p]];
  return outer.map((o): [Furn, Part] => {
    const mv = ([x, y]: Pt): Pt => [x - o.x, y - o.y], hit = ([x, y]: Pt) => Math.abs(x - o.x) <= o.w / 2 + 0.02 && Math.abs(y - o.y) <= o.d / 2 + 0.02;
    const part: Part = { c: [p.c[0] + p.U[0] * o.x + p.V[0] * o.y, p.c[1] + p.U[1] * o.x + p.V[1] * o.y], U: p.U, V: p.V, hw: o.w / 2, hd: o.d / 2, shapes: p.shapes.filter(q => q.every(hit)).map(q => q.map(mv)), segs: p.segs.filter(q => q.every(hit)).map(([a, c]): [Pt, Pt] => [mv(a), mv(c)]) };
    if (o === main) return [kind, part];
    if (kind === 'sofa' || kind === 'coffee') return [Math.max(o.w, o.d) > 1.4 ? 'sofa' : 'coffee', part];
    return [Math.max(o.w, o.d) <= 0.75 ? 'chair' : kind, part];
  });
}

/** Parçanın önü: U,V ekseninde birim yön. */
function front(kind: Furn, p: Part, S: ReturnType<typeof solids>): Pt {
  const { hw, hd } = p, square = Math.max(hw, hd) / Math.min(hw, hd) < 1.15, long = LONG.has(kind);
  const V2: Pt[] = [[0, 1], [0, -1]], U2: Pt[] = [[1, 0], [-1, 0]], dirs = square ? [...V2, ...U2] : (hd > hw) === long ? V2 : U2;
  const size = (f: Pt) => (f[0] ? hw : hd), side = (f: Pt) => (f[0] ? hd : hw);
  // Sırt adayının (-f) puanı küçükse iyidir.
  const pick = (score: (f: Pt) => number, max: number): Pt | null => { let best: Pt | null = null, v = max; for (const f of dirs) { const q = score(f); if (q < v - 1e-3) { v = q; best = f; } } return best; };
  const mean = (list: Pt[][]) => pick(f => list.reduce((n, q) => { const b = box(q); return n + b.x * f[0] + b.y * f[1]; }, 0) / list.length / size(f), -0.2);
  const cue = (): Pt | null => {
    if (kind === 'bed') { const pil = p.shapes.filter(q => { const b = box(q), a = b.w * b.d; return a > 0.08 && a < 0.6 && a < hw * hd * 4 * 0.35; }); const f = pil.length ? mean(pil) : null; if (f) return f; }
    if (STRIP.has(kind)) return pick(f => {
      let best = Infinity;
      for (const [a, b] of p.segs) { const u = a[0] * f[0] + a[1] * f[1], v = b[0] * f[0] + b[1] * f[1]; if (Math.abs(u - v) > 0.02 || Math.hypot(a[0] - b[0], a[1] - b[1]) < side(f) * 1.8) continue; const g = (u + size(f)) / (2 * size(f)); if (g > 0.03) best = Math.min(best, g); }
      return best;
    }, 0.42);
    if (kind === 'toilet') { const tank = p.shapes.filter(q => { const b = box(q); return q.length < 12 && b.w * b.d < hw * hd * 4 * 0.6; }); return tank.length ? mean(tank) : null; }
    if (kind === 'basin' || kind === 'sink') { const tap = p.shapes.filter(q => box(q).w < 0.08); return tap.length ? mean(tap) : null; }
    return null;
  };
  const wall = () => pick(f => { const d: Pt = [-(p.U[0] * f[0] + p.V[0] * f[1]), -(p.U[1] * f[0] + p.V[1] * f[1])]; return ray(S, [p.c[0], p.c[1], 0.3], [d[0], d[1], 0], 6) - size(f); }, 0.45);
  return (WALL_FIRST.has(kind) ? wall() ?? cue() : cue() ?? wall()) ?? dirs[0];
}

/** Planda kapladığı alan, saat yönünün tersine. */
export function outline(i: Item): Pt[] {
  const c = Math.cos(i.a), s = Math.sin(i.a), at = (x: number, y: number): Pt => [i.at[0] + s * x + c * y, i.at[1] - c * x + s * y]; // x sağ, y ön
  if (i.round) return Array.from({ length: 20 }, (_, k) => { const t = -k * Math.PI / 10; return at(Math.cos(t) * i.w / 2, Math.sin(t) * i.d / 2); }).reverse();
  const w = i.w / 2, d = i.d / 2; return [at(-w, -d), at(-w, d), at(w, d), at(w, -d)].reverse();
}
