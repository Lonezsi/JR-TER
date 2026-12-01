"""The door.

Two rules pull against each other here and both are deliberate. Any password is allowed,
because rules about characters mostly produce one bad password reused everywhere. And
guessing is capped hard, because that is what actually makes a short password survive
being on the public internet.
"""
import os
import time

import pytest

from jriter import config, registry, accounts
from jriter.modules import auth


@pytest.fixture
def secured(server):
    """The same live server, with the door loaded and the guess counter empty."""
    registry.load(config.MODULES)
    auth._attempts.clear()
    yield server
    registry.load([m for m in config.MODULES if m != "auth"])


def _sign_in(client, password):
    """Sign in and return the cookie header to send with later requests."""
    import urllib.request
    import json
    data = json.dumps({"password": password}).encode()
    request = urllib.request.Request(client.base + "/api/auth/login", data=data,
                                     method="POST",
                                     headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(request, timeout=10) as response:
        return response.headers.get("Set-Cookie", "").split(";")[0]


# ── choosing the first password ──────────────────────────────────────────────
def test_a_fresh_library_has_no_password_and_offers_a_setup_code(secured):
    status, state = secured.get("/api/auth/state")
    assert status == 200
    assert state["has_password"] is False
    assert auth.setup_code(), "no setup code was written"


def test_the_setup_code_is_needed_to_choose_the_first_password(secured):
    """Without this, the first stranger to find a public JR!TER picks the password and
    locks the owner out of their own library."""
    status, answer = secured.post("/api/auth/setup",
                                  {"code": "not-the-code", "password": "whatever"})
    assert status == 403
    assert auth.has_password() is False


def test_the_right_code_sets_the_password_and_signs_you_in(secured):
    code = auth.setup_code()
    status, _ = secured.post("/api/auth/setup", {"code": code, "password": "a"})
    assert status == 200
    assert auth.has_password() is True
    _, state = secured.get("/api/auth/state")
    assert state["has_password"] is True


def test_the_setup_code_is_spent_once_a_password_exists(secured):
    code = auth.setup_code()
    secured.post("/api/auth/setup", {"code": code, "password": "a"})
    _, setup_path = auth._paths()
    assert not os.path.exists(setup_path), "the setup code outlived its use"
    status, answer = secured.post("/api/auth/setup", {"code": code, "password": "other"})
    assert status == 409


# ── any password at all ──────────────────────────────────────────────────────
@pytest.mark.parametrize("password", [
    "a", "1", "  ", "password", "12345678",
    "sörét",                       # not ascii
    "a" * 500,                     # very long
    "' OR 1=1 --",                 # would be a problem if it were ever put in a query
    "🎧",                          # outside the basic plane
])
def test_any_password_is_accepted(secured, password):
    """No length rule, no character classes, no "must contain a number". The limit on
    guessing is what does the work instead."""
    code = auth.setup_code()
    status, _ = secured.post("/api/auth/setup", {"code": code, "password": password})
    assert status == 200, "%r was refused" % password
    assert auth.check_password(password) is True
    assert auth.check_password(password + "x") is False


def test_an_empty_password_is_not_a_password(secured):
    code = auth.setup_code()
    status, answer = secured.post("/api/auth/setup", {"code": code, "password": ""})
    assert status == 400
    assert "not nothing" in answer["error"]


def test_the_password_itself_is_never_stored(secured):
    """Neither in the accounts database nor in the file beside it.

    Both are checked, because the password moved from one to the other and a test that
    only looked at the old place would have gone on passing while saying nothing.
    """
    code = auth.setup_code()
    secured.post("/api/auth/setup", {"code": code, "password": "hunter2"})

    row = accounts.owner()
    assert "hunter2" not in str(dict(row)), "the password is sitting in the clear"
    assert row["salt"] and row["hash"]

    path, _ = auth._paths()
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            assert "hunter2" not in f.read()


def test_the_same_password_hashes_differently_each_time_it_is_set(secured):
    """A fresh salt every time, so one leaked hash says nothing about another account
    that happens to have chosen the same password."""
    code = auth.setup_code()
    secured.post("/api/auth/setup", {"code": code, "password": "same"})
    first = accounts.owner()["hash"]
    auth.set_password("same")
    assert accounts.owner()["hash"] != first
    assert auth.check_password("same") is True


# ── the gate ─────────────────────────────────────────────────────────────────
def test_nothing_is_reachable_before_signing_in(secured):
    code = auth.setup_code()
    secured.post("/api/auth/setup", {"code": code, "password": "a"})
    # A brand new client has no cookie.
    status, answer = secured.get("/api/songs")
    assert status == 401
    assert "Sign in" in answer["error"]


def test_the_door_and_its_stylesheet_stay_open(secured):
    code = auth.setup_code()
    secured.post("/api/auth/setup", {"code": code, "password": "a"})
    assert secured.get("/login")[0] == 200
    assert secured.get("/jriter.css")[0] == 200
    assert secured.get("/api/auth/state")[0] == 200


def test_a_signed_in_request_gets_through(secured):
    code = auth.setup_code()
    secured.post("/api/auth/setup", {"code": code, "password": "a"})
    cookie = _sign_in(secured, "a")
    status, answer = secured.request("GET", "/api/songs", headers={"Cookie": cookie})
    assert status == 200
    assert "songs" in answer


def test_a_forged_cookie_does_not_get_through(secured):
    code = auth.setup_code()
    secured.post("/api/auth/setup", {"code": code, "password": "a"})
    forged = "%s=%d.deadbeef.%s" % (auth.COOKIE, int(time.time()), "0" * 32)
    status, _ = secured.request("GET", "/api/songs", headers={"Cookie": forged})
    assert status == 401


def test_an_expired_cookie_does_not_get_through(secured, monkeypatch):
    code = auth.setup_code()
    secured.post("/api/auth/setup", {"code": code, "password": "a"})
    old = auth.issue(accounts.OWNER)
    monkeypatch.setattr(time, "time", lambda: time.__dict__["time"]() if False else 9e9)
    assert auth.valid(old) is False


def test_changing_the_password_signs_every_device_out(secured):
    code = auth.setup_code()
    secured.post("/api/auth/setup", {"code": code, "password": "a"})
    cookie = _sign_in(secured, "a")
    assert secured.request("GET", "/api/songs", headers={"Cookie": cookie})[0] == 200

    status, _ = secured.request("POST", "/api/auth/password",
                                {"current": "a", "new": "b"},
                                headers={"Cookie": cookie})
    assert status == 200
    assert secured.request("GET", "/api/songs", headers={"Cookie": cookie})[0] == 401
    assert auth.check_password("b") is True


def test_the_gate_is_gone_when_the_module_is(server):
    """A local only install has no door, which is what makes running the script enough."""
    registry.load([m for m in config.MODULES if m != "auth"])
    assert server.get("/api/songs")[0] == 200


# ── the limit that replaces password rules ───────────────────────────────────
def test_guessing_is_capped(secured):
    code = auth.setup_code()
    secured.post("/api/auth/setup", {"code": code, "password": "a"})

    seen_lockout = False
    for attempt in range(auth.FREE_TRIES + 2):
        status, answer = secured.post("/api/auth/login", {"password": "wrong"})
        if status == 429:
            seen_lockout = True
            break
        assert status == 401
    assert seen_lockout, "an attacker got unlimited guesses at a one character password"


def test_the_wait_grows_each_time(secured):
    auth._note_failure_ip = None
    ip = "10.0.0.9"
    for _ in range(auth.FREE_TRIES + 1):
        auth._note_failure(ip)
    first = auth._attempts[ip]["level"]
    auth._attempts[ip]["until"] = 0
    for _ in range(auth.FREE_TRIES + 1):
        auth._note_failure(ip)
    assert auth._attempts[ip]["level"] > first, "the lockout never lengthens"


def test_a_correct_password_clears_the_count(secured):
    code = auth.setup_code()
    secured.post("/api/auth/setup", {"code": code, "password": "a"})
    for _ in range(auth.FREE_TRIES - 1):
        secured.post("/api/auth/login", {"password": "wrong"})
    status, _ = secured.post("/api/auth/login", {"password": "a"})
    assert status == 200
    _, state = secured.get("/api/auth/state")
    assert state["locked_for"] == 0


def test_one_address_being_locked_does_not_lock_another(secured):
    """Rate limiting per address, so somebody else guessing badly cannot keep the owner
    out of their own library."""
    auth._attempts.clear()
    for _ in range(auth.FREE_TRIES + 2):
        auth._note_failure("203.0.113.7")
    assert auth._wait_for("203.0.113.7") > 0
    assert auth._wait_for("198.51.100.4") == 0


def test_the_address_counted_is_the_one_the_tunnel_saw(secured):
    """Condom finding 2: the first X-Forwarded-For address is the visitor's own words; the
    tunnel appends the real one at the end, so changing the first must not reset the count."""
    code = auth.setup_code()
    secured.post("/api/auth/setup", {"code": code, "password": "a"})
    auth._attempts.clear()
    statuses = []
    for i in range(auth.FREE_TRIES + 2):
        status, _ = secured.request("POST", "/api/auth/login", {"password": "wrong"},
                                    headers={"X-Forwarded-For": "10.0.0.%d, 9.9.9.9" % i})
        statuses.append(status)
        if status == 429:
            break
    assert 429 in statuses, "a new fake address each try dodged the limit"
    assert "9.9.9.9" in auth._attempts


def test_a_damaged_auth_file_shuts_the_door_and_is_left_alone(secured):
    """"There is no password yet" and "the password is unreadable" are opposite states,
    and they used to be the same empty dict.

    A missing file is a fresh library that should offer setup. A damaged one belonged to
    somebody, and reading it as fresh means the next write destroys the only copy of
    their password and session secret. On a machine nobody is sitting at, that is the end
    of that library's credentials.

    So it refuses everything, including the login page and the setup flow, and touches
    nothing. Health still answers, so the watchdog can tell this apart from a wedged
    server and does not sit in a restart loop over it.
    """
    import os

    from jriter import config
    from jriter.modules import auth

    path = os.path.join(config.DATA, "auth.json")
    with open(path, "w", encoding="utf-8") as f:
        f.write('{"hash": "abc", "salt"')          # cut off mid write
    damaged = open(path, "rb").read()

    assert auth.damaged(), "a truncated file should not read as an empty one"

    status, _ = secured.get("/api/songs")
    assert status == 503, "the library answered while it could not check a password"
    status, said = secured.post("/api/auth/setup", {"code": "anything", "password": "hunter2"})
    assert status == 503, "setup would have written over the damaged file"
    status, _ = secured.post("/api/auth/login", {"password": "hunter2"})
    assert status == 503

    assert open(path, "rb").read() == damaged, "the damaged file was written over"

    status, health = secured.get("/api/health")
    assert status == 200, "health must keep answering or the watchdog kills it forever"

    # Repairing it on disk is enough; nothing has to be restarted.
    os.remove(path)
    assert auth.damaged() is None
    status, _ = secured.get("/api/health")
    assert status == 200


def test_a_missing_auth_file_is_still_just_a_fresh_library(secured):
    """The other half of the same distinction: absent is normal and must keep working."""
    import os

    from jriter import config
    from jriter.modules import auth

    path = os.path.join(config.DATA, "auth.json")
    if os.path.exists(path):
        os.remove(path)
    assert auth.damaged() is None
    assert auth.has_password() is False


# ── a credential for a machine ───────────────────────────────────────────────

def _as_owner(client):
    """Set a password, sign in, and hand back the header that proves it."""
    code = auth.setup_code()
    client.post("/api/auth/setup", {"code": code, "password": "a"})
    return {"Cookie": _sign_in(client, "a")}


def test_a_token_gets_a_machine_in_where_a_session_would_not(secured):
    """The client installs a logon task pointed at a host and held no credential at all,
    so it had been failing on its first request since the day it was installed, silently,
    because cmd_watch swallowed the error. A token is what it carries now."""
    owner = _as_owner(secured)
    status, made = secured.request("POST", "/api/auth/tokens", {"name": "the laptop"},
                                   headers=owner)
    assert status == 200, made
    raw = made["token"]
    assert raw.startswith("jt_")

    status, _ = secured.request("GET", "/api/state")
    assert status == 401, "a caller with no credential should be turned away"

    status, _ = secured.request("GET", "/api/state", headers={"X-Jriter-Token": raw})
    assert status == 200, "the token did not open the door"


def test_a_token_cannot_reach_past_what_it_was_made_for(secured):
    """A credential sitting in a plain file on a laptop should not be able to delete a
    song. The scope is checked against the method and the path, so it does not depend on
    the client choosing to behave."""
    owner = _as_owner(secured)
    _, made = secured.request("POST", "/api/auth/tokens", {"name": "the laptop"},
                              headers=owner)
    machine = {"X-Jriter-Token": made["token"]}

    _, song = secured.request("POST", "/api/songs", {"title": "Not Yours To Delete"},
                              headers=owner)
    song_id = song["song"]["id"]

    status, _ = secured.request("DELETE", "/api/songs/%d" % song_id, headers=machine)
    assert status == 401, "an upload token deleted a song"

    status, still = secured.request("GET", "/api/songs", headers=machine)
    assert status == 200
    assert any(s["id"] == song_id for s in still["songs"]), "it went anyway"


def test_the_token_itself_is_never_stored(secured):
    """Stored the way the password is: only a digest, so reading the database does not
    hand anybody a working credential."""
    import json as _json

    from jriter import db

    owner = _as_owner(secured)
    _, made = secured.request("POST", "/api/auth/tokens", {"name": "the laptop"},
                              headers=owner)

    # accounts.db, not the library: checking a token means working out which library it
    # belongs to, and you cannot look inside a library to answer that.
    rows = accounts._query("SELECT * FROM tokens")
    assert rows, "nothing was written"
    assert made["token"] not in _json.dumps(rows), "the token is in the database in clear"


def test_a_revoked_token_stops_working(secured):
    owner = _as_owner(secured)
    _, made = secured.request("POST", "/api/auth/tokens", {"name": "gone soon"},
                              headers=owner)
    machine = {"X-Jriter-Token": made["token"]}
    assert secured.request("GET", "/api/state", headers=machine)[0] == 200

    _, listed = secured.request("GET", "/api/auth/tokens", headers=owner)
    secured.request("DELETE", "/api/auth/tokens/%d" % listed["tokens"][0]["id"],
                    headers=owner)

    assert secured.request("GET", "/api/state", headers=machine)[0] == 401,         "a revoked token still works"


def test_an_upload_token_can_do_everything_the_desktop_app_actually_does(secured):
    """The scope was written from memory and left out two routes the watcher calls on
    every pass, so an agent carrying a token got a 401 on its first request and the watch
    loop swallowed it. This walks the desktop app's own Java source rather than a list somebody
    typed, so the two cannot drift apart again."""
    import os
    import re

    from jriter.modules import auth

    folder = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                          "desktop", "src", "main", "java", "dev", "jriter", "desktop")
    source = "\n".join(open(os.path.join(folder, n), encoding="utf-8").read()
                       for n in sorted(os.listdir(folder)) if n.endswith(".java"))

    wanted = set(re.findall(r'\b\w+\.(?:get|postJson|upload)\(\s*"(/api/[^"?]*)"', source))
    # Signing in is how a token is got in the first place, so it is not in scope.
    wanted = {w for w in wanted if not w.startswith("/api/auth/")}
    assert wanted, "the desktop app calls nothing, so this test is reading the wrong shape"

    allowed = {path for _method, path in auth.SCOPES["upload"]}
    missing = sorted(w for w in wanted
                     if w not in allowed and not any(w.startswith(a + "/") for a in allowed))
    assert not missing, "the desktop app calls these and an upload token cannot: %s" % missing


