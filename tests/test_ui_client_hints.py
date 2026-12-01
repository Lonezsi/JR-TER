"""The UI must point at the desktop app (jriter-cli), not the Python client that was removed."""
from pathlib import Path

import pytest

SRC = Path(__file__).resolve().parent.parent / "ui" / "src"
if not SRC.is_dir():  # live-4.3.0 has no ui/
    pytest.skip("no ui/src here", allow_module_level=True)

OLD = ("jriter_client", "jriter_app", "cd client")


def test_no_old_python_client_hints():
    bad = []
    for p in SRC.rglob("*"):
        if p.is_file() and p.suffix in (".svelte", ".ts", ".js", ".html"):
            text = p.read_text(encoding="utf-8", errors="replace")
            bad += [f"{p.name}: {o}" for o in OLD if o in text]
    assert not bad, bad


@pytest.mark.parametrize("rel", ["views/inbox/Sources.svelte", "views/settings/Devices.svelte"])
def test_hints_show_jriter_cli(rel):
    assert "jriter-cli login" in (SRC / rel).read_text(encoding="utf-8")
