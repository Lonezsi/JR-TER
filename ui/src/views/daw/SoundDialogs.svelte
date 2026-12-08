<!-- Opens the two windows a tap leads to in the DAW, as the app's own sheets (instrumentSheet.ts):
       Add: a tap on a sound, a synth preset, a MIDI file or an effect in the Browser (project.adding; AddWindow.svelte).
       Instrument: a tap on a track's instrument chip (SoundPicker.svelte, project.editing) opens that track's
       sampler or JR!TER synth editor (InstrumentWindow.svelte); the keyboard plays the track.
     Both carry keyplay, so KeyPlay.svelte keeps playing notes while they are open (the Keys switch beside the
     tempo has to be on). Escape, Back or a press outside closes them. This component draws nothing itself.
     (Mixer.svelte's plugin window is the one other kind of window; it has the same glass.) -->
<script lang="ts">
  import { untrack } from "svelte";
  import { openAddSheet, closeAddSheet, openInstrumentSheet, closeInstrumentSheet } from "./instrumentSheet";
  import type { DawProject } from "./project.svelte";

  let { project }: { project: DawProject } = $props();

  $effect(() => { const on = !!project.adding; untrack(() => (on ? openAddSheet(project) : closeAddSheet(project))); });
  $effect(() => {
    const i = project.editing;
    void project.rev;
    const gone = i !== null && !project.song.tracks[i];
    untrack(() => {
      if (i === null) closeInstrumentSheet(project);
      else if (gone) project.editing = null;
      else openInstrumentSheet(project, i);
    });
  });
  $effect(() => () => { closeAddSheet(project); closeInstrumentSheet(project); });
</script>
