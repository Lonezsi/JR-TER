"""One effects editor: a vocal take, the Effects tab and the DAW mixer all draw lib/fx/FxChain.svelte
over web/daw/rack.js. This keeps the vocal side from growing its own knobs and EQ again."""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def read(path):
    return (ROOT / path).read_text(encoding="utf-8")


def test_a_take_edits_its_chain_with_fxchain():
    editor = read("ui/src/views/song/vocals/FxEditor.svelte")
    assert 'import FxChain from "$lib/fx/FxChain.svelte"' in editor
    assert "VOCAL_ADDABLE" in editor
    assert not (ROOT / "ui/src/views/song/vocals/Knob.svelte").exists()


def test_vocals_keep_no_effect_table_of_their_own():
    vocals = read("ui/src/lib/audio/vocals.svelte.ts")
    assert "lowcut" not in vocals and "KINDS" not in vocals
    assert "takeChainOf" in vocals and "buildUnit" in vocals


def test_the_vocal_kinds_live_in_rack_js():
    rack = read("web/daw/rack.js")
    assert 'only: "vocals"' in rack and "export function takeChainOf" in rack
