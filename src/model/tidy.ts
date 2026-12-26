/** Çizimdeki sembollerin 3B'de iç içe geçmesini önler: tezgâh, içinde duran dolap ve makinelerin yerinde kesilir, az değen eşyalar aralanır. */
import type { Pt } from '../scene/geom.ts';
import type { Model } from './detect.ts';
import type { Furn, Item } from './furniture.ts';
import { apart, boxOf, walls } from './place.ts';

const SEAT = new Set<Furn>(['chair', 'armchair']), UNDER = new Set<Furn>(['table', 'desk', 'coffee', 'counter']);
/** Tezgâha oturanlar ve masanın altına giren sandalyeler çakışma sayılmaz. */
const allowed = (a: Item, b: Item) => !!a.on || !!b.on || (SEAT.has(a.kind) && UNDER.has(b.kind)) || (SEAT.has(b.kind) && UNDER.has(a.kind));
/** İç içe geçme derinliği, metre. */
const depth = (a: Item, b: Item) => (allowed(a, b) ? 0 : apart(boxOf(a), boxOf(b))?.depth ?? 0);
/** Birbirine giren eşya çiftleri. */
export function tangles(items: Item[], tol = 0.03): [Item, Item][] { return items.flatMap((a, i) => items.slice(i + 1).filter(b => depth(a, b) > tol).map((b): [Item, Item] => [a, b])); }

/** Eşyanın tezgâh ekseninde kapladığı aralık: x boyunca, y derinliğine. */
function span(top: Item, o: Item) {
  const x: Pt = [Math.sin(top.a), -Math.cos(top.a)], y: Pt = [Math.cos(top.a), Math.sin(top.a)], v: Pt = [o.at[0] - top.at[0], o.at[1] - top.at[1]], b = boxOf(o), dot = (p: Pt, q: Pt) => p[0] * q[0] + p[1] * q[1];
  const r = (e: Pt) => Math.abs(dot(b.x, e)) * b.hx + Math.abs(dot(b.y, e)) * b.hy;
  return { x0: dot(v, x) - r(x), x1: dot(v, x) + r(x), y0: dot(v, y) - r(y), y1: dot(v, y) + r(y), square: Math.min(Math.abs(dot(b.x, x)), Math.abs(dot(b.x, y))) < 0.05 };
}
/** Tezgâhın yalnız x0..x1 arası kalır. */
function piece(top: Item, x0: number, x1: number): Item {
  const m = (x0 + x1) / 2;
  return { ...top, at: [top.at[0] + Math.sin(top.a) * m, top.at[1] - Math.cos(top.a) * m], w: x1 - x0, marks: top.marks?.map(q => ({ ...q, x: q.x - m })).filter(q => Math.abs(q.x) + q.w / 2 < (x1 - x0) / 2) };
}
/** Tezgâhı o eşyasının yerinde keser. Kesilemiyorsa null. */
function carve(top: Item, o: Item): Item[] | null {
  const s = span(top, o); if (!s.square) return null;
  const left = [-top.w / 2, s.x0], right = [s.x1, top.w / 2], keep = [left, right].filter(([a, b]) => b - a > 0.25);
  return keep.length ? keep.map(([a, b]) => piece(top, a, b)) : null;
}

/** Çizimden okunan eşyaları birbirinden ayırır. Kullanıcının eklediklerine dokunulmaz. */
export function tidy(items: Item[], m: Model): Item[] {
  // Aynı eşya üst üste iki kez çizilmişse biri kalır.
  let list = items.filter((a, i) => a.own || a.on || !items.slice(0, i).some(b => b.kind === a.kind && !b.own && Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]) < 0.15 && Math.abs(a.w * a.d - b.w * b.d) < 0.3 * a.w * a.d && depth(a, b) > 0.8 * Math.min(a.w, a.d, b.w, b.d)));
  // Tezgâhın içine çizilmiş buzdolabı, boy dolabı gibi eşyalar yerinde kalır, tezgâh onların iki yanında devam eder. Köşede birleşen tezgâhların kısası kesilir.
  const solid = list.filter(o => o.kind !== 'counter' && !o.on && !SEAT.has(o.kind));
  let tops = list.filter(o => o.kind === 'counter').sort((a, b) => b.w - a.w); const done: Item[] = [], grown = new Map<Item, Item>();
  for (const t of tops) {
    let parts = [t];
    if (!t.own) for (const o of [...solid, ...done]) parts = parts.flatMap(p => {
      if (depth(p, o) < 0.01) return [p]; const cut = carve(p, o); if (!cut) return [p];
      // Tezgâhtan sığ çizilmiş dolabın arkasında boşluk kalmaz.
      const s = span(p, o); if (o.kind !== 'counter' && !o.own && s.y0 >= -p.d / 2 - 0.01 && s.y1 <= p.d / 2 + 0.01) grown.set(o, { ...piece({ ...p, marks: undefined }, s.x0, s.x1), kind: o.kind, h: o.h, marks: o.marks });
      return cut;
    });
    done.push(...parts);
  }
  tops = done; list = [...list.filter(o => o.kind !== 'counter').map(o => grown.get(o) ?? o), ...tops];
  // Birkaç santim değen eşyalar: küçüğü yana kayar, yeri yoksa ikisi de biraz daralır.
  const W = walls(m), free = (o: Item, skip: Item) => !W.some(w => (apart(boxOf(o), w)?.depth ?? 0) > 0.01) && !list.some(q => q !== skip && depth(o, q) > 0.01);
  for (let n = 0; n < 2; n++) for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    if (allowed(list[i], list[j])) continue; const k = list[i].w * list[i].d < list[j].w * list[j].d ? i : j, a = list[k], b = list[k === i ? j : i], hit = apart(boxOf(a), boxOf(b));
    if (!hit || hit.depth <= 0.01 || hit.depth > 0.2 || a.own || b.own) continue;
    const by = (f: number): Item => ({ ...a, at: [a.at[0] + hit.by[0] * f, a.at[1] + hit.by[1] * f] }), to = by(1 + 0.005 / hit.depth);
    if (free(to, a)) { list[k] = to; continue; }
    const thin = (o: Item, sign: number): Item => { const u: Pt = [hit.by[0] / hit.depth, hit.by[1] / hit.depth], c = Math.abs(u[0] * Math.sin(o.a) - u[1] * Math.cos(o.a)), cut = hit.depth / 2 + 0.003, r = { ...o, at: [o.at[0] + u[0] * sign * cut / 2, o.at[1] + u[1] * sign * cut / 2] as Pt }; if (c > 0.99) r.w -= cut; else if (c < 0.1) r.d -= cut; else return o; return Math.min(r.w, r.d) < 0.25 ? o : r; };
    list[k] = thin(a, 1); list[k === i ? j : i] = thin(b, -1);
  }
  return list;
}
