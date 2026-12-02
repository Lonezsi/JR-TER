"""tools/ship_ui.mjs, the one way ui/ ships, merges main's devlog into live's correctly.

The script's checks (look3, dialogs.e2e) need a build, a jar and a browser, so they run when
it ships. Its devlog merge is plain text work and runs here, through node --test, so the
runner's pytest gate covers it.
"""
import os
import shutil
import subprocess

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def test_ship_ui_devlog_merge():
    node = shutil.which("node")
    if not node:
        pytest.fail("node is not on PATH, so tests/ui/ship_ui.test.mjs is not being run at all")
    out = subprocess.run([node, "--test", os.path.join("tests", "ui", "ship_ui.test.mjs")],
                         capture_output=True, cwd=ROOT)
    assert out.returncode == 0, out.stdout.decode("utf-8", "replace") + out.stderr.decode("utf-8", "replace")
