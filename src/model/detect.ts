/**
 * 2B çizimden mimari model: duvar, kapı, pencere, kolon. Bütün ölçüler metredir.
 *
 * Duvar: aynı yöndeki iki yüz çizgisinin (5-55 cm arayla) karşılıklı kısmı. Çizimde yüz çiftleri azsa
 * duvarlar tek çizgi kabul edilir ve varsayılan kalınlık verilir.
 * Kapı: kanat yayı ya da kapı katmanında duvar bandına düşen çizgi. Pencere: pencere katmanında duvar bandına düşen
 * çizgi; pencere katmanı yoksa duvar boşluğunu kapatan paralel çizgiler.
 */
import type { Finish } from './finish.ts';
import type { Scene } from '../scene/build.ts';
import type { Pt } from '../scene/geom.ts';
import type { Item } from './furniture.ts';
import type { Stair } from './stairs.ts';

export type Kind = 'door' | 'window' | 'gap';
/** s: duvarın a ucundan başlangıcı. hinge 0: menteşe başlangıçta, 1: sonda. side: kanadın açıldığı yön (a→b'nin solu +1). */
export interface Opening { kind: Kind; s: number; w: number; sill: number; head: number; hinge: 0 | 1; side: 1 | -1; double?: boolean }
export interface Wall { a: Pt; b: Pt; t: number; h?: number; openings: Opening[] }
export interface Column { pts: Pt[]; h?: number }
export interface Model { height: number; walls: Wall[]; columns: Column[]; single: boolean; items?: Item[]; stairs?: Stair[]; finish?: Finish[] }
export type Role = 'wall' | 'door' | 'window' | 'column';
export type Roles = Record<Role, number[]>;

const NAMES: Record<Role, RegExp> = {
  wall: /WALL|DUVAR|PERDE|MUR(?![A-Z])|WAND|TU[GĞ]LA|BRICK/i, door: /DOOR|KAPI|PORTE|T[UÜ]R(?![A-Z])/i,
  window: /WINDOW|WIND?(?![A-Z])|GLAZ|PENCERE|(^|[^A-Z])PEN(?![A-Z])|DO[GĞ]RAMA|FENSTER|(^|[^A-Z])CAM(?![A-Z])/i, column: /COLS?(?![A-Z])|COLUMN|KOLON/i,
};
const NOT = /IDEN|TEXT|YAZI|ANNO|DIM|OLCU|ÖLÇÜ|HATCH|PATT|TARAMA|ETIKET|NOTE/i;
const MIN_T = 0.05, MAX_T = 0.55, BRIDGE = 0.45;
export const DOOR_HEAD = 2.1, SILL = 0.9, WIN_HEAD = 2.2;

export function opening(kind: Kind, s: number, w: number): Opening {
  return { kind, s, w, sill: kind === 'window' ? SILL : 0, head: kind === 'window' ? WIN_HEAD : DOOR_HEAD, hinge: 0, side: 1 };
}

type Iv = [number, number];
const sub = (list: Iv[], [a, b]: Iv): Iv[] => list.flatMap(([x, y]): Iv[] => b <= x || a >= y ? [[x, y]] : [[x, a] as Iv, [b, y] as Iv].filter(q => q[1] - q[0] > 1e-3));
function union(list: Iv[], tol: number): Iv[] {
  const out: Iv[] = [];
  for (const q of [...list].sort((a, b) => a[0] - b[0])) { const l = out[out.length - 1]; if (l && q[0] <= l[1] + tol) l[1] = Math.max(l[1], q[1]); else out.push([q[0], q[1]]); }
  return out;
}

interface Face { v: number; u0: number; u1: number }
interface Strip { v: number; t: number; u0: number; u1: number; ops: Opening[] }
interface Dir { ang: number; c: number; s: number; faces: Face[]; strips: Strip[] }
interface Sym { a: Pt; b: Pt; kind: Kind; hinge?: boolean; open?: Pt; solid?: boolean }

const uv = (d: Dir, p: Pt): Pt => [p[0] * d.c + p[1] * d.s, p[1] * d.c - p[0] * d.s];
const xy = (d: Dir, u: number, v: number): Pt => [u * d.c - v * d.s, u * d.s + v * d.c];

