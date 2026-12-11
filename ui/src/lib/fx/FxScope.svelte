<!-- What an effect does, drawn: the picture an effect card shows above its knobs (FxChain), so a
     setting is seen, not only read. Every kind gets the drawing a studio would give it:

       comp       the in/out curve: flat below the threshold, bent by the ratio (and the knee) above it;
                  the gain it is taking off right now as a bar on the right (live)
       drive      the shaping curve (rack.js driveCurve), and a sine wave through it
       softclip   the transfer curve (rack.js softclip) under its dashed ceiling
       delay      the echoes in time, each one quieter by the feedback, duller by the tone
       reverb     the dry hit, the pre-delay gap and the tail dying away to -60 dB over the decay
       width      the stereo field between two speakers: a line (mono) to wider than the speakers
       gain       a wave at that level, red where it would clip
       ringmod    the input wave multiplied by the carrier
       keyfilter  the response across the spectrum: a dip at every note outside the scale
       lfo        the movement over one second, at its depth
       sc, scmb   a hit on the key strip and how far this strip ducks under it (scmb: a curve per band, Detail sets how many)
       autotune   a wobbly voice line pulled onto the note lines, faster with a shorter retune
       sidechain  the three bands' ducking, as bars

     Handles (rings) can be dragged where a drag means something: the threshold and the ratio, the
     ceiling, the first echo (time, level) and the second (feedback), the tail's end (decay), the
     width, the gain, the LFO's depth and rate, the duck's depth and its release. A touch that lands
     on a handle holds; anywhere else it scrolls the page. Everything here is also a knob below. -->
