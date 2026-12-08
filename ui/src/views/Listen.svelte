<!-- A song somebody sent you to listen to.

     Opens from a listen link (#/listen/TOKEN) with no sign-in. It stands on its own: it does
     not use the library, the player bar or guest mode, so a stranger opening it sets nothing
     up in their browser. It plays this one song, and the link is the only thing it knows. -->
<script lang="ts">
  import { onDestroy } from "svelte";
  import Icon from "$ui/Icon.svelte";
  import Scrubber from "$ui/Scrubber.svelte";
  import { get } from "$lib/api";
  import { resource } from "$lib/resource.svelte";
  import { time } from "$lib/util";

  let { params }: { params: Record<string, string> } = $props();
  const token = $derived(encodeURIComponent(params.token));

  interface Info { title: string; from: string; can_play: boolean; duration: number; art: number | null; expires_at: number }
  const res = resource(() => get<Info>(`/api/listen/${token}`));
  const info = $derived(res.data);

  const audio = new Audio();
  audio.preload = "none";
  let playing = $state(false);
  let position = $state(0);
  let length = $state(0);
  let loaded = false;

  audio.addEventListener("play", () => { playing = true; });
  audio.addEventListener("pause", () => { playing = false; });
  audio.addEventListener("ended", () => { playing = false; position = 0; });
  audio.addEventListener("timeupdate", () => { position = audio.currentTime; });
  audio.addEventListener("loadedmetadata", () => { if (Number.isFinite(audio.duration)) length = audio.duration; });
  onDestroy(() => { audio.pause(); audio.removeAttribute("src"); audio.load(); });

  $effect(() => { if (info && !length) length = info.duration || 0; });

  function toggle() {
    if (!loaded) { audio.src = `/api/listen/${token}/audio`; loaded = true; }
    if (audio.paused) void audio.play().catch(() => { playing = false; }); else audio.pause();
  }
  const seek = (f: number) => {
    if (!loaded) { audio.src = `/api/listen/${token}/audio`; loaded = true; }
    audio.currentTime = f * (length || audio.duration || 0);
  };
  function key(e: KeyboardEvent) {
    const t = e.target as HTMLElement;
    if (e.code === "Space" && info?.can_play && !/^(INPUT|TEXTAREA|BUTTON|A)$/.test(t.tagName)) { e.preventDefault(); toggle(); }
  }
  const ends = $derived(info?.expires_at
    ? `Open until ${new Date(info.expires_at * 1000).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}`
    : "This link doesn't run out");
</script>

<svelte:window onkeydown={key} />

<main class="listen">
  {#if res.loading && !res.data}
    <div class="col" aria-hidden="true">
      <span class="sk" style="height:200px;width:200px"></span>
      <span class="sk" style="height:34px;width:70%"></span>
    </div>
  {:else if res.error && !res.data}
    <div class="empty">
      <Icon name="lock" size={30} />
      <h3>This link isn't open</h3>
      <p>It has run out or was taken back. Ask whoever sent it for a new one.</p>
    </div>
  {:else if info}
    <div class="col" style="gap:var(--s4)">
      {#if info.art}
        <img class="cover" src={`/api/listen/${token}/artwork/${info.art}`} alt="" />
      {/if}
      <span class="eyebrow">{info.from} sent you a song</span>
      <h1 class="song">{info.title}</h1>
      {#if info.can_play}
        <div class="row player">
          <button class="play" aria-label={playing ? "Pause" : "Play"} onclick={toggle}>
            <Icon name={playing ? "pause" : "play"} size={28} />
          </button>
          <div class="grow">
            <Scrubber position={position} duration={length} onseek={seek} label="Position" />
            <div class="times faint"><span>{time(position)}</span><span>{time(length)}</span></div>
          </div>
        </div>
      {:else}
        <p class="muted">Nothing to hear on this song yet.</p>
      {/if}
      <p class="faint small">{ends}</p>
      <p class="faint small"><a class="link" href="/#/own">What is JR!TER?</a></p>
    </div>
  {/if}
</main>

<style>
  .listen { max-width: 520px; margin: 0 auto; padding: var(--s7) var(--s5); min-height: 100%; display: flex; flex-direction: column; justify-content: center; }
  .cover { width: min(260px, 70vw); aspect-ratio: 1; object-fit: cover; border-radius: var(--r-lg); }
  .song { font: 700 var(--t-2xl)/1.2 var(--display); margin: 0; }
  .player { gap: var(--s4); align-items: center; }
  .play { width: 56px; height: 56px; border-radius: 50%; border: 0; display: grid; place-items: center; background: var(--accent); color: var(--on-accent, #fff); cursor: pointer; flex: none; }
  .times { display: flex; justify-content: space-between; font-size: var(--t-sm); margin-top: var(--s1); }
  .small { font-size: var(--t-sm); }
  .link { color: var(--accent-text); }
  @media (hover: hover) {
    .link:hover { text-decoration: underline; }
  }
</style>
