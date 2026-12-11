// mixgraph.js: the mixer as Web Audio nodes. Model and maths: mixer.js.
//
//   const mix = createMixer(ctx);
//   mix.input(i)   the node track i's instrument plays into
//   mix.master()   a node that goes straight to the master (previews)
//   mix.sync(song) make the graph match the song (cheap; call after any change)
//   mix.cut()      silence hanging tails
//   mix.ready()    a promise that settles when every plugin that is loading has loaded or failed
//   mix.plugins()  [{ fx, status: "loading"|"on"|"blocked"|"failed", error, inst }] for the plugin effects now in the graph
//   mix.levels()   { tracks: [dB...], buses: [dB...], master: dB } for the meters
//
// Every effect but a plugin or a sound script is built by rack.js (buildUnit). A sound script ("dsp") runs dsp.js
// in an AudioWorklet; the same file is the worklet module, loaded once per audio context (Bounce's too).
// Track: input -> inserts -> width -> pan -> fader -> meter -> its out (the master or a bus), and
//        fader -> one send gain per bus -> that bus.
// Bus:   input -> inserts -> width -> pan -> volume -> meter -> its out (the master or another bus), and
//        a mute that is a gain at 0.
// Master: bus -> inserts (its limiter is the last of them, a card like any other) -> width -> volume -> meter -> speakers.
// A sidechain effect (sc, scmb) hears the strip fx.src before its fader (a worklet, duck-worklet.js).
// Outputs are rewired only when they change; mixer.js keeps buses from going round in a loop.
import { FX, ensureMix, trackGain, level, chainKey } from "./mixer.js";
import { allowed, loadPlugin, sitesReady } from "./wamhost.js";
import { buildUnit } from "./rack.js";

// dsp.js as the worklet module, added once per audio context.
const dspLoads = new WeakMap();
function dspModule(ctx) {
  if (!dspLoads.has(ctx)) dspLoads.set(ctx, ctx.audioWorklet.addModule(new URL("./dsp.js", import.meta.url).href));
  return dspLoads.get(ctx);
}

// duck-worklet.js as the worklet module, the same way.
const duckLoads = new WeakMap();
function duckModule(ctx) {
  if (!duckLoads.has(ctx)) duckLoads.set(ctx, ctx.audioWorklet.addModule(new URL("./duck-worklet.js", import.meta.url).href));
  return duckLoads.get(ctx);
}

