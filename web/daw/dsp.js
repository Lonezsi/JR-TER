// dsp.js: sound scripts, a small language for effects that change or make audio, run per sample in an
// AudioWorklet. The note-side sibling is script.js. No eval: the text is parsed below into a tree of small
// functions, so a script from a friend's song file can do nothing but shape samples. This file has no imports
// on purpose: the app imports it (parsing, errors, sliders, tests) and mixgraph.js also loads the very same
// file as the worklet module (registerProcessor at the bottom).
//
//   # a comment
//   param drive = 50 [0..100]     a number the mixer turns into a slider (at most 16)
//   keep fb = 0                   a variable that keeps its value from one sample to the next (one per channel)
//   y = in * drive / 10           your own variable, for this sample
//   out = tanh(y)                 what this channel plays; left alone it is `in`, so an empty script passes through
//   if y > 1: out = 1             a one-line if
//   out *= 0.5                    += -= *= /= work on any variable
//
// The script runs once per sample for each channel (left, then right).
// Read only: in (this channel's input)  left  right  ch (0 left, 1 right)  t (seconds)  sr (sample rate)  pi
// Operators: + - * / % ^ (power)   < > <= >= == !=  (1 or 0)   and  or  not   ( )
// Functions: sin cos tan tanh exp log sqrt abs sign floor ceil pow(x,y) min max clamp(x,lo,hi)
//   round(x[,step])  mix(a,b,amount 0..1)  noise() (-1..1)
// Functions that remember (one memory per place in the script and per channel):
//   osc(hz) sine  saw(hz)  square(hz)  tri(hz)       -1..1, so a script can make sound with no input
//   lowpass(x,hz)  highpass(x,hz)                    one-pole filters
//   delay(x,ms)                                      x as it was ms ago (0..2000)
//   hold(x,samples)                                  takes x every `samples` samples and holds it
// Safety: output that is not a number becomes 0 and every output is held to -4..4. At most 4000 characters,
// 200 lines. A script that does not compile passes sound through and says which line is wrong.

export const DSP_MAX_CHARS = 4000;
export const DSP_MAX_LINES = 200;
export const DSP_MAX_PARAMS = 16;
const MAX_DELAY_MS = 2000;
const LIMIT = 4;

export class DspError extends Error {
  constructor(message, line) { super(line ? "line " + line + ": " + message : message); this.line = line || 0; this.detail = message; }
}

const BUILTIN = ["in", "left", "right", "ch", "t", "sr", "pi"];
const PURE = {
  sin: [1, Math.sin], cos: [1, Math.cos], tan: [1, Math.tan], tanh: [1, Math.tanh], exp: [1, Math.exp],
  log: [1, Math.log], sqrt: [1, Math.sqrt], abs: [1, Math.abs], sign: [1, Math.sign], floor: [1, Math.floor],
  ceil: [1, Math.ceil], pow: [2, Math.pow], clamp: [3, (x, lo, hi) => Math.min(hi, Math.max(lo, x))],
  mix: [3, (a, b, m) => a + (b - a) * m], min: [-1, Math.min], max: [-1, Math.max],
  round: [-1, (x, step) => (step ? Math.round(x / step) * step : Math.round(x))], noise: [0, () => Math.random() * 2 - 1],
};
// Each remembering function: how many arguments, how to make its memory, and the step.
const TWO_PI = Math.PI * 2;
const phase = (m, hz, sr) => { const p = m.p; m.p += hz / sr; m.p -= Math.floor(m.p); return p; };
const STATEFUL = {
  osc: [1, () => ({ p: 0 }), (m, sr, hz) => Math.sin(TWO_PI * phase(m, hz, sr))],
  saw: [1, () => ({ p: 0 }), (m, sr, hz) => 2 * phase(m, hz, sr) - 1],
  square: [1, () => ({ p: 0 }), (m, sr, hz) => (phase(m, hz, sr) < 0.5 ? 1 : -1)],
  tri: [1, () => ({ p: 0 }), (m, sr, hz) => 1 - 4 * Math.abs(phase(m, hz, sr) - 0.5)],
  lowpass: [2, () => ({ y: 0 }), (m, sr, x, hz) => (m.y += (1 - Math.exp(-TWO_PI * Math.max(0, hz) / sr)) * (x - m.y))],
  highpass: [2, () => ({ y: 0 }), (m, sr, x, hz) => x - (m.y += (1 - Math.exp(-TWO_PI * Math.max(0, hz) / sr)) * (x - m.y))],
  delay: [2, (sr) => ({ buf: new Float32Array(Math.ceil((sr * MAX_DELAY_MS) / 1000) + 1), w: 0 }), (m, sr, x, ms) => {
    const size = m.buf.length;
    const n = Math.min(size - 1, Math.max(0, Math.round(((Number.isFinite(ms) ? ms : 0) * sr) / 1000)));
    m.buf[m.w] = Number.isFinite(x) ? x : 0;
    const y = m.buf[(m.w - n + size) % size];
    m.w = (m.w + 1) % size;
    return y;
  }],
  hold: [2, () => ({ n: 0, y: 0 }), (m, sr, x, every) => { if (m.n <= 0) { m.y = x; m.n = Math.max(1, Math.round(every) || 1); } m.n--; return m.y; }],
};

