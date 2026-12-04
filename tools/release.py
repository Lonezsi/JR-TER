"""Put releases on top of jriter/devlog.json (read by the Python and Spring servers).

    python tools/release.py "message"     one patch release with that message
    python tools/release.py --pending     number every file in jriter/changes/ and delete it

A task writes its note as jriter/changes/<id>.json (see the README there) and never picks a
version: the runner calls --pending when it merges, so two tasks can't claim the same number.
devlog.json is CRLF with ' }, {' between entries, so an entry is inserted as text, never by
rewriting the whole file.
"""
import datetime
import json
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
PATH = ROOT / "jriter" / "devlog.json"
CHANGES = ROOT / "jriter" / "changes"
BUMPS = ("major", "minor", "patch")


def check(change):
    """The reason a change file is wrong, or None."""
    if not isinstance(change, dict):
        return "it isn't an object"
    if change.get("bump") not in BUMPS:
        return 'bump must be "minor", "patch" or "major"'
    if not isinstance(change.get("title"), str) or not change["title"].strip():
        return "title is missing"
    notes = change.get("notes")
    if not isinstance(notes, list) or not 1 <= len(notes) <= 5 \
            or not all(isinstance(n, str) and n.strip() for n in notes):
        return "notes must be 1 to 5 non-empty strings"
    if any("\\" in n for n in notes) or "\\" in change["title"]:
        return "no backslashes in the text"
    return None


def bumped(version, bump):
    major, minor, patch = (int(part) for part in version.split("."))
    if bump == "major":
        return "%d.0.0" % (major + 1)
    if bump == "minor":
        return "%d.%d.0" % (major, minor + 1)
    return "%d.%d.%d" % (major, minor, patch + 1)


def insert(path, entry):
    """Add an entry at the top, as text, keeping the file's style."""
    raw = Path(path).read_bytes().decode("utf-8")
    assert raw.startswith("[\r\n"), "devlog.json doesn't start the way release.py expects"
    body = json.dumps(entry, indent=1, ensure_ascii=False)
    body = "\r\n".join(" " + line for line in body.split("\n"))
    out = "[\r\n" + body + "," + raw[len("[\r\n"):]
    parsed = json.loads(out)
    assert parsed[0] == entry and len(parsed) == len(json.loads(raw)) + 1
    Path(path).write_bytes(out.encode("utf-8"))


def top_version(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))[0]["version"]


def entry_for(version, title, notes):
    return {"version": version, "date": datetime.date.today().isoformat(),
            "name": "JR!TER", "title": title, "notes": notes}


def pending(path=PATH, changes=CHANGES):
    """Fold every change file into the log. Nothing is touched if any file is wrong."""
    files = sorted(Path(changes).glob("*.json")) if Path(changes).is_dir() else []
    loaded = []
    for f in files:
        try:
            change = json.loads(f.read_text(encoding="utf-8"))
        except ValueError as e:
            raise SystemExit("%s: not JSON (%s)" % (f.name, e))
        why = check(change)
        if why:
            raise SystemExit("%s: %s" % (f.name, why))
        loaded.append((f, change))
    made = []
    for f, change in loaded:
        version = bumped(top_version(path), change["bump"])
        insert(path, entry_for(version, change["title"].strip(), [n.strip() for n in change["notes"]]))
        f.unlink()
        made.append(version)
    return made


def main():
    args = sys.argv[1:]
    if args == ["--pending"]:
        made = pending()
        for version in made:
            print("released JR!TER %s" % version)
        if not made:
            print("no pending changes")
        return
    if len(args) != 1 or not args[0].strip():
        raise SystemExit('usage: python tools/release.py "release message" | --pending')
    message = args[0].strip()
    version = bumped(top_version(PATH), "patch")
    insert(PATH, entry_for(version, message, [message]))
    print("prepared JR!TER %s" % version)


if __name__ == "__main__":
    main()
