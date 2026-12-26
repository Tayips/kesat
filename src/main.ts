import type { Scene } from './scene/build.ts';
import type { Pt } from './scene/geom.ts';
import { fmtArea, fmtLength, guessUnit, pathLength, polyArea, SnapIndex, UNITS } from './view/measure.ts';
import { Editor, type EditTool } from './edit.ts';
import { View, type Rgb } from './view/view.ts';
import type { View3 } from './view/three.ts';
import { Palette } from './paint.ts';
import { GoodsCard } from './goods.ts';
import { PowerCard } from './power.ts';
import { BillCard } from './bill.ts';
import type { Walker } from './view/walk.ts';
import type { Reply } from './process.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const SAMPLES: [string, string][] = [['ornek_3plus1_mimari', '3+1 daire, mimari'], ['formdan_mimari_daire', 'Daire, ölçülü plan'], ['formdan_mimari_villa', 'Villa, ölçülü plan'], ['ornek_2plus1_daire', '2+1 daire, elektrik'], ['ornek_3plus1_elektrik', '3+1 daire, elektrik'], ['ornek_mustakil_ev', 'Müstakil ev, elektrik']];
const ERRORS: Record<string, string> = {
  NOT_DXF: 'Bu dosya DWG veya DXF olarak okunamadı. Dosya bozuk ya da başka türde olabilir.',
  BINARY_DXF: 'Bu dosya ikili (binary) DXF. CAD programınızda ASCII DXF ya da DWG olarak kaydedip yeniden açın.',
  DWG_READ: 'DWG dosyası çözülemedi. CAD programınızda DXF olarak kaydedip onu açmayı deneyin.',
  DWG_ENGINE: 'DWG motoru bu tarayıcıda başlatılamadı. Dosyayı DXF olarak kaydedip açabilirsiniz.',
  EMPTY: 'Dosya açıldı ama içinde gösterilecek çizim bulunamadı.',
  THREE: '3B görünüm bu tarayıcıda başlatılamadı. Güncel bir Chrome, Edge, Firefox veya Safari deneyin.',
  FETCH: 'Örnek plan yüklenemedi. Bağlantınızı kontrol edip yeniden deneyin.',
};
const BGS: Rgb[] = [[255, 255, 255], [20, 22, 26], [18, 48, 128]];

const top = $<HTMLCanvasElement>('top'), hint = $('hint');
type Tool = 'pan' | 'dist' | 'area';
interface Measure { tool: 'dist' | 'area'; pts: Pt[] }
type Mode = 'view' | 'edit' | '3d' | 'walk';
let editor: Editor, v3: View3 | null = null, walker: Walker | null = null, palette: Palette, goods: GoodsCard, power: PowerCard, bills: BillCard, fresh = true, mode: Mode = 'view', ready3 = false, planBounds: string | null = null;
let view: View, scene: Scene | null = null, snaps: SnapIndex | null = null, unit = 0;
let tool: Tool = 'pan', current: Measure | null = null, done: Measure[] = [], cursor: { at: Pt; type: number } | null = null;

const store = (k: string, v?: string) => { try { if (v !== undefined) localStorage.setItem(k, v); return localStorage.getItem(k); } catch { return null; } };
const fail = (code: string) => { $('busy').hidden = true; $('error').hidden = false; $('error').querySelector('p')!.textContent = ERRORS[code] ?? 'Dosya açılırken bir hata oluştu: ' + code; };
const busy = (s: string) => { $('error').hidden = true; $('busy').hidden = !s; $('busy').querySelector('span')!.textContent = s; };

let worker: Worker | null = null, job = 0;
/** Dosyayı arka planda işler. Tarayıcı işçi (worker) başlatmaya izin vermezse aynı işi sayfada yapar. */
function open(name: string, data: ArrayBuffer) {
  worker?.terminate(); worker = null;
  const id = ++job;
  let alive = false;
  busy('Dosya okunuyor');
  const got = (r: Reply) => {
    if (id !== job) return;
    alive = true;
    if ('step' in r) return busy(r.step);
    worker?.terminate(); worker = null;
    if ('error' in r) return fail(r.error);
    if (!r.scene.lines.byteLength && !r.scene.tris.byteLength && !r.scene.texts.length) return fail('EMPTY');
    busy(''); show(name, r.scene);
  };
  const here = () => { worker = null; void import('./process.ts').then(m => m.load(data, got)).catch(e => fail(String(e))); };
  try {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onerror = e => { if (id !== job) return; if (alive) fail(e.message || 'bilinmeyen hata'); else here(); };
    worker.onmessage = (e: MessageEvent<Reply>) => got(e.data);
    worker.postMessage({ data });
  } catch { here(); }
}

