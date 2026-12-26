/** Bağımlılıksız .xlsx yazıcı: biçimli hücreler, formüller ve önceden hesaplanmış değerleri. Dosya sıkıştırılmamış bir zip'tir. */
export type Style = 'text' | 'title' | 'note' | 'head' | 'num' | 'int' | 'sumText' | 'sum' | 'sumInt' | 'input' | 'percent' | 'section' | 'headNum';
/** f: formül (başında = olmadan); v her zaman hesaplanmış değerdir. */
export interface Cell { v: string | number; s?: Style; f?: string }
export interface Sheet { name: string; cols: number[]; rows: (Cell | null)[][]; freeze?: number; merge?: string[]; heights?: Record<number, number> }
const STYLES: Style[] = ['text', 'title', 'note', 'head', 'num', 'int', 'sumText', 'sum', 'sumInt', 'input', 'percent', 'section', 'headNum'];
const esc = (s: string) => s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const col = (i: number): string => (i >= 26 ? col(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + i % 26);
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

function styles(): string {
  const b = '<border><left/><right/><top/><bottom/><diagonal/></border>', side = (n: string, s: string) => `<${n} style="${s}"><color rgb="FFC9D1E2"/></${n}>`, xf = (font: number, fill: number, border: number, fmt: number, align = '') => `<xf numFmtId="${fmt}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1"${align ? ` applyAlignment="1"><alignment ${align}/></xf>` : '/>'}`;
  const fill = (c: string) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/><bgColor indexed="64"/></patternFill></fill>`, font = (sz: number, o = '', c = '14213D') => `<font>${o}<sz val="${sz}"/><color rgb="FF${c}"/><name val="Calibri"/><family val="2"/></font>`;
  return `${HEAD}<styleSheet xmlns="${NS}"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00"/></numFmts><fonts count="6">${font(11)}${font(16, '<b/>')}${font(11, '<b/>', 'FFFFFF')}${font(11, '<b/>')}${font(10, '', '5A647A')}${font(11, '', '1B3F9C')}</fonts><fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fill('1B3F9C')}${fill('E8EDF8')}${fill('FFF6D6')}${fill('F3F5FA')}</fills><borders count="3">${b}<border><left/><right/><top/>${side('bottom', 'thin')}<diagonal/></border><border><left/><right/>${side('top', 'medium')}<bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${STYLES.length}">${[xf(0, 0, 1, 0, 'indent="1" horizontal="left"'), xf(1, 0, 0, 0), xf(4, 0, 0, 0, 'vertical="top" wrapText="1"'), xf(2, 2, 0, 0, 'horizontal="left" vertical="center" wrapText="1" indent="1"'), xf(0, 0, 1, 164), xf(0, 0, 1, 3), xf(3, 3, 2, 0, 'horizontal="left" indent="1"'), xf(3, 3, 2, 164), xf(3, 3, 2, 3), xf(5, 4, 1, 164), xf(5, 4, 1, 9), xf(3, 5, 1, 0, 'horizontal="left" indent="1"'), xf(2, 2, 0, 0, 'horizontal="right" vertical="center" wrapText="1"')].join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
}
function sheetXml(s: Sheet): string {
  const rows = s.rows.map((r, i) => `<row r="${i + 1}"${s.heights?.[i] ? ` ht="${s.heights[i]}" customHeight="1"` : ''}>${r.map((c, j) => { if (!c) return ''; const at = `r="${col(j)}${i + 1}" s="${STYLES.indexOf(c.s ?? 'text')}"`, f = c.f ? `<f>${esc(c.f)}</f>` : ''; if (typeof c.v === 'number') return `<c ${at}>${f}<v>${Number.isFinite(c.v) ? c.v : 0}</v></c>`; return c.v === '' && !f ? `<c ${at}/>` : f ? `<c ${at} t="str">${f}<v>${esc(c.v)}</v></c>` : `<c ${at} t="inlineStr"><is><t xml:space="preserve">${esc(c.v)}</t></is></c>`; }).join('')}</row>`).join('');
  const n = s.freeze ?? 0, view = n ? `<pane ySplit="${n}" topLeftCell="A${n + 1}" activePane="bottomLeft" state="frozen"/>` : '';
  return `${HEAD}<worksheet xmlns="${NS}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0" showGridLines="0">${view}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="16"/><cols>${s.cols.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${rows}</sheetData>${s.merge?.length ? `<mergeCells count="${s.merge.length}">${s.merge.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>`;
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
export const crc32 = (b: Uint8Array): number => { let c = 0xffffffff; for (const v of b) c = CRC[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function zip(files: [string, string][]): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder(), parts: Uint8Array[] = [], dir: Uint8Array[] = []; let at = 0;
  const pack = (sig: number, v: [number, number][], name: Uint8Array) => { const b = new Uint8Array(4 + v.reduce((s, q) => s + q[1], 0) + name.length), d = new DataView(b.buffer); d.setUint32(0, sig, true); let o = 4; for (const [x, n] of v) { if (n === 2) d.setUint16(o, x, true); else d.setUint32(o, x, true); o += n; } b.set(name, o); return b; };
  for (const [path, text] of files) {
    const name = enc.encode(path), data = enc.encode(text), crc = crc32(data), common: [number, number][] = [[20, 2], [0x800, 2], [0, 2], [0, 2], [0x21, 2], [crc, 4], [data.length, 4], [data.length, 4], [name.length, 2], [0, 2]], h = pack(0x04034b50, common, name);
    dir.push(pack(0x02014b50, [[20, 2], ...common, [0, 2], [0, 2], [0, 2], [0, 4], [at, 4]], name)); parts.push(h, data); at += h.length + data.length;
  }
  const size = dir.reduce((s, q) => s + q.length, 0); parts.push(...dir, pack(0x06054b50, [[0, 2], [0, 2], [files.length, 2], [files.length, 2], [size, 4], [at, 4], [0, 2]], new Uint8Array()));
  const out = new Uint8Array(parts.reduce((s, q) => s + q.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out;
}
export function workbook(sheets: Sheet[]): Uint8Array<ArrayBuffer> {
  const T = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  return zip([
    ['[Content_Types].xml', `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${T}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${T}.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${T}.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${HEAD}<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', styles()], ...sheets.map((s, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]),
  ]);
}
