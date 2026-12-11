/* The glass's backdrop, drawn.
 *
 * One WebGL2 canvas behind the interface. It does exactly two things a stylesheet cannot
 * do without flickering:
 *
 *   1. BLUR what is behind each pane of glass (the song's artwork and the drifting
 *      particles), and
 *   2. SPLIT that blurred picture into its red, green and blue at the pane's rim: the
 *      chromatic aberration of a real glass edge.
 *
 * Everything else about a pane is CSS and stays CSS: its film, its 1.5px edge line, its
 * shadow, its radius. So a pane looks the same with or without this canvas apart from the
 * blur and the split, and nothing switches on late.
 *
 * WHY NOT backdrop-filter. A backdrop-filter re-reads the screen under a pane whenever
 * anything inside the pane repaints; every hover is a repaint, and on some GPUs that read
 * picks up the pane's own previous output, giving a hard-edged patch that flickers. Here the
 * blur is computed from the picture itself, never from the screen, so a hover cannot change
 * it: the DOM is not in the picture at all.
 *
 * COST. The ground is drawn at a quarter of the resolution and only when it changes (a new
 * song, a cross fade). The blur runs at an eighth of the resolution and only when the ground
 * or the particles change. Each frame then costs one bilinear tap per screen pixel plus the
 * pixels of the panes themselves, and an idle app draws nothing at all.
 *
 * Coordinates: "device px" are canvas pixels, origin top left.
 */

export interface PaneInfo {
  x: number; y: number; w: number; h: number;
  /** Corner radius, device px. */
  r: number;
  /** 0..1: the pane's opacity, ancestors included. */
  a: number;
  /** The lens light shows through it (big panes; not the search pill, set with data-clear). */
  dust?: boolean;
  /** How deep in glass it sits: 0 for the bars, 1 for a card on a page, 2 for a card in a
   *  card. Each step blurs the lens light under it further, so glass stacks. */
  depth?: number;
}

/** One particle: position and radius in device px, and its brightness 0..1. */
/** far: the second, deeper layer of dust, larger and much softer (lens mode). */
export interface Speck { x: number; y: number; r: number; a: number; far?: boolean }

export interface GroundSpec { url: string | null; hue: number | null }

export const MAX_PANES = 32;
export const MAX_SPECKS = 144;

const FULL_VS = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

// ── the ground: artwork (or a hue wash), blurred and graded, into a quarter size texture ──
const GROUND_FS = `#version 300 es
precision highp float;
uniform vec2 uSize;            // the texture being drawn
uniform vec2 uRes;             // the canvas
uniform float uMix;
uniform sampler2D uTex0;
uniform sampler2D uTex1;
uniform vec2 uImg[2];
uniform float uSc[2];
uniform float uLod[2];
uniform float uKind[2];        // 0 nothing, 1 picture, 2 hue wash
uniform float uHue[2];
out vec4 outColor;

vec3 hsl2rgb(float h, float s, float l) {
  vec3 k = mod(vec3(0.0, 8.0, 4.0) + h * 12.0, 12.0);
  float a = s * min(l, 1.0 - l);
  return l - a * max(min(min(k - 3.0, 9.0 - k), 1.0), -1.0);
}
vec3 blurTex(sampler2D t, vec2 uv, vec2 texel, float lod) {
  vec3 s = vec3(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    float w = (x == 0 ? 2.0 : 1.0) * (y == 0 ? 2.0 : 1.0);
    s += w * textureLod(t, uv + vec2(float(x), float(y)) * texel * 1.15, lod).rgb;
  }
  return s / 16.0;
}
// Where the picture may show: the top of the screen, away from the sidebar. Two fades
// multiplied, eased so neither ends on a visible line: down from the top, and in from the
// left edge where the sidebar sits. The CSS ground masks .art with the same two.
float reach(vec2 uv) {
  float down = 1.0 - smoothstep(0.0, 0.62, uv.y);
  float side = smoothstep(0.04, 0.42, uv.x);
  return down * down * side;
}
vec3 washAt(float hue, vec2 uv) {
  float h = hue / 360.0;
  vec3 c = vec3(0.0);
  float d1 = length((uv - vec2(0.22, 0.18)) / vec2(0.70, 0.60));
  c = mix(c, hsl2rgb(h, 0.85, 0.42), 0.55 * (1.0 - clamp(d1 / 0.7, 0.0, 1.0)));
  float d2 = length((uv - vec2(0.82, 0.78)) / vec2(0.60, 0.55));
  c = mix(c, hsl2rgb(fract(h + 50.0 / 360.0), 0.80, 0.36), 0.42 * (1.0 - clamp(d2 / 0.7, 0.0, 1.0)));
  return c;
}
vec3 wash(float hue, vec2 uv) {
  return washAt(hue, uv) * reach(uv) * 0.25;
}
vec3 picture(sampler2D t, int k, vec2 p) {
  vec2 img = uImg[k];
  vec2 uv = (p - uRes * 0.5) / (img * uSc[k]) + 0.5;
  vec3 c = blurTex(t, uv, exp2(uLod[k]) / img, uLod[k]);
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  return clamp(mix(vec3(l), c, 1.5) * 0.5, 0.0, 1.0) * reach(p / uRes);   // the CSS ground's grading
}
vec3 layer0(vec2 p, vec2 uv) {
  if (uKind[0] > 1.5) return wash(uHue[0], uv);
  if (uKind[0] > 0.5) return picture(uTex0, 0, p);
  return vec3(0.0);
}
vec3 layer1(vec2 p, vec2 uv) {
  if (uKind[1] > 1.5) return wash(uHue[1], uv);
  if (uKind[1] > 0.5) return picture(uTex1, 1, p);
  return vec3(0.0);
}
void main() {
  vec2 p = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y) * (uRes / uSize);
  vec2 uv = p / uRes;
  vec3 c;
  if (uMix < 0.001) c = layer0(p, uv);
  else if (uMix > 0.999) c = layer1(p, uv);
  else c = mix(layer0(p, uv), layer1(p, uv), uMix);
  // The veil: a little darkness at the edges and, eased in, toward the bottom.
  float v1 = smoothstep(0.4, 1.0, length((uv - vec2(0.5, 0.0)) / vec2(1.2, 0.9))) * 0.5;
  float v2 = pow(smoothstep(0.5, 1.0, uv.y), 1.3) * 0.55;
  outColor = vec4(c * (1.0 - v1) * (1.0 - v2), 1.0);
}`;

