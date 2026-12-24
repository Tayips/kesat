import type { Pt } from '../scene/geom.ts';
import { inside } from '../scene/geom.ts';
import { corners, within, type Model } from './detect.ts';

export interface Label { text: string; at: Pt; size: number }
export interface Room { name: string; area: number; at: Pt }
/** Zemin dikdörtgeni: x0 y0 x1 y1 ve ait olduğu oda (-1: duvar altı). */
export interface Floor { rooms: Room[]; rects: [number, number, number, number, number][] }

const ROOM = /(^|[^\p{L}])(SALON|ODA|ODASI|MUTFAK|BANYO|WC|TUVALET|DU[ŞS]|KOR[İI]DOR|HOL|ANTRE|BALKON|TERAS|GARAJ|K[İI]LER|DEPO|G[İI]R[İI][ŞS]|ROOM|KITCHEN|BATH|HALL|MERD[İI]VEN)([^\p{L}]|$)/iu;

/** Planı ince bir ızgaraya döker: dışarıdan erişilemeyen her yer binanın içi, duvarların ayırdığı her bölge bir odadır. */
export function rooms(m: Model, labels: Label[]): Floor {
  const polys = [...m.walls.map(corners), ...m.columns.map(c => c.pts)];
  if (!polys.length) return { rooms: [], rects: [] };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of polys) for (const [x, y] of p) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const c = Math.max(0.05, Math.sqrt((x1 - x0) * (y1 - y0) / 3e6));
  x0 -= 2 * c; y0 -= 2 * c;
  const W = Math.ceil((x1 - x0) / c) + 3, H = Math.ceil((y1 - y0) / c) + 3, g = new Int32Array(W * H); // 0 boş, -1 duvar, -2 dış, >0 oda
  const stamp = (p: Pt[], hit: (q: Pt) => boolean) => {
    const xs = p.map(q => q[0]), ys = p.map(q => q[1]);
    for (let j = Math.max(0, Math.floor((Math.min(...ys) - y0) / c)); j <= Math.min(H - 1, Math.ceil((Math.max(...ys) - y0) / c)); j++)
      for (let i = Math.max(0, Math.floor((Math.min(...xs) - x0) / c)); i <= Math.min(W - 1, Math.ceil((Math.max(...xs) - x0) / c)); i++)
        if (hit([x0 + (i + 0.5) * c, y0 + (j + 0.5) * c])) g[j * W + i] = -1;
  };
  for (const w of m.walls) stamp(corners(w), q => within(w, q, 1e-6));
  for (const k of m.columns) stamp(k.pts, q => inside(k.pts, q[0], q[1]));
  const stack: number[] = [];
  const flood = (start: number, id: number) => {
    let n = 0, sx = 0, sy = 0; g[start] = id; stack.push(start);
    while (stack.length) {
      const k = stack.pop()!, i = k % W, j = (k - i) / W; n++; sx += i; sy += j;
      if (i > 0 && !g[k - 1]) { g[k - 1] = id; stack.push(k - 1); } if (i < W - 1 && !g[k + 1]) { g[k + 1] = id; stack.push(k + 1); }
      if (j > 0 && !g[k - W]) { g[k - W] = id; stack.push(k - W); } if (j < H - 1 && !g[k + W]) { g[k + W] = id; stack.push(k + W); }
    }
    return { n, x: x0 + (sx / n + 0.5) * c, y: y0 + (sy / n + 0.5) * c };
  };
  flood(0, -2);
  const list: Room[] = [];
  for (let k = 0; k < g.length; k++) if (!g[k]) { const id = list.length + 1, r = flood(k, id); list.push({ name: '', area: r.n * c * c, at: [r.x, r.y] }); }
  const size = list.map(() => 0);
  for (const l of labels) {
    const i = Math.floor((l.at[0] - x0) / c), j = Math.floor((l.at[1] - y0) / c);
    if (i < 0 || j < 0 || i >= W || j >= H) continue;
    const id = g[j * W + i] - 1;
    const size1 = l.size * (ROOM.test(l.text) ? 10 : 1); // pano, cihaz gibi iri yazılar oda adının önüne geçmesin
    if (id >= 0 && size1 > size[id] && /\p{L}{2}/u.test(l.text) && !/^\s*[\d.,]+\s*m/i.test(l.text)) { size[id] = size1; list[id].name = l.text.trim(); list[id].at = l.at; }
  }
  // Aynı satırlardaki özdeş şeritleri dikdörtgenlerde topla.
  const rects: Floor['rects'] = [];
  let open = new Map<string, number>();
  for (let j = 0; j < H; j++) {
    const now = new Map<string, number>();
    for (let i = 0; i < W;) {
      const v = g[j * W + i]; let e = i + 1; while (e < W && g[j * W + e] === v) e++;
      if (v !== -2) { const key = `${i},${e},${v}`, r = open.get(key); if (r !== undefined) { rects[r][3] = y0 + (j + 1) * c; now.set(key, r); } else { now.set(key, rects.length); rects.push([x0 + i * c, y0 + j * c, x0 + e * c, y0 + (j + 1) * c, v > 0 ? v - 1 : -1]); } }
      i = e;
    }
    open = now;
  }
  return { rooms: list, rects };
}

