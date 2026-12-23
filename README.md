# KESAT

Tarayıcıda çalışan ücretsiz DWG/DXF görüntüleyici. Dosyalar bilgisayardan çıkmaz, tamamı tarayıcıda işlenir.

```bash
npm install
npm run dev     # geliştirme
npm test        # testler
npm run build   # dist/ klasörüne yayın sürümü
```

- `src/dxf` DXF okuma, `src/scene` çizimi ekrana hazır hale getirme, `src/view` WebGL çizim ve ölçüm.
- `src/dwg.ts` DWG'yi LibreDWG ile DXF'e çevirir. LibreDWG GPL-3.0 lisanslıdır; bu yüzden uygulama da GPL-3.0'dır.
- `src/model/detect.ts` duvar, kapı, pencere ve kolonları algılar; `src/model/rooms.ts` odaları ve kat planlarını ayırır; `src/edit.ts` elle düzeltme; `src/view/three.ts` 3B görünüm (Three.js).
- `src/model/furniture.ts` bloklardan mobilya tanıma; `src/view/furnish.ts` 3B mobilya modelleri.
- `src/model/solid.ts` çarpışma; `src/view/walk.ts` avatar, kamera ve kumanda.
- Henüz gösterilmeyenler: pafta (layout) sekmeleri, REGION, 3DSOLID, MLINE, TOLERANCE, dış referanslar (XREF), resimler.
