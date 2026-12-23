/** DXF yazı kodlarını düz metne çevirir. */
export function plain(s: string): string {
  return s.replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/%%([cdpuok%])/gi, (_, c: string) => ({ c: 'Ø', d: '°', p: '±', '%': '%' })[c.toLowerCase()] ?? '')
    .replace(/%%(\d{3})/g, (_, k) => String.fromCharCode(Number(k)));
}

export interface MText { lines: string[]; scale: number | null; height: number | null; color: number | null }
/** MTEXT biçim kodlarını ayıklar. Baştaki yükseklik (\H) ve renk (\C) bütün yazıya uygulanır. */
export function mtext(raw: string): MText {
  const s = raw.replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  let out = '', scale: number | null = null, height: number | null = null, color: number | null = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '{' || c === '}') continue;
    if (c === '^' && i + 1 < s.length) { const k = s[++i]; out += k === 'I' ? ' ' : k === 'J' ? '\n' : k === ' ' ? '^' : ''; continue; }
    if (c !== '\\') { out += c; continue; }
    const k = s[++i];
    if (k === undefined) break;
    if (k === 'P' || k === 'X' || k === 'N') out += '\n';
    else if (k === '~') out += '\u00a0';
    else if (k === '\\' || k === '{' || k === '}') out += k;
    else if ('LlOoKk'.includes(k)) continue;
    else if ('ACcfFHQTWpS'.includes(k)) {
      let end = s.indexOf(';', i);
      if (end < 0) end = s.length;
      const arg = s.slice(i + 1, end);
      if (k === 'S') out += arg.replace(/[\^#]/, '/').replace(/\s*\/\s*$/, '').trim();
      else if (!out.trim() && k === 'H') { if (/x$/i.test(arg)) scale = parseFloat(arg) || 1; else height = parseFloat(arg) || null; }
      else if (!out.trim() && k === 'C') color = parseInt(arg, 10);
      i = end;
    } else out += k;
  }
  return { lines: plain(out).split('\n'), scale, height, color };
}
