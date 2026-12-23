import { decodeDxf, readTags } from './dxf/tags.ts';
import { parseDxf } from './dxf/parse.ts';
import { buildScene, type Scene } from './scene/build.ts';

export const isDwg = (b: Uint8Array) => b[0] === 65 && b[1] === 67 && /^AC\d{4}/.test(String.fromCharCode(...b.subarray(0, 6)));
export const sceneFromDxf = (b: Uint8Array): Scene => buildScene(parseDxf(readTags(decodeDxf(b))));
