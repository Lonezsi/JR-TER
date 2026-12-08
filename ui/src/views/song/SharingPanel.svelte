<!-- Who this song is shared with, and the way to share it with somebody else or take it
     back. What they made stays theirs; the Words/Sound they changed on yours is listed in
     "Changes by others" below, each with an Undo. -->
<script lang="ts">
  import Icon from "$ui/Icon.svelte";
  import { get, del, patch, attempt } from "$lib/api";
  import { emit } from "$lib/bus";
  import { copyText } from "$lib/actions";
  import ListenChange from "./ListenChange.svelte";
  import { listenEnds } from "./listenFor";
  import { resource } from "$lib/resource.svelte";
  import { contextMenu, showMenu, type MenuItem } from "$lib/menu.svelte";
  import { confirm, sheet } from "$lib/dialog.svelte";
  import { when } from "$lib/util";
  import { useSong } from "./song.svelte";
  import { shareSong } from "./share";

  interface Share { id: number; to_name: string; to_handle?: string; created_at?: number }
  const song = useSong();
  const shares = resource<{ shares: Share[] }>(() => get(`/api/shares?song=${song.id}`), { on: ["shares:changed"] });
  const list = $derived(shares.data?.shares || []);

  async function revoke(s: Share) {
    const sure = await confirm(`Take it back from ${s.to_name}?`, "Their own copies stay theirs.", "Take it back");
    if (!sure) return;
    if (await attempt(() => del(`/api/shares/${s.id}`), "Taken back. What they made stays theirs.")) {
      await shares.reload(); emit("shares:changed");
    }
  }
  const items = (s: Share): MenuItem[] => [{ label: "Take it back", icon: "close", danger: true, run: () => revoke(s) }];

  // Listen links: anyone with the link can hear this song, nothing else.
  interface Listen { id: number; path: string; expires_at: number; plays: number; open: boolean }
  const listens = resource<{ links: Listen[] }>(() => get(`/api/songs/${song.id}/listen-links`), { on: ["shares:changed"] });
  const links = $derived(listens.data?.links || []);

  async function change(l: Listen) {
    const got = await sheet<{ expires_at: number }>({
      title: "Change how long", sub: "From now. The link stays the same.", confirm: "", cancel: "", body: ListenChange,
    });
    if (!got) return;
    if (await attempt(() => patch(`/api/listen-links/${l.id}`, { expires_at: got.expires_at }), "Saved.")) emit("shares:changed");
  }
  async function takeBack(l: Listen) {
    if (await attempt(() => del(`/api/listen-links/${l.id}`), "Taken back.")) emit("shares:changed");
  }
  const listenItems = (l: Listen): MenuItem[] => [
    { label: "Change how long", icon: "clock", run: () => change(l) },
    { label: "Take it back", icon: "close", danger: true, run: () => takeBack(l) },
  ];
  const ends = (l: Listen) => !l.expires_at ? "doesn't run out" : l.open ? `until ${listenEnds(l.expires_at)}` : `ran out ${listenEnds(l.expires_at)}`;
</script>

<section class="col">
  <div class="section-head">
    <h2>Sharing</h2>{#if list.length + links.length}<span class="tag">{list.length + links.length}</span>{/if}
  </div>
  {#if shares.loading && !shares.data}
    <div class="card"><div class="sk" style="height:56px"></div></div>
  {:else if !list.length && !links.length}
    <div class="card pad faint">Not shared. Share gives someone their own copy to play and edit, or a link anyone can listen with.</div>
  {:else}
    <div class="card list ruled">
      {#each links as l (l.id)}
        <div class="item" use:contextMenu={() => listenItems(l)}>
          <Icon name="link" size={16} />
          <span class="grow truncate"><span class="t">Listen link</span>
            <span class={l.open ? "faint" : "faint gone"}> {ends(l)} · {l.plays} {l.plays === 1 ? "play" : "plays"}</span></span>
          <button class="icon-btn sm" aria-label="Copy the link" title="Copy the link"
                  onclick={() => copyText(location.origin + l.path, "Copied.")}><Icon name="copy" size={18} /></button>
          <button class="icon-btn sm" aria-label="More" onclick={(e) => showMenu(listenItems(l), { anchor: e.currentTarget })}><Icon name="more" size={18} /></button>
        </div>
      {/each}
      {#each list as s (s.id)}
        <div class="item" use:contextMenu={() => items(s)}>
          <span class="grow truncate"><span class="t">{s.to_name}</span>{#if s.to_handle}<span class="faint"> @{s.to_handle}</span>{/if}</span>
          {#if s.created_at}<span class="faint">{when(s.created_at)}</span>{/if}
          <button class="btn sm ghost" onclick={() => revoke(s)}>Take it back</button>
          <button class="icon-btn sm" aria-label="More" onclick={(e) => showMenu(items(s), { anchor: e.currentTarget })}><Icon name="more" size={18} /></button>
        </div>
      {/each}
    </div>
  {/if}
</section>

<style>
  .pad { padding: var(--s4); font-size: var(--t-sm); }
  .card.list { padding: var(--s2); }
  .gone { opacity: 0.6; }
</style>
