import { load } from './process.ts';

self.onmessage = (ev: MessageEvent<{ data: ArrayBuffer }>) => load(ev.data.data, (r, t) => (self as unknown as Worker).postMessage(r, t));
