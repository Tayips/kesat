import { aci } from '../dxf/aci.ts';
import type { Drawing, Entity, Layer } from '../dxf/parse.ts';
import { mtext, plain } from '../dxf/text.ts';
import { apply, arc, bulge, ellipse, I, mul, ocs, rot, spline, type Mat, type Pt } from './geom.ts';
import { patternLines, readHatch, triangulate } from './hatch.ts';

/** Renk bayrağı: 0 kendi rengi, 1 ön plan (ACI 7, zemine göre siyah/beyaz), 2 zemin rengi (WIPEOUT). */
export interface SceneLayer { name: string; rgb: number; fg: boolean; on: boolean; count: number }
export interface SceneText { layer: number; rgb: number; flag: number; m: Mat; lines: string[]; h: 0 | 1 | 2; v: 0 | 1 | 2 | 3; font: string; wrap: number; fit: number; gap: number }
export interface Run { tri: boolean; start: number; count: number }
export interface Scene {
  origin: Pt; bounds: [number, number, number, number]; units: number; version: string; paper: boolean;
  layers: SceneLayer[]; runs: Run[];
  /** Çizgi: ax ay bx by | rgba | katman(u16) bayrak(u8) kalınlık(u8) = 24 bayt. Üçgen köşesi: x y | rgba | katman bayrak 0 = 16 bayt. */
  lines: ArrayBuffer; tris: ArrayBuffer; texts: SceneText[];
  snaps: Float32Array; snapInfo: Uint16Array;
  /** 3B algılamanın girdisi: düz parçalar (ax ay bx by katman), yaylar ve kapalı şekiller. */
  segs: Float64Array; arcs: ArcItem[]; shapes: Shape[]; blocks: BlockRef[];
  skipped: Record<string, number>; truncated: boolean;
}
export interface ArcItem { layer: number; c: Pt; p0: Pt; p1: Pt; sweep: number }
/**
 * Yerleştirilmiş bir blok. m: blok koordinatından çizime; box: içeriğinin blok koordinatındaki sınırı.
 * shapes ve segs: içeriğinin o dizilerdeki aralığı. end: iç içe bloklarını da kapsayan son sıra numarası.
 */
export interface BlockRef { name: string; tags: string[]; layer: number; m: Mat; box: [number, number, number, number]; shapes: [number, number]; segs: [number, number]; end: number }
export interface Shape { layer: number; pts: Pt[] }
export const SNAP = { end: 0, mid: 1, center: 2 } as const;

const MAX_ITEMS = 5_000_000;
class Buf { a = new Float64Array(1 << 14); n = 0;
  push(...v: number[]) { if (this.n + v.length > this.a.length) { const b = new Float64Array(this.a.length * 2); b.set(this.a); this.a = b; } for (const x of v) this.a[this.n++] = x; } }

interface Ctx { m: Mat; layer: number; rgb: number; flag: number; ltype: string; weight: number; depth: number }
interface Pen { layer: number; rgb: number; flag: number; alpha: number; weight: number; dashes: number[] | null }