/** Parçaları yönlerine göre kümeler (yarım derece), aynı doğrultudakileri birleştirir. */
function directions(segs: [Pt, Pt][]): Dir[] {
  const items = segs.map(([a, b]) => {
    let g = Math.atan2(b[1] - a[1], b[0] - a[0]);
    if (g < 0) g += Math.PI; if (g >= Math.PI - 0.004) g -= Math.PI;
    return { a, b, g, l: Math.hypot(b[0] - a[0], b[1] - a[1]) };
  }).filter(q => q.l > 0.02).sort((p, q) => p.g - q.g);
  const dirs: Dir[] = [];
  for (let i = 0; i < items.length;) {
    let j = i, sum = 0, len = 0;
    while (j < items.length && items[j].g - items[i].g < 0.012) { sum += items[j].g * items[j].l; len += items[j].l; j++; }
    let ang = sum / len;
    if (Math.abs(ang) < 0.004) ang = 0; else if (Math.abs(ang - Math.PI / 2) < 0.004) ang = Math.PI / 2;
    const d: Dir = { ang, c: Math.cos(ang), s: Math.sin(ang), faces: [], strips: [] };
    const raw = items.slice(i, j).map(q => { const [u, v] = uv(d, q.a), [w, z] = uv(d, q.b); return { v: (v + z) / 2, u0: Math.min(u, w), u1: Math.max(u, w) }; }).sort((p, q) => p.v - q.v);
    for (let k = 0; k < raw.length;) {
      let m = k; while (m < raw.length && raw[m].v - raw[k].v < 0.008) m++;
      const v = (raw[k].v + raw[m - 1].v) / 2;
      for (const [u0, u1] of union(raw.slice(k, m).map((q): Iv => [q.u0, q.u1]), 0.006)) d.faces.push({ v, u0, u1 });
      k = m;
    }
    dirs.push(d); i = j;
  }
  return dirs;
}

/** Yüz çizgilerini en yakın eşinden başlayarak eşler; bir yüzün her parçası bir kez kullanılır. */
function pair(d: Dir): void {
  const f = d.faces, free: Iv[][] = f.map(q => [[q.u0, q.u1]]), cand: [number, number, number][] = [];
  for (let i = 0; i < f.length; i++) for (let j = i + 1; j < f.length && f[j].v - f[i].v <= MAX_T; j++) {
    const t = f[j].v - f[i].v;
    if (t >= MIN_T - 0.002 && Math.min(f[i].u1, f[j].u1) - Math.max(f[i].u0, f[j].u0) > 0.03) cand.push([t, i, j]);
  }
  cand.sort((a, b) => a[0] - b[0]);
  for (const [t, i, j] of cand) {
    const got: Iv[] = [];
    for (const a of free[i]) for (const b of free[j]) {
      const q: Iv = [Math.max(a[0], b[0]), Math.min(a[1], b[1])], l = q[1] - q[0];
      if (l > 0.04 && (t <= 0.3 || l >= t)) got.push(q);
    }
    for (const q of got) { free[i] = sub(free[i], q); free[j] = sub(free[j], q); d.strips.push({ v: (f[i].v + f[j].v) / 2, t, u0: q[0], u1: q[1], ops: [] }); }
  }
  // Sıva/yalıtım çizgileri yüzünden katman katman bulunan duvarı tek duvar yap.
  const s = d.strips.sort((a, b) => (b.u1 - b.u0) - (a.u1 - a.u0));
  for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) {
    const a = s[i], b = s[j], lo = Math.min(a.v - a.t / 2, b.v - b.t / 2), hi = Math.max(a.v + a.t / 2, b.v + b.t / 2);
    if (b.u0 < a.u0 - 0.05 || b.u1 > a.u1 + 0.05 || Math.abs(a.v - b.v) > (a.t + b.t) / 2 + 0.012) continue;
    const inside = hi - lo <= a.t + 0.012;
    if (!inside && ((b.u1 - b.u0) < 0.8 * (a.u1 - a.u0) || hi - lo > 0.6)) continue;
    if (!inside) { a.v = (lo + hi) / 2; a.t = hi - lo; }
    s.splice(j--, 1);
  }
}

