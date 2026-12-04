# Pending changes

One file per change, named after the task or a short slug: `jriter/changes/<id>.json`.

```json
{
 "bump": "minor",
 "title": "A short title for the what's-new popup",
 "notes": [
  "Two to five plain sentences written for the owner.",
  "No backslashes."
 ]
}
```

- `bump`: `minor` for features, `patch` for fixes (`major` only when the owner says so).
- No version and no date: `python tools/release.py --pending` gives each file the next
  version (in filename order), puts it on top of `jriter/devlog.json` and deletes the file.
- Wh;le's runner runs that when it merges a task, so don't edit `devlog.json` yourself.
  Working by hand: run it before committing to `main`.