export function buildScene(d: Drawing): Scene {
  const layers: SceneLayer[] = [], index = new Map<string, number>(), defs: Layer[] = [];
  const layerOf = (name: string): number => {
    const key = name.toUpperCase();
    let i = index.get(key);
    if (i === undefined) {
      const def = d.layers.get(key) ?? { name, color: 7, rgb: null, on: true, ltype: '', weight: -3 };
      i = layers.length; index.set(key, i); defs.push(def);
      layers.push({ name: def.name, rgb: def.rgb ?? aci(def.color), fg: def.rgb === null && def.color === 7, on: def.on, count: 0 });
    }
    return i;
  };
  const G = new Buf(), arcs: ArcItem[] = [], shapes: Shape[] = [], blocks: BlockRef[] = [];
  const L = new Buf(), T = new Buf(), S = new Buf(), runs: Run[] = [], texts: SceneText[] = [], skipped: Record<string, number> = {};
  let truncated = false;
  const run = (tri: boolean, n: number) => { const r = runs[runs.length - 1]; if (r && r.tri === tri) r.count += n; else runs.push({ tri, start: (tri ? T : L).n / (tri ? 7 : 9), count: n }); };
  const seg = (a: Pt, b: Pt, p: Pen) => {
    if (!Number.isFinite(a[0] + a[1] + b[0] + b[1])) return;
    if (L.n / 9 >= MAX_ITEMS) { truncated = true; return; }
    run(false, 1); L.push(a[0], a[1], b[0], b[1], p.rgb, p.alpha, p.layer, p.flag, p.weight);
  };
  const tri = (v: Pt[], p: Pen) => {
    if (T.n / 7 >= MAX_ITEMS || v.some(q => !Number.isFinite(q[0] + q[1]))) return;
    run(true, v.length); for (const q of v) T.push(q[0], q[1], p.rgb, p.alpha, p.layer, p.flag, 0);
  };
  const snap = (q: Pt, type: number, layer: number) => { if (S.n < MAX_ITEMS && Number.isFinite(q[0] + q[1])) S.push(q[0], q[1], layer, type); };

  /** Çizgi tipine göre kesikli çizer; çok sık kesikleri düz bırakır. */
  const path = (pts: Pt[], p: Pen) => {
    const dash = p.dashes;
    if (dash) {
      let len = 0;
      for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      const period = dash.reduce((a, x) => a + Math.abs(x), 0);
      if (period > 0 && len > period && len / period < 1500) {
        let k = 0, left = Math.abs(dash[0]);
        for (let i = 1; i < pts.length; i++) {
          const [a, b] = [pts[i - 1], pts[i]], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
          let t = 0;
          while (t < l) {
            const e = Math.min(l, t + left), at = (u: number): Pt => [a[0] + (b[0] - a[0]) * u / l, a[1] + (b[1] - a[1]) * u / l];
            if (dash[k] >= 0) seg(at(t), at(dash[k] === 0 ? Math.min(l, t + period * 0.01) : e), p);
            left -= e - t; t = e;
            if (left <= 1e-12) { k = (k + 1) % dash.length; left = Math.abs(dash[k]); if (!left && l - t < 1e-12) break; }
          }
        }
        return;
      }
    }
    for (let i = 1; i < pts.length; i++) seg(pts[i - 1], pts[i], p);
  };

  const penOf = (e: Entity, c: Ctx): Pen => {
    const li = e.layer === '0' && c.depth ? c.layer : layerOf(e.layer), def = defs[li], lay = layers[li];
    let rgb = lay.rgb, flag = lay.fg ? 1 : 0;
    const col = e.num(62, 256);
    if (e.has(420)) { rgb = e.num(420) & 0xffffff; flag = 0; }
    else if (col === 0 && c.depth) { rgb = c.rgb; flag = c.flag; }
    else if (col > 0 && col < 256) { rgb = aci(col); flag = col === 7 ? 1 : 0; }
    let lt = e.str(6, 'BYLAYER').toUpperCase();
    if (lt === 'BYBLOCK') lt = c.ltype; else if (lt === 'BYLAYER') lt = def.ltype.toUpperCase();
    const dd = d.ltypes.get(lt), k = d.ltscale * e.num(48, 1) * Math.hypot(c.m[0], c.m[1]);
    let w = e.num(370, -1);
    if (w === -1) w = def.weight; else if (w === -2) w = c.weight;
    const tr = e.num(440);
    return { layer: li, rgb, flag, alpha: tr & 0x2000000 ? tr & 255 : 255, weight: Math.max(0, w), dashes: dd?.length && k > 0 ? dd.map(x => x * k) : null };
  };
  const frame = (e: Entity, c: Ctx, z = e.num(38, e.num(30))): Mat => e.has(230) ? mul(c.m, ocs(e.num(210), e.num(220), e.num(230, 1), z)) : c.m;
  const map = (m: Mat, p: Pt[]): Pt[] => p.map(q => apply(m, q[0], q[1]));
  const ends = (p: Pt[], li: number) => {
    p.forEach(q => snap(q, SNAP.end, li));
    for (let i = 1; i < p.length; i++) snap([(p[i][0] + p[i - 1][0]) / 2, (p[i][1] + p[i - 1][1]) / 2], SNAP.mid, li);
  };

  const straight = (a: Pt, b: Pt, li: number) => { if (G.n < 2_000_000 && Number.isFinite(a[0] + a[1] + b[0] + b[1])) G.push(a[0], a[1], b[0], b[1], li); };
  const arcItem = (c: Pt, p0: Pt, p1: Pt, sweep: number, li: number) => { if (arcs.length < 50000) arcs.push({ layer: li, c, p0, p1, sweep }); };

  const poly = (v: Pt[], b: number[], w: [number, number][], closed: boolean, m: Mat, p: Pen) => {
    if (!v.length) return;
    const n = v.length, last = closed ? n : n - 1;
    let pts: Pt[] = [v[0]];
    for (let i = 0; i < last; i++) {
      const s: Pt[] = [v[i]];
      bulge(s, v[i], v[(i + 1) % n], b[i] ?? 0);
      const w2 = map(m, s), k = b[i] ?? 0;
      for (let q = 1; q < w2.length; q++) straight(w2[q - 1], w2[q], p.layer);
      if (Math.abs(k) > 1e-6) {
        const [A, B] = [v[i], v[(i + 1) % n]], t = (1 - k * k) / (4 * k);
        arcItem(apply(m, (A[0] + B[0]) / 2 - (B[1] - A[1]) * t, (A[1] + B[1]) / 2 + (B[0] - A[0]) * t), w2[0], w2[w2.length - 1], Math.abs(4 * Math.atan(k)), p.layer);
      }
      const [w0, w1] = w[i] ?? [0, 0];
      if (w0 > 0 || w1 > 0) {
        const side = s.map((q, k): [Pt, Pt] => {
          const a = s[Math.max(0, k - 1)], z = s[Math.min(s.length - 1, k + 1)], l = Math.hypot(z[0] - a[0], z[1] - a[1]) || 1;
          const h = (w0 + (w1 - w0) * k / (s.length - 1)) / 2, nx = -(z[1] - a[1]) / l * h, ny = (z[0] - a[0]) / l * h;
          return [apply(m, q[0] + nx, q[1] + ny), apply(m, q[0] - nx, q[1] - ny)];
        });
        for (let k = 1; k < side.length; k++) tri([side[k - 1][0], side[k - 1][1], side[k][0], side[k][0], side[k - 1][1], side[k][1]], p);
      }
      pts = pts.concat(s.slice(1));
    }
    path(map(m, pts), p);
    // Kısa kirişlere bölünmüş yay (ör. blok patlatılınca) da yaydır: kapı kanadı bundan tanınır.
    if (!closed && n > 5 && n < 200 && !b.some(k => Math.abs(k) > 1e-6)) {
      const q = map(m, v), [A, B, C] = [q[0], q[n >> 1], q[n - 1]], bx = B[0] - A[0], by = B[1] - A[1], cx = C[0] - A[0], cy = C[1] - A[1], det = 2 * (bx * cy - by * cx), e = bx * bx + by * by, f = cx * cx + cy * cy;
      if (Math.abs(det) > 1e-9 * (e + f)) {
        const o: Pt = [A[0] + (cy * e - by * f) / det, A[1] + (bx * f - cx * e) / det], r = Math.hypot(A[0] - o[0], A[1] - o[1]);
        let sweep = 0, step = 0; for (let i = 1; i < n; i++) { const [x, y, z, w] = [q[i - 1][0] - o[0], q[i - 1][1] - o[1], q[i][0] - o[0], q[i][1] - o[1]], t = Math.atan2(x * w - y * z, x * z + y * w); sweep += t; step = Math.max(step, Math.abs(t)); }
        if (step < 0.5 && Math.abs(sweep) > 0.5 && q.every(z => Math.abs(Math.hypot(z[0] - o[0], z[1] - o[1]) - r) < r * 0.01)) { if (sweep > 0) arcItem(o, A, C, sweep, p.layer); else arcItem(o, C, A, -sweep, p.layer); }
      }
    }
    if (closed && n > 2 && shapes.length < 50000) shapes.push({ layer: p.layer, pts: map(m, pts) });
    ends(map(m, closed ? [...v, v[0]] : v), p.layer);
  };

  const text = (e: Entity, c: Ctx, p: Pen) => {
    const s = plain(e.str(1)), size = e.num(40);
    if (!s.trim() || !(size > 0)) return;
    const h = e.num(72), v = e.type === 'TEXT' ? e.num(73) : e.num(74), a: Pt = [e.num(10), e.num(20)], b: Pt = [e.num(11), e.num(21)];
    const two = h === 3 || h === 5, at = (h || v) && !two && e.has(11) ? b : a, gen = e.num(71);
    let angle = e.num(50), fit = 0;
    if (two) { angle = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI; fit = Math.hypot(b[0] - a[0], b[1] - a[1]) / size; }
    const slant = Math.tan(e.num(51) * Math.PI / 180), wf = e.num(41, 1) || 1;
    const loc: Mat = [size * wf * (gen & 2 ? -1 : 1), 0, size * slant, size * (gen & 4 ? -1 : 1), 0, 0];
    const m = mul(frame(e, c), mul([1, 0, 0, 1, at[0], at[1]], mul(rot(angle), loc)));
    texts.push({ layer: p.layer, rgb: p.rgb, flag: p.flag, m, lines: [s], h: h === 1 || h === 4 ? 1 : h === 2 ? 2 : 0, v: h === 4 ? 2 : (v as 0 | 1 | 2 | 3), font: d.styles.get(e.str(7, 'STANDARD').toUpperCase()) ?? '', wrap: 0, fit: fit / wf, gap: 5 / 3 });
  };
  const mtextOf = (e: Entity, raw: string, at: Pt, size: number, width: number, attach: number, angle: number, m: Mat, p: Pen) => {
    const t = mtext(raw);
    const h = t.height ?? size * (t.scale ?? 1);
    if (!(h > 0) || !t.lines.some(x => x.trim())) return;
    if (t.color !== null && t.color > 0 && t.color < 256) { p = { ...p, rgb: aci(t.color), flag: t.color === 7 ? 1 : 0 }; }
    const k = Math.max(0, attach - 1);
    texts.push({ layer: p.layer, rgb: p.rgb, flag: p.flag, m: mul(m, mul([1, 0, 0, 1, at[0], at[1]], mul(rot(angle), [h, 0, 0, h, 0, 0]))), lines: t.lines, h: (k % 3) as 0 | 1 | 2, v: ([3, 2, 1] as const)[Math.floor(k / 3)] ?? 3, font: d.styles.get(e.str(7, 'STANDARD').toUpperCase()) ?? '', wrap: width / h, fit: 0, gap: 5 / 3 * e.num(44, 1) });
  };

  const insert = (e: Entity, name: string, m: Mat, c: Ctx, p: Pen) => {
    const b = d.blocks.get(name.toUpperCase());
    if (!b) { skipped[e.type] = (skipped[e.type] ?? 0) + 1; return; }
    if (c.depth > 24) return;
    const sub: Ctx = { m: mul(m, [1, 0, 0, 1, -b.x, -b.y]), layer: p.layer, rgb: p.rgb, flag: p.flag, ltype: e.str(6, defs[p.layer].ltype).toUpperCase(), weight: p.weight, depth: c.depth + 1 };
    const own = e.type === 'INSERT' && blocks.length < 20000, at = blocks.length, l0 = L.n, s0 = shapes.length, g0 = G.n;
    const ref: BlockRef = { name: b.name, tags: e.children.map(a => plain(a.str(1))).filter(Boolean), layer: p.layer, m: sub.m, box: [Infinity, Infinity, -Infinity, -Infinity], shapes: [s0, s0], segs: [g0, g0], end: at };
    if (own) blocks.push(ref);
    for (const x of b.entities) draw(x, sub);
    if (!own) return;
    ref.shapes[1] = shapes.length; ref.segs[1] = G.n; ref.end = blocks.length;
    const [q0, q1, q2, q3, q4, q5] = sub.m, det = q0 * q3 - q1 * q2, B = ref.box; if (!det) return;
    const grow = (x: number, y: number) => { x -= q4; y -= q5; const u = (q3 * x - q2 * y) / det, v = (q0 * y - q1 * x) / det; if (u < B[0]) B[0] = u; if (v < B[1]) B[1] = v; if (u > B[2]) B[2] = u; if (v > B[3]) B[3] = v; };
    for (let i = l0; i < L.n; i += 9) { grow(L.a[i], L.a[i + 1]); grow(L.a[i + 2], L.a[i + 3]); }
  };

  function draw(e: Entity, c: Ctx): void {
    if (e.num(60) === 1 || truncated) return;
    const p = penOf(e, c);
    if (!c.depth) layers[p.layer].count++;
    switch (e.type) {
      case 'LINE': { const v = map(c.m, [[e.num(10), e.num(20)], [e.num(11), e.num(21)]]); path(v, p); straight(v[0], v[1], p.layer); ends(v, p.layer); break; }
      case 'XLINE': case 'RAY': case 'VIEWPORT': case 'ATTDEF': case 'SEQEND': break;
      case 'LWPOLYLINE': {
        const v: Pt[] = [], b: number[] = [], w: [number, number][] = [], cw = e.num(43);
        for (let i = 0; i < e.codes.length; i++) {
          const k = e.codes[i], x = parseFloat(e.values[i]), l = v.length - 1;
          if (k === 10) { v.push([x, 0]); b.push(0); w.push([cw, cw]); }
          else if (l < 0) continue;
          else if (k === 20) v[l][1] = x; else if (k === 42) b[l] = x; else if (k === 40) w[l][0] = x; else if (k === 41) w[l][1] = x;
        }
        poly(v, b, w, !!(e.num(70) & 1), frame(e, c, e.num(38)), p); break;
      }
      case 'POLYLINE': {
        const f = e.num(70), kids = e.children;
        if (f & 64) { // çok yüzlü ağ: yüz kenarları
          const pos = kids.filter(k => k.num(70) & 64).map((k): Pt => apply(c.m, k.num(10), k.num(20)));
          for (const k of kids) if (!(k.num(70) & 64)) {
            const id = [71, 72, 73, 74].map(q => k.num(q)).filter(Boolean);
            id.forEach((q, i) => { const a = pos[Math.abs(q) - 1], z = pos[Math.abs(id[(i + 1) % id.length]) - 1]; if (q > 0 && a && z) seg(a, z, p); });
          }
          break;
        }
        if (f & 16) { // M×N ağ
          const M = e.num(71), N = e.num(72), v = kids.map((k): Pt => apply(c.m, k.num(10), k.num(20)));
          for (let i = 0; i < M; i++) for (let j = 0; j < N; j++) { const a = v[i * N + j], r = v[i * N + j + 1], u = v[(i + 1) * N + j]; if (a && r && j + 1 < N) seg(a, r, p); if (a && u && i + 1 < M) seg(a, u, p); }
          break;
        }
        const vs = kids.filter(k => !(k.num(70) & 16)), w0 = e.num(40), w1 = e.num(41);
        poly(vs.map((k): Pt => [k.num(10), k.num(20)]), vs.map(k => k.num(42)), vs.map((k): [number, number] => [k.num(40, w0), k.num(41, w1)]), !!(f & 1), f & 8 ? c.m : frame(e, c), p); break;
      }
      case 'CIRCLE': case 'ARC': {
        const m = frame(e, c), x = e.num(10), y = e.num(20), r = e.num(40);
        let a0 = 0, sw = 2 * Math.PI;
        if (e.type === 'ARC') { a0 = e.num(50) * Math.PI / 180; sw = e.num(51) * Math.PI / 180 - a0; while (sw <= 1e-9) sw += 2 * Math.PI; while (sw > 2 * Math.PI + 1e-9) sw -= 2 * Math.PI; }
        const v = map(m, arc(x, y, r, a0, sw));
        path(v, p); snap(apply(m, x, y), SNAP.center, p.layer);
        if (e.type === 'ARC') arcItem(apply(m, x, y), v[0], v[v.length - 1], sw, p.layer);
        else if (shapes.length < 50000) shapes.push({ layer: p.layer, pts: v });
        if (e.type === 'ARC') { snap(v[0], SNAP.end, p.layer); snap(v[v.length - 1], SNAP.end, p.layer); }
        break;
      }
      case 'ELLIPSE': {
        const a0 = e.num(41), sgn = e.num(230, 1) < 0 ? -1 : 1;
        let sw = e.num(42, 2 * Math.PI) - a0; while (sw <= 1e-9) sw += 2 * Math.PI;
        path(map(c.m, ellipse(e.num(10), e.num(20), e.num(11), e.num(21), e.num(40, 1) * sgn, a0, sw)), p);
        snap(apply(c.m, e.num(10), e.num(20)), SNAP.center, p.layer); break;
      }
      case 'SPLINE': {
        const x = e.all(10), y = e.all(20), fx = e.all(11), fy = e.all(21);
        const v = x.length ? spline(e.num(71, 3), e.all(40), x.map((q, i): Pt => [q, y[i]]), e.all(41)) : fx.map((q, i): Pt => [q, fy[i]]);
        const w = map(c.m, v); path(w, p);
        if (w.length) { snap(w[0], SNAP.end, p.layer); snap(w[w.length - 1], SNAP.end, p.layer); }
        break;
      }
      case 'LEADER': { const x = e.all(10), y = e.all(20); path(map(c.m, x.map((q, i): Pt => [q, y[i]])), p); break; }
      case 'SOLID': case 'TRACE': case '3DFACE': {
        const m = e.type === '3DFACE' ? c.m : frame(e, c), q = map(m, [0, 1, 2, 3].map((k): Pt => [e.num(10 + k, e.num(12)), e.num(20 + k, e.num(22))]));
        if (e.type === '3DFACE') path([q[0], q[1], q[2], q[3], q[0]], p); else tri([q[0], q[1], q[2], q[2], q[1], q[3]], p);
        break;
      }
      case 'HATCH': case 'MPOLYGON': {
        const h = readHatch(e), m = frame(e, c);
        for (const l of h.loops) if (shapes.length < 50000) shapes.push({ layer: p.layer, pts: map(m, l) });
        if (h.solid) tri(map(m, triangulate(h.loops)), p);
        else for (const [a, b] of patternLines(h)) seg(apply(m, a[0], a[1]), apply(m, b[0], b[1]), { ...p, weight: 0 });
        break;
      }
      case 'WIPEOUT': {
        const x = e.all(14), y = e.all(24), u: Pt = [e.num(11), e.num(21)], w: Pt = [e.num(12), e.num(22)], o: Pt = [e.num(10), e.num(20)];
        let q = x.map((a, i): Pt => [a, y[i]]);
        if (q.length === 2) q = [q[0], [q[1][0], q[0][1]], q[1], [q[0][0], q[1][1]]];
        // Kırpma noktaları görüntü pikselindedir; sol alt köşe (-0.5, 0.5) kayıktır, y aşağı artar.
        const H = e.num(23, 1), v = q.map(([a, b]): Pt => apply(c.m, o[0] + u[0] * (a + 0.5) + w[0] * (H - 0.5 - b), o[1] + u[1] * (a + 0.5) + w[1] * (H - 0.5 - b)));
        if (v.length > 2) tri(triangulate([v]), { ...p, flag: 2, alpha: 255 });
        break;
      }
      case 'POINT': { const q = apply(c.m, e.num(10), e.num(20)); if (p.layer >= 0 && layers[p.layer].name.toUpperCase() !== 'DEFPOINTS') { seg(q, q, p); snap(q, SNAP.end, p.layer); } break; }
      case 'TEXT': text(e, c, p); break;
      case 'ATTRIB': if (!(e.num(70) & 1)) text(e, c, p); break;
      case 'MTEXT': {
        let raw = '';
        e.codes.forEach((k, i) => { if (k === 3) raw += e.values[i]; });
        const angle = e.has(11) ? Math.atan2(e.num(21), e.num(11)) * 180 / Math.PI : e.num(50);
        const flip = e.num(230, 1) < 0 && !e.has(11);
        mtextOf(e, raw + e.str(1), [e.num(10), e.num(20)], e.num(40), e.num(41), e.num(71, 1), flip ? 180 - angle : angle, c.m, p); break;
      }
      case 'MULTILEADER': case 'MLEADER': {
        // Metin ve ok çizgileri CONTEXT_DATA içinde; iç içe bloklar 304/305 ile ayrılır.
        let line: Pt[] | null = null, body = '', at: Pt | null = null, h = 0;
        e.codes.forEach((k, i) => {
          const s = e.values[i], x = parseFloat(s);
          if (k === 304 && s.startsWith('LEADER_LINE{')) line = [];
          else if (k === 305 && line) { path(map(c.m, line), p); line = null; }
          else if (k === 304 && !body) body = s;
          else if (line && k === 10) line.push([x, 0]); else if (line && k === 20 && line.length) line[line.length - 1][1] = x;
          else if (k === 41 && !h) h = x; else if (k === 12 && !at) at = [x, 0]; else if (k === 22 && at && !at[1]) at[1] = x;
        });
        if (body && at && h) mtextOf(e, body, at, h, 0, 1, 0, c.m, p);
        break;
      }
      case 'DIMENSION': case 'ARC_DIMENSION': case 'ACAD_TABLE': case 'LARGE_RADIAL_DIMENSION': insert(e, e.str(2), e.type === 'ACAD_TABLE' ? mul(c.m, [1, 0, 0, 1, e.num(10), e.num(20)]) : c.m, c, p); break;
      case 'INSERT': {
        const m = mul(frame(e, c), mul([1, 0, 0, 1, e.num(10), e.num(20)], rot(e.num(50)))), sx = e.num(41, 1) || 1, sy = e.num(42, 1) || 1;
        const nc = Math.max(1, e.num(70, 1)), nr = Math.max(1, e.num(71, 1));
        for (let r = 0; r < nr; r++) for (let q = 0; q < nc; q++) insert(e, e.str(2), mul(m, [sx, 0, 0, sy, q * e.num(44), r * e.num(45)]), c, p);
        snap(apply(m, 0, 0), SNAP.end, p.layer);
        for (const a of e.children) draw(a, { ...c, layer: p.layer, rgb: p.rgb, flag: p.flag, depth: Math.max(1, c.depth) });
        break;
      }
      default: skipped[e.type] = (skipped[e.type] ?? 0) + 1;
    }
  }

  const root: Ctx = { m: I, layer: 0, rgb: 0xffffff, flag: 1, ltype: '', weight: 0, depth: 0 };
  layerOf('0');
  for (const l of d.layers.values()) layerOf(l.name);
  const model = d.entities.filter(e => e.num(67) !== 1);
  let paper = false;
  for (const e of model) draw(e, root);
  if (!L.n && !T.n && !texts.length) { paper = true; for (const e of d.entities) if (e.num(67) === 1) draw(e, root); }

  // Çizimin asıl yeri: uzağa kaçmış birkaç nokta yüzünden küçücük görünmesin.
  const xs: number[] = [], ys: number[] = [];
  const step = Math.max(1, Math.floor(L.n / 9 / 100000));
  for (let i = 0; i < L.n; i += 9 * step) { xs.push(L.a[i], L.a[i + 2]); ys.push(L.a[i + 1], L.a[i + 3]); }
  for (let i = 0; i < T.n; i += 7 * Math.max(1, Math.floor(T.n / 7 / 100000))) { xs.push(T.a[i]); ys.push(T.a[i + 1]); }
  for (const t of texts) { xs.push(t.m[4]); ys.push(t.m[5]); }
  const range = (v: number[]): [number, number] => {
    if (!v.length) return [0, 1];
    v.sort((a, b) => a - b);
    const lo = v[Math.floor(v.length * 0.01)], hi = v[Math.ceil(v.length * 0.99) - 1], w = (hi - lo) || 1;
    return [Math.max(v[0], lo - w * 3), Math.min(v[v.length - 1], hi + w * 3)];
  };
  const [x0, x1] = range(xs), [y0, y1] = range(ys), ox = (x0 + x1) / 2, oy = (y0 + y1) / 2;

  const nl = L.n / 9, nt = T.n / 7, lines = new ArrayBuffer(nl * 24), tris = new ArrayBuffer(nt * 16);
  const paint = (u8: Uint8Array, u16: Uint16Array, at: number, rgb: number, alpha: number, layer: number, flag: number, w: number) => {
    u8[at] = rgb >> 16; u8[at + 1] = rgb >> 8; u8[at + 2] = rgb; u8[at + 3] = alpha; u16[(at + 4) / 2] = layer; u8[at + 6] = flag; u8[at + 7] = Math.min(255, w);
  };
  { const f = new Float32Array(lines), u8 = new Uint8Array(lines), u16 = new Uint16Array(lines), a = L.a;
    for (let i = 0; i < nl; i++) { const s = i * 9, t = i * 6; f[t] = a[s] - ox; f[t + 1] = a[s + 1] - oy; f[t + 2] = a[s + 2] - ox; f[t + 3] = a[s + 3] - oy; paint(u8, u16, i * 24 + 16, a[s + 4], a[s + 5], a[s + 6], a[s + 7], a[s + 8]); } }
  { const f = new Float32Array(tris), u8 = new Uint8Array(tris), u16 = new Uint16Array(tris), a = T.a;
    for (let i = 0; i < nt; i++) { const s = i * 7, t = i * 4; f[t] = a[s] - ox; f[t + 1] = a[s + 1] - oy; paint(u8, u16, i * 16 + 8, a[s + 2], a[s + 3], a[s + 4], a[s + 5], 0); } }
  const ns = S.n / 4, snaps = new Float32Array(ns * 2), snapInfo = new Uint16Array(ns * 2);
  for (let i = 0; i < ns; i++) { snaps[i * 2] = S.a[i * 4] - ox; snaps[i * 2 + 1] = S.a[i * 4 + 1] - oy; snapInfo[i * 2] = S.a[i * 4 + 2]; snapInfo[i * 2 + 1] = S.a[i * 4 + 3]; }
  const segs = G.a.slice(0, G.n);
  for (let i = 0; i < segs.length; i += 5) { segs[i] -= ox; segs[i + 1] -= oy; segs[i + 2] -= ox; segs[i + 3] -= oy; }
  const local = (q: Pt): Pt => [q[0] - ox, q[1] - oy];
  for (const a of arcs) { a.c = local(a.c); a.p0 = local(a.p0); a.p1 = local(a.p1); }
  for (const a of shapes) a.pts = a.pts.map(local);
  for (const t of texts) { t.m[4] -= ox; t.m[5] -= oy; }
  for (const b of blocks) b.m = [b.m[0], b.m[1], b.m[2], b.m[3], b.m[4] - ox, b.m[5] - oy];
  return { origin: [ox, oy], bounds: [x0 - ox, y0 - oy, x1 - ox, y1 - oy], units: d.units, version: d.version, paper, layers, runs, lines, tris, texts, snaps, snapInfo, segs, arcs, shapes, blocks, skipped, truncated };
}
