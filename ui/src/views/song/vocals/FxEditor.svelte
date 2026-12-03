<!-- The vocal edit of one take: the edit's switch and how far its render is, over the one
     effects chain the whole app uses (lib/fx/FxChain.svelte, as the Effects tab and the DAW's
     mixer). VocalEdit is the chain's ops: everything saves as it changes, and nothing renders
     until the knobs are left alone for a moment, so the status line says when. Whoever is not
     allowed to change the take sees the same chain, locked. -->
<script lang="ts">
  import { untrack } from "svelte";
  import Switch from "$ui/Switch.svelte";
  import FxChain from "$lib/fx/FxChain.svelte";
  import { VOCAL_ADDABLE } from "$lib/audio/rack";
  import { VocalEdit, FX_SAY, type VocalTake } from "$lib/audio/vocals.svelte";

  let { take }: { take: VocalTake } = $props();

  let edit = $state<VocalEdit | null>(null);
  // A new object for the same take (the list was fetched again): keep the edit on that one.
  // What was typed in the meantime is saved first.
  $effect(() => {
    const mine = take;
    const made = untrack(() => new VocalEdit(mine));
    edit = made;
    return () => made.flush();
  });

  const may = $derived(edit?.mayChange ?? false);
  const say = $derived(edit ? FX_SAY[edit.status] : "");
  const data = $derived(edit ? edit.data : null);
</script>

{#if edit && data}
  <div class="fx">
    <div class="top">
      <Switch checked={take.fx !== 0} label="Use the vocal edit" disabled={!may}
              onchange={(on) => edit?.setEditOn(on)} />
      <span class="what"><b>Edit on</b>
        <span class="faint">{may ? "Effects run top to bottom." : "Only whoever recorded this take can change its edit."}</span></span>
      <span class="state faint" aria-live="polite">{say}</span>
    </div>
    <FxChain {data} ops={edit} slot="A" focusKey={`jriter.vocals.fx.${take.id}`}
             addable={VOCAL_ADDABLE} readonly={!may} />
  </div>
{/if}

<style>
  .fx { display: flex; flex-direction: column; gap: var(--s3); padding: var(--s3) 0 var(--s2); }
  .top { display: flex; align-items: center; gap: var(--s3); flex-wrap: wrap; }
  .what { display: flex; flex-direction: column; min-width: 0; flex: 1 1 160px; line-height: 1.3; }
  .what .faint { font-size: var(--t-sm); }
  .state { font-size: var(--t-sm); white-space: nowrap; }
</style>
