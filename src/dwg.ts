/** DWG → DXF. LibreDWG (GPL-3.0) yalnızca DWG açılınca yüklenir. */
import { LibreDwg } from '@mlightcad/libredwg-web';

export async function dwgToDxf(bytes: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  let lib;
  try { lib = await LibreDwg.create(); } catch (e) { console.error(e); throw new Error('DWG_ENGINE'); }
  const out = lib.dwg_write_dxf(bytes.slice().buffer);
  if (!out?.length) throw new Error('DWG_READ');
  return new Uint8Array(out);
}
