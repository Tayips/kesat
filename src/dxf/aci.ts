/** AutoCAD renk numarası (ACI) → 0xRRGGBB. */
const BASE = [0, 0xff0000, 0xffff00, 0x00ff00, 0x00ffff, 0x0000ff, 0xff00ff, 0xffffff, 0x808080, 0xc0c0c0];
const GREY = [0x333333, 0x505050, 0x696969, 0x828282, 0xbebebe, 0xffffff];
const VALUE = [1, 0.65, 0.5, 0.3, 0.15];
export function aci(n: number): number {
  if (n < 10) return BASE[Math.max(0, n)];
  if (n >= 250) return GREY[Math.min(n, 255) - 250];
  const hue = (Math.floor(n / 10) - 1) * 15, v = VALUE[Math.floor((n % 10) / 2)], s = n % 2 ? 0.5 : 1;
  const f = (k: number) => { const t = (k + hue / 60) % 6; return Math.round(255 * v * (1 - s * Math.max(0, Math.min(t, 4 - t, 1)))); };
  return (f(5) << 16) | (f(3) << 8) | f(1);
}