// ---- tokens ------------------------------------------------------------------------------------
function tokenize(text, line) {
  const out = [];
  const re = /\s*(?:(\d+\.?\d*|\.\d+)|([A-Za-z_]\w*)|(<=|>=|==|!=|[-+*/%^(),<>]))/y;
  let i = 0;
  while (i < text.length) {
    re.lastIndex = i;
    const m = re.exec(text);
    if (!m) { if (/^\s*$/.test(text.slice(i))) break; throw new DspError("I can't read " + JSON.stringify(text.slice(i).trim().slice(0, 12)), line); }
    i = re.lastIndex;
    if (m[1]) out.push({ t: "num", v: Number(m[1]) });
    else if (m[2]) out.push({ t: "id", v: m[2] });
    else out.push({ t: "op", v: m[3] });
  }
  return out;
}

// ---- expressions: tokens -> a function of the channel's state C --------------------------------
// C: { v: Float64Array (variables), p: Float64Array (params), m: [memories], in, left, right, ch, t, sr }
function expression(tokens, line, scope) {
  let k = 0;
  const peek = () => tokens[k];
  const isOp = (v) => tokens[k] && tokens[k].t === "op" && tokens[k].v === v;
  const isWord = (v) => tokens[k] && tokens[k].t === "id" && tokens[k].v === v;
  const fail = (msg) => { throw new DspError(msg, line); };
  const need = (v) => { if (!isOp(v)) fail(peek() ? "I expected " + v + " before " + JSON.stringify(String(peek().v)) : "I expected " + v + " at the end"); k++; };

  function or() { let a = and(); while (isWord("or")) { k++; const l = a, r = and(); a = (C) => (l(C) || r(C) ? 1 : 0); } return a; }
  function and() { let a = not(); while (isWord("and")) { k++; const l = a, r = not(); a = (C) => (l(C) && r(C) ? 1 : 0); } return a; }
  function not() { if (isWord("not")) { k++; const a = not(); return (C) => (a(C) ? 0 : 1); } return compare(); }
  function compare() {
    let a = sum();
    for (;;) {
      const t = peek();
      if (!t || t.t !== "op" || !["<", ">", "<=", ">=", "==", "!="].includes(t.v)) return a;
      k++;
      const l = a, r = sum();
      a = t.v === "<" ? (C) => +(l(C) < r(C)) : t.v === ">" ? (C) => +(l(C) > r(C)) : t.v === "<=" ? (C) => +(l(C) <= r(C))
        : t.v === ">=" ? (C) => +(l(C) >= r(C)) : t.v === "==" ? (C) => +(l(C) === r(C)) : (C) => +(l(C) !== r(C));
    }
  }
  function sum() {
    let a = product();
    while (isOp("+") || isOp("-")) { const o = tokens[k++].v, l = a, r = product(); a = o === "+" ? (C) => l(C) + r(C) : (C) => l(C) - r(C); }
    return a;
  }
  function product() {
    let a = unary();
    while (isOp("*") || isOp("/") || isOp("%")) {
      const o = tokens[k++].v, l = a, r = unary();
      a = o === "*" ? (C) => l(C) * r(C) : o === "/" ? (C) => l(C) / r(C) : (C) => l(C) % r(C);
    }
    return a;
  }
  function unary() {
    if (isOp("-")) { k++; const a = unary(); return (C) => -a(C); }
    if (isOp("+")) { k++; return unary(); }
    return power();
  }
  function power() {
    const a = primary();
    if (isOp("^")) { k++; const b = unary(); return (C) => Math.pow(a(C), b(C)); }
    return a;
  }
  function args() {
    need("(");
    const list = [];
    if (!isOp(")")) { list.push(or()); while (isOp(",")) { k++; list.push(or()); } }
    need(")");
    return list;
  }
  function primary() {
    const t = peek();
    if (!t) fail("Something is missing at the end");
    if (t.t === "num") { k++; const v = t.v; return () => v; }
    if (isOp("(")) { k++; const a = or(); need(")"); return a; }
    if (t.t !== "id") fail("I didn't expect " + JSON.stringify(t.v));
    k++;
    const name = t.v;
    if (isOp("(")) {
      const a = args();
      if (PURE[name]) {
        const [n, f] = PURE[name];
        if (n >= 0 && a.length !== n && !(name === "round")) fail(name + " takes " + n + " number" + (n === 1 ? "" : "s"));
        if (n < 0 && !a.length) fail(name + " needs a number");
        if (a.length === 0) return () => f();
        if (a.length === 1) { const [x] = a; return (C) => f(x(C)); }
        if (a.length === 2) { const [x, y] = a; return (C) => f(x(C), y(C)); }
        if (a.length === 3) { const [x, y, z] = a; return (C) => f(x(C), y(C), z(C)); }
        return (C) => f(...a.map((e) => e(C)));
      }
      if (STATEFUL[name]) {
        const [n, , step] = STATEFUL[name];
        if (a.length !== n) fail(name + " takes " + n + " number" + (n === 1 ? "" : "s"));
        const site = scope.sites.push(name) - 1;
        if (n === 1) { const [x] = a; return (C) => step(C.m[site], C.sr, x(C)); }
        const [x, y] = a;
        return (C) => step(C.m[site], C.sr, x(C), y(C));
      }
      fail("There is no function called " + name);
    }
    if (name === "pi") return () => Math.PI;
    if (name === "in") return (C) => C.in;
    if (name === "left") return (C) => C.left;
    if (name === "right") return (C) => C.right;
    if (name === "ch") return (C) => C.ch;
    if (name === "t") return (C) => C.t;
    if (name === "sr") return (C) => C.sr;
    if (name in scope.params) { const i = scope.params[name]; return (C) => C.p[i]; }
    if (name in scope.vars) { const i = scope.vars[name]; return (C) => C.v[i]; }
    if (PURE[name] || STATEFUL[name]) fail(name + " is a function: write " + name + "(...)");
    return fail("I don't know " + JSON.stringify(name) + " (set it first, or make it a param)");
  }

  const f = or();
  if (k < tokens.length) fail("I didn't expect " + JSON.stringify(String(tokens[k].v)));
  return f;
}