// ── the particles, as soft discs, added into their own quarter size texture ──
const SPECK_VS = `#version 300 es
uniform vec2 uSize;
uniform vec4 uSpeck[${MAX_SPECKS}];   // x, y, radius (texture px, origin top left), brightness
out vec2 vLocal;
out float vA;
void main() {
  vec4 s = uSpeck[gl_InstanceID];
  vec2 corner = vec2((gl_VertexID & 1) == 0 ? -1.0 : 1.0, (gl_VertexID & 2) == 0 ? -1.0 : 1.0);
  vLocal = corner;
  vA = s.w;
  vec2 px = s.xy + corner * s.z;
  gl_Position = vec4(px.x / uSize.x * 2.0 - 1.0, 1.0 - px.y / uSize.y * 2.0, 0.0, 1.0);
}`;
const SPECK_FS = `#version 300 es
precision highp float;
in vec2 vLocal;
in float vA;
out vec4 outColor;
void main() {
  float f = clamp(1.0 - length(vLocal), 0.0, 1.0);
  f *= f;
  outColor = vec4(vec3(f * vA), 1.0);
}`;

// ── the blur behind the panes: dual Kawase (Bjørge, "Bandwidth-efficient rendering",
// SIGGRAPH 2015; what KWin blurs windows with). Halve the picture three times with a five tap
// filter, then double it back with an eight tap one: a wide, smooth, near gaussian blur for a
// handful of taps a pixel. Only the ground goes in, so it is redone only when the ground
// changes (a new song, a cross fade); the dust is its own layer under the glass (BOKEH_FS).
const KDOWN_FS = `#version 300 es
precision highp float;
uniform vec2 uSize;            // the target
uniform float uOff;
uniform sampler2D uSrc;
out vec4 outColor;
void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  vec2 h = uOff * 0.5 / uSize;
  vec3 c = texture(uSrc, uv).rgb * 4.0
         + texture(uSrc, uv - h).rgb + texture(uSrc, uv + h).rgb
         + texture(uSrc, uv + vec2(h.x, -h.y)).rgb + texture(uSrc, uv - vec2(h.x, -h.y)).rgb;
  outColor = vec4(c / 8.0, 1.0);
}`;
const KUP_FS = `#version 300 es
precision highp float;
uniform vec2 uSize;
uniform float uOff;
uniform sampler2D uSrc;
out vec4 outColor;
void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  vec2 h = uOff * 0.5 / uSize;
  vec3 c = texture(uSrc, uv + vec2(-h.x * 2.0, 0.0)).rgb + texture(uSrc, uv + vec2(h.x * 2.0, 0.0)).rgb
         + texture(uSrc, uv + vec2(0.0, h.y * 2.0)).rgb + texture(uSrc, uv + vec2(0.0, -h.y * 2.0)).rgb
         + (texture(uSrc, uv + vec2(-h.x, h.y)).rgb + texture(uSrc, uv + vec2(h.x, h.y)).rgb
          + texture(uSrc, uv + vec2(h.x, -h.y)).rgb + texture(uSrc, uv + vec2(-h.x, -h.y)).rgb) * 2.0;
  outColor = vec4(c / 12.0, 1.0);
}`;

