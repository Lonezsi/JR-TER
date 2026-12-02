"""A preset keeps its effects chain: a compressor added on the Effects tab is there after a reload."""
from jriter.modules import sound


def test_the_rack_is_kept_in_shape():
    raw = {"rack": [{"id": "u1", "kind": "comp", "on": True, "threshold": -20, "ratio": 4.5, "note": "x", "big": 1e9},
                    {"kind": "Bad Kind!"}, "junk", {"kind": "eq"}], "rack_v": 2}
    out = sound.normalise(raw)
    assert [u["kind"] for u in out["rack"]] == ["comp", "eq"]
    assert out["rack"][0]["threshold"] == -20 and out["rack"][0]["ratio"] == 4.5
    assert "note" not in out["rack"][0] and "big" not in out["rack"][0]
    assert out["rack"][1]["id"] == "eq"
    assert out["rack_v"] == 2


def test_a_preset_without_a_rack_stays_without():
    assert "rack" not in sound.normalise({"gain": 1})