export function guessRoles(s: Scene, k: number): Roles {
  const used = new Set<number>();
  for (let i = 4; i < s.segs.length; i += 5) used.add(s.segs[i]);
  for (const a of s.arcs) used.add(a.layer);
  for (const a of s.shapes) used.add(a.layer);
  const pick = (r: Role) => [...used].filter(i => s.layers[i].on && NAMES[r].test(s.layers[i].name) && !NOT.test(s.layers[i].name));
  const roles: Roles = { wall: pick('wall'), door: pick('door'), window: pick('window'), column: pick('column') };
  if (!roles.wall.length) {
    // Ad ipucu vermiyorsa: en çok "duvar gibi" (karşılıklı çift çizgili) uzunluğu olan katman.
    const by = new Map<number, [Pt, Pt][]>(), taken = new Set([...roles.door, ...roles.window, ...roles.column]);
    for (let i = 0; i < s.segs.length; i += 5) { const l = s.segs[i + 4]; if (taken.has(l) || NOT.test(s.layers[l].name) || !s.layers[l].on) continue; let q = by.get(l); if (!q) by.set(l, q = []); if (q.length < 20000) q.push([[s.segs[i] * k, s.segs[i + 1] * k], [s.segs[i + 2] * k, s.segs[i + 3] * k]]); }
    let best = 0, layer = -1;
    for (const [l, segs] of by) {
      let score = 0;
      for (const d of directions(segs)) { pair(d); for (const w of d.strips) if (w.t >= 0.07 && w.t <= 0.45 && w.u1 - w.u0 > 0.5) score += w.u1 - w.u0; }
      if (score > best) { best = score; layer = l; }
    }
    if (layer >= 0) roles.wall = [layer];
  }
  return roles;
}

