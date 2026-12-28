"""The guest service worker's /api/devlog (ui/src/guest/routes/devlog.ts), run through node --test
so the runner's pytest gate covers it."""
import os
import shutil
import subprocess

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def test_guest_devlog():
    node = shutil.which("node")
    if not node:
        pytest.fail("node is not on PATH, so tests/ui/guest_devlog.test.mjs is not being run at all")
    out = subprocess.run([node, "--experimental-strip-types", "--test", os.path.join("tests", "ui", "guest_devlog.test.mjs")],
                         capture_output=True, cwd=ROOT)
    assert out.returncode == 0, out.stdout.decode("utf-8", "replace") + out.stderr.decode("utf-8", "replace")
