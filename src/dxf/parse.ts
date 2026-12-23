import type { Tags } from './tags.ts';

/** Bir öğenin ham kod/değer listesi. 3B adımı da aynı ham öğeleri kullanacak. */
export class Entity {
  children: Entity[] = [];
  constructor(readonly type: string, readonly codes: number[], readonly values: string[]) {}
  str(code: number, d = ''): string { const i = this.codes.indexOf(code); return i < 0 ? d : this.values[i]; }
  num(code: number, d = 0): number {
    const i = this.codes.indexOf(code);
    if (i < 0) return d;
    const n = parseFloat(this.values[i]);
    return Number.isFinite(n) ? n : d;
  }
  has(code: number): boolean { return this.codes.includes(code); }
  all(code: number): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.codes.length; i++) if (this.codes[i] === code) out.push(parseFloat(this.values[i]) || 0);
    return out;
  }
  get layer(): string { return this.str(8, '0').trim() || '0'; }
}

export interface Layer { name: string; color: number; rgb: number | null; on: boolean; ltype: string; weight: number }
export interface Block { name: string; x: number; y: number; entities: Entity[] }
export interface Drawing {
  version: string; units: number; ltscale: number;
  layers: Map<string, Layer>; ltypes: Map<string, number[]>; styles: Map<string, string>;
  blocks: Map<string, Block>; entities: Entity[];
}

export function parseDxf({ codes, values }: Tags): Drawing {
  const d: Drawing = { version: '', units: 0, ltscale: 1, layers: new Map(), ltypes: new Map(), styles: new Map(), blocks: new Map(), entities: [] };
  let i = 0;
  const n = values.length;
  const next = (): Entity => {
    const type = values[i].trim();
    const c: number[] = [], v: string[] = [];
    for (i++; i < n && codes[i] !== 0; i++) { c.push(codes[i]); v.push(values[i]); }
    return new Entity(type, c, v);
  };
  /** POLYLINE'ın köşelerini ve INSERT'in özniteliklerini sahibine bağlar. */
  const push = (list: Entity[], e: Entity) => {
    list.push(e);
    const kids = e.type === 'POLYLINE' ? 'VERTEX' : e.type === 'INSERT' ? 'ATTRIB' : '';
    if (!kids) return;
    while (i < n && codes[i] === 0 && values[i].trim() === kids) e.children.push(next());
    if (i < n && codes[i] === 0 && values[i].trim() === 'SEQEND') next();
  };
  const header = (e: Entity) => {
    for (let k = 0; k < e.codes.length - 1; k++) {
      if (e.codes[k] !== 9) continue;
      const val = e.values[k + 1].trim();
      if (e.values[k] === '$ACADVER') d.version = val;
      else if (e.values[k] === '$INSUNITS') d.units = parseInt(val, 10) || 0;
      else if (e.values[k] === '$LTSCALE') d.ltscale = parseFloat(val) || 1;
    }
  };
  let sections = 0;
  while (i < n) {
    if (codes[i] !== 0) { i++; continue; }
    const s = next();
    if (s.type === 'EOF') break;
    if (s.type !== 'SECTION') continue;
    sections++;
    const name = s.str(2).trim();
    if (name === 'HEADER') { header(s); continue; }
    let block: Block | null = null;
    while (i < n) {
      if (codes[i] !== 0) { i++; continue; }
      const e = next();
      if (e.type === 'ENDSEC') break;
      if (name === 'ENTITIES') push(d.entities, e);
      else if (name === 'BLOCKS') {
        if (e.type === 'BLOCK') { block = { name: e.str(2), x: e.num(10), y: e.num(20), entities: [] }; d.blocks.set(block.name.toUpperCase(), block); }
        else if (e.type === 'ENDBLK') block = null;
        else if (block) push(block.entities, e);
      } else if (name === 'TABLES') {
        if (e.type === 'LAYER') {
          const color = e.num(62, 7), nm = e.str(2).trim();
          if (nm) d.layers.set(nm.toUpperCase(), { name: nm, color: Math.abs(color) || 7, rgb: e.has(420) ? e.num(420) & 0xffffff : null, on: color >= 0 && !(e.num(70) & 1), ltype: e.str(6), weight: e.num(370, -3) });
        } else if (e.type === 'LTYPE') d.ltypes.set(e.str(2).toUpperCase(), e.all(49));
        else if (e.type === 'STYLE') d.styles.set(e.str(2).toUpperCase(), e.str(3));
      }
    }
  }
  if (!sections) throw new Error('NOT_DXF');
  // Bazı dönüştürücüler ENTITIES bölümünü boş bırakıp öğeleri *Model_Space bloğunda tutar.
  if (!d.entities.length) d.entities = d.blocks.get('*MODEL_SPACE')?.entities ?? [];
  return d;
}