/** Yan yana çizilmiş kat planlarını ayırır: birbirine 1,2 m'den yakın duvarlar aynı plandadır. */
export interface Plan { name: string; box: [number, number, number, number]; length: number }
export function plans(m: Model, labels: Label[]): Plan[] {
  const box = m.walls.map((w): [number, number, number, number] => { const p = corners(w); return [Math.min(...p.map(q => q[0])), Math.min(...p.map(q => q[1])), Math.max(...p.map(q => q[0])), Math.max(...p.map(q => q[1]))]; });
  const len = m.walls.map(w => Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1])), up = m.walls.map((_, i) => i);
  const root = (i: number): number => (up[i] === i ? i : (up[i] = root(up[i])));
  const M = 1.2;
  const order = box.map((_, i) => i).sort((a, b) => box[a][0] - box[b][0]);
  for (let a = 0; a < order.length; a++) for (let b = a + 1; b < order.length && box[order[b]][0] <= box[order[a]][2] + M; b++) { const p = box[order[a]], q = box[order[b]]; if (q[1] <= p[3] + M && q[3] >= p[1] - M) up[root(order[a])] = root(order[b]); }
  const by = new Map<number, Plan>();
  box.forEach((b, i) => { const r = root(i), p = by.get(r); if (p) { p.box = [Math.min(p.box[0], b[0]), Math.min(p.box[1], b[1]), Math.max(p.box[2], b[2]), Math.max(p.box[3], b[3])]; p.length += len[i]; } else by.set(r, { name: '', box: b, length: len[i] }); });
  const list = [...by.values()].filter(p => p.length > 6 && p.box[2] - p.box[0] > 1.5 && p.box[3] - p.box[1] > 1.5).sort((a, b) => a.box[0] - b.box[0]);
  for (const p of list) {
    let best = Infinity;
    for (const l of labels) {
      if (!/(^|[^\p{L}])(KAT|BODRUM|ZEM[İI]N|ÇATI|PLAN|FLOOR|LEVEL)([^\p{L}]|$)/iu.test(l.text) || l.text.length > 24 || /[←→↑↓]/.test(l.text)) continue;
      const dx = Math.max(p.box[0] - l.at[0], 0, l.at[0] - p.box[2]), dy = Math.max(p.box[1] - l.at[1], 0, l.at[1] - p.box[3]), d = Math.hypot(dx, dy), q = d - l.size * 10;
      if (d < 6 && q < best) { best = q; p.name = l.text.replace(/^KAT\s*:\s*/i, '').trim(); }
    }
  }
  return list;
}
export const inPlan = (p: Plan, [x, y]: Pt) => x >= p.box[0] - 0.05 && x <= p.box[2] + 0.05 && y >= p.box[1] - 0.05 && y <= p.box[3] + 0.05;