function show(name: string, s: Scene) {
  scene = s; done = []; current = null; cursor = null;
  const [a, b, c, d] = s.bounds, span = Math.max(c - a, d - b);
  snaps = new SnapIndex(s.snaps, s.snapInfo, span);
  const known = !!UNITS[s.units];
  unit = known ? s.units : guessUnit(span);
  $<HTMLSelectElement>('unit').value = String(unit);
  $('name').textContent = $('name').title = name;
  const skipped = Object.entries(s.skipped).map(([k, n]) => `${n} ${k}`).join(', ');
  $('note').textContent = $('note').title = [!known && 'Birim dosyada yazmıyor, tahmin edildi.', s.paper && 'Model alanı boş, pafta gösteriliyor.', s.truncated && 'Çizim çok büyük, bir bölümü gösteriliyor.', skipped && `Gösterilemeyen öğeler: ${skipped}`].filter(Boolean).join(' ');
  ready3 = false; palette.reset(); group = ''; upto = Infinity; dirty3 = 'fit'; view.load(s); list(); setTool('pan'); void setMode('view');
}

// Görünümler: Çizim, Düzenle (algılanan model planın üstünde), 3B
function model() {
  if (ready3 || !scene) return;
  ready3 = true; editor.open(scene, $('name').textContent ?? '', (UNITS[unit] ?? UNITS[guessUnit(scene.bounds[2] - scene.bounds[0])])[1]);
}
async function setMode(m: Mode) {
  if (!scene) return;
  mode = m; walker?.stop(); goods.stop();
  if (m !== 'view') { setTool('pan'); model(); }
  document.querySelectorAll<HTMLElement>('[data-mode]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.mode === m)));
  document.querySelectorAll<HTMLElement>('[data-for]').forEach(n => { n.hidden = n.dataset.for !== m; });
  $('layers').hidden = m !== 'view'; $('model').hidden = m !== 'edit' && m !== '3d'; $('three').hidden = m !== '3d' && m !== 'walk'; $('hud').hidden = m !== 'walk';
  if (m === 'edit') { editor.setTool('select'); top.classList.remove('cross'); focusPlan(); } else tell();
  view.draw(); levels(); palette.sync(false); power.sync(false); bills.sync(); goods.sync();
  if (m === '3d' || m === 'walk') {
    if (!v3 || !walker) {
      busy('3B motoru yükleniyor');
      try { const [{ View3 }, { Walker }] = await Promise.all([import('./view/three.ts'), import('./view/walk.ts')]);
        v3 ??= new View3($('three'), $('tags')); v3.dark(bg > 0); v3.picked = (plan, room) => palette.pick(plan, room); v3.input = { grab: (x, y) => goods.grab(x, y), drag: (x, y) => goods.drag(x, y), drop: () => goods.drop(), hover: (x, y) => goods.hover(x, y), click: (x, y) => { if (!editor.template && power.click(x, y)) return true; topPlan(); return goods.click(x, y); } };
        walker ??= new Walker(v3, { room: $('room'), gap: $('gap'), map: $<HTMLCanvasElement>('map'), stick: $('stick'), jump: $('jump'), help: $('help'), lights: $('lights'), level: i => { cur = i; levels(); } }); busy(''); } catch (e) { console.error(e); return fail('THREE'); }
    }
    if (mode !== '3d' && mode !== 'walk') return;
    load3();
    if (mode === 'walk') { (document.activeElement as HTMLElement | null)?.blur(); walker.start(editor.storeys(furn), fresh); fresh = false; }
    else { v3.back(); palette.sync(true); power.sync(true); goods.sync(); }
  }
}
let furn = true;
/** upto: 3B'de gösterilen en üst kat; cur: gezintide bulunulan kat; held: 3B'ye yüklü olan. */
let upto = Infinity, cur = 0, held = '';
function load3() {
  if (!v3) return;
  const list = editor.storeys(furn), n = mode === 'walk' ? list.length : Math.min(list.length, upto + 1), key = `${n}/${list.length}`;
  if (dirty3 === 'no' && key === held) return;
  v3.load(list.slice(0, n), dirty3 === 'fit'); if (dirty3 === 'fit') fresh = true; dirty3 = 'no'; held = key; levels();
}
/** Kat düğmeleri: 3B'de gösterilen en üst katı, gezintide bulunulan katı seçer. */
function levels() {
  const box = $('levels'), s = ready3 && mode !== 'view' ? editor.stack() : [], on = s.some(q => q.plan === editor.plan);
  box.hidden = !s.length || mode === 'edit' || !on; if (box.hidden) return;
  const active = mode === 'walk' ? cur : Math.min(upto, s.length - 1);
  box.replaceChildren(...s.map((q, i) => {
    const b = document.createElement('button'); b.textContent = b.title = q.name; b.setAttribute('aria-pressed', String(i === active));
    b.onclick = () => { b.blur(); if (mode === 'walk') walker?.level(i); else { upto = i; if (editor.plan === q.plan) { load3(); levels(); power.sync(true); } else { keep = true; editor.setPlan(q.plan); keep = false; } } };
    return b;
  }).reverse());
}
let keep = false;
/** 3B'de eşya hep görünen en üst kata konur: düzenlenen plan o kat olur. */
function topPlan() { const p = v3?.top ?? -1; if (p !== editor.plan && editor.stack().some(q => q.plan === p)) { keep = true; editor.setPlan(p); keep = false; } }
function toggleNight() { if (!v3) return; v3.setNight(!v3.night); document.querySelectorAll<HTMLElement>('.night').forEach(b => b.setAttribute('aria-pressed', String(v3!.night))); if (mode === '3d') power.sync(true); }
function toggleFurn() {
  furn = !furn; document.querySelectorAll<HTMLElement>('.furn').forEach(b => b.setAttribute('aria-pressed', String(furn)));
  dirty3 = dirty3 === 'fit' ? 'fit' : 'yes'; void setMode(mode);
}
let group = '';
let dirty3: 'no' | 'yes' | 'fit' = 'fit';
function modelChanged(refit: boolean) {
  if (refit) planBounds = null;
  // Aynı binanın katları arasında geçerken kamera yerinde kalır.
  const same = editor.stack().map(q => q.plan).join() + (editor.stack().some(q => q.plan === editor.plan) ? '' : '/' + editor.plan), move = refit && same !== group; group = same;
  dirty3 = move || dirty3 === 'fit' ? 'fit' : 'yes'; if (move && !keep) upto = Infinity;
  if (mode === '3d') { load3(); palette.sync(true); power.sync(true); goods.sync(); }
  levels();
  if (mode === 'edit' && refit) focusPlan();
  bills.sync();
}
/** Düzenlemeye geçince seçili kat planını ekrana getirir; aynı plana ikinci kez dokunmaz. */
function focusPlan() { const b = editor.bounds(), k = JSON.stringify(b); if (b && planBounds === null) { planBounds = k; view.fit(b); } }

// Katmanlar
function list() {
  const ul = $('list'), q = $<HTMLInputElement>('find').value.trim().toLocaleUpperCase('tr'), s = scene;
  if (!s) return;
  const rows = s.layers.map((l, i) => ({ l, i })).filter(({ l }) => l.name.toLocaleUpperCase('tr').includes(q)).sort((x, y) => Number(y.l.count > 0) - Number(x.l.count > 0) || x.l.name.localeCompare(y.l.name, 'tr'));
  ul.replaceChildren(...rows.map(({ l, i }) => {
    const li = document.createElement('li'), label = document.createElement('label'), box = document.createElement('input'), sw = document.createElement('i'), nm = document.createElement('b'), n = document.createElement('small'), only = document.createElement('button');
    box.type = 'checkbox'; box.checked = !!view.vis[i];
    li.classList.toggle('off', !box.checked);
    sw.style.background = l.fg ? 'linear-gradient(135deg,#fff 50%,#111 50%)' : '#' + l.rgb.toString(16).padStart(6, '0');
    nm.textContent = nm.title = l.name; n.textContent = l.count ? String(l.count) : 'boş';
    box.onchange = () => { view.vis[i] = box.checked ? 255 : 0; li.classList.toggle('off', !box.checked); changed(); };
    only.textContent = 'Yalnız'; only.title = 'Yalnız bu katmanı göster';
    only.onclick = () => { view.vis.fill(0); view.vis[i] = 255; changed(); list(); };
    label.append(box, sw, nm, n); li.append(label, only);
    return li;
  }));
  changed();
}
function changed() { $('count').textContent = `${view.vis.reduce((n, v) => n + (v ? 1 : 0), 0)}/${view.vis.length}`; view.layersChanged(); }
const all = (v: number) => { view.vis.fill(v); list(); };

// Ölçüm
function setTool(t: Tool) {
  tool = t; current = null; cursor = null;
  document.querySelectorAll<HTMLElement>('[data-tool]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tool === t)));
  top.classList.toggle('cross', t !== 'pan'); tell(); view.draw();
}
function tell() {
  $<HTMLButtonElement>('clear').disabled = !done.length && !current;
  hint.textContent = tool === 'pan' ? '' : !current ? (tool === 'dist' ? 'Ölçmek için ilk noktaya tıklayın' : 'Alanın ilk köşesine tıklayın')
    : tool === 'dist' ? 'Sonraki noktaya tıklayın, bitirmek için son noktaya yeniden tıklayın' : current.pts.length < 3 ? 'Köşelere sırayla tıklayın' : 'Kapatmak için ilk köşeye tıklayın';
}
function finish() {
  if (current && current.pts.length >= (current.tool === 'area' ? 3 : 2)) done.push(current);
  current = null; tell(); view.draw();
}
function pick(x: number, y: number, r: number, ortho: boolean) {
  const [wx, wy] = view.toWorld(x, y), hit = snaps?.find(wx, wy, r / view.scale, l => !!view.vis[l]);
  let at: Pt = hit?.at ?? [wx, wy];
  const last = current?.pts.at(-1);
  if (ortho && last) at = Math.abs(at[0] - last[0]) > Math.abs(at[1] - last[1]) ? [at[0], last[1]] : [last[0], at[1]];
  return { at, type: hit ? hit.type : -1 };
}
function addPoint(x: number, y: number, r: number, ortho: boolean) {
  if (tool === 'pan') return;
  const p = pick(x, y, r, ortho);
  if (!current) current = { tool, pts: [p.at] };
  else {
    const near = (q: Pt) => { const [a, b] = view.toScreen(q), [c, d] = view.toScreen(p.at); return Math.hypot(a - c, b - d) < r * 0.6; };
    if (tool === 'area' && current.pts.length > 2 && near(current.pts[0])) return finish();
    if (near(current.pts.at(-1)!)) { if (tool === 'dist' || current.pts.length > 2) finish(); return; }
    current.pts.push(p.at);
  }
  cursor = p; tell(); view.draw();
}

function overlay(c: CanvasRenderingContext2D) {
  if (mode === 'edit') return editor.overlay(c);
  const red = '#e3342f';
  const tag = (s: string, [x, y]: Pt) => {
    c.font = '600 15px Barlow, Arial, sans-serif'; const w = c.measureText(s).width + 14;
    c.fillStyle = red; c.beginPath(); c.roundRect(x - w / 2, y - 13, w, 26, 5); c.fill();
    c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(s, x, y + 1);
  };
  const one = (m: Measure, live: Pt | null) => {
    const w = live ? [...m.pts, live] : m.pts, p = w.map(q => view.toScreen(q));
    c.beginPath(); p.forEach((q, i) => (i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1])));
    c.strokeStyle = red; c.lineWidth = 2; c.lineJoin = 'round';
    if (m.tool === 'area' && p.length > 2) { c.closePath(); c.fillStyle = '#e3342f2e'; c.fill(); }
    c.stroke();
    c.fillStyle = red; for (const q of p) { c.beginPath(); c.arc(q[0], q[1], 3.5, 0, 7); c.fill(); }
    if (m.tool === 'dist') {
      if (w.length > 2) for (let i = 1; i < p.length; i++) if (Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]) > 90) tag(fmtLength(pathLength([w[i - 1], w[i]]), unit), [(p[i][0] + p[i - 1][0]) / 2, (p[i][1] + p[i - 1][1]) / 2]);
      if (w.length === 2) tag(fmtLength(pathLength(w), unit), [(p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2 - 20]);
      else if (w.length > 2) tag('Toplam ' + fmtLength(pathLength(w), unit), [p.at(-1)![0], p.at(-1)![1] - 24]);
    } else if (w.length > 2) {
      const x = p.reduce((s, q) => s + q[0], 0) / p.length, y = p.reduce((s, q) => s + q[1], 0) / p.length;
      tag(fmtArea(polyArea(w), unit), [x, y]);
      if (!live) tag('Çevre ' + fmtLength(pathLength([...w, w[0]]), unit), [x, y + 30]);
    }
  };
  for (const m of done) one(m, null);
  if (current) one(current, cursor?.at ?? null);
  if (tool !== 'pan' && cursor && cursor.type >= 0) {
    const [x, y] = view.toScreen(cursor.at); c.strokeStyle = '#ff9d00'; c.lineWidth = 2.5; c.beginPath();
    if (cursor.type === 0) c.rect(x - 7, y - 7, 14, 14);
    else if (cursor.type === 1) { c.moveTo(x, y - 8); c.lineTo(x + 8, y + 6); c.lineTo(x - 8, y + 6); c.closePath(); }
    else c.arc(x, y, 7, 0, 7);
    c.stroke();
  }
}

