"""Coming in through Foyer, the machine's front door, which signs people in for every site.

A stand-in Foyer answers /api/account the way the real one does, for three cookies: its
owner, a friend of the owner, and a stranger. Everything else is nobody.
"""
import http.server
import json
import threading

import pytest

from jriter import accounts
from jriter.modules import auth
from jriter.wire import Error

PEOPLE = {
    "own.er.cookie": {"id": "f-owner", "handle": "jozsef", "name": "József", "owner": True, "ownerFriend": True},
    "fri.end.cookie": {"id": "f-anna", "handle": "Anna", "name": "Anna", "owner": False, "ownerFriend": True},
    "stra.nger.cookie": {"id": "f-who", "handle": "who", "name": "", "owner": False, "ownerFriend": False},
    "tes.ter.cookie": {"id": "f-tester", "handle": "tester", "name": "Tester", "owner": False, "ownerFriend": False, "tester": True},
    "tes.fri.cookie": {"id": "f-tf", "handle": "tf", "name": "", "owner": False, "ownerFriend": True, "tester": True},
    "tes.own.cookie": {"id": "f-to", "handle": "to", "name": "", "owner": True, "ownerFriend": True, "tester": True},
}


@pytest.fixture
def foyer(monkeypatch):
    class Foyer(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            sent = (self.headers.get("Cookie") or "").split("=", 1)[-1]
            body = json.dumps({"account": PEOPLE.get(sent)}).encode()
            self.send_response(200)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *a):
            pass

    srv = http.server.HTTPServer(("127.0.0.1", 0), Foyer)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    monkeypatch.setattr(auth, "FOYER", "http://127.0.0.1:%d" % srv.server_address[1])
    auth._foyer_seen.clear()
    auth._attempts.clear()
    yield
    srv.shutdown()
    srv.server_close()


class Req:
    def __init__(self, cookie=None, payload=None):
        self.headers = {"Cookie": "jriter_other=1; foyer=" + cookie} if cookie else {}
        self.payload = payload or {}
        self.client = "127.0.0.1"

    def json(self):
        return self.payload


def headers(cookie):
    return Req(cookie).headers


def test_nobody_on_foyer_is_nobody_here(foyer):
    accounts.create("owner", "pw", account_id=accounts.OWNER)
    assert auth.account_for({}) is None
    assert auth.account_for(headers("forged.cookie.x")) is None
    # a cookie that isn't Foyer's shape is never even sent on
    assert auth.foyer(headers("a;b")) is None


def test_foyers_owner_opens_the_owners_library(foyer):
    accounts.create("owner", "pw", account_id=accounts.OWNER)
    assert auth.account_for(headers("own.er.cookie")) == accounts.OWNER
    assert accounts.foyer_of(accounts.OWNER) == "f-owner"


def test_a_password_sign_in_ties_nothing(foyer):
    # CONDOM 3: a password proves the library, not whose Foyer is in this browser
    accounts.create("owner", "pw", account_id=accounts.OWNER)
    anna = accounts.create("anna", "her password")
    # the stranger is nobody, and isn't offered a library
    assert auth.account_for(headers("stra.nger.cookie")) is None
    assert auth.foyer_state(Req("stra.nger.cookie"))["foyer"]["can_make"] is False
    # a wrong password ties nothing
    with pytest.raises(Error):
        auth.login(Req("stra.nger.cookie", {"handle": "anna", "password": "wrong"}))
    # and neither does the right one
    auth.login(Req("stra.nger.cookie", {"handle": "anna", "password": "her password"}))
    assert accounts.foyer_of(anna["id"]) is None
    assert auth.account_for(headers("stra.nger.cookie")) is None
    assert auth.foyer_state(Req("stra.nger.cookie"))["foyer"]["linked"] is False


def test_a_friend_of_the_owner_can_have_a_library_made(foyer):
    accounts.create("owner", "pw", account_id=accounts.OWNER)
    accounts.create("anna", "taken already")
    state = auth.foyer_state(Req("fri.end.cookie"))["foyer"]
    assert state == {"handle": "Anna", "linked": False, "handle_here": None, "can_make": True}
    made = auth.sign_up(Req("fri.end.cookie", {"foyer": True}))
    # the handle they have on Foyer, or the nearest one free
    assert made["handle"] == "anna2"
    here = auth.account_for(headers("fri.end.cookie"))
    assert accounts.by_id(here)["handle"] == "anna2" and accounts.by_id(here)["name"] == "Anna"
    # once is enough
    with pytest.raises(Error) as again:
        auth.sign_up(Req("fri.end.cookie", {"foyer": True}))
    assert again.value.status == 409


def test_a_stranger_on_foyer_gets_no_library(foyer):
    accounts.create("owner", "pw", account_id=accounts.OWNER)
    with pytest.raises(Error) as no:
        auth.sign_up(Req("stra.nger.cookie", {"foyer": True}))
    assert no.value.status == 403
    with pytest.raises(Error) as nobody:
        auth.sign_up(Req(None, {"foyer": True}))
    assert nobody.value.status == 401
    assert accounts.count() == 1


