import type { Scene, SceneText } from '../scene/build.ts';
import type { Pt } from '../scene/geom.ts';

const COMMON = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform vec2 uCam, uHalf; uniform float uScale; uniform vec3 uBg, uFg; uniform sampler2D uVis; uniform bool uLight;
out vec4 vC;
vec4 paint(vec4 c, uint layer, float flag) {
  if (flag > 1.5) return vec4(uBg, 1.0);
  if (flag > 0.5) return vec4(uFg, c.a);
  // Beyaz zeminde sarı, camgöbeği gibi açık renkler okunmaz: koyulaştır.
  float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
  if (uLight && l > 0.5) c.rgb *= 0.5 / l;
  if (!uLight && l < 0.22) c.rgb = mix(c.rgb, vec3(1.0), 0.3);
  return c;
}
bool shown(uint layer) { return texelFetch(uVis, ivec2(int(layer) % 1024, int(layer) / 1024), 0).r > 0.5; }
`;
const LINE_VS = COMMON + `
layout(location=0) in vec4 aSeg; layout(location=1) in vec4 aCol; layout(location=2) in uint aLayer; layout(location=3) in vec2 aFW;
uniform float uPx;
void main() {
  if (!shown(aLayer)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec2 a = (aSeg.xy - uCam) * uScale, b = (aSeg.zw - uCam) * uScale, d = b - a;
  float l = length(d); d = l > 1e-4 ? d / l : vec2(1.0, 0.0);
  float w = max(uPx, uPx * aFW.y / 25.0) * 0.5;
  vec2 q = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vec2 p = mix(a - d * w * 0.5, b + d * w * 0.5, q.x) + vec2(-d.y, d.x) * w * (q.y * 2.0 - 1.0);
  gl_Position = vec4(p / uHalf, 0.0, 1.0); vC = paint(aCol, aLayer, aFW.x);
}`;
const TRI_VS = COMMON + `
layout(location=0) in vec2 aPos; layout(location=1) in vec4 aCol; layout(location=2) in uint aLayer; layout(location=3) in vec2 aFW;
void main() {
  if (!shown(aLayer)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  gl_Position = vec4((aPos - uCam) * uScale / uHalf, 0.0, 1.0); vC = paint(aCol, aLayer, aFW.x);
}`;
const FS = `#version 300 es
precision highp float; in vec4 vC; out vec4 o; void main() { o = vec4(vC.rgb * vC.a, vC.a); }`;

const CAPH = 72; // Arial'de 100 px yazının büyük harf yüksekliği
export type Rgb = [number, number, number];
export class View {
  cam: Pt = [0, 0];
  /** CSS pikseli / çizim birimi */
  scale = 1;
  bg: Rgb = [255, 255, 255];
  overlay: ((c: CanvasRenderingContext2D) => void) | null = null;
  onChange: (() => void) | null = null;
  vis = new Uint8Array(0);
  private gl: WebGL2RenderingContext;
  private ctx: CanvasRenderingContext2D;
  private progs: { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> }[];
  private lineBuf: WebGLBuffer; private triBuf: WebGLBuffer; private tex: WebGLTexture;
  private vao: WebGLVertexArrayObject[];
  private scene: Scene | null = null;
  private lines = new WeakMap<SceneText, { lines: string[]; widths: number[]; font: string }>();
  private raf = 0;
  w = 1; h = 1;

  constructor(private glCanvas: HTMLCanvasElement, private top: HTMLCanvasElement) {
    const gl = glCanvas.getContext('webgl2', { antialias: true, alpha: false, preserveDrawingBuffer: false });
    if (!gl) throw new Error('WEBGL');
    this.gl = gl; this.ctx = top.getContext('2d')!;
    const make = (vs: string) => {
      const p = gl.createProgram()!;
      for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, FS]] as const) { const sh = gl.createShader(t)!; gl.shaderSource(sh, s); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) ?? 'shader'); gl.attachShader(p, sh); }
      gl.linkProgram(p);
      const u: Record<string, WebGLUniformLocation | null> = {};
      for (const n of ['uCam', 'uHalf', 'uScale', 'uBg', 'uFg', 'uVis', 'uLight', 'uPx']) u[n] = gl.getUniformLocation(p, n);
      return { p, u };
    };
    this.progs = [make(LINE_VS), make(TRI_VS)];
    this.lineBuf = gl.createBuffer()!; this.triBuf = gl.createBuffer()!; this.tex = gl.createTexture()!;
    this.vao = [gl.createVertexArray()!, gl.createVertexArray()!];
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    new ResizeObserver(() => this.resize()).observe(glCanvas);
  }

  private resize() {
    const r = this.glCanvas.getBoundingClientRect(), k = devicePixelRatio || 1;
    if (!r.width || !r.height) return;
    const first = this.w === 1;
    this.w = r.width; this.h = r.height;
    for (const c of [this.glCanvas, this.top]) { c.width = Math.round(r.width * k); c.height = Math.round(r.height * k); }
    if (first && this.scene) this.fit(); else this.render(); // boyut değişince tuval silinir: aynı karede çiz
  }

  load(s: Scene) {
    const gl = this.gl;
    this.scene = s; this.vis = Uint8Array.from(s.layers, l => (l.on ? 255 : 0));
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuf); gl.bufferData(gl.ARRAY_BUFFER, s.lines, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.triBuf); gl.bufferData(gl.ARRAY_BUFFER, s.tris, gl.STATIC_DRAW);
    this.layersChanged(); this.fit();
  }
  layersChanged() {
    const gl = this.gl, h = Math.max(1, Math.ceil(this.vis.length / 1024)), d = new Uint8Array(1024 * h); d.set(this.vis);
    gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1024, h, 0, gl.RED, gl.UNSIGNED_BYTE, d);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    this.draw();
  }
  fit(box?: [number, number, number, number]) {
    if (!this.scene) return;
    const [a, b, c, d] = box ?? this.scene.bounds;
    const foot = Math.min(100, this.h * 0.2); // alttaki araç çubuğunun payı
    this.scale = Math.min(this.w / ((c - a) || 1), (this.h - foot) / ((d - b) || 1)) * 0.92;
    this.cam = [(a + c) / 2, (b + d) / 2 - foot / 2 / this.scale];
    this.draw();
  }
  toWorld(x: number, y: number): Pt { return [this.cam[0] + (x - this.w / 2) / this.scale, this.cam[1] - (y - this.h / 2) / this.scale]; }
  toScreen(p: Pt): Pt { return [(p[0] - this.cam[0]) * this.scale + this.w / 2, this.h / 2 - (p[1] - this.cam[1]) * this.scale]; }
  zoom(x: number, y: number, k: number) {
    const p = this.toWorld(x, y), s = this.scene, span = s ? Math.max(s.bounds[2] - s.bounds[0], s.bounds[3] - s.bounds[1]) || 1 : 1;
    this.scale = Math.min(1e6 / span * 10, Math.max(20 / span, this.scale * k));
    const q = this.toWorld(x, y);
    this.cam = [this.cam[0] + p[0] - q[0], this.cam[1] + p[1] - q[1]];
    this.draw();
  }
  pan(dx: number, dy: number) { this.cam = [this.cam[0] - dx / this.scale, this.cam[1] + dy / this.scale]; this.draw(); }
  draw() { if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.render(); }); }

  private get light() { return this.bg[0] * 0.3 + this.bg[1] * 0.59 + this.bg[2] * 0.11 > 127; }
  private css(rgb: number, flag: number): string {
    if (flag === 1) return this.light ? '#111' : '#fff';
    let c = [rgb >> 16, (rgb >> 8) & 255, rgb & 255];
    const l = (c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114) / 255;
    if (this.light && l > 0.5) c = c.map(v => v * 0.5 / l);
    if (!this.light && l < 0.22) c = c.map(v => v * 0.7 + 76);
    return `rgb(${c.map(Math.round).join()})`;
  }

  render() {
    const gl = this.gl, s = this.scene, k = devicePixelRatio || 1;
    gl.viewport(0, 0, this.glCanvas.width, this.glCanvas.height);
    gl.clearColor(this.bg[0] / 255, this.bg[1] / 255, this.bg[2] / 255, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    if (s) {
      const fg = this.light ? 0.067 : 1;
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      for (const { p, u } of this.progs) {
        gl.useProgram(p);
        gl.uniform2f(u.uCam, this.cam[0], this.cam[1]); gl.uniform2f(u.uHalf, this.w / 2, this.h / 2); gl.uniform1f(u.uScale, this.scale);
        gl.uniform3f(u.uBg, this.bg[0] / 255, this.bg[1] / 255, this.bg[2] / 255); gl.uniform3f(u.uFg, fg, fg, fg); gl.uniform1i(u.uVis, 0); gl.uniform1i(u.uLight, this.light ? 1 : 0);
        if (u.uPx) gl.uniform1f(u.uPx, Math.max(1, 1.25 / Math.sqrt(k)));
      }
      const attr = (tri: boolean, at: number) => {
        const st = tri ? 16 : 24, o = at * st, n = tri ? 2 : 4, c = tri ? 8 : 16;
        gl.vertexAttribPointer(0, n, gl.FLOAT, false, st, o); gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, st, o + c);
        gl.vertexAttribIPointer(2, 1, gl.UNSIGNED_SHORT, st, o + c + 4); gl.vertexAttribPointer(3, 2, gl.UNSIGNED_BYTE, false, st, o + c + 6);
        for (let i = 0; i < 4; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribDivisor(i, tri ? 0 : 1); }
      };
      let mode = -1;
      for (const r of s.runs) {
        const m = r.tri ? 1 : 0;
        if (m !== mode) { mode = m; gl.useProgram(this.progs[m].p); gl.bindVertexArray(this.vao[m]); gl.bindBuffer(gl.ARRAY_BUFFER, m ? this.triBuf : this.lineBuf); }
        attr(r.tri, r.start);
        if (r.tri) gl.drawArrays(gl.TRIANGLES, 0, r.count); else gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, r.count);
      }
      gl.bindVertexArray(null);
    }
    const c = this.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, this.top.width, this.top.height);
    if (s) this.texts(s, k);
    c.setTransform(k, 0, 0, k, 0, 0); c.globalAlpha = 1;
    this.overlay?.(c);
    this.onChange?.();
  }

  private prepare(t: SceneText) {
    const c = this.ctx, serif = /times|roman|romant|serif/i.test(t.font), shx = !/\.(ttf|otf|ttc)$/i.test(t.font);
    // SHX yazı tipleri tarayıcıda yok; oranı en yakın dar yazı tipiyle gösterilir.
    const font = `100px ${serif ? '"Times New Roman", serif' : shx || /narrow/i.test(t.font) ? '"Arial Narrow", "Barlow Semi Condensed", Arial, sans-serif' : 'Arial, Helvetica, sans-serif'}`;
    c.font = font;
    let lines = t.lines;
    if (t.wrap > 0) {
      const max = t.wrap * CAPH * 1.02;
      lines = lines.flatMap(l => {
        const out: string[] = []; let cur = '';
        for (const w of l.split(' ')) { const n = cur ? cur + ' ' + w : w; if (cur && c.measureText(n).width > max) { out.push(cur); cur = w; } else cur = n; }
        out.push(cur); return out;
      });
    }
    const r = { lines, widths: lines.map(l => c.measureText(l).width), font };
    this.lines.set(t, r);
    return r;
  }

  private texts(s: Scene, k: number) {
    const c = this.ctx, S = this.scale * k, W = this.top.width, H = this.top.height;
    c.textBaseline = 'alphabetic'; c.textAlign = 'left';
    let font = '';
    for (const t of s.texts) {
      if (!this.vis[t.layer]) continue;
      const m = t.m, px = Math.hypot(m[2], m[3]) * S;
      if (px < 2.5 * k) continue;
      const X = (m[4] - this.cam[0]) * S + W / 2, Y = H / 2 - (m[5] - this.cam[1]) * S;
      const p = this.lines.get(t) ?? this.prepare(t);
      // Kaba görünürlük: yazının her yöne en fazla uzanabileceği mesafe.
      const wide = Math.max(...p.widths, 1) / CAPH * Math.hypot(m[0], m[1]) * S, reach = wide + p.lines.length * t.gap * px + px;
      if (X < -reach || X > W + reach || Y < -reach || Y > H + reach) continue;
      if (p.font !== font) c.font = font = p.font;
      c.fillStyle = this.css(t.rgb, t.flag);
      // Satırlar 100 px yazıda dizilir; DXF yüksekliği büyük harf yüksekliğidir.
      const cap = CAPH, tall = (p.lines.length - 1) * t.gap * cap;
      const y0 = t.v === 3 ? cap : t.v === 2 ? (cap - tall) / 2 : t.v === 1 ? -tall : 0;
      const step = t.gap * cap;
      p.lines.forEach((l, i) => {
        if (!l.trim()) return;
        const w = p.widths[i], fit = t.fit ? t.fit * cap / w : 1, x = t.h === 1 ? -w / 2 : t.h === 2 ? -w : 0;
        const q = S / cap;
        c.setTransform(m[0] * q * fit, -m[1] * q * fit, -m[2] * q, m[3] * q, X, Y);
        c.fillText(l, x, y0 + i * step);
      });
    }
  }
}
