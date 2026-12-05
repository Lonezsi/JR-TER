"""The DAW's default sounds (web/daw/sounds) are served by both servers.

Python serves any file under web/ with a type by extension; the Spring jar does the same
through WebController.TYPES. A .wav or .json that fell out of either list would reach the
browser as octet-stream and the DAW would quietly stay on its synth.
"""
import os
import re
import urllib.request

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SOUNDS = os.path.join(HERE, "web", "daw", "sounds")


def _get(base, path):
    with urllib.request.urlopen(base + path, timeout=10) as r:
        return r.status, r.headers.get("Content-Type", ""), r.read()


def test_python_serves_the_sounds(server):
    status, kind, body = _get(server.base, "/daw/sounds/kick.wav")
    assert status == 200 and kind.startswith("audio/wav")
    with open(os.path.join(SOUNDS, "kick.wav"), "rb") as f:
        assert body == f.read()
    status, kind, body = _get(server.base, "/daw/sounds/kits.json")
    assert status == 200 and kind.startswith("application/json") and b'"format": 1' in body


def test_the_jar_types_wav_and_json():
    with open(os.path.join(HERE, "server", "src", "main", "java", "dev", "jriter", "WebController.java"), encoding="utf8") as f:
        src = f.read()
    types = src[src.index("TYPES = Map.ofEntries"):src.index("STARTED")]
    assert re.search(r'"\.wav",\s*"audio/wav"', types)
    assert re.search(r'"\.json",\s*"application/json', types)