def test_addresses_that_guessed_wrong_are_forgotten():
    """The rate limiter kept every address that ever guessed wrong, for the life of the
    process.

    Two things wrong with that on a library which is on the internet: it grows without
    limit, and it is a list of who knocked, kept for no reason. An entry outside its
    window is the same as no entry, because the next failure starts a fresh one, and one
    whose lockout has passed cannot change any answer this module gives.
    """
    import time

    auth._attempts.clear()
    for n in range(200):
        auth._note_failure("10.0.0.%d" % n)
    assert len(auth._attempts) == 200

    # Age them past the window, with no lockout left to serve.
    for entry in auth._attempts.values():
        entry["since"] = time.time() - auth.WINDOW - 60
        entry["until"] = 0

    auth._note_failure("192.168.1.1")
    assert len(auth._attempts) == 1, "old addresses are still being held"
    assert "192.168.1.1" in auth._attempts

    auth._attempts.clear()


def test_an_address_still_serving_a_lockout_is_kept():
    """Forgetting one of those would hand a guesser a fresh six tries by waiting."""
    import time

    auth._attempts.clear()
    auth._attempts["10.0.0.1"] = {"fails": 0, "since": time.time() - auth.WINDOW - 60,
                                  "until": time.time() + 600, "level": 3}
    auth._note_failure("10.0.0.2")
    assert "10.0.0.1" in auth._attempts, "a locked out address was let go early"
    assert auth._wait_for("10.0.0.1") > 0
    auth._attempts.clear()
