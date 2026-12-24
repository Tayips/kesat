import * as T from 'three';
/** Zemin ve duvar dokuları tarayıcıda çizilir, dosya indirilmez. w, h: dokunun gerçek ölçüsü (metre). */
interface Tex { w: number; h: number; rough: number; draw: (c: CanvasRenderingContext2D, W: number, H: number, rnd: () => number) => void }
const PX = 420;
const seeded = (s: number) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const grain = (c: CanvasRenderingContext2D, W: number, H: number, rnd: () => number, amount: number) => { const d = c.getImageData(0, 0, W, H), p = d.data; for (let i = 0; i < p.length; i += 4) { const n = (rnd() - 0.5) * amount; p[i] += n; p[i + 1] += n; p[i + 2] += n; } c.putImageData(d, 0, 0); };
const wood = (c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, hue: number, sat: number, light: number, rnd: () => number) => {
  c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
  c.fillStyle = `hsl(${hue + (rnd() - 0.5) * 5} ${sat}% ${light + (rnd() - 0.5) * 9}%)`; c.fillRect(x, y, w, h);
  const along = w > h, L = along ? w : h, B = along ? h : w;
  for (let i = 0; i < 16; i++) {
    const v = rnd() * B, a = 1 + rnd() * 3, f = 1 + rnd() * 2, q = rnd() * 6; c.beginPath();
    for (let s = 0; s <= L; s += 12) { const t = v + Math.sin(s / L * f * Math.PI + q) * a; if (along) c.lineTo(x + s, y + t); else c.lineTo(x + t, y + s); }
    c.strokeStyle = `hsl(${hue - 4} ${sat}% ${light - 20}% / ${0.08 + rnd() * 0.16})`; c.lineWidth = 0.6 + rnd() * 1.6; c.stroke();
  }
  c.restore();
};
const planks = (hue: number, sat: number, light: number): Tex => ({ w: 2.4, h: 1.12, rough: 0.55, draw: (c, W, H, rnd) => {
  const n = 8, b = H / n, l = W / 2;
  for (let i = 0; i < n; i++) { const o = (i * 0.37 % 1) * l; for (let k = 0; k < 2; k++) { const x = o + k * l, seed = rnd() * 1e9; for (const q of [x, x - W]) wood(c, q, i * b, l, b, hue, sat, light, seeded(seed)); c.fillStyle = `hsl(${hue} ${sat}% ${light * 0.4}% / .55)`; c.fillRect(x % W, i * b, 1.5, b); } c.fillRect(0, i * b, W, 1.5); }
} });
const tiles = (tw: number, th: number, nx: number, ny: number, half: boolean, grout: string, gap: number, rough: number, one: (c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, rnd: () => number) => void, noise = 4): Tex => ({ w: tw * nx, h: th * ny, rough, draw: (c, W, H, rnd) => {
  c.fillStyle = grout; c.fillRect(0, 0, W, H); const w = W / nx, h = H / ny, g = gap * PX / 2;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const x = i * w + (half && j % 2 ? w / 2 : 0), seed = rnd() * 1e9; for (const q of [x, x - W]) { c.save(); c.beginPath(); c.rect(q + g, j * h + g, w - 2 * g, h - 2 * g); c.clip(); one(c, q, j * h, w, h, seeded(seed)); c.restore(); } }
  grain(c, W, H, rnd, noise);
} });
const plain = (h: number, s: number, l: number, v = 3) => (c: CanvasRenderingContext2D, x: number, y: number, w: number, k: number, rnd: () => number) => { c.fillStyle = `hsl(${h} ${s}% ${l + (rnd() - 0.5) * v}%)`; c.fillRect(x, y, w, k); };
const vein = (c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, rnd: () => number) => {
  plain(40, 12, 90, 2)(c, x, y, w, h, rnd);
  for (let i = 0; i < 9; i++) { let px = x + rnd() * w, py = y - 5, dx = (rnd() - 0.3) * 9; c.beginPath(); c.moveTo(px, py); while (py < y + h + 5) { dx += (rnd() - 0.5) * 7; dx *= 0.93; px += dx; py += 5 + rnd() * 9; c.lineTo(px, py); } c.strokeStyle = `hsl(215 9% 45% / ${0.08 + rnd() * 0.2})`; c.lineWidth = i < 3 ? 3 + rnd() * 5 : 0.6 + rnd(); c.stroke(); }
};
/** Lekeli düz yüzey. Lekeler kenarlardan taşınca öbür yandan devam eder, ek yeri görünmez. */
const cloud = (color: string, size: number, spots: number, noise: number, rough: number): Tex => ({ w: size, h: size, rough, draw: (c, W, H, rnd) => {
  c.fillStyle = color; c.fillRect(0, 0, W, H);
  for (let i = 0; i < spots; i++) { const x = rnd() * W, y = rnd() * H, r = W * (0.06 + rnd() * 0.16), k = rnd() < 0.5 ? '0,0,0' : '255,255,255'; for (const ox of [-W, 0, W]) for (const oy of [-H, 0, H]) { const g = c.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r); g.addColorStop(0, `rgba(${k},.05)`); g.addColorStop(1, `rgba(${k},0)`); c.fillStyle = g; c.fillRect(x + ox - r, y + oy - r, 2 * r, 2 * r); } }
  grain(c, W, H, rnd, noise);
} });
const TEX: Record<string, Tex> = {
  mese: planks(32, 46, 63), ceviz: planks(23, 38, 33), gri: planks(34, 8, 58),
  bej: tiles(0.6, 0.6, 2, 2, false, '#b3aa9b', 0.006, 0.35, plain(38, 24, 80)), antrasit: tiles(0.6, 0.6, 2, 2, false, '#2f3237', 0.006, 0.35, plain(215, 7, 32)),
  mermer: tiles(0.8, 0.8, 2, 2, false, '#c5c2bb', 0.004, 0.2, vein, 3),
  beton: cloud('#a5a6a5', 2, 60, 12, 0.85), hali: cloud('#9a9a9b', 1, 14, 44, 1), mavihali: cloud('#4f6a92', 1, 14, 40, 1),
  tugla: tiles(0.24, 0.075, 4, 8, true, '#cbc2b5', 0.011, 0.95, plain(14, 44, 46, 14), 26), karo: tiles(0.2, 0.1, 4, 4, true, '#b9bdc0', 0.005, 0.2, plain(200, 8, 95, 2), 2),
  lambri: { w: 0.8, h: 2.8, rough: 0.6, draw: (c, W, H, rnd) => { for (let i = 0; i < 8; i++) { wood(c, i * W / 8, 0, W / 8, H, 28, 44, 52, rnd); c.fillStyle = '#3a2412b0'; c.fillRect(i * W / 8, 0, 4, H); } } },
  siva: cloud('#b9b8b4', 2, 60, 8, 0.95),
};
const canvases = new Map<string, HTMLCanvasElement>(), mats = new Map<string, T.MeshStandardMaterial>();
function paint(id: string): HTMLCanvasElement {
  let e = canvases.get(id);
  if (!e) { const t = TEX[id]; e = document.createElement('canvas'); e.width = Math.round(t.w * PX); e.height = Math.round(t.h * PX); t.draw(e.getContext('2d', { willReadFrequently: true })!, e.width, e.height, seeded([...id].reduce((s, q) => s * 31 + q.charCodeAt(0), 7))); canvases.set(id, e); }
  return e;
}
/** Dokunun ya da '#rrggbb' boyanın malzemesi. */
export function finishMat(id: string, aniso: number): T.MeshStandardMaterial {
  let m = mats.get(id);
  if (!m) {
    if (id[0] === '#') m = new T.MeshStandardMaterial({ color: id, roughness: 0.9 });
    else { const t = TEX[id], map = new T.CanvasTexture(paint(id)); map.colorSpace = T.SRGBColorSpace; map.wrapS = map.wrapT = T.RepeatWrapping; map.repeat.set(1 / t.w, 1 / t.h); map.anisotropy = aniso; m = new T.MeshStandardMaterial({ map, roughness: t.rough, side: T.DoubleSide }); }
    mats.set(id, m);
  }
  return m;
}
/** Seçim düğmesinde görünecek örnek: 1 metrelik parça. */
export function swatch(id: string): string {
  if (id[0] === '#') return id;
  const s = paint(id), k = Math.min(s.width, s.height, PX), e = document.createElement('canvas'); e.width = e.height = 96; e.getContext('2d')!.drawImage(s, 0, 0, k, k, 0, 0, 96, 96); return `url(${e.toDataURL('image/jpeg', 0.85)})`;
}
