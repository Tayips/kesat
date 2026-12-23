import { isDwg, sceneFromDxf } from './load.ts';
import type { Scene } from './scene/build.ts';

export type Reply = { step: string } | { scene: Scene } | { error: string };

export async function load(data: ArrayBuffer, send: (r: Reply, t: Transferable[]) => void): Promise<void> {
  try {
    let bytes = new Uint8Array(data);
    if (isDwg(bytes)) {
      send({ step: 'DWG çözülüyor' }, []);
      const { dwgToDxf } = await import('./dwg.ts');
      bytes = await dwgToDxf(bytes);
    }
    send({ step: 'Çizim hazırlanıyor' }, []);
    const s = sceneFromDxf(bytes);
    send({ scene: s }, [s.lines, s.tris, s.snaps.buffer as ArrayBuffer, s.snapInfo.buffer as ArrayBuffer, s.segs.buffer as ArrayBuffer]);
  } catch (e) {
    send({ error: e instanceof Error ? e.message : String(e) }, []);
  }
}