def test_settings_connects_and_disconnects(foyer):
    accounts.create("owner", "pw", account_id=accounts.OWNER)
    anna = accounts.create("anna", "her password")
    cookie = "jriter_session=" + auth.issue(anna["id"])
    req = Req("stra.nger.cookie")
    req.headers["Cookie"] = cookie + "; foyer=stra.nger.cookie"
    assert auth.foyer_connect(req)["foyer"] == "who"
    assert auth.account_for(headers("stra.nger.cookie")) == anna["id"]
    assert auth.state(req)["foyer_tied_as"] == "who"
    auth.foyer_disconnect(req)
    assert auth.account_for(headers("stra.nger.cookie")) is None
    # signed in here but not on Foyer: nothing to connect to
    alone = Req()
    alone.headers["Cookie"] = cookie
    with pytest.raises(Error) as e:
        auth.foyer_connect(alone)
    assert e.value.status == 409


def _tied_anna():
    accounts.create("owner", "pw", account_id=accounts.OWNER)
    anna = accounts.create("anna", "her password")
    req = Req("stra.nger.cookie")
    req.headers["Cookie"] = "jriter_session=" + auth.issue(anna["id"]) + "; foyer=stra.nger.cookie"
    auth.foyer_connect(req)
    return anna, req


def test_changing_the_password_unties_foyer(foyer):
    anna, req = _tied_anna()
    assert accounts.foyer_of(anna["id"]) is not None
    req.payload = {"current": "her password", "new": "another one"}
    assert b"foyer_untied" in auth.change(req).body
    assert accounts.foyer_of(anna["id"]) is None
    assert auth.account_for(headers("stra.nger.cookie")) is None
    assert auth.state(req)["foyer_tied_as"] is None


def test_sign_out_everywhere_unties_foyer_and_ends_the_session(foyer):
    anna, req = _tied_anna()
    session = auth.issue(anna["id"])
    res = auth.everywhere(req)
    assert "Max-Age=0" in res.headers["Set-Cookie"]
    assert accounts.foyer_of(anna["id"]) is None
    assert auth.whose(session) is None
    nobody = Req()
    with pytest.raises(Error) as e:
        auth.everywhere(nobody)
    assert e.value.status == 401


def test_a_tie_from_before_handles_were_kept_reports_empty(foyer):
    accounts.create("owner", "pw", account_id=accounts.OWNER)
    anna = accounts.create("anna", "her password")
    accounts.link_foyer("f-who", anna["id"])
    assert accounts.foyer_handle_of(anna["id"]) == ""


def test_a_tester_gets_one_empty_library_of_its_own(foyer):
    accounts.create("owner", "pw", account_id=accounts.OWNER)
    first = auth.account_for(headers("tes.ter.cookie"))
    assert first and first != accounts.OWNER
    assert accounts.by_id(first)["handle"] == "tester"
    assert accounts.count() == 2
    assert auth.account_for(headers("tes.ter.cookie")) == first
    assert accounts.count() == 2


def test_a_tester_is_never_the_owner_even_when_foyer_says_owner(foyer):
    accounts.create("owner", "pw", account_id=accounts.OWNER)
    got = auth.account_for(headers("tes.own.cookie"))
    assert got and got != accounts.OWNER
    assert accounts.foyer_of(accounts.OWNER) is None


def test_a_tester_tied_to_the_owner_opens_nothing(foyer):
    accounts.create("owner", "pw", account_id=accounts.OWNER)
    accounts.link_foyer("f-tester", accounts.OWNER, "tester")
    assert auth.account_for(headers("tes.ter.cookie")) is None


def test_no_owner_yet_means_no_test_library(foyer):
    assert auth.account_for(headers("tes.ter.cookie")) is None
    assert accounts.count() == 0


def test_settings_will_not_tie_a_tester_to_the_owner(foyer):
    accounts.create("owner", "pw", account_id=accounts.OWNER)
    req = Req()
    req.headers["Cookie"] = "jriter_session=" + auth.issue(accounts.OWNER) + "; foyer=tes.ter.cookie"
    with pytest.raises(Error) as e:
        auth.foyer_connect(req)
    assert e.value.status == 403
    assert accounts.foyer_of(accounts.OWNER) is None


def test_a_tester_never_reads_the_timetable_even_as_a_friend(foyer):
    from jriter import who
    from jriter.modules import orarend
    accounts.create("owner", "pw", account_id=accounts.OWNER)
    mine = auth.account_for(headers("tes.fri.cookie"))
    assert mine and mine != accounts.OWNER

    req = Req("tes.fri.cookie")
    f = auth.foyer(req.headers)
    assert f["ownerFriend"] and f["tester"]
    with who.acting_as(mine):
        assert orarend._may_read(req) is False
    with who.acting_as(accounts.OWNER):
        assert orarend._may_read(req) is True
    assert accounts.foyer_of(mine) == "f-tf"
