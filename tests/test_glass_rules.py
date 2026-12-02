"""The glass rules, so the flicker stops finding new places to live.

It was one bug in many places. A backdrop-filter re-reads whatever is under it whenever
anything near it repaints (a hover, the player's clock), and that read can include its own
output or another filter's. A patch read twice comes out filtered twice, with a hard edge;
saturate() and brightness() make that patch visible. It never shows in a screenshot. Each fix
was local, and the next feature wrote its own backdrop-filter and brought it back.

So: one file says backdrop-filter (ui/src/styles/base.css), it says blur and nothing else,
and glass inside glass does not filter. The comment above the rules in base.css says why.
"""
import io
import os
import re

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(HERE, "ui", "src")
MATERIAL = os.path.join(SRC, "styles", "base.css")

#: The one other place allowed a blur of its own, and why. Path relative to ui/src.
ALLOWED = {
    # Only shown in "gl" mode, where the panes have no CSS blur for it to stack with.
    os.path.join("shell", "Palette.svelte"): 1,
}

DECL = re.compile(r"(?:-webkit-)?backdrop-filter\s*:\s*([^;}\n]+)")


def _strip_comments(text):
    text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
    return re.sub(r"<!--.*?-->", "", text, flags=re.S)


def _sources():
    for root, _, files in os.walk(SRC):
        for name in files:
            if name.endswith((".svelte", ".css", ".ts")):
                path = os.path.join(root, name)
                yield os.path.relpath(path, SRC), _strip_comments(io.open(path, encoding="utf-8").read())


def test_only_the_material_says_backdrop_filter():
    strays = {}
    for rel, text in _sources():
        if os.path.join(SRC, rel) == MATERIAL:
            continue
        found = [m.group(1).strip() for m in DECL.finditer(text) if "-webkit-" not in m.group(0)]
        found = [v for v in found if v != "none"]
        if found and len(found) > ALLOWED.get(rel, 0):
            strays[rel] = found
    assert not strays, ("A surface wrote its own backdrop-filter. Make it a .glass, .glass-2 or "
                        ".card, or a plain film (see THE GLASS RULES in styles/base.css): %r" % strays)


def test_glass_blurs_and_does_nothing_else():
    text = _strip_comments(io.open(MATERIAL, encoding="utf-8").read())
    values = [m.group(1).strip() for m in DECL.finditer(text)]
    values += re.findall(r"--glass-filter[\w-]*\s*:\s*([^;]+)", text)
    bad = [v for v in values if re.search(r"saturate|brightness|contrast|url\(", v)]
    assert values and not bad, "A backdrop-filter that is not blur only: %r" % bad
    for rel, src in _sources():
        assert not re.search(r"--glass-filter[\w-]*\s*:[^;]*(saturate|brightness)", src), rel


def test_glass_inside_glass_does_not_filter():
    text = _strip_comments(io.open(MATERIAL, encoding="utf-8").read())
    rule = re.search(r":is\(\.glass, \.glass-2, \.card\) :is\(\.glass, \.glass-2, \.card\)\s*\{([^}]*)\}", text)
    assert rule and "backdrop-filter: none" in rule.group(1)