// ── the screen: the ground everywhere ──
const FINAL_FS = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform sampler2D uGround;
out vec4 outColor;
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
void main() {
  vec3 c = texture(uGround, gl_FragCoord.xy / uRes).rgb;
  // Static triangular noise of one level: stops a smooth dark gradient banding, and being
  // a function of the pixel alone it never moves.
  c += (hash(gl_FragCoord.xy) + hash(gl_FragCoord.xy + 17.31) - 1.0) / 255.0;
  outColor = vec4(c, 1.0);
}`;

// ── the panes: the blurred picture, split at the rim, drawn only over each pane ──
const PANE_VS = `#version 300 es
uniform vec2 uRes;
uniform vec4 uRect[${MAX_PANES}];
flat out int vI;
void main() {
  vec4 R = uRect[gl_InstanceID];
  vec2 corner = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1));
  vec2 p = R.xy - 2.0 + corner * (R.zw + 4.0);
  vI = gl_InstanceID;
  gl_Position = vec4(p.x / uRes.x * 2.0 - 1.0, 1.0 - p.y / uRes.y * 2.0, 0.0, 1.0);
}`;
const PANE_FS = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uDpr;
uniform float uSplit;          // css px of red to blue separation at the very edge
uniform float uNative;         // 1: the browser blurs (backdrop-filter); hand it the sharp picture
uniform float uGrain;          // grain strength, from the Dither dial
uniform float uFalloff;        // css px from the rim over which the split fades out
uniform sampler2D uBlur;
uniform sampler2D uGround;
uniform sampler2D uSpecks;
uniform vec4 uRect[${MAX_PANES}];
uniform vec4 uInfo[${MAX_PANES}];   // radius, opacity, how much dust shows through, depth
flat in int vI;
out vec4 outColor;
// The lens light seen through this much glass: two rings of taps around the point, as wide
// as the glass is deep, so a card shows it softer than a bar does and a card in a card
// softer still.
vec3 specksThrough(vec2 uv, float px) {
  vec2 s = vec2(px) / uRes;
  vec3 c = texture(uSpecks, uv).rgb * 0.22;
  for (int i = 0; i < 6; i++) {
    float a = float(i) * 1.047198 + 0.3;
    c += texture(uSpecks, uv + vec2(cos(a), sin(a)) * s * 0.75).rgb * 0.13;
  }
  return c;
}
void main() {
  vec4 R = uRect[vI];
  vec2 h = R.zw * 0.5;
  vec2 c = R.xy + h;
  float r = min(uInfo[vI].x, min(h.x, h.y));
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 rel = p - c;
  vec2 q = abs(rel) - (h - vec2(r));
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  float cover = 1.0 - smoothstep(-0.5, 0.5, d);
  if (cover <= 0.0) discard;

  // Outward, from the shape itself: along the corner's radius on a corner, straight out on
  // a side. Screen space has y down; the texture has y up.
  vec2 g = (q.x > 0.0 && q.y > 0.0) ? normalize(q) : (q.x > q.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0));
  vec2 n = g * sign(rel + 1e-4);
  // The push flips at the pane's middle line (each half pushes toward its own edge), so it
  // must be gone by then: the falloff never reaches past half the short side, or a short
  // pane like the tab bar shows a seam along its middle.
  float rim = 1.0 - smoothstep(0.0, min(uFalloff * uDpr, min(h.x, h.y) * 0.95), -d);
  rim *= rim;
  vec2 off = vec2(n.x, -n.y) * (uSplit * uDpr * rim) / uRes;
  vec2 uv = gl_FragCoord.xy / uRes;

  if (uNative > 0.5) {
    // The particles only exist under glass, exactly as the 2D dust did: drawn here, sharp,
    // they are what the pane's backdrop-filter finds and blurs. Split at the rim here too,
    // and twice as far, because the browser's blur then softens the fringe the way a lens
    // does; on the plain picture it would be gone under the blur.
    vec2 o = off * 2.0;
    vec3 sr = texture(uGround, uv + o).rgb + texture(uSpecks, uv + o).rgb;
    vec3 sg = texture(uGround, uv).rgb + texture(uSpecks, uv).rgb;
    vec3 sb = texture(uGround, uv - o).rgb + texture(uSpecks, uv - o).rgb;
    outColor = vec4(min(vec3(sr.r, sg.g, sb.b), vec3(1.0)), cover * uInfo[vI].y);
    return;
  }

  // The split is a lens's, not only a rim's: light is bent more the further it is from the
  // middle of the pane, and most of all at the rim. Seven taps along that line, each one
  // weighted into red, green or blue by where it falls, so the fringe is a smeared spectrum
  // (red, then yellow, green, cyan, blue) rather than three shifted copies.
  vec2 fromMid = rel / max(h, vec2(1.0));
  vec2 lens = vec2(fromMid.x, -fromMid.y) * (uSplit * uDpr * 0.55) / uRes;
  vec2 o = lens + off * 1.6;
  vec3 col = vec3(0.0), wsum = vec3(0.0);
  for (int i = 0; i < 7; i++) {
    float t = float(i) / 3.0 - 1.0;              // -1 .. 1
    vec3 w = vec3(smoothstep(-0.35, 1.0, t), 1.0 - abs(t) * 0.8, smoothstep(-0.35, 1.0, -t));
    col += texture(uBlur, uv + o * t).rgb * w;
    wsum += w;
  }
  col /= wsum;
  // The lens light, through the same split (five taps, smeared into a spectrum) and as much
  // frost as the glass is deep.
  float depth = uInfo[vI].w;
  float through = (7.0 + 8.0 * depth) * uDpr;
  vec3 lit = vec3(0.0), lw = vec3(0.0);
  for (int i = 0; i < 5; i++) {
    float t = float(i) / 2.0 - 1.0;
    vec3 w = vec3(smoothstep(-0.35, 1.0, t), 1.0 - abs(t) * 0.8, smoothstep(-0.35, 1.0, -t));
    lit += specksThrough(uv + o * t, through) * w;
    lw += w;
  }
  col += lit / lw * uInfo[vI].z * pow(0.8, depth);
  // Grain, the frost in the glass: one value per css pixel, mostly brightness with a little
  // colour in it, triangular so it has no hard floor. Fixed to the screen, so it never crawls,
  // and it doubles as the dither that stops the wide blur's dark ramps from banding.
  vec2 fp = floor(gl_FragCoord.xy / max(1.0, floor(uDpr + 0.25)));
  vec3 q3 = fract(vec3(fp.xyx) * 0.1031); q3 += dot(q3, q3.yzx + 33.33);
  float n1 = fract((q3.x + q3.y) * q3.z);
  vec3 q4 = fract(vec3(fp.yxy + 41.7) * 0.1031); q4 += dot(q4, q4.yzx + 19.19);
  float n2 = fract((q4.x + q4.y) * q4.z);
  vec3 chroma = fract(vec3(n1 * 7.13, n2 * 3.71, (n1 + n2) * 5.37)) - 0.5;
  float lum = n1 + n2 - 1.0;
  // Darker glass shows grain more, as film does in the shadows.
  float shade = 1.15 - dot(col, vec3(0.3, 0.55, 0.15));
  col += (vec3(lum) + chroma * 0.35) * uGrain * shade + (n1 - 0.5) / 255.0;
  outColor = vec4(col, cover * uInfo[vI].y);
}`;

