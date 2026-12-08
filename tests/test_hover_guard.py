"""Every :hover rule must sit behind @media (hover: hover), or a tapped button stays lit on a phone.

Uses tools/hover_guard.py from the Foyer checkout next to this repo (or the host's copy).
Fix a failure by running:  python ../foyer/tools/hover_guard.py FILE
"""
import glob
import os
import sys

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
for where in (os.path.join(ROOT, "..", "foyer", "tools"), r"C:\foyer\tools"):
    if os.path.exists(os.path.join(where, "hover_guard.py")):
        sys.path.insert(0, where)
        break
hg = pytest.importorskip("hover_guard")
if not hasattr(hg, "process_file_text"):
    pytest.skip("hover_guard.py is too old (no <style> support)", allow_module_level=True)


def files():
    pats = ["web/css/*.css", "web/release/release.css", "web/plugins/plugins.css",
            "ui/src/styles/*.css", "ui/public/css/*.css", "ui/public/login.html", "ui/src/**/*.svelte"]
    return sorted(f for p in pats for f in glob.glob(os.path.join(ROOT, p), recursive=True))


def test_no_hover_rule_outside_a_hover_media_query():
    bad = []
    for f in files():
        with open(f, encoding="utf-8", newline="") as fh:
            _, unguarded, _ = hg.process_file_text(fh.read(), f)
        bad += ["%s:%d %s" % (os.path.relpath(f, ROOT), ln, sel) for ln, sel in unguarded]
    assert not bad, "unguarded :hover (sticks on touch):\n" + "\n".join(bad)


def test_a_mixed_selector_list_is_caught():
    sample = "<div></div>\n<style>\n  .a { color: red; }\n  .a:hover, .a:focus-visible { color: blue; }\n</style>\n"
    new, unguarded, _ = hg.process_file_text(sample, "Sample.svelte")
    assert unguarded == [(4, ".a:hover")]
    assert ".a:focus-visible { color: blue; }" in new
    assert "@media (hover: hover)" in new
    _, again, _ = hg.process_file_text(new, "Sample.svelte")
    assert again == []
