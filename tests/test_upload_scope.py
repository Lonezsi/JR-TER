"""Can a token with the upload scope actually upload.

The list in auth.py says, in its own words, that "upload" is every route the desktop app
actually calls, and carries a note about having once left out two of them. It was still
missing the two that do the work:

    POST /api/songs                 make the song
    POST /api/songs/<id>/versions   push the bytes

Everything on the list was a read, so a token passed every check right up to the moment it
had something to say. That is the third time this list has been out of step with the
desktop app, so it is not checked by hand any more: the routes are read out of its Java and
compared with the scope.

A list kept in step with another file by a person is a list that goes out of step with it.
"""
import io
import os
import re
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

from jriter.modules import auth   # noqa: E402

DESKTOP = os.path.join(HERE, "desktop", "src", "main", "java", "dev", "jriter", "desktop")

#: `lib.get("/api/x")`, `lib.postJson("/api/y", ...)`, `lib.upload("/api/z" + id + "/v", ...)`.
#: The desktop app reaches the library through that one Library object and nothing else,
#: which is what makes reading the calls out of it possible at all. A path with an id is
#: built by string concatenation: each `+ expr + "lit"` becomes `<id>lit`.
CALL = re.compile(r"""\b\w+\.(get|postJson|upload|delete)\(\s*"(/api/[^"?]*)"((?:\s*\+\s*[\w.()]+\s*\+\s*"[^"?]*")*)""")
PIECE = re.compile(r'\+\s*[\w.()]+\s*\+\s*"([^"?]*)"')


def _source():
    parts = []
    for name in sorted(os.listdir(DESKTOP)):
        if name.endswith(".java"):
            parts.append(io.open(os.path.join(DESKTOP, name), encoding="utf-8").read())
    return "\n".join(parts)


def _bare(source):
    source = re.sub(r"/\*(?:.|\n)*?\*/", "", source)
    source = re.sub(r"^\s*//.*$", "", source, flags=re.M)
    return source


def _routes():
    """Every (method, path) the client asks the library for, in its route shape."""
    verbs = {"get": "GET", "postJson": "POST", "upload": "POST", "delete": "DELETE"}
    out = set()
    for found in CALL.finditer(_bare(_source())):
        path = found.group(2) + "".join("<id>" + p for p in PIECE.findall(found.group(3) or ""))
        out.add((verbs[found.group(1)], path))
    return out


def test_the_desktop_app_only_calls_routes_the_upload_scope_allows():
    """The whole list, checked against the file it claims to describe.

    A token that cannot reach one of these is a client that stops working, and the way it
    stops is the reason this matters: the watch loop swallows a 401 and goes on pushing
    nothing, so the failure is silent and lasts until somebody uploads by hand.
    """
    found = _routes()
    assert found, "no /api calls were found in the desktop app at all; the pattern is stale"
    assert ("POST", "/api/songs/<id>/versions") in found, "the id-in-path pattern is stale: %s" % sorted(found)

    allowed = set(auth.SCOPES["upload"])
    missing = sorted(r for r in found if r not in allowed)

    assert not missing, (
        "the desktop app calls %d route(s) an upload token is refused:\n    %s\n"
        "Add them to SCOPES[\"upload\"] in jriter/modules/auth.py, or the agent gets a 401"
        " and says nothing about it." % (len(missing),
                                         "\n    ".join("%s %s" % r for r in missing)))


def test_a_route_with_an_id_in_it_can_be_matched_at_all():
    """The other half, and the reason the missing route stayed missing.

    The check compares the request path with the scope entries literally, and no literal
    equals /api/songs/12/versions, so every route taking an id was unreachable by a token
    whatever the list said. Adding the entry without this does nothing.
    """
    assert auth._shape("/api/songs/12/versions") == "/api/songs/<id>/versions"
    assert auth._shape("/api/health") == "/api/health"
    # A segment that merely contains digits is not an id.
    assert auth._shape("/api/v2/songs") == "/api/v2/songs"


def test_the_upload_scope_still_cannot_delete_anything():
    """What the scope is for is the line it draws, and widening it must not cross that.

    A credential sitting in a plain file on a laptop should be able to add to the library
    and not to empty it.
    """
    for method, path in auth.SCOPES["upload"]:
        assert method != "DELETE", (
            "the upload scope now allows DELETE %s. A token in a file on a laptop is not"
            " a thing that should be able to remove anything." % path)
