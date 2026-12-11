<!-- Lens light INSIDE a pane of glass that the browser blurs (sheets, the search, now playing,
     the phone's sidebar): the dust drawn again as out of focus lens discs, above the pane's
     frost and under its text. The browser's blur reads only what is behind the pane, never
     its own children, so this layer can move freely without making it flicker, while the
     canvas behind stands still (glassGL.hold).

     It is the shader's bokeh (gl.ts, BOKEH_FS) on a small canvas of its own: seven blades, a
     bright thin rim, polishing rings, lens dust, a magenta or green fringe by which side of
     the focus a speck is on, cat's eyes toward the screen's corners, and two layers (near,
     sharper; far, larger and much softer). Toward the pane's edge the light is smeared into a
     spectrum, as the glass's own colour split does to it in the shader's panes.

     The layers, top to bottom: text, this, the pane's frost, the still canvas, the page. -->
<script lang="ts">
  import { onMount } from "svelte";
  import { dustNow, splitNow, falloffNow } from "./glass.svelte";
  let cv: HTMLCanvasElement;

  const MAX = 64;
  const VS = `#version 300 es
uniform vec2 uRes;            // this canvas, device px
uniform vec2 uOrigin;         // its top left on the screen, device px
uniform vec4 uSpeck[${MAX}];  // screen x, y, radius (device px), brightness (negative: far)
out vec2 vP;                  // device px on the screen
flat out vec4 vS;
flat out vec2 vD;
flat out float vFar;
float h11(float x) { return fract(sin(x * 91.3458) * 47453.5453); }
void main() {
  vec4 s = uSpeck[gl_InstanceID];
  float far = s.w < 0.0 ? 1.0 : 0.0;
  float depth = h11(float(gl_InstanceID) + 0.5);
  float seed = h11(float(gl_InstanceID) * 3.17 + 1.3);
  float R = s.z * (far > 0.5 ? mix(2.2, 3.6, depth) : mix(1.5, 3.0, depth * depth));
  vec2 corner = vec2((gl_VertexID & 1) == 0 ? -1.0 : 1.0, (gl_VertexID & 2) == 0 ? -1.0 : 1.0);
  vec2 p = s.xy + corner * (R * 1.6 + 30.0);
  vP = p;
  vS = vec4(s.xy, R, abs(s.w) * pow(s.z * 1.5 / max(R, 1.0), 0.9));
  vD = vec2(depth, seed);
  vFar = far;
  vec2 q = p - uOrigin;
  gl_Position = vec4(q.x / uRes.x * 2.0 - 1.0, 1.0 - q.y / uRes.y * 2.0, 0.0, 1.0);
}`;
  const FS = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform vec2 uOrigin;
uniform vec2 uScreen;         // the window, device px
uniform float uDpr;
uniform float uRadius;        // the pane's corner radius, device px
uniform float uSplit;         // device px of spectral smear at the pane's very edge
uniform float uFalloff;       // device px from the rim over which it fades
in vec2 vP;
flat in vec4 vS;
flat in vec2 vD;
flat in float vFar;
out vec4 outColor;
const float PI = 3.14159265;
float hash2(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y);
}
float aperture(vec2 q, float R, float seed, float softK) {
  float seg = 2.0 * PI / 7.0;
  float a = mod(atan(q.y, q.x) + 0.35, seg) - seg * 0.5;
  float rr = R * mix(1.0, cos(seg * 0.5) / cos(a), 0.32);
  float d = length(q);
  float soft = max(1.2 * uDpr, rr * softK);
  float body = 1.0 - smoothstep(rr - soft, rr + soft * 0.5, d);
  float x = d / rr;
  float rim = smoothstep(0.78, 0.97, x) * (1.0 - smoothstep(0.97, 1.02, x));
  float rings = 1.0 + 0.07 * sin(x * 38.0 + seed * 6.28) * smoothstep(0.15, 0.6, x);
  vec2 u = q / rr;
  float dust = 1.0 - 0.22 * smoothstep(0.62, 0.9, vnoise(u * 3.1 + 7.0)) - 0.12 * smoothstep(0.7, 0.95, vnoise(u * 7.3 + 2.0));
  float fill = (0.62 + 0.25 * x * x) * rings * dust;
  float halo = (1.0 - smoothstep(rr, rr * 1.25, d)) * 0.06;
  return body * (fill + 0.85 * rim * (1.0 - softK)) + halo;
}
// One disc in three colours: lateral split toward the screen's corners, longitudinal by depth.
vec3 disc(vec2 p, vec2 c, float R, float depth, float seed, float softK) {
  vec2 v = (c - uScreen * 0.5) / (length(uScreen) * 0.5);
  float k = 0.05;
  float lon = 0.018 * (depth < 0.5 ? 1.0 : -1.0);
  vec3 col = vec3(
    aperture(p - (c + v * R * k * 1.6), R * (1.0 + lon), seed, softK),
    aperture(p - c, R * (1.0 - lon), seed, softK),
    aperture(p - (c - v * R * k * 1.6), R * (1.0 + lon * 1.4), seed, softK));
  vec2 eye = c - v * R * 0.9;
  col *= 1.0 - smoothstep(R * 1.12 - 1.5 * uDpr, R * 1.12 + 1.5 * uDpr, length(p - eye));
  return col;
}
void main() {
  vec2 local = vP - uOrigin;
  // The pane's rounded rectangle: outside it, nothing; near its edge, the spectrum.
  vec2 h = uRes * 0.5;
  vec2 rel = local - h;
  float r = min(uRadius, min(h.x, h.y));
  vec2 q = abs(rel) - (h - vec2(r));
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  if (d > 0.5) discard;
  vec2 g = (q.x > 0.0 && q.y > 0.0) ? normalize(q) : (q.x > q.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0));
  vec2 n = g * sign(rel + 1e-4);
  float rimK = 1.0 - smoothstep(0.0, min(uFalloff, min(h.x, h.y) * 0.95), -d);
  rimK *= rimK;
  vec2 fromMid = rel / max(h, vec2(1.0));
  vec2 o = fromMid * uSplit * 0.55 + n * uSplit * 1.6 * rimK;

  float softK = vFar > 0.5 ? 0.75 : 0.05;
  vec3 col = vec3(0.0), wsum = vec3(0.0);
  for (int i = 0; i < 5; i++) {
    float t = float(i) / 2.0 - 1.0;
    vec3 w = vec3(smoothstep(-0.35, 1.0, t), 1.0 - abs(t) * 0.8, smoothstep(-0.35, 1.0, -t));
    col += disc(vP - o * t, vS.xy, vS.z, vD.x, vD.y, softK) * w;
    wsum += w;
  }
  col /= wsum;
  col *= vec3(1.0, 0.93, 0.82) * vS.w * (vFar > 0.5 ? 0.28 : 0.5);
  col *= 1.0 - smoothstep(-0.5, 0.5, d);
  // Light only adds: alpha follows the brightest channel, so it brightens what is under it.
  outColor = vec4(col, max(col.r, max(col.g, col.b)));
}`;

  onMount(() => {
    let gl!: WebGL2RenderingContext;
    let draw: ((t: number) => void) | null = null;
    let raf = 0, last = 0;
    const init = () => {
    const ctx = cv.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false });
    if (!ctx) return;
    gl = ctx;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.warn("[lens light]", gl.getShaderInfoLog(s));
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    gl.useProgram(prog);
    const U = (n: string) => gl.getUniformLocation(prog, n);
    const uRes = U("uRes"), uOrigin = U("uOrigin"), uSpeck = U("uSpeck"), uScreen = U("uScreen");
    const uDpr = U("uDpr"), uRadius = U("uRadius"), uSplit = U("uSplit"), uFalloff = U("uFalloff");
    gl.bindVertexArray(gl.createVertexArray());
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    const data = new Float32Array(MAX * 4);
    // The pane's own corners, so the smear follows its edge.
    const radius = parseFloat(getComputedStyle(cv.parentElement!).borderTopLeftRadius) || 0;
    // The blur below spreads a few px; it stops at the pane's own edge.
    cv.style.clipPath = `inset(0 round ${radius}px)`;

    draw = (t: number) => {
      if (gl.isContextLost()) return;
      if (t - last < 1000 / 30) return;
      last = t;
      const box = cv.getBoundingClientRect();
      // Off screen (the phone's drawer while it is shut): nothing to draw.
      if (box.right <= 0 || box.left >= innerWidth || box.bottom <= 0 || box.top >= innerHeight) return;
      const dpr = Math.min(devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(box.width * dpr)), h = Math.max(1, Math.round(box.height * dpr));
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const list = dustNow();
      const n = Math.min(MAX, list.length);
      if (!n) return;
      for (let i = 0; i < n; i++) {
        const m = list[i];
        data.set([m.x * dpr, m.y * dpr, m.r * dpr, m.far ? -m.a : m.a], i * 4);
      }
      gl.uniform2f(uRes, w, h);
      gl.uniform2f(uOrigin, box.left * dpr, box.top * dpr);
      gl.uniform2f(uScreen, innerWidth * dpr, innerHeight * dpr);
      gl.uniform1f(uDpr, dpr);
      gl.uniform1f(uRadius, radius * dpr);
      gl.uniform1f(uSplit, splitNow() * dpr);
      gl.uniform1f(uFalloff, falloffNow() * dpr);
      gl.uniform4fv(uSpeck, data);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    };
    };
    init();
    const frame = (t: number) => { raf = requestAnimationFrame(frame); draw?.(t); };
    // A tab left in the background can lose its graphics memory: set up again when it is back.
    const lost = (e: Event) => { e.preventDefault(); draw = null; };
    const back = () => init();
    cv.addEventListener("webglcontextlost", lost);
    cv.addEventListener("webglcontextrestored", back);
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      cv.removeEventListener("webglcontextlost", lost);
      cv.removeEventListener("webglcontextrestored", back);
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
    };
  });
</script>

<canvas class="lens-light" bind:this={cv} aria-hidden="true"></canvas>

<style>
  /* Above the pane's frost (the pane is its own stacking context, so -1 is still inside it)
     and under everything the pane holds. */
  .lens-light {
    position: absolute; inset: 0; width: 100%; height: 100%; z-index: -1;
    border-radius: inherit; pointer-events: none;
    /* Seen through a frost of its own (text, blur, this light, the pane's blur, the page): a
       plain filter on this canvas's picture, which reads nothing behind it, so it cannot
       flicker. The shape, rim and fringes stay, out of focus. */
    filter: blur(2.5px);
  }
  @media (prefers-reduced-transparency: reduce) { .lens-light { display: none; } }
</style>