// ---- lines ---------------------------------------------------------------------------------------
const NAME = /^[A-Za-z_]\w{0,30}$/;
const RESERVED = new Set([...BUILTIN.filter((n) => n !== "in"), "param", "keep", "if", "and", "or", "not", ...Object.keys(PURE), ...Object.keys(STATEFUL)]);
const NUM = "(-?(?:\\d+\\.?\\d*|\\.\\d+))";
const PARAM = new RegExp("^param\\s+([A-Za-z_]\\w*)\\s*=\\s*" + NUM + "\\s*\\[\\s*" + NUM + "\\s*\\.\\.\\s*" + NUM + "\\s*\\]$");

/** Text -> a program: { params: [{name,min,max,value}], slots, sites, keeps, body }. Throws DspError (with .params). */
export function compileDsp(text) {
  const src = typeof text === "string" ? text : "";
  const params = [];
  const fail = (msg, line) => { const e = new DspError(msg, line); e.params = params; throw e; };
  if (src.length > DSP_MAX_CHARS) fail("A script is at most " + DSP_MAX_CHARS + " characters", 0);
  const lines = src.split(/\r?\n/);
  if (lines.length > DSP_MAX_LINES) fail("A script is at most " + DSP_MAX_LINES + " lines", 0);
  const scope = { params: {}, vars: { out: 0 }, sites: [] };
  let slots = 1;
  const slotOf = (name) => (name in scope.vars ? scope.vars[name] : (scope.vars[name] = slots++));
  // First pass: params and the names a script sets, so a variable can be read on a line above the one that sets it
  // (it then holds its value from the sample before).
  const work = [];
  lines.forEach((raw, n) => {
    const line = n + 1, s = raw.replace(/#.*$/, "").trim();
    if (!s) return;
    if (/^param\b/.test(s)) {
      const m = PARAM.exec(s);
      if (!m) fail("Write a param as: param name = 50 [0..100]", line);
      const [, name, v, lo, hi] = m;
      if (RESERVED.has(name) || name === "in" || name === "out") fail(JSON.stringify(name) + " is taken: pick another name", line);
      if (name in scope.params) fail("There is already a param called " + name, line);
      if (params.length >= DSP_MAX_PARAMS) fail("At most " + DSP_MAX_PARAMS + " params", line);
      const min = Math.min(+lo, +hi), max = Math.max(+lo, +hi);
      scope.params[name] = params.length;
      params.push({ name, min, max, value: Math.min(max, Math.max(min, +v)) });
      return;
    }
    const keep = /^keep\s+(.*)$/.exec(s);
    const body = keep ? keep[1] : s;
    const iff = !keep && /^if\b(.*?):(.*)$/.exec(s);
    const target = iff ? iff[2].trim() : body;
    const set = /^([A-Za-z_]\w*)\s*([-+*/]?=)(?!=)\s*(.*)$/.exec(target);
    if (!set) fail(iff ? "After if ...: write one statement, like out = 0" : "I expected name = something", line);
    const [, name, op, rhs] = set;
    if (!NAME.test(name)) fail("That name is too long", line);
    if (RESERVED.has(name) || name === "in") fail("You can't set " + name, line);
    if (name in scope.params) fail(name + " is a param: its slider sets it", line);
    if (keep && op !== "=") fail("Write keep as: keep name = 0", line);
    slotOf(name);
    work.push({ line, keep: !!keep, cond: iff ? iff[1].trim() : null, name, op, rhs });
  });
  // Second pass: expressions.
  const keeps = [], body = [];
  for (const w of work) {
    if (!w.rhs) fail("Something is missing after " + w.op, w.line);
    let e;
    try { e = expression(tokenize(w.rhs, w.line), w.line, scope); } catch (err) { err.params = params; throw err; }
    const s = scope.vars[w.name];
    if (w.keep) { keeps.push((C) => { C.v[s] = e(C); }); continue; }
    let st = w.op === "=" ? (C) => { C.v[s] = e(C); } : w.op === "+=" ? (C) => { C.v[s] += e(C); }
      : w.op === "-=" ? (C) => { C.v[s] -= e(C); } : w.op === "*=" ? (C) => { C.v[s] *= e(C); } : (C) => { C.v[s] /= e(C); };
    if (w.cond !== null) {
      if (!w.cond) fail("if needs a test: if in > 0: out = 0", w.line);
      let c;
      try { c = expression(tokenize(w.cond, w.line), w.line, scope); } catch (err) { err.params = params; throw err; }
      const then = st;
      st = (C) => { if (c(C)) then(C); };
    }
    body.push(st);
  }
  return { params, slots, sites: scope.sites, keeps, body };
}

/** For the editor: the sliders and the first error, never throws. */
export function parseDsp(text) {
  try { return { params: compileDsp(text).params, errors: [] }; }
  catch (e) { return { params: (e && e.params) || [], errors: [{ line: (e && e.line) || 0, message: (e && e.message) || String(e) }] }; }
}

/**
 * A program and a sample rate -> a runner with its own memory, one per channel.
 * run(inputs, outputs, values, frames): inputs/outputs are arrays of Float32Array channels (as a worklet gets them);
 * values is { paramName: number } (missing ones use the script's default, all are held to their range).
 */
export function makeRunner(prog, sr) {
  const P = new Float64Array(prog.params.length);
  const chans = [0, 1].map((ch) => {
    const C = { v: new Float64Array(prog.slots), p: P, m: prog.sites.map((n) => STATEFUL[n][1](sr)), in: 0, left: 0, right: 0, ch, t: 0, sr };
    for (const k of prog.keeps) k(C);
    return C;
  });
  let n = 0;
  return {
    run(inputs, outputs, values, frames) {
      prog.params.forEach((p, i) => {
        const v = values && Number.isFinite(values[p.name]) ? values[p.name] : p.value;
        P[i] = Math.min(p.max, Math.max(p.min, v));
      });
      const a = (inputs && inputs[0]) || null, b = (inputs && inputs[1]) || a;
      const outs = outputs.length;
      for (let i = 0; i < frames; i++) {
        const l = a ? a[i] || 0 : 0, r = b ? b[i] || 0 : 0, t = n++ / sr;
        for (let c = 0; c < outs && c < 2; c++) {
          const C = chans[c];
          C.left = l; C.right = r; C.t = t; C.in = c ? r : l;
          C.v[0] = C.in;
          for (const s of prog.body) s(C);
          const y = C.v[0];
          outputs[c][i] = y > LIMIT ? LIMIT : y < -LIMIT ? -LIMIT : y === y ? y : 0;
        }
      }
    },
  };
}

// Scripts to start from (the mixer's Script menu).
export const DSP_PRESETS = [
  { name: "Bitcrusher", code: "# Fewer bits and a lower sample rate: crunchy, lo-fi.\nparam bits = 6 [1..16]\nparam rate = 6 [1..32]\nparam wet = 100 [0..100]\nstep = 2 ^ (bits - 1)\ny = round(hold(in, rate) * step) / step\nout = mix(in, y, wet / 100)\n" },
  { name: "Tremolo", code: "# The level swells up and down.\nparam rate = 5 [0.1..20]\nparam depth = 60 [0..100]\nout = in * (1 - depth / 100 * (0.5 + 0.5 * osc(rate)))\n" },
  { name: "Soft clip", code: "# Rounds off the peaks, warmer the higher the drive.\nparam drive = 40 [0..100]\ng = 1 + drive / 10\nout = tanh(in * g) / tanh(g)\n" },
  { name: "Echo", code: "# Repeats, each one quieter.\nparam time = 375 [10..2000]\nparam feedback = 40 [0..90]\nparam wet = 35 [0..100]\nkeep fb = 0\nd = delay(in + fb * feedback / 100, time)\nfb = d\nout = in + d * wet / 100\n" },
  { name: "Drone", code: "# Makes sound: a low hum under whatever comes in.\nparam pitch = 55 [20..440]\nparam level = 30 [0..100]\nhum = osc(pitch) + 0.5 * lowpass(saw(pitch * 1.005), 800)\nout = in + hum * level / 100 * 0.3\n" },
];

// ---- the worklet side ------------------------------------------------------------------------------
// mixgraph.js loads this same file with audioWorklet.addModule; there these globals exist.
if (typeof registerProcessor === "function" && typeof AudioWorkletProcessor === "function") {
  registerProcessor("jriter-dsp", class extends AudioWorkletProcessor {
    constructor(options) {
      super();
      const o = (options && options.processorOptions) || {};
      this.load(typeof o.code === "string" ? o.code : "", o.values || {});
      this.port.onmessage = (e) => {
        const d = e.data || {};
        if (typeof d.code === "string" && d.code !== this.code) this.load(d.code, d.values || this.values);
        else if (d.values) this.values = d.values;
      };
    }
    load(code, values) {
      this.code = code; this.values = values;
      try { this.runner = makeRunner(compileDsp(code), sampleRate); this.port.postMessage({ ok: true }); }
      catch (e) { this.runner = null; this.port.postMessage({ error: (e && e.message) || "The script would not run." }); }
    }
    process(inputs, outputs) {
      const out = outputs[0], inp = inputs[0] || [];
      if (!out || !out.length) return true;
      if (this.runner) { this.runner.run(inp, out, this.values, out[0].length); return true; }
      // Not compiled: pass sound through.
      for (let c = 0; c < out.length; c++) { const src = inp[c] || inp[0]; if (src) out[c].set(src); else out[c].fill(0); }
      return true;
    }
  });
}
