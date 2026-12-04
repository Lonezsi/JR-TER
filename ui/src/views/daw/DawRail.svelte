<!-- The DAW's side of the app's sidebar, while #/daw is open (Sidebar.svelte puts it where the
     lists are; they come back when you leave).

     For a library song's project: From the song, the bounces that kept their project (open one), and who is in the project
     with you (live, from together.js) and the friends you share the song with (a chip copies
     the link they open, #/shared/SHARE/daw/ID). Then the sounds: the same SoundBrowser the
     Browser view shows. A friend in the song sees who is in it, not the owner's bounces or friends. -->
<script lang="ts">
  import Icon from "$ui/Icon.svelte";
  import { get } from "$lib/api";
  import { on } from "$lib/bus";
  import { toast } from "$lib/toast.svelte";
  import { href } from "$lib/router.svelte";
  import SoundBrowser from "./SoundBrowser.svelte";
  import type { DawProject } from "./project.svelte";

  let { project }: { project: DawProject } = $props();

  const songId = $derived(project.songId);
  const TABS: Record<string, string> = { chords: "the chords", rack: "the Drumroll", roll: "the Roll", script: "the script", song: "the Layout", mixer: "the Mixer", sampler: "the Browser" };

  type Bounce = { id: number; n: number };
  type Friend = { id: number; to_name: string };
  let bounces = $state.raw<Bounce[]>([]);
  let friends = $state.raw<Friend[]>([]);

  async function loadBounces(id: string) {
    try {
      const j = await get<{ versions?: { id: number; n: number; has_daw?: boolean }[] }>(`/api/songs/${encodeURIComponent(id)}/versions`);
      if (id === songId) bounces = (j.versions || []).filter((v) => v.has_daw).map((v) => ({ id: v.id, n: v.n }));
    } catch { /* the list is a convenience */ }
  }
  async function loadFriends(id: string) {
    try {
      const j = await get<{ shares?: { id: number; to_name: string; to_account?: unknown; revoked_at?: unknown }[] }>(`/api/shares?song=${encodeURIComponent(id)}`);
      if (id === songId) friends = (j.shares || []).filter((s) => s.to_account && !s.revoked_at).map((s) => ({ id: s.id, to_name: s.to_name }));
    } catch { /* the list is a convenience */ }
  }
  $effect(() => {
    const id = songId;
    bounces = []; friends = [];
    if (!id || project.share) return;
    loadBounces(id); loadFriends(id);
    const stops = [on("versions:changed", () => loadBounces(id)), on("shares:changed", () => loadFriends(id))];
    return () => stops.forEach((stop) => stop());
  });

  function copyLink(f: Friend) {
    if (!songId) return;
    const link = `${location.origin}/${href.guestDaw(f.id, songId)}`;
    (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(
      () => toast(`Link copied. ${f.to_name} opens it signed in.`), () => toast(link));
  }
</script>

<div class="dawrail" data-daw="rail">
  {#if songId}
    <section class="song" aria-label="This song's project">
      {#if !project.share}
        <button class="btn sm tint wide" onclick={() => project.fromSong()} data-daw="fromsong"
                title="Build this project from the song: its arrangement as clips and every vocal take as its own track, effects live in the mixer">
          <Icon name="songs" size={14} /> From the song
        </button>
      {/if}
      {#if bounces.length}
        <div class="row" role="group" aria-label="Bounces">
          <span class="label">Bounces</span>
          {#each bounces as b (b.id)}
            <button class="chip" onclick={() => project.openVersion(b.id)} title="Open the project that made v{b.n}" data-daw="bounce-chip">v{b.n}</button>
          {/each}
        </div>
      {/if}
      {#if project.people.length || friends.length}
        <div class="row" role="group" aria-label="Together">
          <span class="label">Together</span>
          {#each project.people as p (p.id)}
            {@const tip = `${p.name} is on ${TABS[p.cursor?.tab ?? ""] ?? "the DAW"}`}
            <span class="badge" style:--hue={p.hue} title={tip} aria-label={tip}>{String(p.name).slice(0, 1).toUpperCase()}</span>
          {/each}
          {#each friends as f (f.id)}
            <button class="chip" onclick={() => copyLink(f)} title="Copy the link {f.to_name} opens to edit with you">{f.to_name}</button>
          {/each}
        </div>
      {/if}
      {#if project.offline}<p class="note">Offline: the project is kept in this browser until the server answers.</p>{/if}
    </section>
  {/if}
  <SoundBrowser {project} />
</div>

<style>
  .dawrail { display: flex; flex-direction: column; gap: var(--s3); min-width: 0; }
  .song { display: flex; flex-direction: column; gap: var(--s2); }
  .wide { width: 100%; justify-content: center; }
  .row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s1); }
  .label { font-size: var(--t-xs); font-weight: 600; color: var(--text-3); margin-right: var(--s1); }
  .badge {
    width: 24px; height: 24px; border-radius: 50%; display: grid; place-items: center;
    font-size: var(--t-xs); font-weight: 700; color: #fff; background: hsl(var(--hue, 200) 55% 42%);
  }
  .note { margin: 0; font-size: var(--t-xs); color: var(--text-3); }
</style>
