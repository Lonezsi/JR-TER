<!-- The Inbox's Messages tab: what other people did that concerns you, newest first.
     A friend shared a song with you, somebody joined one of yours, a guest changed your song
     (with an Undo here), your invite was used, and what's new in JR!TER itself. The server
     works the list out from what already exists (InboxController); the page only draws it and
     remembers, per browser, what you had seen. -->
<script lang="ts">
  import { onMount } from "svelte";
  import { fade } from "svelte/transition";
  import { shell, refreshMessages, messagesSeen, messagesSeenAt } from "../../shell/state.svelte";
  import { post } from "$lib/api";
  import { href } from "$lib/router.svelte";
  import { toast } from "$lib/toast.svelte";
  import { when } from "$lib/util";
  import type { Message } from "$lib/types";
  import Icon from "$ui/Icon.svelte";

  // What was new when the tab opened stays marked while you read it; leaving clears it.
  let since = $state(messagesSeenAt());
  onMount(() => { refreshMessages().then(() => { messagesSeen(); }); });

  const ICON: Record<Message["kind"], string> = {
    shared: "share", joined: "people", edit: "edit", invite: "user", notice: "info",
  };

  function sentence(m: Message): string {
    const song = `“${m.title}”`;
    switch (m.kind) {
      case "shared": return `${m.who} shared ${song} with you`;
      case "joined": return `${m.who} is on ${song}`;
      case "edit": return `${m.who} ${m.text || "changed something"} on ${song}`;
      case "invite": return `${m.who} joined with your invite`;
      default: return m.title;
    }
  }

  function to(m: Message): string {
    switch (m.kind) {
      case "shared": return href.share(m.share!);
      case "joined": case "edit": return href.song(m.song!);
      case "invite": return href.settings("people");
      default: return href.settings("updates");
    }
  }

  async function undo(m: Message) {
    try {
      await post(`/api/guest-edits/${m.edit}/undo`);
      toast(`Put back what ${m.who} changed.`);
      await refreshMessages();
      messagesSeen();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not undo that.", "bad");
    }
  }
</script>

<div class="messages col">
  {#if shell.messages.length}
    <div class="card list ruled" role="list" aria-label="Messages">
      {#each shell.messages as m (m.id)}
        <div class="item msg" class:fresh={(Number(m.at) || 0) > since} role="listitem" transition:fade={{ duration: 120 }}>
          <span class="kind" aria-hidden="true"><Icon name={ICON[m.kind]} size={16} /></span>
          <a class="grow col" style="gap:2px" href={to(m)}>
            <span class="t truncate">{sentence(m)}</span>
            <span class="s truncate">
              {when(m.at)}{m.kind === "notice" && m.text ? " · " + m.text : m.kind === "invite" && m.text ? " · " + m.text : ""}
            </span>
          </a>
          {#if (Number(m.at) || 0) > since}<span class="dot" title="New" aria-label="New"></span>{/if}
          {#if m.kind === "edit"}
            <button class="icon-btn sm" title="Undo this change" aria-label="Undo this change" onclick={() => undo(m)}>
              <Icon name="undo" size={16} />
            </button>
          {/if}
        </div>
      {/each}
    </div>
  {:else}
    <div class="card empty">
      <h3>Nothing yet</h3>
      <p>When a friend shares a song, joins one of yours or changes it, it shows up here.</p>
    </div>
  {/if}
</div>

<style>
  .messages { gap: var(--s4); }
  .msg { display: flex; align-items: center; gap: var(--s3); }
  .msg a { min-width: 0; color: inherit; text-decoration: none; }
  .msg a:focus-visible .t { text-decoration: underline; }
  @media (hover: hover) {
    .msg a:hover .t { text-decoration: underline; }
  }
  .kind { display: inline-flex; color: var(--text-2); }
  .msg.fresh .kind { color: var(--accent-text); }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--accent); flex: none; }
</style>