export function createMixer(ctx) {
  const gain = (v = 1) => { const g = ctx.createGain(); g.gain.value = v; return g; };
  const at = () => ctx.currentTime;
  const ease = (param, v) => param.setTargetAtTime(v, at(), 0.02);

  // One effect: { in, out, set(fx) }.
  // Plugins (WAM): sound passes straight through until the plugin has loaded, and for good if it is
  // blocked (its site not allowed here) or fails. `live` holds one status per plugin in the graph.
  const live = new Set(), pending = new Set();
  function plugin(fx) {
    const inp = gain(1), out = gain(1);
    inp.connect(out);
    const st = { fx, status: "blocked", error: "", inst: null };
    live.add(st);
    if (fx.url) {
      // Which sites are approved is the server's to say: wait for it, then load or stay blocked.
      st.status = "loading";
      const job = sitesReady().then(() => {
        if (!allowed(fx.url)) { st.status = "blocked"; return; }
        return loadPlugin(ctx, fx.url, fx.state).then((inst) => {
          if (!live.has(st)) { inst.destroy(); return; } // taken out while loading
          st.inst = inst; st.status = "on";
          inp.disconnect(); inp.connect(inst.node); inst.node.connect(out);
        }, (e) => { st.status = "failed"; st.error = (e && e.message) || "The plugin would not load."; });
      }).finally(() => pending.delete(job));
      pending.add(job);
    }
    return { in: inp, out, set: () => {}, destroy: () => {
      live.delete(st);
      if (st.inst) { try { st.inst.node.disconnect(); } catch { /* gone */ } st.inst.destroy(); st.inst = null; }
    } };
  }
  // A sound script: sound passes straight through until the worklet is ready, and if the script doesn't compile.
  function script(fx) {
    const inp = gain(1), out = gain(1);
    inp.connect(out);
    const st = { fx, status: "loading", error: "", inst: null };
    live.add(st);
    let node = null, sent = { code: fx.code || "", values: JSON.stringify(fx.values || {}) };
    if (!ctx.audioWorklet || typeof AudioWorkletNode !== "function") { st.status = "failed"; st.error = "This browser can't run sound scripts."; }
    else {
      const job = dspModule(ctx).then(() => {
        if (!live.has(st)) return;
        // No outputChannelCount: the output follows the input (a mono track stays mono, so its pan law is unchanged).
        node = new AudioWorkletNode(ctx, "jriter-dsp", { numberOfInputs: 1, numberOfOutputs: 1,
          processorOptions: { code: st.fx.code || "", values: st.fx.values || {} } });
        sent = { code: st.fx.code || "", values: JSON.stringify(st.fx.values || {}) };
        node.port.onmessage = (e) => {
          const d = e.data || {};
          if (d.error) { st.status = "failed"; st.error = d.error; } else if (d.ok) { st.status = "on"; st.error = ""; }
        };
        st.status = "on";
        inp.disconnect(); inp.connect(node); node.connect(out);
      }, (e) => { st.status = "failed"; st.error = (e && e.message) || "The script engine would not load."; }).finally(() => pending.delete(job));
      pending.add(job);
    }
    return { in: inp, out, set: (f) => {
      st.fx = f;
      if (!node) return;
      const code = f.code || "", values = JSON.stringify(f.values || {});
      if (code === sent.code && values === sent.values) return;
      sent = { code, values };
      node.port.postMessage({ code, values: f.values || {} });
    }, destroy: () => {
      live.delete(st);
      if (node) { try { node.disconnect(); } catch { /* gone */ } node.port.onmessage = null; node = null; }
    } };
  }
  // The ducking effects (sc, scmb): sound passes untouched until the worklet is ready. Each has a `key` node that sync()
  // feeds from the strip named in fx.src (taken before that strip's fader, so muting or lowering it doesn't stop the ducking).
  const ducks = new Set();
  const duckOpts = (f) => ({ threshold: f.threshold, depth: f.depth ?? 70, attack: f.attack, release: f.release,
    multiband: f.type === "scmb", low: f.low ?? 80, mid: f.mid ?? 40, high: f.high ?? 10, bands: f.detail ?? 3 });
  function duck(fx) {
    const inp = gain(1), out = gain(1), key = gain(1);
    inp.connect(out);
    const st = { fx, key, from: null };
    ducks.add(st);
    let node = null;
    if (ctx.audioWorklet && typeof AudioWorkletNode === "function") {
      const job = duckModule(ctx).then(() => {
        if (!ducks.has(st)) return;
        // No outputChannelCount (and one input): the output follows the input, so a mono track stays mono (no +3 dB).
        // The key goes in on the node's `key` AudioParam.
        node = new AudioWorkletNode(ctx, "jriter-duck", { numberOfInputs: 1, numberOfOutputs: 1, processorOptions: duckOpts(st.fx) });
        inp.disconnect(); inp.connect(node); key.connect(node.parameters.get("key")); node.connect(out);
      }, () => { /* no worklet: the sound passes */ }).finally(() => pending.delete(job));
      pending.add(job);
    }
    return { in: inp, out, set: (f) => { st.fx = f; if (node) node.port.postMessage(duckOpts(f)); }, destroy: () => {
      ducks.delete(st);
      if (st.from) { try { st.from.disconnect(key); } catch { /* gone */ } st.from = null; }
      if (node) { try { key.disconnect(); node.disconnect(); } catch { /* gone */ } node = null; }
    } };
  }
  let bpm = 120; // the song's tempo: a synced ring modulator's carrier follows it
  function build(fx) {
    if (fx.type === "wam") return plugin(fx);
    if (fx.type === "dsp") return script(fx);
    if (fx.type === "sc" || fx.type === "scmb") return duck(fx);
    if (fx.type === "eq") {
      const u = buildUnit(ctx, { id: "eq", kind: "eq", on: true }, { bands: fx.bands });
      return { in: u.input, out: u.output, set: (p) => u.set(null, { bands: p.bands }) };
    }
    // comp, drive, delay, reverb, limiter, softclip, ringmod, keyfilter: rack.js builds them all.
    const u = buildUnit(ctx, { ...fx, kind: fx.type }, { bpm });
    return { in: u.input, out: u.output, set: (p) => u.set({ ...p, kind: p.type }, { bpm }), destroy: u.stop };
  }

  // A chain sits between `head` and `tail`. rebuild() rewires when effects were added/removed/bypassed.
  function chain(head, tail) {
    let key = null, nodes = [];
    head.connect(tail);
    return (fxList) => {
      const liveFx = fxList.filter((f) => f.on);
      const k = chainKey(fxList);
      if (k !== key) {
        key = k;
        head.disconnect();
        for (const n of nodes) { try { n.out.disconnect(); } catch { /* already free */ } if (n.destroy) n.destroy(); }
        nodes = liveFx.map(build);
        let prev = head;
        for (const n of nodes) { prev.connect(n.in); prev = n.out; }
        prev.connect(tail);
      }
      liveFx.forEach((f, i) => nodes[i].set(f));
    };
  }

  const analyser = () => { const a = ctx.createAnalyser(); a.fftSize = 512; return a; };
  const peak = (a, buf) => { a.getFloatTimeDomainData(buf); return level(buf); };
  const buf = new Float32Array(512);

  // master
  const bus = gain(1), masterVol = gain(0.8);
  const masterMeter = analyser();
  const masterHead = gain(1);
  bus.connect(masterHead);
  // Every strip has a stereo width stage (rack.js's width unit, the one width maths) just before its pan.
  const widthStage = (to) => { const w = buildUnit(ctx, { kind: "width", width: 100 }, {}); w.output.connect(to); return w; };
  const masterWid = widthStage(masterVol);
  const masterChain = chain(masterHead, masterWid.input);
  masterVol.connect(masterMeter); masterMeter.connect(ctx.destination);
  const direct = gain(1); direct.connect(bus);

  // The buses: as many as the song has, made when first needed.
  const buses = [];
  function addBus() {
    const inp = gain(1), pan = ctx.createStereoPanner(), vol = gain(0.8), meter = analyser();
    pan.connect(vol); vol.connect(meter);
    const wid = widthStage(pan);
    const b = { inp, pan, wid, vol, meter, out: null, apply: chain(inp, wid.input) };
    buses.push(b);
  }
  // "b<i>" is a bus's input, "t<i>" a track strip's head (its input node is swapped on every stop, the head stays).
  const dest = (o) => (o && o[0] === "b" && buses[+o.slice(1)] ? buses[+o.slice(1)].inp
    : o && o[0] === "t" && strips[+o.slice(1)] ? strips[+o.slice(1)].head : bus);
  // Point a meter (the last node of a strip or a bus) at where it goes, if that changed.
  function route(x, o) {
    if (x.out === o) return;
    try { x.meter.disconnect(); } catch { /* not connected yet */ }
    x.meter.connect(dest(o));
    x.out = o;
  }

  const strips = [];
  function addStrip() {
    const inp = gain(1), pan = ctx.createStereoPanner(), fader = gain(0.8), meter = analyser();
    pan.connect(fader); fader.connect(meter);
    const head = gain(1); inp.connect(head);
    const wid = widthStage(pan);
    const s = { inp, head, pan, wid, fader, meter, sends: [], out: null, apply: chain(head, wid.input) };
    strips.push(s);
  }
  // A send per bus, from the strip's fader. It is wired to the bus only while it is turned up: a bus may
  // feed a track, and a silent send back would still close a loop, which Web Audio mutes.
  function sendsFor(s, n) {
    while (s.sends.length < n) { const g = gain(0); s.fader.connect(g); g.to = null; s.sends.push(g); }
    while (s.sends.length > n) s.sends.pop().disconnect();
  }
  function wireSend(g, k, v) {
    const to = v > 0 ? buses[k].inp : null;
    if (g.to === to) return;
    if (g.to) { try { g.disconnect(g.to); } catch { /* already free */ } }
    if (to) g.connect(to);
    g.to = to;
  }

  return {
    input: (i) => { while (strips.length <= i) addStrip(); return strips[i].inp; },
    master: () => direct,
    sync(song) {
      ensureMix(song);
      if (Number.isFinite(song.bpm) && song.bpm > 0) bpm = song.bpm;
      const nb = song.mixer.buses.length;
      while (buses.length < nb) addBus();
      // Fewer buses than before: the extra ones go quiet and are unhooked, everything is re-pointed below.
      while (buses.length > nb) { const b = buses.pop(); for (const s of strips) if (s.sends.length > buses.length) s.sends.pop().disconnect(); b.inp.disconnect(); b.wid.output.disconnect(); b.pan.disconnect(); b.vol.disconnect(); b.meter.disconnect(); for (const x of [...strips, ...buses]) if (x.out && x.out !== "m") x.out = null; }
      if (strips.length !== song.tracks.length) for (const x of [...strips, ...buses]) if (x.out && x.out[0] === "t") x.out = null;
      while (strips.length < song.tracks.length) addStrip();
      while (strips.length > song.tracks.length) { const s = strips.pop(); s.inp.disconnect(); s.head.disconnect(); s.wid.output.disconnect(); s.pan.disconnect(); s.fader.disconnect(); s.meter.disconnect(); s.sends.forEach((g) => g.disconnect()); }
      const solo = song.tracks.some((t) => t.solo);
      song.tracks.forEach((t, i) => {
        const s = strips[i];
        s.apply(t.fx);
        ease(s.pan.pan, t.pan);
        s.wid.set({ width: t.width });
        ease(s.fader.gain, trackGain(t, solo));
        sendsFor(s, nb);
        t.sends.forEach((v, k) => { wireSend(s.sends[k], k, v); ease(s.sends[k].gain, v); });
        route(s, t.out);
      });
      song.mixer.buses.forEach((b, i) => {
        const x = buses[i];
        x.apply(b.fx);
        ease(x.pan.pan, b.pan);
        x.wid.set({ width: b.width });
        ease(x.vol.gain, b.mute ? 0 : b.volume);
        route(x, b.out);
      });
      masterChain(song.mixer.master.fx);
      for (const st of ducks) {
        const src = st.fx.src, from = !src ? null : src[0] === "t" ? strips[+src.slice(1)]?.pan : buses[+src.slice(1)]?.pan;
        if ((from || null) === st.from) continue;
        if (st.from) { try { st.from.disconnect(st.key); } catch { /* gone */ } }
        if (from) from.connect(st.key);
        st.from = from || null;
      }
      masterWid.set({ width: song.mixer.master.width });
      ease(masterVol.gain, song.mixer.master.volume);
    },
    cut() {
      for (const s of strips) {
        s.inp.disconnect();
        s.inp = gain(1); s.inp.connect(s.head);
      }
    },
    ready: () => Promise.allSettled([...pending]),
    plugins: () => [...live].map((x) => ({ ...x })),
    levels: () => ({ tracks: strips.map((s) => peak(s.meter, buf)), buses: buses.map((b) => peak(b.meter, buf)), master: peak(masterMeter, buf) }),
  };
}
