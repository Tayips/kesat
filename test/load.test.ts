import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sceneFromDxf } from '../src/load.ts';
import { decodeDxf } from '../src/dxf/tags.ts';
import { mtext, plain } from '../src/dxf/text.ts';
import { fmtArea, fmtLength, pathLength, polyArea } from '../src/view/measure.ts';

const dxf = (ents: string, blocks = '', tables = '') => new TextEncoder().encode(
  `0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1027\n9\n$INSUNITS\n70\n5\n0\nENDSEC\n0\nSECTION\n2\nTABLES\n${tables}0\nENDSEC\n0\nSECTION\n2\nBLOCKS\n${blocks}0\nENDSEC\n0\nSECTION\n2\nENTITIES\n${ents}0\nENDSEC\n0\nEOF\n`);
const segs = (b: Uint8Array) => {
  const s = sceneFromDxf(b), f = new Float32Array(s.lines), out: number[][] = [];
  for (let i = 0; i < f.length; i += 6) out.push([f[i] + s.origin[0], f[i + 1] + s.origin[1], f[i + 2] + s.origin[0], f[i + 3] + s.origin[1]].map(v => Math.round(v * 1000) / 1000 + 0));
  return { s, out };
};
const g = (...a: (string | number)[]) => a.join('\n') + '\n';

describe('sahne', () => {
  it('blok ölçek, dönüş ve taban noktasını uygular', () => {
    const { out } = segs(dxf(g(0, 'INSERT', 8, 'A', 2, 'B', 10, 100, 20, 0, 41, 2, 42, 2, 50, 90), g(0, 'BLOCK', 2, 'B', 10, 1, 20, 0, 0, 'LINE', 8, 0, 10, 1, 20, 0, 11, 2, 21, 0, 0, 'ENDBLK')));
    expect(out).toEqual([[100, 0, 100, 2]]);
  });
  it('0 katmanındaki blok içeriği eklemenin katmanını ve rengini alır', () => {
    const { s } = segs(dxf(g(0, 'INSERT', 8, 'KAPI', 2, 'B', 10, 0, 20, 0), g(0, 'BLOCK', 2, 'B', 10, 0, 20, 0, 0, 'LINE', 8, 0, 10, 0, 20, 0, 11, 2, 21, 0, 0, 'ENDBLK'), g(0, 'LAYER', 2, 'KAPI', 70, 0, 62, 1)));
    const u8 = new Uint8Array(s.lines), u16 = new Uint16Array(s.lines);
    expect(s.layers[u16[10]].name).toBe('KAPI');
    expect([...u8.slice(16, 20)]).toEqual([255, 0, 0, 255]);
  });
  it('aynalanmış öğeyi (normal 0,0,-1) doğru yere koyar', () => {
    const { out } = segs(dxf(g(0, 'LWPOLYLINE', 8, 0, 90, 2, 70, 0, 10, 1, 20, 0, 10, 3, 20, 0, 210, 0, 220, 0, 230, -1)));
    expect(out).toEqual([[-1, 0, -3, 0]]);
  });
  it('bulge = 1 yarım dairedir', () => {
    const { out } = segs(dxf(g(0, 'LWPOLYLINE', 8, 0, 90, 2, 70, 0, 10, 0, 20, 0, 42, 1, 10, 2, 20, 0)));
    expect(Math.min(...out.map(s => s[1]))).toBeCloseTo(-1, 2);
    expect(out.at(-1)!.slice(2)).toEqual([2, 0]);
  });
  it('delikli dolu tarama alanı doğru', () => {
    const ring = (x: number, y: number, w: number) => g(92, 2, 72, 0, 73, 1, 93, 4, 10, x, 20, y, 10, x + w, 20, y, 10, x + w, 20, y + w, 10, x, 20, y + w, 97, 0);
    const s = sceneFromDxf(dxf(g(0, 'HATCH', 8, 0, 10, 0, 20, 0, 2, 'SOLID', 70, 1, 71, 0, 91, 2) + ring(0, 0, 10) + ring(2, 2, 4) + g(75, 0, 76, 1, 98, 0)));
    const f = new Float32Array(s.tris); let a = 0;
    for (let i = 0; i < f.length; i += 12) a += Math.abs((f[i + 4] - f[i]) * (f[i + 9] - f[i + 1]) - (f[i + 8] - f[i]) * (f[i + 5] - f[i + 1])) / 2;
    expect(a).toBeCloseTo(84, 3);
  });
  it('desenli tarama sınırın içinde kalır', () => {
    const { out } = segs(dxf(g(0, 'HATCH', 8, 0, 10, 0, 20, 0, 2, 'ANSI31', 70, 0, 71, 0, 91, 1, 92, 2, 72, 0, 73, 1, 93, 4, 10, 0, 20, 0, 10, 10, 20, 0, 10, 10, 20, 10, 10, 0, 20, 10, 97, 0, 75, 0, 76, 1, 52, 0, 41, 1, 77, 0, 78, 1, 53, 0, 43, 0, 44, 0.5, 45, 0, 46, 1, 79, 0, 98, 0)));
    expect(out.length).toBe(10);
    expect(out[0]).toEqual([0, 0.5, 10, 0.5]);
  });
});

describe('yazı', () => {
  it('ANSI_1254 Türkçe harfleri okur', () => {
    const h = [...'0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1015\n9\n$DWGCODEPAGE\n3\nANSI_1254\n1\n'].map(c => c.charCodeAt(0));
    expect(decodeDxf(new Uint8Array([...h, 0xde, 0xdd, 0xd0, 0xfe, 0xfd, 0xf0]))).toMatch(/ŞİĞşığ$/);
  });
  it('biçim kodlarını temizler', () => {
    expect(mtext('{\\fArial|b0;\\H2x;Salon}\\P12\\S2^ ; m\\U+00B2').lines).toEqual(['Salon', '122 m²']);
    expect(plain('%%c12 %%p0.5 45%%d')).toBe('Ø12 ±0.5 45°');
  });
});

it('ölçüm birimleri', () => {
  const room: [number, number][] = [[0, 0], [400, 0], [400, 300], [0, 300]];
  expect(fmtArea(polyArea(room), 5)).toBe('12,00 m²');
  expect(fmtLength(pathLength(room.slice(0, 2)), 5)).toBe('4,000 m');
});

const dir = 'public/ornekler/';
describe.runIf(existsSync(dir))('örnek planlar', () => {
  for (const f of readdirSync(dir).filter(f => /\.dxf/.test(f))) it(f, () => {
    const s = sceneFromDxf(readFileSync(dir + f));
    console.log(f, 'çizgi', s.lines.byteLength / 24, 'üçgen', s.tris.byteLength / 48, 'yazı', s.texts.length, 'birim', s.units, 'katman', s.layers.length, 'sınır', s.bounds.map(Math.round), 'run', s.runs.length, s.skipped, s.paper);
    expect(s.lines.byteLength).toBeGreaterThan(0);
    expect(s.skipped).toEqual({});
  });
});