/** k: çizim biriminin metre karşılığı. */
export function detect(s: Scene, k: number, roles: Roles, height = 2.8, singleT = 0.1): Model {
  const sc = (p: Pt): Pt => [p[0] * k, p[1] * k], has = (r: Role) => { const q = new Set(roles[r]); return (l: number) => q.has(l); };
  const isWall = has('wall'), isDoor = has('door'), isWin = has('window'), isCol = has('column');
  const wallSegs: [Pt, Pt][] = [], doorSegs: [Pt, Pt][] = [], winSegs: [Pt, Pt][] = [], other: [Pt, Pt][] = [];
  for (let i = 0; i < s.segs.length; i += 5) {
    const l = s.segs[i + 4], q: [Pt, Pt] = [sc([s.segs[i], s.segs[i + 1]]), sc([s.segs[i + 2], s.segs[i + 3]])];
    if (isWall(l)) wallSegs.push(q); else if (isDoor(l)) doorSegs.push(q); else if (isWin(l)) winSegs.push(q); else if (!isCol(l) && !NOT.test(s.layers[l].name)) other.push(q);
  }
  const dirs = directions(wallSegs);
  let total = 0, paired = 0;
  for (const d of dirs) { pair(d); for (const f of d.faces) total += f.u1 - f.u0; for (const w of d.strips) if (w.u1 - w.u0 > w.t) paired += 2 * (w.u1 - w.u0); }
  const single = total > 0 && paired / total < 0.35;
  if (single) for (const d of dirs) d.strips = d.faces.filter(f => f.u1 - f.u0 > 0.1).map(f => ({ v: f.v, t: singleT, u0: f.u0, u1: f.u1, ops: [] }));

  // Kapı ve pencere adayları
  const syms: Sym[] = [], near = (p: Pt, q: Pt, t: number) => Math.hypot(p[0] - q[0], p[1] - q[1]) < t;
  for (const a of s.arcs) {
    if (!(roles.door.length ? isDoor(a.layer) : !isWall(a.layer) && !NOT.test(s.layers[a.layer].name))) continue;
    const c = sc(a.c), p0 = sc(a.p0), p1 = sc(a.p1), r = Math.hypot(p0[0] - c[0], p0[1] - c[1]);
    if (r < 0.45 || r > 1.45 || a.sweep < 1.2 || a.sweep > 1.9) continue;
    // Kanat çizgisi hangi uçtaysa kapı o yöne açık çizilmiştir, kapalı konumu öteki uçtur.
    const leaf = (p: Pt) => doorSegs.concat(roles.door.length ? [] : other).some(([x, y]) => (near(x, c, 0.09) && near(y, p, 0.09)) || (near(y, c, 0.09) && near(x, p, 0.09)));
    const l0 = leaf(p0), l1 = leaf(p1), opts: Sym[] = [];
    if (!(l0 && !l1)) opts.push({ a: c, b: p0, kind: 'door', hinge: true, open: p1 });
    if (!(l1 && !l0)) opts.push({ a: c, b: p1, kind: 'door', hinge: true, open: p0 });
    const best = opts.map(o => ({ o, m: place(o, true) })).filter(q => q.m).sort((x, y) => Math.abs(x.m!.cover - y.m!.cover) > 0.15 ? x.m!.cover - y.m!.cover : x.m!.off - y.m!.off)[0]; // köşedeki kapıda iki duvar da doluysa ekseni yakın olan
    if (best) syms.push(best.o); else if (opts.length === 1) syms.push(opts[0]);
  }

  /** Simgenin oturduğu duvar şeridi: yönü aynı, ekseni yakın, aralığı duvara değiyor. cover: altındaki dolu duvar oranı. */
  function place(o: Sym, touch: boolean): { d: Dir; w: Strip; iv: Iv; cover: number; off: number } | null {
    let best: { d: Dir; w: Strip; iv: Iv; cover: number; off: number } | null = null, score = Infinity;
    const g = Math.atan2(o.b[1] - o.a[1], o.b[0] - o.a[0]);
    for (const d of dirs) {
      const e = Math.abs(((g - d.ang) % Math.PI + Math.PI) % Math.PI);
      if (Math.min(e, Math.PI - e) > 0.06) continue;
      const [ua, va] = uv(d, o.a), [ub, vb] = uv(d, o.b), iv: Iv = [Math.min(ua, ub), Math.max(ua, ub)], v = (va + vb) / 2;
      let cover = 0;
      for (const w of d.strips) if (Math.abs(w.v - v) < w.t / 2 + 0.1) cover += Math.max(0, Math.min(w.u1, iv[1]) - Math.max(w.u0, iv[0]));
      for (const w of d.strips) {
        const off = Math.abs(w.v - v), away = Math.max(0, w.u0 - iv[1], iv[0] - w.u1);
        if (off > w.t / 2 + 0.1 || (touch && away > 0.2)) continue;
        if (off + away < score) { score = off + away; best = { d, w, iv, cover: cover / (iv[1] - iv[0]), off }; }
      }
    }
    return best;
  }
  /** Bir katmanın duvar bandına düşen paralel çizgilerinden boşluk aralıkları. */
  const bands = (segs: [Pt, Pt][], kind: Kind, min: number) => {
    const by = new Map<string, { d: Dir; v: number; iv: Iv[] }>();
    for (const [a, b] of segs) {
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) < min) continue;
      const m = place({ a, b, kind }, true);
      if (!m) continue;
      const key = dirs.indexOf(m.d) + ':' + Math.round(m.w.v / 0.08);
      const q = by.get(key) ?? { d: m.d, v: m.w.v, iv: [] }; q.iv.push(m.iv); by.set(key, q);
    }
    for (const q of by.values()) for (const [u0, u1] of union(q.iv, 0.05)) syms.push({ a: xy(q.d, u0, q.v), b: xy(q.d, u1, q.v), kind });
  };
  bands(winSegs, 'window', 0.3);
  // Açık çizilmiş kanat çizgisi eşik değildir: bir ucu menteşede, boyu yay yarıçapı kadardır.
  const isLeaf = ([x, y]: [Pt, Pt]) => syms.some(o => o.hinge && ((near(x, o.a, 0.09) && near(y, o.open!, 0.09)) || (near(y, o.a, 0.09) && near(x, o.open!, 0.09))));
  bands(doorSegs.filter(q => !isLeaf(q)), 'gap', 0.5);

  // Simgeleri eksenlere yerleştir. Hiç duvara değmeyen (iki dik duvar arasındaki) kapı kendi duvarını getirir.
  const put: { d: Dir; v: number; t: number; o: Opening; u0: number; u1: number }[] = [];
  const typical = (() => { const t = dirs.flatMap(d => d.strips).filter(w => w.u1 - w.u0 > 0.5).map(w => w.t).sort((a, b) => a - b); return t.length ? t[t.length >> 2] : singleT; })();
  for (const o of syms) {
    let m = place(o, true) ?? place(o, false), d: Dir, v: number, t: number, iv: Iv;
    if (m) { d = m.d; v = m.w.v; t = m.w.t; iv = m.iv; }
    else {
      if (o.kind !== 'door') continue;
      const [nd] = directions([[o.a, o.b]]), same = dirs.find(q => { const e = Math.abs(q.ang - nd.ang); return Math.min(e, Math.PI - e) < 0.03; });
      d = same ?? nd; if (!same) dirs.push(d);
      const [ua, va] = uv(d, o.a), [ub] = uv(d, o.b); v = va; t = typical; iv = [Math.min(ua, ub), Math.max(ua, ub)];
    }
    // Aynı yerde daha iyi bilinen bir açıklık varsa (kapı yayı > eşik çizgisi) onu koru.
    const clash = put.find(q => q.d === d && Math.abs(q.v - v) < 0.12 && Math.min(q.u1, iv[1]) - Math.max(q.u0, iv[0]) > 0.3 * Math.min(iv[1] - iv[0], q.u1 - q.u0));
    if (clash) continue;
    const q = opening(o.kind, 0, iv[1] - iv[0]);
    if (o.hinge) { const [uh] = uv(d, o.a), [ub] = uv(d, o.b), [, vo] = uv(d, o.open!); q.hinge = uh < ub ? 0 : 1; q.side = vo > v ? 1 : -1; }
    const mate = o.kind === 'door' ? put.find(p => p.d === d && p.o.kind === 'door' && !p.o.double && Math.abs(p.v - v) < 0.12 && (Math.abs(p.u1 - iv[0]) < 0.06 || Math.abs(p.u0 - iv[1]) < 0.06) && p.o.side === q.side && p.o.hinge !== q.hinge) : undefined;
    if (mate) { mate.u0 = Math.min(mate.u0, iv[0]); mate.u1 = Math.max(mate.u1, iv[1]); mate.o.w = mate.u1 - mate.u0; mate.o.double = true; continue; }
    put.push({ d, v, t, o: q, u0: iv[0], u1: iv[1] });
  }

  // Aynı eksendeki parçaları birleştir: küçük aralıklar ve içinde kapı/pencere olan boşluklar.
  for (const d of dirs) {
    const mine = put.filter(p => p.d === d), out: Strip[] = [];
    for (const p of mine) if (!d.strips.some(w => Math.abs(w.v - p.v) < 0.12 && w.u0 < p.u1 + 0.2 && w.u1 > p.u0 - 0.2)) d.strips.push({ v: p.v, t: p.t, u0: p.u0, u1: p.u1, ops: [] });
    for (const w of [...d.strips].sort((a, b) => a.u0 - b.u0)) {
      const l = out.filter(q => Math.abs(q.v - w.v) < 0.04 && Math.abs(q.t - w.t) < 0.07).sort((a, b) => b.u1 - a.u1)[0];
      if (l) {
        const gap = w.u0 - l.u1, on = mine.filter(p => Math.abs(p.v - w.v) < 0.12 && p.u1 > l.u1 + 0.02 && p.u0 < w.u0 - 0.02);
        const fill = on.reduce((n, p) => n + Math.min(p.u1, w.u0) - Math.max(p.u0, l.u1), 0);
        const lines = !roles.window.length && gap > BRIDGE && gap < 4.5 && fill < 0.5 * gap ? other.filter(([a, b]) => { const [ua, va] = uv(d, a), [ub, vb] = uv(d, b); return Math.abs(va - vb) < 0.02 && Math.abs(va - w.v) < w.t / 2 + 0.03 && Math.min(ua, ub) < l.u1 + 0.1 && Math.max(ua, ub) > w.u0 - 0.1 && Math.abs(ua - ub) < gap + 0.3; }).length : 0;
        if (lines >= 2) mine.push({ d, v: w.v, t: w.t, o: opening('window', 0, gap), u0: l.u1, u1: w.u0 });
        if (gap <= BRIDGE || fill >= 0.6 * gap || lines >= 2) {
          if (on.length === 1 && gap > BRIDGE) { on[0].u0 = l.u1; on[0].u1 = w.u0; }
          l.u1 = Math.max(l.u1, w.u1); continue;
        }
      }
      out.push({ ...w, ops: [] });
    }
    for (const p of mine) {
      const w = out.filter(q => Math.abs(q.v - p.v) < 0.12 && q.u0 < p.u1 + 0.2 && q.u1 > p.u0 - 0.2).sort((a, b) => Math.abs(a.v - p.v) - Math.abs(b.v - p.v) || (b.u1 - b.u0) - (a.u1 - a.u0))[0];
      if (!w) continue;
      // Kapı köşenin dibindeyse duvar parçası kapının öteki kenarına kadar uzar.
      if (p.u0 < w.u0 + 0.02) w.u0 = p.u0; if (p.u1 > w.u1 - 0.02) w.u1 = p.u1;
      w.ops.push({ ...p.o, s: p.u0, w: p.u1 - p.u0 });
    }
    d.strips = out;
  }

  // Uçları kesişen duvara kadar uzat, köşeler kapansın.
  const all = dirs.flatMap(d => d.strips.map(w => ({ d, w, u0: w.u0, u1: w.u1 })));
  for (const p of all) for (const q of all) {
    if (p.d === q.d) continue;
    const sin = p.d.c * q.d.s - p.d.s * q.d.c;
    if (Math.abs(sin) < 0.2) continue;
    // p ekseninin q ekseniyle kesiştiği yer, p'nin u'su cinsinden
    const o = xy(p.d, 0, p.w.v), [ou, ov] = uv(q.d, o), x = (q.w.v - ov) / -sin, X = xy(p.d, x, p.w.v), [qu] = uv(q.d, X);
    void ou;
    const half = q.w.t / 2 / Math.abs(sin), room = p.w.t / 2 + q.w.t / 2 + 0.12;
    if (qu < q.u0 - room || qu > q.u1 + room) continue;
    if (x > p.u1 - 0.02 && x - p.u1 <= half + 0.12) p.w.u1 = Math.max(p.w.u1, x + half);
    if (x < p.u0 + 0.02 && p.u0 - x <= half + 0.12) p.w.u0 = Math.min(p.w.u0, x - half);
  }

  let walls: Wall[] = all.map(({ d, w }) => ({ a: xy(d, w.u0, w.v), b: xy(d, w.u1, w.v), t: w.t, openings: w.ops.map(o => ({ ...o, s: o.s - w.u0 })).sort((a, b) => a.s - b.s) }));
  const len = (w: Wall) => Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);
  // Başka duvarın içinde kalan kırıntıları at.
  walls.sort((a, b) => len(b) - len(a));
  walls = walls.filter((w, i) => w.openings.length || !walls.slice(0, i).some(z => corners(w).every(p => within(z, p, 0.015)))).filter(w => len(w) > 0.06);

  const columns: Column[] = [];
  for (const q of s.shapes) if (isCol(q.layer)) {
    const pts = q.pts.map(sc), xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
    if (Math.min(w, h) < 0.08 || Math.max(w, h) > 4) continue;
    if (near(pts[0], pts[pts.length - 1], 0.002)) pts.pop();
    const c: Pt = [Math.min(...xs) + w / 2, Math.min(...ys) + h / 2];
    if (pts.length > 2 && !columns.some(z => near(center(z.pts), c, 0.05))) columns.push({ pts });
  }
  return { height, walls, columns, single };
}