// Fare ve dokunma: bir parmak/tuş kaydırır, iki parmak yakınlaştırır, kaydırmadan bırakılan dokunuş nokta koyar.
const ptrs = new Map<number, Pt>();
let moved = 0, editing = false;
const reach = (e: PointerEvent) => (e.pointerType === 'touch' ? 24 : 14);
const local = (e: MouseEvent): Pt => { const r = top.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
top.onpointerdown = e => { top.setPointerCapture(e.pointerId); if (!ptrs.size) moved = 0; const p = local(e); ptrs.set(e.pointerId, p); if (ptrs.size > 1) moved = 99; else if (mode === 'edit' && e.button === 0) editing = editor.down(p[0], p[1], reach(e)); };
top.onpointermove = e => {
  if (!scene) return;
  const p = local(e), prev = ptrs.get(e.pointerId);
  if (prev) {
    if (editing) editor.move(p[0], p[1], reach(e), e.shiftKey);
    else if (ptrs.size === 1) {
      moved += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
      if (moved > 4) { top.classList.add('drag'); view.pan(p[0] - prev[0], p[1] - prev[1]); }
    } else {
      const o = [...ptrs].find(([id]) => id !== e.pointerId)![1], k = Math.hypot(p[0] - o[0], p[1] - o[1]) / (Math.hypot(prev[0] - o[0], prev[1] - o[1]) || 1);
      view.pan((p[0] - prev[0]) / 2, (p[1] - prev[1]) / 2); view.zoom((p[0] + o[0]) / 2, (p[1] + o[1]) / 2, k);
    }
    ptrs.set(e.pointerId, p);
  }
  const w = view.toWorld(p[0], p[1]), f = (v: number) => v.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  $('pos').textContent = `X ${f(w[0] + scene.origin[0])}  Y ${f(w[1] + scene.origin[1])}`;
  if (mode === 'edit' && !prev) editor.move(p[0], p[1], reach(e), e.shiftKey);
  if (tool !== 'pan') { cursor = pick(p[0], p[1], 14, e.shiftKey); view.draw(); }
};
const up = (e: PointerEvent) => {
  const had = ptrs.delete(e.pointerId);
  top.classList.remove('drag');
  if (editing) { editing = false; editor.up(); return; }
  if (had && e.type === 'pointerup' && e.button === 0 && !ptrs.size && moved <= 4) { const p = local(e); if (mode === 'edit') editor.click(p[0], p[1], reach(e), e.shiftKey); else addPoint(p[0], p[1], reach(e), e.shiftKey); }
};
top.onpointerup = up; top.onpointercancel = up;
top.addEventListener('wheel', e => { e.preventDefault(); const p = local(e), d = e.deltaY * (e.deltaMode ? 20 : 1); view.zoom(p[0], p[1], Math.exp(-Math.max(-300, Math.min(300, d)) * (e.ctrlKey ? 0.01 : 0.0018))); }, { passive: false });

const openFile = async (f: File | undefined) => { if (f) open(f.name, await f.arrayBuffer()); };
const file = $<HTMLInputElement>('file'), sample = $<HTMLSelectElement>('sample');
async function openSample(id: string) {
  busy('Örnek plan yükleniyor');
  try {
    const r = await fetch(new URL(`ornekler/${id}.dxf.txt`, document.baseURI));
    if (!r.ok) throw 0;
    open(SAMPLES.find(s => s[0] === id)![1], await r.arrayBuffer());
  } catch { fail('FETCH'); }
}
$('open').onclick = () => file.click();
file.onchange = () => { sample.value = ''; void openFile(file.files?.[0]); file.value = ''; };
sample.append(...SAMPLES.map(([v, t]) => new Option(t, v)));
sample.onchange = () => { if (sample.value) void openSample(sample.value); };
let drag = 0;
addEventListener('dragenter', e => { e.preventDefault(); drag++; $('drop').hidden = false; });
addEventListener('dragleave', () => { if (--drag <= 0) { drag = 0; $('drop').hidden = true; } });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); drag = 0; $('drop').hidden = true; sample.value = ''; void openFile(e.dataTransfer?.files[0]); });

