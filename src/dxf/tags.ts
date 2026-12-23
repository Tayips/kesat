/** DXF dosyasını (kod, değer) çiftlerine ayırır; metin kodlamasını dosyanın kendisinden bulur. */
export interface Tags { codes: Int16Array; values: string[] }

const CODEPAGES: Record<string, string> = { ANSI_874: 'windows-874', ANSI_932: 'shift_jis', ANSI_936: 'gbk', ANSI_949: 'euc-kr', ANSI_950: 'big5' };

/** AC1021 (2007) ve sonrası UTF-8'dir; öncesi $DWGCODEPAGE ile belirtilir (Türkçe çizimlerde çoğunlukla ANSI_1254). */
export function decodeDxf(bytes: Uint8Array): string {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 20000));
  if (head.startsWith('AutoCAD Binary DXF')) throw new Error('BINARY_DXF');
  const version = Number(/\$ACADVER\s+1\s+AC(\d+)/.exec(head)?.[1] ?? 0);
  const page = /\$DWGCODEPAGE\s+3\s+(\S+)/.exec(head)?.[1]?.toUpperCase() ?? '';
  const legacy = CODEPAGES[page] ?? (/^ANSI_125\d$/.test(page) ? 'windows-' + page.slice(5) : 'windows-1254');
  if (version >= 1021) return new TextDecoder('utf-8').decode(bytes);
  try {
    // Bazı programlar eski sürüm numarasıyla da UTF-8 yazar: geçerli UTF-8 ise öyle oku.
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder(legacy).decode(bytes);
  }
}

export function readTags(text: string): Tags {
  const values: string[] = [];
  let codes = new Int16Array(1 << 16);
  let pos = 0;
  const line = (): string | null => {
    if (pos >= text.length) return null;
    let end = text.indexOf('\n', pos);
    if (end < 0) end = text.length;
    const s = text.slice(pos, text.charCodeAt(end - 1) === 13 && end > pos ? end - 1 : end);
    pos = end + 1;
    return s;
  };
  for (;;) {
    const c = line();
    if (c === null) break;
    const v = line();
    if (v === null) break;
    const code = parseInt(c, 10);
    if (Number.isNaN(code)) {
      if (!c.trim() && !v.trim()) continue;
      throw new Error('NOT_DXF');
    }
    if (values.length === codes.length) { const n = new Int16Array(codes.length * 2); n.set(codes); codes = n; }
    codes[values.length] = code;
    values.push(v);
  }
  return { codes: codes.subarray(0, values.length), values };
}