const center = (p: Pt[]): Pt => { const x = p.map(q => q[0]), y = p.map(q => q[1]); return [(Math.min(...x) + Math.max(...x)) / 2, (Math.min(...y) + Math.max(...y)) / 2]; };
export function corners(w: Wall): Pt[] {
  const l = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]) || 1, nx = -(w.b[1] - w.a[1]) / l * w.t / 2, ny = (w.b[0] - w.a[0]) / l * w.t / 2;
  return [[w.a[0] + nx, w.a[1] + ny], [w.b[0] + nx, w.b[1] + ny], [w.b[0] - nx, w.b[1] - ny], [w.a[0] - nx, w.a[1] - ny]];
}
/** Noktanın duvar üzerindeki yeri: s uzunluk boyunca, n eksene uzaklık. */
export function along(w: Wall, p: Pt): { s: number; n: number; l: number } {
  const dx = w.b[0] - w.a[0], dy = w.b[1] - w.a[1], l = Math.hypot(dx, dy) || 1;
  return { s: ((p[0] - w.a[0]) * dx + (p[1] - w.a[1]) * dy) / l, n: ((p[1] - w.a[1]) * dx - (p[0] - w.a[0]) * dy) / l, l };
}
export function within(w: Wall, p: Pt, tol = 0): boolean { const q = along(w, p); return q.s >= -tol && q.s <= q.l + tol && Math.abs(q.n) <= w.t / 2 + tol; }
