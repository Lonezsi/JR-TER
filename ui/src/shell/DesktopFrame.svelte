<!-- The strip across the top of the JRITER.exe window: what a desktop app has that a tab has
     not. It says what the tray app is doing (watching, paused, working, gone) and lets
     you pause it. Only drawn in desktop mode (lib/desktop.svelte.ts). -->
<script lang="ts">
  import Switch from "$ui/Switch.svelte";
  import { desktop } from "$lib/desktop.svelte";
  import { setPaused } from "$lib/desktopActions";
  import { plural } from "$lib/util";

  // Re-read the clock now and then so "2 min ago" keeps up.
  let clock = $state(Date.now());
  $effect(() => { const t = setInterval(() => { clock = Date.now(); }, 15000); return () => clearInterval(t); });

  const st = $derived(desktop.state);
  const working = $derived(!!st?.jobs.some((j) => !j.done) || st?.last?.kind === "work");
  const mood = $derived(!desktop.reachable ? "gone" : st?.paused ? "paused" : working ? "working" : "watching");

  function ago(at: number | undefined): string {
    if (!at) return "";
    const s = Math.max(0, Math.round((clock - at) / 1000));
    if (s < 45) return "just now";
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    return `${Math.round(s / 3600)} h ago`;
  }

  const line = $derived.by(() => {
    if (!desktop.reachable || !st) return "The tray app isn't running. Open the library from its tray icon.";
    const n = st.folders.length;
    const bits = [st.paused ? "Paused" : n ? `Watching ${plural(n, "folder")}` : "No folders watched yet"];
    if (st.last?.at) bits.push(`checked ${ago(st.last.at)}`);
    if (st.last?.text) bits.push(st.last.text);
    return bits.join(" · ");
  });
</script>

<div class="frame" role="status">
  <span class="mark">JR!TER <span class="kind">desktop</span></span>
  <span class="dot {mood}" aria-hidden="true"></span>
  <span class="line grow truncate" title={line}>{line}</span>
  {#if desktop.reachable && st}
    <span class="mini" title={st.paused ? "Watching is paused" : "Watching your folders"}>
      <Switch checked={!st.paused} label="Watch the folders" onchange={(on) => setPaused(!on)} />
    </span>
  {/if}
</div>

<style>
  .frame {
    position: fixed; z-index: 3; left: 0; right: 0; top: 0; height: var(--frame-h);
    display: flex; align-items: center; gap: var(--s3); padding: 0 var(--s4);
    background: color-mix(in srgb, var(--text) 7%, transparent);
    border-bottom: 1px solid var(--line, color-mix(in srgb, var(--text) 12%, transparent));
    font-size: var(--t-xs); color: var(--text-2); user-select: none;
  }
  .mark { flex: none; font: 800 var(--t-xs)/1 var(--display); letter-spacing: 0.08em; color: var(--text); }
  .kind { font-family: var(--font); font-weight: 600; letter-spacing: 0; color: var(--text-3); margin-left: var(--s1); }
  .dot { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--text-3); }
  .dot.watching { background: #4cc38a; }
  .dot.paused { background: #f2b84b; }
  .dot.gone { background: #e5645a; }
  .dot.working { background: #4cc38a; animation: beat 1s ease-in-out infinite; }
  @keyframes beat { 50% { transform: scale(1.6); opacity: 0.55; } }
  .line { min-width: 0; }
  /* The switch is a full-size control: shrunk to sit in a slim strip, not redrawn. */
  .mini { flex: none; display: inline-flex; zoom: 0.62; }
  @media (prefers-reduced-motion: reduce) { .dot.working { animation: none; } }
</style>