document.querySelectorAll<HTMLElement>('[data-tool]').forEach(b => { b.onclick = () => setTool(b.dataset.tool as Tool); });
const clear = () => { done = []; current = null; tell(); view.draw(); };
$('clear').onclick = clear; $('fit').onclick = () => view.fit();
let bg = Number(store('kesat.zemin') ?? (matchMedia('(prefers-color-scheme: dark)').matches && document.documentElement.dataset.theme !== 'light' ? 1 : 0)) % 3;
const paintBg = () => { view.bg = BGS[bg]; $('stage').style.background = `rgb(${BGS[bg]})`; view.draw(); v3?.dark(bg > 0); };
$('bg').onclick = () => { bg = (bg + 1) % 3; store('kesat.zemin', String(bg)); paintBg(); };
const small = matchMedia('(max-width: 820px)');
const panel = () => { const c = document.body.classList; if (c.contains('carded')) { palette.show(false); power.hide(); bills.hide(); goods.close(); c.remove('shut'); if (small.matches) c.add('sheet'); expanded(); return; } if (small.matches) c.toggle('sheet'); else c.toggle('shut'); expanded(); };
const expanded = () => $('toggle').setAttribute('aria-expanded', String(small.matches ? document.body.classList.contains('sheet') : !document.body.classList.contains('shut')));
$('toggle').onclick = panel; document.querySelectorAll<HTMLElement>('.panel').forEach(b => { b.onclick = panel; }); small.onchange = expanded; expanded();
$('allOn').onclick = () => all(255); $('allOff').onclick = () => all(0); $('find').oninput = list;
$('unit').onchange = e => { unit = Number((e.target as HTMLSelectElement).value); ready3 = false; if (mode !== 'view') void setMode(mode); view.draw(); };
document.querySelectorAll<HTMLElement>('[data-mode]').forEach(b => { b.onclick = () => void setMode(b.dataset.mode as Mode); });
document.querySelectorAll<HTMLElement>('[data-edit]').forEach(b => { b.onclick = () => { if (b.dataset.edit === 'item') goods.start(); else { goods.stop(); editor.setTool(b.dataset.edit as EditTool); goods.sync(); } }; });
$('eye').onclick = () => walker?.toggleView(); $('home').onclick = () => walker?.reset();
$('mapToggle').onclick = () => { const on = $('map').hidden; $('map').hidden = !on; $('mapToggle').setAttribute('aria-pressed', String(on)); };
$('full').onclick = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void $('stage').requestFullscreen?.().catch(() => { hint.textContent = 'Tam ekran burada kullanılamıyor'; setTimeout(() => { if (mode === 'walk') hint.textContent = ''; }, 2500); }); };
document.querySelectorAll<HTMLElement>('.tools button').forEach(b => b.addEventListener('click', () => { if (mode === 'walk') b.blur(); }));
document.querySelectorAll<HTMLElement>('.furn').forEach(b => { b.onclick = toggleFurn; }); document.querySelectorAll<HTMLElement>('.night').forEach(b => { b.onclick = toggleNight; });
$('undo').onclick = () => editor.undo();
$('fit3').onclick = () => v3?.fit(); $('top3').onclick = () => v3?.fit(true);
$('names').onclick = () => { if (!v3) return; v3.showNames = !v3.showNames; $('names').setAttribute('aria-pressed', String(v3.showNames)); v3.draw(); };
$('error').querySelector('button')!.onclick = () => { $('error').hidden = true; };
addEventListener('keydown', e => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'o') { e.preventDefault(); file.click(); return; }
  if ((e.ctrlKey || e.metaKey) && k === 'z' && mode !== 'view') { e.preventDefault(); editor.undo(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (k === 'k') return panel();
  if (k === 'e' && (mode === 'walk' || mode === '3d')) return toggleFurn();
  if (k === 'n' && (mode === 'walk' || mode === '3d')) return toggleNight();
  if (mode === 'walk') return;
  if (mode === '3d') { if (k === 'f') v3?.fit(); else if (k === 't') v3?.fit(true); else if (k === 'b') $('paintBtn').click(); else if (k === 'l' && !$('powerBtn').hidden) $('powerBtn').click(); else if (k === 'escape') { palette.show(false); power.hide(); bills.hide(); goods.close(); } else if ((k === 'delete' || k === 'backspace') && editor.item >= 0) editor.remove(); else if (k === 'r' && editor.item >= 0) editor.turn(editor.item, -Math.PI / 4); return; }
  if (mode === 'edit') { if (k === 'escape') { if (bills.shown) bills.hide(); else if (goods.active) goods.close(); else editor.cancel(); } else if (k === 'r' && editor.item >= 0) editor.turn(editor.item, -Math.PI / 4); else if (k === 'delete' || k === 'backspace') editor.remove(); else if (k === 'd') editor.setTool('wall'); else if (k === 'f') { planBounds = null; focusPlan(); } return; }
  if (k === 'escape') { if (current) { current = null; tell(); view.draw(); } else setTool('pan'); }
  else if (k === 'enter' && current) { e.preventDefault(); finish(); }
  else if (k === 'backspace' && current) { current.pts.pop(); if (!current.pts.length) current = null; tell(); view.draw(); }
  else if (k === 'm') setTool('dist'); else if (k === 'a') setTool('area'); else if (k === 'f') view.fit();
});