// ── the dust behind glass, as an out of focus lens draws it ──
//
// Each speck is a disc of light, not a blurred dot: what a camera makes of a point that is
// out of focus. The disc takes the aperture's shape (seven blades, rounded), is brighter at
// its rim than in its middle, splits into red, green and blue a little (red outward, blue
// inward, more toward the edges of the screen) and is clipped into a cat's eye toward the
// screen's edges, where a real lens's barrel cuts the light off. Drawn only where a pane is,
// added on top of the blurred ground: through the glass the dust is out of focus, and
// outside it there is none. Each disc is a small quad, so this costs the discs' own pixels.
const BOKEH_VS = `#version 300 es
uniform vec2 uRes;
uniform float uGrow;
uniform vec4 uSpeck[${MAX_SPECKS}];   // x, y, radius in device px, brightness (negative: far layer)
out vec2 vP;
flat out vec4 vS;
flat out vec2 vD;
flat out float vFar;                       // depth (0 near the focus, 1 far from it), a seed
float h11(float x) { return fract(sin(x * 91.3458) * 47453.5453); }
void main() {
  vec4 s = uSpeck[gl_InstanceID];
  // Each speck sits at its own distance from the focal plane, kept for its whole life (the
  // instance number is its identity). The further out of focus, the larger the disc and the
  // fainter: the same light spread over more area, which is what makes real bokeh read as
  // depth rather than as a field of equal bubbles.
  float depth = h11(float(gl_InstanceID) + 0.5);
  float seed = h11(float(gl_InstanceID) * 3.17 + 1.3);
  float far = s.w < 0.0 ? 1.0 : 0.0;
  s.w = abs(s.w);
  // The far layer is further out of focus: larger discs, much softer, fainter.
  float R = s.z * uGrow * (far > 0.5 ? mix(1.8, 3.2, depth) : mix(0.9, 2.0, depth * depth));
  vFar = far;
  vec2 corner = vec2((gl_VertexID & 1) == 0 ? -1.0 : 1.0, (gl_VertexID & 2) == 0 ? -1.0 : 1.0);
  vec2 p = s.xy + corner * (R * 1.7 + 6.0);
  vP = p;
  float energy = pow(s.z * uGrow / R, 0.9);
  vS = vec4(s.xy, R, s.w * energy);
  vD = vec2(depth, seed);
  gl_Position = vec4(p.x / uRes.x * 2.0 - 1.0, 1.0 - p.y / uRes.y * 2.0, 0.0, 1.0);
}`;
const BOKEH_FS = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uDpr;
uniform float uSplit;          // 0..2, the Chromatic aberration dial
uniform int uN;
uniform vec4 uRect[${MAX_PANES}];
uniform vec4 uInfo[${MAX_PANES}];
uniform sampler2D uBlur;
uniform float uSoft;           // device px: the least softness an edge has (one texel of the layer)
in vec2 vP;
flat in vec4 vS;
flat in vec2 vD;
flat in float vFar;
out vec4 outColor;
float hash2(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y);
}
const float PI = 3.14159265;
float paneCover(vec2 p) {
  float c = 0.0;
  for (int i = 0; i < ${MAX_PANES}; i++) {
    if (i >= uN) break;
    vec4 R = uRect[i];
    vec2 h = R.zw * 0.5;
    vec2 rel = p - (R.xy + h);
    float r = min(uInfo[i].x, min(h.x, h.y));
    vec2 q = abs(rel) - (h - vec2(r));
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
    c = max(c, (1.0 - smoothstep(-0.5, 0.5, d)) * uInfo[i].y);
  }
  return c;
}
// Light inside the aperture: seven straight-ish blades (a real stopped-down lens shows its
// polygon), an edge as soft as the disc is large, a bright thin rim (spherical aberration
// piles light at the edge), faint onion rings from the aspherical element's polishing, and
// a few soft dark spots: dust on the glass, the same on every disc because it is the lens's.
float aperture(vec2 q, float R, float seed, float softK) {
  float seg = 2.0 * PI / 7.0;
  float a = mod(atan(q.y, q.x) + 0.35, seg) - seg * 0.5;
  float rr = R * mix(1.0, cos(seg * 0.5) / cos(a), 0.32);
  float d = length(q);
  float soft = max(uSoft, rr * softK);
  float body = 1.0 - smoothstep(rr - soft, rr + soft * 0.6, d);
  float x = d / rr;
  float rim = smoothstep(0.78, 0.97, x) * (1.0 - smoothstep(0.97, 1.02, x));
  float rings = 1.0 + 0.07 * sin(x * 38.0 + seed * 6.28) * smoothstep(0.15, 0.6, x);
  vec2 u = q / rr;
  float dust = 1.0 - 0.22 * smoothstep(0.62, 0.9, vnoise(u * 3.1 + 7.0)) - 0.12 * smoothstep(0.7, 0.95, vnoise(u * 7.3 + 2.0));
  float fill = (0.62 + 0.25 * x * x) * rings * dust;
  float halo = (1.0 - smoothstep(rr, rr * 1.25, d)) * 0.06;
  return body * (fill + 0.85 * rim) + halo;
}
void main() {
  // Drawn into the dust layer, under the glass: the pane shader reads it through its own
  // colour split and grain, so the light sits inside the frost instead of on top of it.
  float cover = uN > 0 ? paneCover(vP) : 1.0;
  if (cover <= 0.0) discard;
  vec2 c = vS.xy;
  float R = vS.z;
  // Outward from the middle of the screen, 0 there and about 1 at the corners.
  vec2 v = (c - uRes * 0.5) / (length(uRes) * 0.5);
  float depth = vD.x, seed = vD.y;
  // Two kinds of colour error. Lateral: the channels land side by side, red outward, more
  // toward the corners. Longitudinal: the channels focus at different depths, so their
  // discs differ in size; in front of the focus the rim goes magenta, behind it green.
  // This is the colour fringe that makes lens bokeh look like lens bokeh.
  float k = 0.05 * uSplit;
  float lon = 0.018 * uSplit * (depth < 0.5 ? 1.0 : -1.0);
  float softK = vFar > 0.5 ? 0.75 : 0.34;
  vec3 col = vec3(
    aperture(vP - (c + v * R * k * 1.6), R * (1.0 + lon), seed, softK),
    aperture(vP - c, R * (1.0 - lon), seed, softK),
    aperture(vP - (c - v * R * k * 1.6), R * (1.0 + lon * 1.4), seed, softK));
  // The cat's eye: the disc as seen through the lens barrel, a second circle pulled toward
  // the middle; strongest in the corners, as it is in a real lens wide open.
  vec2 eye = c - v * R * 0.9;
  col *= 1.0 - smoothstep(R * 1.12 - 1.5 * uDpr, R * 1.12 + 1.5 * uDpr, length(vP - eye));
  // The light takes the colour of what is behind it: the blurred ground at the disc's middle,
  // made bright, mixed with a warm white so a grey background still gives warm light.
  vec3 g = texture(uBlur, vec2(c.x, uRes.y - c.y) / uRes).rgb;
  float gm = max(g.r, max(g.g, g.b));
  vec3 hue = g / max(gm, 1e-3);
  // Over black there is no colour to take, only the lamp's own warm white.
  vec3 tint = mix(vec3(1.0, 0.93, 0.82), hue, 0.6 * smoothstep(0.015, 0.12, gm));
  outColor = vec4(col * tint * vS.w * (vFar > 0.5 ? 0.7 : 0.8) * cover, 1.0);
}`;

interface Layer { tex: WebGLTexture; kind: 0 | 1 | 2; hue: number; w: number; h: number; key: string }
interface Target { fb: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number }

const FADE_MS = 700;

export class GlassGL {
  readonly gl: WebGL2RenderingContext;
  private vao: WebGLVertexArrayObject;
  private progs: Record<string, { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> }> = {};
  private blank: WebGLTexture;
  private layers: [Layer, Layer];
  private mix = 1;
  private fadeAt = 0;
  private fading = false;
  private want = "";
  private width = 1;
  private height = 1;
  private dpr = 1;
  private split = 9;             // css px at a dial of 100
  private grain = 0.0068;        // the Dither dial at 15
  private native = false;
  private ground!: Target;
  private specks!: Target;
  /** The blur chain: an eighth, a sixteenth and a thirty second, then back up. */
  private k8!: Target;
  private k16!: Target;
  private k32!: Target;
  private u16!: Target;
  private u8!: Target;
  private dirtySpecks = false;
  private bokehData = new Float32Array(MAX_SPECKS * 4);
  /** Which stages need drawing again. */
  private dirtyGround = true;
  private dirtyBlur = true;
  private dirtyFrame = true;
  private speckCount = 0;
  private speckData = new Float32Array(MAX_SPECKS * 4);

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", {
      alpha: false, antialias: false, depth: false, stencil: false,
      premultipliedAlpha: false, preserveDrawingBuffer: false,
    });
    if (!gl) throw new Error("no webgl2");
    this.gl = gl;
    this.vao = gl.createVertexArray()!;
    this.program("ground", FULL_VS, GROUND_FS, ["uSize", "uRes", "uMix", "uTex0", "uTex1", "uImg", "uSc", "uLod", "uKind", "uHue"]);
    this.program("speck", SPECK_VS, SPECK_FS, ["uSize", "uSpeck"]);
    this.program("kdown", FULL_VS, KDOWN_FS, ["uSize", "uOff", "uSrc"]);
    this.program("kup", FULL_VS, KUP_FS, ["uSize", "uOff", "uSrc"]);
    this.program("bokeh", BOKEH_VS, BOKEH_FS, ["uRes", "uGrow", "uSpeck", "uDpr", "uSplit", "uN", "uRect", "uInfo", "uBlur", "uSoft"]);
    this.program("final", FULL_VS, FINAL_FS, ["uRes", "uGround"]);
    this.program("pane", PANE_VS, PANE_FS, ["uRes", "uDpr", "uSplit", "uNative", "uGrain", "uFalloff", "uBlur", "uGround", "uSpecks", "uRect", "uInfo"]);
    this.blank = this.texture(null);
    this.layers = [this.empty(), this.empty()];
  }

  private program(name: string, vs: string, fs: string, uniforms: string[]) {
    const gl = this.gl;
    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`glass ${name}: ${gl.getShaderInfoLog(s)}`);
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`glass ${name}: ${gl.getProgramInfoLog(p)}`);
    const u: Record<string, WebGLUniformLocation | null> = {};
    for (const n of uniforms) u[n] = gl.getUniformLocation(p, n);
    this.progs[name] = { p, u };
  }

  private use(name: string) {
    const prog = this.progs[name];
    this.gl.useProgram(prog.p);
    return prog.u;
  }

  private texture(source: TexImageSource | null): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (source) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (source) {
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    } else {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    }
    return tex;
  }

  private target(w: number, h: number, old?: Target): Target {
    const gl = this.gl;
    if (old) { gl.deleteFramebuffer(old.fb); gl.deleteTexture(old.tex); }
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fb, tex, w, h };
  }

  private empty(): Layer { return { tex: this.blank, kind: 0, hue: 0, w: 1, h: 1, key: "-" }; }

  resize(cssW: number, cssH: number, dpr: number) {
    this.dpr = dpr;
    this.width = Math.max(1, Math.round(cssW * dpr));
    this.height = Math.max(1, Math.round(cssH * dpr));
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    const qw = Math.max(1, Math.ceil(this.width / 4)), qh = Math.max(1, Math.ceil(this.height / 4));
    const at = (k: number) => [Math.max(1, Math.ceil(this.width / k)), Math.max(1, Math.ceil(this.height / k))] as const;
    this.ground = this.target(qw, qh, this.ground);
    this.specks = this.target(qw, qh, this.specks);
    this.k8 = this.target(...at(8), this.k8);
    this.k16 = this.target(...at(16), this.k16);
    this.k32 = this.target(...at(32), this.k32);
    this.u16 = this.target(...at(16), this.u16);
    this.u8 = this.target(...at(8), this.u8);
    this.dirtyGround = this.dirtyBlur = this.dirtyFrame = true;
  }

  /** Red to blue separation at the rim, as the Chromatic aberration dial (0..200). */
  setEdge(dial: number) {
    const next = 9 * Math.max(0, Math.min(4, dial / 100));
    if (next !== this.split) { this.split = next; this.dirtyFrame = true; }
  }

  /** How far in from the rim the colour split reaches, css px (the Falloff dial). */
  private falloff = 120;
  setFalloff(px: number) {
    const next = Math.max(8, Math.min(400, px));
    if (next !== this.falloff) { this.falloff = next; this.dirtyFrame = true; }
  }

  /** Grain in the glass, as the Dither dial (0..200): 60 is a fine film grain, 200 is coarse. */
  setGrain(dial: number) {
    const next = 0.045 * Math.max(0, Math.min(2, dial / 100));
    if (next !== this.grain) { this.grain = next; this.dirtyFrame = true; }
  }

  /** Native: the browser's backdrop-filter does the blur; the shader hands it the picture. */
  setNative(on: boolean) {
    if (on !== this.native) { this.native = on; this.dirtyFrame = true; }
  }

  /** The particles for this frame, in device px. An empty list is no particles. */
  setSpecks(list: Speck[]) {
    const n = Math.min(MAX_SPECKS, list.length);
    // Texture px of the quarter size target, with the energy kept when a speck is smaller
    // than one of them: a tiny bright dot and a one texel dim one blur to the same glow.
    for (let i = 0; i < n; i++) {
      const s = list[i];
      this.bokehData.set([s.x, s.y, s.r, s.far ? -s.a : s.a], i * 4);
      let r = s.r / 4, a = s.a;
      if (r < 1) { a *= r * r; r = 1; }
      this.speckData[i * 4] = s.x / 4;
      this.speckData[i * 4 + 1] = s.y / 4;
      this.speckData[i * 4 + 2] = r;
      this.speckData[i * 4 + 3] = a;
    }
    if (n || this.speckCount) this.dirtySpecks = true;
    this.speckCount = n;
  }

  /** Change what is behind everything; the old one fades out under the new. */
  setGround(spec: GroundSpec, now: number) {
    const key = spec.url ? "u:" + spec.url : spec.hue !== null ? "h:" + spec.hue : "-";
    if (key === this.layers[1].key || key === this.want) return;
    this.want = key;
    const take = (layer: Layer) => {
      if (key !== this.want) return;
      this.freeOld();
      this.layers[0] = this.layers[1];
      this.layers[1] = layer;
      this.mix = 0;
      this.fadeAt = now;
      this.fading = true;
      this.dirtyGround = true;
    };
    if (spec.url) {
      const img = new Image();
      img.decoding = "async";
      img.onload = () => {
        if (key !== this.want) return;
        // Blurred to nothing anyway: nothing past this size is worth the memory.
        const k = Math.min(1, 512 / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(1, Math.round(img.naturalWidth * k));
        const h = Math.max(1, Math.round(img.naturalHeight * k));
        const c = document.createElement("canvas");
        c.width = w; c.height = h;
        c.getContext("2d")!.drawImage(img, 0, 0, w, h);
        take({ tex: this.texture(c), kind: 1, hue: 0, w, h, key });
      };
      img.onerror = () => take({ ...this.empty(), key });
      img.src = spec.url;
    } else if (spec.hue !== null) {
      take({ tex: this.blank, kind: 2, hue: spec.hue, w: 1, h: 1, key });
    } else {
      take(this.empty());
    }
  }

  private freeOld() {
    const old = this.layers[0];
    if (old.tex !== this.blank) this.gl.deleteTexture(old.tex);
    this.layers[0] = this.empty();
  }

  /** Is a cross fade still running, so the caller keeps asking for frames. */
  get busy() { return this.fading; }

  /** The browser took the graphics memory away (a tab left in the background). */
  get lost() { return this.gl.isContextLost(); }

  /** Draw every stage again on the next render(), as after a tab comes back. */
  redrawAll() { this.dirtyGround = this.dirtySpecks = this.dirtyBlur = this.dirtyFrame = true; }

  /** Ask for the frame to be drawn again on the next render(). */
  touch() { this.dirtyFrame = true; }

  /** Draw what has changed. Panes always in device px. */
  render(panes: PaneInfo[], now: number, panesMoved: boolean) {
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    gl.disable(gl.BLEND);

    if (this.fading) {
      const f = Math.min(1, (now - this.fadeAt) / FADE_MS);
      this.mix = 1 - Math.pow(1 - f, 3);
      this.dirtyGround = true;
      if (f >= 1) { this.fading = false; this.mix = 1; this.freeOld(); }
    }

    if (this.dirtyGround) {
      const u = this.use("ground");
      this.bind(this.ground);
      gl.uniform2f(u.uSize, this.ground.w, this.ground.h);
      gl.uniform2f(u.uRes, this.width, this.height);
      gl.uniform1f(u.uMix, this.mix);
      const img = new Float32Array(4), sc = new Float32Array(2), lod = new Float32Array(2);
      const kind = new Float32Array(2), hue = new Float32Array(2);
      this.layers.forEach((L, k) => {
        img[k * 2] = L.w; img[k * 2 + 1] = L.h; kind[k] = L.kind; hue[k] = L.hue;
        if (L.kind === 1) {
          const cover = Math.max(this.width / L.w, this.height / L.h) * 1.25;
          sc[k] = cover;
          lod[k] = Math.max(0, Math.min(Math.log2(Math.max(L.w, L.h)), Math.log2(Math.max(1, 70 * this.dpr / cover))));
        } else { sc[k] = 1; lod[k] = 0; }
      });
      gl.uniform2fv(u.uImg, img); gl.uniform1fv(u.uSc, sc); gl.uniform1fv(u.uLod, lod);
      gl.uniform1fv(u.uKind, kind); gl.uniform1fv(u.uHue, hue);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.layers[0].tex); gl.uniform1i(u.uTex0, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.layers[1].tex); gl.uniform1i(u.uTex1, 1);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.dirtyGround = false;
      this.dirtyBlur = true;
    }

    if (this.dirtySpecks) {
      // The dust as a picture under the glass. Native: soft dots the browser's blur spreads.
      // Lens: small out of focus discs, drawn at a quarter size (which softens them again),
      // that the pane shader reads through its split and grain.
      if (!this.native) {
        this.bind(this.specks);
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        if (this.speckCount) {
          const u = this.use("bokeh");
          gl.uniform2f(u.uRes, this.width, this.height);
          gl.uniform1f(u.uGrow, 1.0);
          gl.uniform1f(u.uDpr, this.dpr);
          gl.uniform1f(u.uSoft, 7.0 * this.dpr);
          gl.uniform1f(u.uSplit, this.split / 9);
          gl.uniform1i(u.uN, 0);
          gl.uniform4fv(u.uSpeck, this.bokehData);
          gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.u8.tex); gl.uniform1i(u.uBlur, 0);
          gl.enable(gl.BLEND);
          gl.blendFunc(gl.ONE, gl.ONE);
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.speckCount);
          gl.disable(gl.BLEND);
        }
      } else {
        this.bind(this.specks);
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        if (this.speckCount) {
          const u = this.use("speck");
          gl.uniform2f(u.uSize, this.specks.w, this.specks.h);
          gl.uniform4fv(u.uSpeck, this.speckData);
          gl.enable(gl.BLEND);
          gl.blendFunc(gl.ONE, gl.ONE);
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.speckCount);
          gl.disable(gl.BLEND);
        }
      }
      this.dirtySpecks = false;
      this.dirtyFrame = true;
    }

    if (this.dirtyBlur) {
      // Down three halvings and back up two. The spread grows with the screen's density, so
      // it is about the same width in css px on any screen.
      const off = Math.min(2.5, Math.max(1, this.dpr));
      let u = this.use("kdown");
      gl.uniform1f(u.uOff, off);
      gl.uniform1i(u.uSrc, 0);
      gl.activeTexture(gl.TEXTURE0);
      const pass = (name: string, from: Target, to: Target) => {
        u = this.use(name);
        gl.uniform1f(u.uOff, off);
        gl.uniform1i(u.uSrc, 0);
        this.bind(to);
        gl.uniform2f(u.uSize, to.w, to.h);
        gl.bindTexture(gl.TEXTURE_2D, from.tex);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      };
      pass("kdown", this.ground, this.k8);
      pass("kdown", this.k8, this.k16);
      pass("kdown", this.k16, this.k32);
      pass("kup", this.k32, this.u16);
      pass("kup", this.u16, this.u8);
      this.dirtyBlur = false;
      this.dirtyFrame = true;
    }

    if (!this.dirtyFrame && !panesMoved) return;
    this.dirtyFrame = false;

    // the screen: the ground everywhere
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    let u = this.use("final");
    gl.uniform2f(u.uRes, this.width, this.height);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.ground.tex); gl.uniform1i(u.uGround, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // the panes: only their own pixels
    const n = Math.min(MAX_PANES, panes.length);
    if (!n) return;
    const rects = new Float32Array(MAX_PANES * 4), info = new Float32Array(MAX_PANES * 4);
    for (let i = 0; i < n; i++) {
      const p = panes[i];
      rects.set([p.x, p.y, p.w, p.h], i * 4);
      info.set([p.r, p.a, p.dust ? 1 : 0, p.depth ?? 0], i * 4);
    }
    u = this.use("pane");
    gl.uniform2f(u.uRes, this.width, this.height);
    gl.uniform1f(u.uDpr, this.dpr);
    gl.uniform1f(u.uSplit, this.split);
    gl.uniform1f(u.uNative, this.native ? 1 : 0);
    gl.uniform1f(u.uGrain, this.grain);
    gl.uniform1f(u.uFalloff, this.falloff);
    gl.uniform4fv(u.uRect, rects);
    gl.uniform4fv(u.uInfo, info);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.u8.tex); gl.uniform1i(u.uBlur, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.ground.tex); gl.uniform1i(u.uGround, 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.specks.tex); gl.uniform1i(u.uSpecks, 2);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);

    gl.disable(gl.BLEND);
  }

  private bind(t: Target) {
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, t.fb);
    this.gl.viewport(0, 0, t.w, t.h);
  }

  destroy() {
    const gl = this.gl;
    for (const L of this.layers) if (L.tex !== this.blank) gl.deleteTexture(L.tex);
    gl.deleteTexture(this.blank);
    for (const t of [this.ground, this.specks, this.k8, this.k16, this.k32, this.u16, this.u8]) {
      if (t) { gl.deleteFramebuffer(t.fb); gl.deleteTexture(t.tex); }
    }
    for (const prog of Object.values(this.progs)) gl.deleteProgram(prog.p);
    gl.deleteVertexArray(this.vao);
  }
}
