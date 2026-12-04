"""tools/release.py: pending change files become numbered devlog entries."""
import importlib.util
import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("release_tool", ROOT / "tools" / "release.py")
release = importlib.util.module_from_spec(spec)
spec.loader.exec_module(release)


@pytest.fixture
def lab(tmp_path):
    log = tmp_path / "devlog.json"
    log.write_bytes((ROOT / "jriter" / "devlog.json").read_bytes())
    changes = tmp_path / "changes"
    changes.mkdir()
    return log, changes


def put(changes, name, bump="patch", title="T", notes=("one",)):
    (changes / name).write_text(json.dumps({"bump": bump, "title": title, "notes": list(notes)}), encoding="utf-8")


def test_minor_and_patch_number_from_the_top(lab):
    log, changes = lab
    top = release.top_version(log)
    major, minor, patch = (int(p) for p in top.split("."))
    put(changes, "a.json", "minor")
    assert release.pending(log, changes) == ["%d.%d.0" % (major, minor + 1)]
    put(changes, "b.json", "patch")
    assert release.pending(log, changes) == ["%d.%d.1" % (major, minor + 1)]


def test_two_files_are_numbered_in_filename_order(lab):
    log, changes = lab
    top = release.top_version(log)
    put(changes, "b.json", title="second")
    put(changes, "a.json", title="first")
    made = release.pending(log, changes)
    assert made == [release.bumped(top, "patch"), release.bumped(release.bumped(top, "patch"), "patch")]
    entries = json.loads(log.read_text(encoding="utf-8"))
    assert [e["title"] for e in entries[:2]] == ["second", "first"]
    assert not list(changes.glob("*.json"))


def test_the_file_keeps_its_style(lab):
    log, changes = lab
    before = log.read_bytes()
    put(changes, "a.json", notes=("x", "y"))
    release.pending(log, changes)
    after = log.read_bytes()
    old_lines = before.decode("utf-8").split("\r\n")
    new_lines = after.decode("utf-8").split("\r\n")
    assert new_lines[-(len(old_lines) - 2):] == old_lines[2:]     # everything below the old "[" and " {" is untouched
    assert b"\n" not in after.replace(b"\r\n", b"")
    assert new_lines[0] == "[" and new_lines[1] == " {" and new_lines[2].startswith('  "version"')
    assert " }, {" in new_lines


def test_a_bad_file_changes_nothing(lab):
    log, changes = lab
    before = log.read_bytes()
    put(changes, "a.json")
    (changes / "b.json").write_text('{"bump": "huge", "title": "x", "notes": ["y"]}', encoding="utf-8")
    with pytest.raises(SystemExit):
        release.pending(log, changes)
    assert log.read_bytes() == before
    assert len(list(changes.glob("*.json"))) == 2


def test_no_files_changes_nothing(lab):
    log, changes = lab
    before = log.read_bytes()
    assert release.pending(log, changes) == []
    assert log.read_bytes() == before


def test_the_message_mode_keeps_the_style_too(lab):
    log, _ = lab
    before = log.read_bytes().decode("utf-8")
    release.insert(log, release.entry_for(release.bumped(release.top_version(log), "patch"), "m", ["m"]))
    after = log.read_bytes().decode("utf-8")
    assert after.endswith(before.split("\r\n", 2)[2])      # the old entries are untouched below the new one
    assert "\n" not in after.replace("\r\n", "")


def test_every_pending_change_in_the_repo_is_valid():
    for f in sorted((ROOT / "jriter" / "changes").glob("*.json")):
        assert release.check(json.loads(f.read_text(encoding="utf-8"))) is None, f.name
