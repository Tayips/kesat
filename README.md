# KESAT

Ücretsiz ve reklamsız web uygulaması: **https://tayips.github.io/kesat/**

- DWG ve DXF planlarını açar, katmanları yönetir, mesafe ve alan ölçer.
- 2B planı 3B modele çevirir: duvar, kapı, pencere ve mobilyaları kendisi bulur, elle düzeltmeye izin verir.
- Kat planlarını üst üste dizer, merdivenleri bulur; katlar arasında yürüyerek çıkılır.
- Listeden mobilya ekletir; eşyalar duvara yaslanır, sürüklenir, döndürülür.
- Oda oda zemin malzemesi, duvar boyası ve dış cephe rengi seçtirir.
- Elektrik projesindeki priz, anahtar, lamba ve hatları yazan yüksekliklerinde 3B gösterir; linyeler tek tek seçilir.
- Gece ve gündüz arasında geçer; gece lambalar odaları aydınlatır, anahtarlar projede bağlı oldukları lambayı yakar.
- Metraj çıkarır: oda, duvar, kapı, pencere, elektrik cihazı ve kablo miktarlarını formüllü Excel dosyası olarak indirir.
- Planın içinde üçüncü şahıs karakterle gezdirir. Bilgisayarda klavye ve fareyle, telefonda dokunarak kullanılır.

Çizimleriniz bilgisayarınızdan çıkmaz, tamamı tarayıcıda işlenir.

## Geliştirme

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
- `src/model/stairs.ts` merdiven tanıma; `src/model/storeys.ts` kat sırası, hizası ve merdiven boşlukları.
- `src/model/finish.ts` oda malzemeleri; `src/view/finish.ts` dokular; `src/paint.ts` seçim kartı.
- `src/model/place.ts` eşya listesi ve yerleştirme; `src/goods.ts` eşya kartı.
- `src/model/electric.ts` elektrik sembolleri ve linyeler; `src/view/electric.ts` 3B cihazlar; `src/power.ts` elektrik kartı.
- `src/model/light.ts` anahtar-lamba bağı ve ışığın duvarda durması; `src/view/lamps.ts` lamba ışığının çizimi.
- `src/model/takeoff.ts` metraj hesabı; `src/model/billbook.ts` Excel sayfaları; `src/xlsx.ts` dosya yazıcı; `src/bill.ts` metraj kartı.
- `src/model/solid.ts` çarpışma; `src/view/walk.ts` avatar, kamera ve kumanda.
- Henüz gösterilmeyenler: pafta (layout) sekmeleri, REGION, 3DSOLID, MLINE, TOLERANCE, dış referanslar (XREF), resimler.

## Lisans

GPL-3.0 veya sonrası, bkz. [LICENSE](LICENSE). Kullanılan başlıca projeler: [LibreDWG](https://www.gnu.org/software/libredwg/) (GPL-3.0), [Three.js](https://threejs.org) (MIT), [earcut](https://github.com/mapbox/earcut) (ISC).