try {
  view = new View($<HTMLCanvasElement>('gl'), top);
  editor = new Editor(view, (x, y, r) => pick(x, y, r, false).at, modelChanged, t => { hint.textContent = t; });
  palette = new Palette(editor, () => v3, plan => { keep = true; editor.setPlan(plan); keep = false; }, () => { power.hide(); bills.hide(); goods.stop(); editor.select(-1); goods.sync(); });
  bills = new BillCard(editor, () => v3, () => mode === '3d' || mode === 'edit', () => $('name').textContent ?? '', () => { palette.show(false); power.hide(); goods.stop(); editor.select(-1); goods.sync(); });
  power = new PowerCard(() => v3, () => { palette.show(false); bills.hide(); goods.stop(); editor.select(-1); goods.sync(); });
  goods = new GoodsCard(editor, () => v3, () => (mode === 'edit' || mode === '3d' ? mode : null), t => { hint.textContent = t; }, () => { palette.show(false); power.hide(); bills.hide(); if (mode === '3d') { topPlan(); if (!furn) toggleFurn(); } });
  editor.selected = () => goods.selected();
  view.overlay = overlay; paintBg();
  sample.value = SAMPLES[2][0]; void openSample(SAMPLES[2][0]);
} catch { fail('Tarayıcınız WebGL 2 desteklemiyor. Güncel bir Chrome, Edge, Firefox veya Safari deneyin.'); }
