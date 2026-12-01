<!-- "This PC": what only the desktop can do, as buttons in the sidebar (desktop mode only).
     The same actions are in the palette, under "This PC". -->
<script lang="ts">
  import Icon from "$ui/Icon.svelte";
  import Switch from "$ui/Switch.svelte";
  import { desktop } from "$lib/desktop.svelte";
  import { openFolders, openSetup, checkNow, renderFlp, pluginsOfProject, vstRender, openLog, setLogon } from "$lib/desktopActions";

  const st = $derived(desktop.state);
  const tools = $derived([
    { icon: "folder", tip: "Watched folders", run: openFolders, on: true },
    { icon: "refresh", tip: "Check now", run: checkNow, on: true },
    { icon: "flp", tip: st && !st.fl ? "Render an .flp (FL Studio was not found on this PC)" : "Render an .flp", run: renderFlp, on: !st || st.fl },
    { icon: "plug", tip: "Plugins of a project", run: pluginsOfProject, on: true },
    { icon: "piano", tip: st && !st.plugalyzer ? "VST render (the VST host was not found on this PC)" : "VST render", run: vstRender, on: !st || st.plugalyzer },
    { icon: "log", tip: "Open the log", run: openLog, on: true },
    { icon: "settings", tip: "This PC settings", run: () => openSetup(), on: true },
  ]);
</script>

<div class="pc">
  <div class="head"><Icon name="server" size={12} /><span>This PC</span></div>
  <div class="tools">
    {#each tools as t (t.icon)}
      <button class="icon-btn sm" title={t.tip} aria-label={t.tip} disabled={!desktop.reachable || !t.on} onclick={t.run}><Icon name={t.icon} size={16} /></button>
    {/each}
  </div>
  <label class="logon">
    <Icon name="power" size={14} /><span class="grow">Start at logon</span>
    <Switch checked={st?.logon ?? false} label="Start at logon" disabled={!desktop.reachable || !st} onchange={setLogon} />
  </label>
</div>

<style>
  .pc { display: flex; flex-direction: column; gap: var(--s2); padding: var(--s2) var(--s2) var(--s3); border-top: 1px solid color-mix(in srgb, var(--text) 10%, transparent); }
  .head { display: flex; align-items: center; gap: var(--s2); font: 600 var(--t-xs)/1 var(--font); color: var(--text-3); padding: var(--s1) 0; }
  .tools { display: flex; gap: var(--s1); flex-wrap: wrap; }
  .tools .icon-btn:disabled { opacity: 0.4; }
  .logon { display: flex; align-items: center; gap: var(--s2); font-size: var(--t-sm); color: var(--text-2); }
</style>
