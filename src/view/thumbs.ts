import * as T from 'three';
import { make, type Goods } from '../model/place.ts';
import { furnitureMats, itemGroup } from './three.ts';
/** Eşya listesinin küçük resimleri: her eşya kendi 3B modelinden bir kez çizilir. */
export function thumbs(list: Goods[]): Map<Goods, string> {
  const out = new Map<Goods, string>(), S = 144, r = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); r.setSize(S, S, false);
  const scene = new T.Scene(), cam = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 50), sun = new T.DirectionalLight(0xfff4e2, 2.2), mats = furnitureMats(); sun.position.set(-3, 6, 4); scene.add(new T.HemisphereLight(0xf4f7ff, 0xd9d0c2, 2.6), sun);
  for (const q of list) {
    const o = itemGroup(make(q), mats, false); scene.add(o);
    const s = new T.Box3().setFromObject(o).getBoundingSphere(new T.Sphere()), R = s.radius * 0.98; cam.left = cam.bottom = -R; cam.right = cam.top = R; cam.position.copy(s.center).add(new T.Vector3(0.62, 0.62, 0.9).normalize().multiplyScalar(20)); cam.lookAt(s.center); cam.updateProjectionMatrix();
    r.render(scene, cam); out.set(q, r.domElement.toDataURL()); scene.remove(o); o.traverse(z => { if (z instanceof T.Mesh) (z.geometry as T.BufferGeometry).dispose(); });
  }
  for (const m of Object.values(mats)) m.dispose(); r.dispose(); r.forceContextLoss(); return out;
}
