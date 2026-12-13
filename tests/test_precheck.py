"""tools/precheck.mjs: the check to run before pushing to main fails on what the gate would fail on."""
import json
import os
import shutil
import subprocess

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if not shutil.which("node"):
    pytest.skip("node is not installed", allow_module_level=True)
if not any(os.path.exists(os.path.join(w, "hover_guard.py"))
           for w in (os.path.join(ROOT, "..", "foyer", "tools"), r"C:\foyer\tools")):
    pytest.skip("hover_guard.py not found", allow_module_level=True)


def precheck(*args):
    r = subprocess.run(["node", "tools/precheck.mjs", "--no-units", *map(str, args)], cwd=ROOT,
                       capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=60)
    return r.returncode, r.stdout + r.stderr


def test_an_unguarded_hover_fails(tmp_path):
    bad = tmp_path / "bad.css"
    bad.write_text(".a:hover, .a:focus-visible { color: red; }\n", encoding="utf-8")
    rc, out = precheck(bad)
    assert rc != 0, out
    assert ":hover" in out


def test_a_guarded_hover_passes(tmp_path):
    good = tmp_path / "good.css"
    good.write_text("@media (hover: hover) {\n  .a:hover { color: red; }\n}\n", encoding="utf-8")
    rc, out = precheck(good)
    assert rc == 0, out


def test_a_change_file_with_six_notes_fails(tmp_path):
    good = tmp_path / "good.css"
    good.write_text("@media (hover: hover) {\n  .a:hover { color: red; }\n}\n", encoding="utf-8")
    changes = tmp_path / "changes"
    changes.mkdir()
    (changes / "long.json").write_text(json.dumps({"bump": "patch", "title": "T", "notes": ["n"] * 6}), encoding="utf-8")
    rc, out = precheck("--changes", changes, good)
    assert rc != 0, out
    assert "long.json" in out