<script lang="ts">
  import type { RackUnit } from "$lib/types";
  import { valueOf, UNITS, driveCurve, softclip, keyFilterDb, keyFilterNotes } from "$lib/audio/rack";
  import { holdTouchOn } from "$lib/actions";
  import { bandDepths } from "../../../../web/daw/duck-worklet.js";

  let { unit, on = true, reduction = 0, set }: {
    unit: RackUnit; on?: boolean; reduction?: number;
    /** Change one of the effect's numbers (the same as turning its knob). */
    set: (key: string, value: number) => void;
  } = $props();

  let W = $state(300);
  const H = 128, P = 10;
  const v = (k: string) => valueOf(unit, k);
  const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
  const knob = (k: string) => UNITS[unit.kind].knobs.find((x) => x.key === k);
  const put = (k: string, x: number) => {
    const d = knob(k); if (!d) return;
    set(k, clamp(Math.round(x / d.step) * d.step, d.min, d.max));
  };
  const db = (g: number) => 20 * Math.log10(Math.max(1e-6, g));
  const X = (f: number) => P + f * (W - 2 * P);     // 0..1 across
  const Y = (f: number) => H - P - f * (H - 2 * P); // 0..1 up
  const path = (pts: [number, number][]) => pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");
  const N = 96;
  const steps = (fn: (t: number) => [number, number]) => Array.from({ length: N + 1 }, (_, i) => fn(i / N));

  type Handle = { x: number; y: number; drag: (fx: number, fy: number) => void; label: string };
  type Drawing = { lines: { d: string; cls: string }[]; handles: Handle[]; bars?: { x: number; y: number; w: number; h: number; cls: string }[]; notes?: { x: number; y: number; text: string; end?: boolean }[] };

  // ---- each kind --------------------------------------------------------------------------------
  function comp(): Drawing {
    const T = v("threshold"), R = Math.max(1, v("ratio")), K = v("knee"), M = v("makeup");
    const lo = -60, hi = 6;
    const out = (i: number) => {
      const over = i - T;
      let o = i;
      if (2 * over < -K) o = i;
      else if (K > 0 && 2 * Math.abs(over) <= K) o = i + ((1 / R - 1) * (over + K / 2) ** 2) / (2 * K);
      else o = T + over / R;
      return o + M;
    };
    const fx = (d: number) => (d - lo) / (0 - lo), fy = (d: number) => (clamp(d, lo, hi) - lo) / (hi - lo);
    return {
      lines: [
        { d: path([[X(0), Y(fy(lo))], [X(1), Y(fy(0))]]), cls: "ref" },
        { d: path([[X(fx(T)), Y(0)], [X(fx(T)), Y(1)]]), cls: "mark" },
        { d: path(steps((t) => { const i = lo + t * (0 - lo); return [X(t), Y(fy(out(i)))]; })), cls: "curve" },
      ],
      handles: [
        { x: X(fx(T)), y: Y(fy(out(T))), label: "Threshold", drag: (px) => put("threshold", lo + clamp((px - P) / (W - 2 * P), 0, 1) * (0 - lo)) },
        { x: X(1), y: Y(fy(out(0))), label: "Ratio", drag: (_px, py) => {
            const o = lo + clamp((H - P - py) / (H - 2 * P), 0, 1) * (hi - lo) - M;
            put("ratio", o <= T + 0.05 ? 20 : (0 - T) / (o - T));
          } },
      ],
      bars: reduction > 0.05 ? [{ x: W - P - 4, y: P, w: 4, h: Math.min(H - 2 * P, (reduction / 24) * (H - 2 * P)), cls: "gr" }] : [],
      notes: [{ x: X(fx(T)) + 4, y: P + 10, text: `${T.toFixed(0)} dB` }, { x: W - P - 8, y: H - P - 4, text: `${R.toFixed(1)}:1`, end: true }],
    };
  }
  function drive(): Drawing {
    const c = driveCurve(v("amount")), mix = v("mix") / 100, outG = 10 ** (v("output") / 20);
    const shape = (x: number) => { const i = Math.round(((x + 1) / 2) * (c.length - 1)); return (mix * c[i] + (1 - mix) * x) * outG; };
    const yy = (s: number) => Y(0.5 + clamp(s, -1.2, 1.2) * 0.4);
    return {
      lines: [
        { d: path([[X(0), yy(-1)], [X(1), yy(1)]]), cls: "ref" },
        { d: path(steps((t) => [X(t), yy(Math.sin(t * Math.PI * 4))])), cls: "ghost" },
        { d: path(steps((t) => [X(t), yy(shape(Math.sin(t * Math.PI * 4)))])), cls: "curve" },
      ],
      handles: [{ x: X(0.125), y: yy(shape(1)), label: "Drive", drag: (_px, py) => put("amount", clamp((Y(0.9) - py) / (Y(0.5) - Y(0.9)), 0, 1) * -100 + 100) }],
    };
  }
  function clip(): Drawing {
    const d = v("drive"), c = v("ceiling"), k = v("knee"), mix = v("mix") / 100;
    const f = (x: number) => mix * softclip(x, d, c, k) + (1 - mix) * x;
    const cy = 10 ** (c / 20);
    const yy = (s: number) => Y(0.5 + clamp(s, -1, 1) * 0.45);
    return {
      lines: [
        { d: path([[X(0), yy(cy)], [X(1), yy(cy)]]), cls: "mark" },
        { d: path([[X(0), yy(-cy)], [X(1), yy(-cy)]]), cls: "mark" },
        { d: path([[X(0), yy(-1)], [X(1), yy(1)]]), cls: "ref" },
        { d: path(steps((t) => [X(t), yy(f(t * 2 - 1))])), cls: "curve" },
      ],
      handles: [{ x: X(0.9), y: yy(cy), label: "Ceiling", drag: (_px, py) => put("ceiling", db(clamp((Y(0.5) - py) / (Y(0.5) - Y(0.95)), 0.06, 1))) }],
      notes: [{ x: P + 4, y: yy(cy) - 4, text: `${c.toFixed(1)} dB` }],
    };
  }
  // levels on a decibel scale, as a meter shows them: 0 dB at the top of the plot, -42 dB at its floor
  const lv = (a: number) => clamp((db(a) + 42) / 42, 0, 1) * 0.92;
  const unlv = (py: number) => 10 ** ((clamp((H - P - py) / ((H - 2 * P) * 0.92), 0, 1) * 42 - 42) / 20);
  function delay(): Drawing {
    const t = v("time"), fb = v("feedback") / 100, mix = v("mix") / 100;
    // the time axis comes in fixed lengths, so dragging the time does not stretch the axis under the finger
    const span = [1000, 2000, 4000, 8000].find((x) => t * 4 <= x) ?? 8000;
    const bars: Drawing["bars"] = [{ x: X(0) - 2, y: Y(0.92), w: 4, h: Y(0) - Y(0.92), cls: "dry" }];
    for (let n = 1, a = mix; n < 40 && n * t <= span && a > 0.008; n++, a *= fb) {
      const x = X((n * t) / span), h = Math.max(1.5, lv(a) * (Y(0) - Y(1)));
      bars.push({ x: x - 2, y: Y(0) - h, w: 4, h, cls: n === 1 ? "tap" : "echo" });
    }
    const first = X(t / span), firstY = Y(lv(mix)), second = X((2 * t) / span), secondY = Y(lv(mix * fb));
    return {
      lines: [{ d: path(steps((u) => [X(u), Y(lv(mix * fb ** ((u * span) / t - 1)))]).filter(([x]) => x >= first)), cls: "ghost" }],
      bars,
      handles: [
        { x: first, y: firstY, label: "Time and mix", drag: (px, py) => { put("time", clamp((px - P) / (W - 2 * P), 0, 1) * span); put("mix", unlv(py) * 100); } },
        ...(2 * t <= span && fb > 0 ? [{ x: second, y: secondY, label: "Feedback", drag: (_px: number, py: number) => put("feedback", clamp(unlv(py) / Math.max(0.01, mix), 0, 0.9) * 100) }] : []),
      ],
      notes: [{ x: W - P, y: P + 10, text: `${t.toFixed(0)} ms`, end: true }],
    };
  }
  function reverb(): Drawing {
    const s = v("size"), pre = v("predelay") / 1000, mix = v("mix") / 100;
    const span = [1.5, 3, 6, 10].find((x) => (s + pre) * 1.15 <= x) ?? 10;
    const x0 = pre / span, x1 = (pre + s) / span;
    // the tail falls 60 dB over the decay, a straight line in decibels: from the mix's level to the floor at the decay's end
    const env = (u: number) => (u < x0 ? 0 : lv(mix) * Math.max(0, 1 - (u - x0) / Math.max(0.001, x1 - x0)));
    return {
      lines: [
        { d: path([...steps((u) => [X(u), Y(env(u))] as [number, number]), [X(1), Y(0)], [X(0), Y(0)]]), cls: "fill" },
        { d: path(steps((u) => [X(u), Y(env(u))])), cls: "curve" },
      ],
      bars: [{ x: X(0) - 2, y: Y(0.92), w: 4, h: Y(0) - Y(0.92), cls: "dry" }],
      handles: [
        { x: X(x0), y: Y(env(x0)), label: "Pre-delay", drag: (px) => put("predelay", clamp((px - P) / (W - 2 * P), 0, 1) * span * 1000) },
        { x: X(Math.min(1, x1)), y: Y(0), label: "Decay", drag: (px) => put("size", clamp((px - P) / (W - 2 * P), 0, 1) * span - pre) },
      ],
      notes: [{ x: W - P, y: P + 10, text: `${s.toFixed(1)} s`, end: true }],
    };
  }
  function width(): Drawing {
    const w = v("width") / 100, cx = W / 2, cy = H - P - 6, r = Math.min(W / 2 - P - 10, H - 2 * P - 12);
    const half = (Math.PI / 4) * w; // 100% is the speakers' 90 degrees
    const at = (a: number): [number, number] => [cx + Math.sin(a) * r, cy - Math.cos(a) * r];
    const fan = w < 0.01 ? path([[cx, cy], at(0)]) : path([[cx, cy], ...steps((t) => at(-half + t * 2 * half)), [cx, cy]]);
    return {
      lines: [
        { d: path([[cx, cy], at(-Math.PI / 4)]), cls: "ref" }, { d: path([[cx, cy], at(Math.PI / 4)]), cls: "ref" },
        { d: fan, cls: w < 0.01 ? "curve" : "fillc" },
      ],
      handles: [{ x: at(half)[0], y: at(half)[1], label: "Width", drag: (px, py) => put("width", (Math.atan2(px - cx, cy - py) / (Math.PI / 4)) * 100) }],
      notes: [{ x: at(-Math.PI / 4)[0] - 4, y: at(-Math.PI / 4)[1], text: "L", end: true }, { x: at(Math.PI / 4)[0] + 4, y: at(Math.PI / 4)[1], text: "R" }, { x: cx, y: P + 2, text: w < 0.01 ? "Mono" : `${Math.round(w * 100)}%` }],
    };
  }
  function gain(): Drawing {
    const g = 10 ** (v("db") / 20) * 0.5;
    const yy = (s: number) => Y(0.5 + clamp(s, -1, 1) * 0.45);
    const wave = steps((t) => [X(t), yy(Math.sin(t * Math.PI * 6) * g)]);
    return {
      lines: [
        { d: path([[X(0), yy(1)], [X(1), yy(1)]]), cls: "mark" }, { d: path([[X(0), yy(-1)], [X(1), yy(-1)]]), cls: "mark" },
        { d: path([[X(0), yy(0.5)], [X(1), yy(0.5)]]), cls: "ref" },
        { d: path(wave), cls: g > 1 ? "hot" : "curve" },
      ],
      handles: [{ x: X(0.25 / 3), y: yy(g), label: "Gain", drag: (_px, py) => put("db", db(clamp((Y(0.5) - py) / (Y(0.5) - Y(0.95)), 0.001, 1.2) / 0.5)) }],
      notes: [{ x: W - P, y: P + 10, text: `${v("db") >= 0 ? "+" : ""}${v("db").toFixed(1)} dB`, end: true }],
    };
  }
  function ring(): Drawing {
    const f = v("freq"), mix = v("mix") / 100;
    const cycles = clamp(Math.log2(f) * 2.2, 2, 28);
    const yy = (s: number) => Y(0.5 + s * 0.42);
    return {
      lines: [
        { d: path(steps((t) => [X(t), yy(Math.sin(t * Math.PI * 2))])), cls: "ghost" },
        { d: path(Array.from({ length: 300 }, (_, i) => { const t = i / 299; const x = Math.sin(t * Math.PI * 2); return [X(t), yy(mix * x * Math.sin(t * Math.PI * 2 * cycles) + (1 - mix) * x)] as [number, number]; })), cls: "curve" },
      ],
      handles: [],
      notes: [{ x: W - P, y: P + 10, text: unit.sync && unit.sync !== "off" ? `${unit.sync}` : `${f.toFixed(0)} Hz`, end: true }],
    };
  }
  function lfo(): Drawing {
    const rate = v("rate"), depth = v("depth") / 100, shape = String(unit.shape ?? "sine");
    const synced = unit.sync && unit.sync !== "off";
    const cyc = synced ? 4 : clamp(rate, 0.25, 20);
    const wave = (p: number) => { const f = p - Math.floor(p); return shape === "square" ? (f < 0.5 ? 1 : -1) : shape === "triangle" ? 1 - 4 * Math.abs(f - 0.5) : shape === "sawtooth" ? 2 * f - 1 : Math.sin(p * Math.PI * 2); };
    const yy = (s: number) => Y(0.5 + s * 0.45);
    const pts = Array.from({ length: 400 }, (_, i) => { const t = i / 399; return [X(t), yy(wave(t * cyc) * depth)] as [number, number]; });
    return {
      lines: [{ d: path([[X(0), yy(0)], [X(1), yy(0)]]), cls: "ref" }, { d: path(pts), cls: "curve" }],
      handles: [{ x: X(Math.min(1, 0.25 / cyc)), y: yy(depth), label: "Depth and rate", drag: (px, py) => {
          put("depth", clamp((Y(0.5) - py) / (Y(0.5) - Y(0.95)), 0, 1) * 100);
          if (!synced) put("rate", 0.25 / clamp((px - P) / (W - 2 * P), 0.0125, 1));
        } }],
      notes: [{ x: W - P, y: P + 10, text: synced ? String(unit.sync) : `${rate.toFixed(2)} Hz`, end: true }],
    };
  }
  function duck(depths: { key: string; f: number; cls: string }[]): Drawing {
    const a = v("attack") / 1000, r = v("release") / 1000, span = [0.6, 1.2, 2.4, 4].find((x) => 0.05 + a + r * 1.4 <= x) ?? 4;
    const lines: Drawing["lines"] = [{ d: path([[X(0), Y(0.92)], [X(1), Y(0.92)]]), cls: "ref" }];
    const g = (t: number, d: number) => { const s = t - 0.05; if (s < 0) return 1; if (s < a) return 1 - d * (s / Math.max(a, 1e-4)); return 1 - d * Math.exp(-(s - a) / Math.max(r / 3, 1e-4)); };
    for (const x of depths) lines.push({ d: path(steps((u) => [X(u), Y(0.92 * g(u * span, x.f))])), cls: x.cls });
    const main = depths[0];
    const rx = 0.05 + a + r / 3;
    return {
      lines,
      bars: [{ x: X(0.05 / span) - 2, y: Y(0.92), w: 4, h: Y(0) - Y(0.92), cls: "dry" }],
      handles: depths.length === 1 ? [
        { x: X((0.05 + a) / span), y: Y(0.92 * (1 - main.f)), label: "Depth", drag: (_px, py) => put(main.key, clamp(1 - (H - P - py) / ((H - 2 * P) * 0.92), 0, 1) * 100) },
        { x: X(Math.min(1, rx / span)), y: Y(0.92 * g(rx, main.f)), label: "Release", drag: (px) => put("release", clamp(((px - P) / (W - 2 * P)) * span - 0.05 - a, 0.01, 1) * 3000) },
      ] : [],
      notes: depths.length > 1 ? [{ x: W - P, y: P + 10, text: `${depths.length} bands, low to high`, end: true }] : [],
    };
  }
  function tune(): Drawing {
    const speed = v("speed"), amount = v("amount") / 100;
    const notes = [0.2, 0.45, 0.7];
    const voice = (t: number) => 0.45 + 0.18 * Math.sin(t * 9) + 0.06 * Math.sin(t * 31);
    const near = (y: number) => notes.reduce((b, n) => (Math.abs(n - y) < Math.abs(b - y) ? n : b), notes[0]);
    let y = voice(0); const k = 1 - Math.exp(-1 / Math.max(1, speed / 4));
    const pulled = steps((t) => { const tgt = near(voice(t)); y += (tgt - y) * k; return [X(t), Y(voice(t) + (y - voice(t)) * amount)]; });
    return {
      lines: [...notes.map((n) => ({ d: path([[X(0), Y(n)], [X(1), Y(n)]]), cls: "ref" })), { d: path(steps((t) => [X(t), Y(voice(t))])), cls: "ghost" }, { d: path(pulled), cls: "curve" }],
      handles: [],
    };
  }
  function keyfilter(): Drawing {
    // 30 Hz to 16 kHz across, 0 dB at the top down to -48; fine steps so a 10-cent dip still shows
    const lo = Math.log(30), hi = Math.log(16000), at = (t: number) => Math.exp(lo + t * (hi - lo));
    const M = 1400, fs = Array.from({ length: M + 1 }, (_, i) => at(i / M));
    const yy = (d: number) => Y(0.94 + clamp(d, -48, 0) / 48 * 0.94);
    const dbs = keyFilterDb(unit, fs);
    const pts = fs.map((_, i) => [X(i / M), yy(dbs[i])] as [number, number]);
    const cuts = keyFilterNotes(unit.key, unit.scale, v("top"));
    const near = cuts.reduce((b, f) => (Math.abs(Math.log(f / 1000)) < Math.abs(Math.log(b / 1000)) ? f : b), cuts[0] ?? 1000);
    const tx = (f: number) => (Math.log(f) - lo) / (hi - lo);
    const names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
    return {
      lines: [
        { d: path([[X(0), yy(0)], [X(1), yy(0)]]), cls: "ref" },
        { d: path([[X(tx(v("top"))), Y(0)], [X(tx(v("top"))), Y(1)]]), cls: "mark" },
        { d: path(pts), cls: "curve" },
      ],
      handles: [{ x: X(tx(near)), y: yy(-v("amount")), label: "Amount", drag: (_px, py) => put("amount", clamp((Y(0.94) - py) / (Y(0.94) - Y(0)), 0, 1) * 48) }],
      notes: [{ x: W - P, y: H - P - 2, text: `${names[Math.round(Number(unit.key) || 0) % 12]} ${unit.scale ?? "major"}`, end: true }],
    };
  }
  function bands(): Drawing {
    const ks = [["low", "Low"], ["mid", "Mid"], ["high", "High"]];
    const bw = (W - 2 * P) / 3;
    return {
      lines: [],
      bars: ks.map(([k], i) => { const f = v(k) / 24; return { x: P + i * bw + bw * 0.25, y: Y(1), w: bw * 0.5, h: f * (Y(0) - Y(1)), cls: "duck" }; }),
      handles: [],
      notes: ks.map(([, l], i) => ({ x: P + i * bw + bw * 0.5, y: H - P - 2, text: l })),
    };
  }

  const drawing = $derived.by((): Drawing | null => {
    void W; void reduction;
    switch (unit.kind) {
      case "comp": return comp();
      case "drive": return drive();
      case "softclip": return clip();
      case "delay": return delay();
      case "reverb": return reverb();
      case "width": return width();
      case "gain": return gain();
      case "ringmod": return ring();
      case "keyfilter": return keyfilter();
      case "lfo": return lfo();
      case "sc": return duck([{ key: "depth", f: v("depth") / 100, cls: "curve" }]);
      // one curve per band (the Detail knob), low band in the effect's colour, the top band in the third colour
      case "scmb": { const ds = bandDepths(v("detail"), v("low"), v("mid"), v("high")); return duck(ds.map((d, i) => ({ key: "", f: d / 100, cls: i === 0 ? "curve" : i === ds.length - 1 ? "c3" : "c2" }))); }
      case "autotune": return tune();
      case "sidechain": return bands();
      default: return null;
    }
  });

  // ---- dragging a handle ------------------------------------------------------------------------
  let svg = $state<SVGSVGElement>();
  let held = $state(-1), near = $state(-1);
  const local = (e: { clientX: number; clientY: number }) => { const r = svg!.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const hit = (x: number, y: number, reach: number) => {
    let best = -1, bd = reach;
    drawing?.handles.forEach((h, i) => { const d = Math.hypot(h.x - x, h.y - y); if (d < bd) { bd = d; best = i; } });
    return best;
  };
  function down(e: PointerEvent) {
    if (!drawing || e.button !== 0) return;
    const [x, y] = local(e), i = hit(x, y, e.pointerType === "mouse" ? 14 : 24);
    if (i < 0) return;
    e.preventDefault(); held = i;
    try { svg!.setPointerCapture(e.pointerId); } catch { /* still works */ }
  }
  function move(e: PointerEvent) {
    const [x, y] = local(e);
    if (held < 0) { if (e.pointerType === "mouse") near = hit(x, y, 14); return; }
    drawing?.handles[held]?.drag(x, y);
  }
  function up() { held = -1; }
  const grabs = (t: Touch) => { const [x, y] = local(t); return hit(x, y, 24) >= 0; };
</script>

{#if drawing}
  <div class="scope" class:off={!on} bind:clientWidth={W} data-fx-scope={unit.kind}>
    <svg bind:this={svg} width={W} height={H} viewBox="0 0 {W} {H}" role="img" aria-label="{UNITS[unit.kind].name}: what it does to the sound"
         class:grab={near >= 0 || held >= 0}
         onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up} onpointerleave={() => (near = -1)} use:holdTouchOn={grabs}>
      {#each [0.25, 0.5, 0.75] as g (g)}<line class="grid" x1={X(0)} x2={X(1)} y1={Y(g)} y2={Y(g)} />{/each}
      {#each drawing.bars ?? [] as b, i (i)}<rect class="bar {b.cls}" x={b.x} y={b.y} width={b.w} height={Math.max(0, b.h)} rx="1.5" />{/each}
      {#each drawing.lines as l, i (i)}<path class="ln {l.cls}" d={l.d} />{/each}
      {#each drawing.notes ?? [] as n, i (i)}<text class="note" x={n.x} y={n.y} text-anchor={n.end ? "end" : n.x === W / 2 ? "middle" : "start"} dominant-baseline="hanging">{n.text}</text>{/each}
      {#each drawing.handles as h, i (i)}
        <circle class="handle" class:hot={i === near || i === held} cx={h.x} cy={h.y} r={i === held ? 7 : 5.5}><title>{h.label}: drag</title></circle>
      {/each}
    </svg>
  </div>
{/if}

<style>
  .scope { position: relative; width: 100%; min-width: 0; border-radius: var(--r-md); background: rgb(0 0 0 / 0.28); box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.04), inset 0 0 0 1px var(--line); overflow: hidden; }
  :global(html[data-theme="light"]) .scope { background: rgb(255 255 255 / 0.55); }
  svg { display: block; touch-action: pan-y; }
  svg.grab { cursor: grab; }
  .grid { stroke: var(--line); stroke-width: 1; }
  .ln { fill: none; stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; transition: d 120ms ease-out; }
  .curve { stroke: hsl(var(--fh, 200) 75% 68%); }
  .c2 { stroke: hsl(calc(var(--fh, 200) + 60) 70% 66%); }
  .c3 { stroke: hsl(calc(var(--fh, 200) + 130) 70% 66%); }
  .hot { stroke: #ff6b6b; }
  .ghost { stroke: var(--text-3); stroke-width: 1.2; opacity: 0.55; }
  .ref { stroke: var(--line-2); stroke-width: 1; stroke-dasharray: 3 4; }
  .mark { stroke: hsl(var(--fh, 200) 60% 60% / 0.7); stroke-width: 1.2; stroke-dasharray: 5 4; }
  .fill { fill: hsl(var(--fh, 200) 75% 60% / 0.18); stroke: none; }
  .fillc { fill: hsl(var(--fh, 200) 75% 60% / 0.22); stroke: hsl(var(--fh, 200) 75% 68%); stroke-width: 1.5; }
  .bar.dry { fill: var(--text-3); }
  .bar.tap { fill: hsl(var(--fh, 200) 75% 68%); }
  .bar.echo { fill: hsl(var(--fh, 200) 70% 60% / 0.7); }
  .bar.duck { fill: hsl(var(--fh, 200) 70% 60% / 0.6); }
  .bar.gr { fill: #ffb454; }
  .note { fill: var(--text-3); font: 500 10px/1 var(--font); font-variant-numeric: tabular-nums; }
  .handle { fill: var(--bg, #15161a); stroke: hsl(var(--fh, 200) 80% 72%); stroke-width: 2; transition: r 120ms ease-out; }
  .handle.hot { fill: hsl(var(--fh, 200) 80% 72%); }
  .off .ln, .off .bar, .off .handle { filter: saturate(0); opacity: 0.6; }
  @media (prefers-reduced-motion: reduce) { .ln, .handle { transition: none; } }
</style>
