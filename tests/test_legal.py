"""The terms and the privacy notice.

A notice is a claim about what the code does, and a claim nothing checks is a claim that
goes quietly false. These are the checks. The important one is the last: it reads every
outbound address out of the source and fails until the notice names it, so a feature that
starts talking to somewhere new cannot ship with a notice that still says it does not.
"""
import os
import re

import pytest

from jriter import config, registry

WEB = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "web")
ROOT = os.path.dirname(WEB)


def _read(name):
    with open(os.path.join(WEB, name), encoding="utf-8") as f:
        return f.read()


@pytest.fixture
def secured(server):
    """The same live server with the door loaded, so a request without a session is
    actually turned away."""
    from jriter.modules import auth
    registry.load(config.MODULES)
    auth._attempts.clear()
    yield server
    registry.load([m for m in config.MODULES if m != "auth"])


def test_the_notice_is_readable_without_signing_in(secured):
    """The person it is most for is the one deciding whether to hand anything over, and
    they do not have a password yet."""
    status, body = secured.get("/api/songs")
    assert status == 401, "the door was not actually shut, so this proved nothing"

    status, page = secured.get("/legal")
    assert status == 200
    text = page if isinstance(page, str) else page.decode("utf-8")
    assert "Terms and privacy" in text


def test_the_notice_says_nothing_about_the_library_it_belongs_to(secured):
    """Open to anyone who finds the address, so it must not answer any question about
    what is inside: not a title, not a count, not the library's name."""
    secured.post("/api/songs", {"title": "Kept back"})
    status, page = secured.get("/legal")
    text = (page if isinstance(page, str) else page.decode("utf-8"))
    assert "Kept back" not in text


def test_neither_page_in_front_of_the_door_calls_a_third_party():
    """Both are readable by anyone who reaches the address, including people who will
    never be let in, so a request to a third party from either one would carry their
    address somewhere before JR!TER had decided anything about them.

    The privacy notice states this about the door in as many words, which is the other
    reason it is checked: that sentence has to stay true.
    """
    for name in ("login.html", "legal.html"):
        page = _read(name)
        outside = [u for u in re.findall(r'(?:href|src)="(https?://[^"]+)"', page)]
        assert not outside, "%s reaches outside for %s" % (name, outside)


def test_the_notice_names_every_place_the_code_can_reach(request):
    """The one that keeps it honest.

    Every https host in the server and in the browser code has to appear in the notice.
    Add a feature that talks somewhere new and this fails until somebody has written the
    sentence saying so, which is the only way a list like that stays true past the day it
    was written.
    """
    notice = _read("legal.html")
    found = {}
    for here, dirs, names in os.walk(ROOT):
        # Dot folders are local build output and tool state (.build-song, .claude), never shipped;
        # web-next is a scratch build of ui/ (git ignores it), whose sources are checked here.
        dirs[:] = [d for d in dirs
                   if not d.startswith(".") and d not in ("__pycache__", "tests", "hostsetup", "node_modules", "web-next")]
        for name in names:
            if os.path.splitext(name)[1] not in (".py", ".js", ".html", ".css"):
                continue
            if name == "legal.html":
                continue                      # the notice naming a host is not a call to it
            path = os.path.join(here, name)
            with open(path, encoding="utf-8", errors="ignore") as f:
                body = f.read()
            for host in re.findall(r"https://([a-zA-Z0-9.-]+)", body):
                found.setdefault(host, set()).add(os.path.relpath(path, ROOT))

    # Hosts that appear in the source without this program ever contacting them, each with
    # the reason. A reason rather than a bare name, on the same grounds as export.SKIPPED:
    # a list of exceptions nobody had to justify is a list that grows until it means
    # nothing, and this one is the only thing standing between the notice and a quiet lie.
    NOT_A_CALL = {
        "www.youtube.com": "the watch URL of a published song, stored in the row and "
                           "shown as a link. Clicking it is the browser going there.",
        "youtu.be": "the same link, short form, in a placeholder",
        "console.cloud.google.com": "a link in the setup instructions",
        "www.instagram.com": "the author's profile, linked from the about page. Following "
                             "it is the browser going there, and it is the only thing on "
                             "that page that leaves.",
        "www.w3.org": "the SVG namespace, which is an identifier and not an address",
        "example.invalid": "a test double's address, reserved and unroutable",
        "raw.githubusercontent.com": "tools/daw_sounds.py, a build script the owner runs by hand "
                                     "once to make web/daw/sounds. The app never runs it and never "
                                     "contacts this host.",
        "creativecommons.org": "the licence link written into web/daw/sounds/LICENSES.txt; "
                               "nothing fetches it.",
    }

    missing = {host: sorted(where) for host, where in found.items()
               if host not in NOT_A_CALL and host not in notice}
    assert not missing, (
        "these hosts are reached by the code and are not named in web/legal.html, so the "
        "privacy notice is now untrue: %s" % missing)


def test_the_notice_does_not_borrow_a_class_the_app_already_uses():
    """It wears the whole application stylesheet, so a bare class name here is a name
    shared with the app.

    The first version called its container .sheet, which is the app's modal dialog. It
    inherited max-height 84dvh and overflow-y auto, became an 806 pixel scroll box inside
    a page that did not scroll, and most of the notice could not be reached at all. This
    is the check that stops the next name doing the same thing.
    """
    page = _read("legal.html")
    css = ""
    folder = os.path.join(WEB, "css")
    for name in sorted(os.listdir(folder)):
        with open(os.path.join(folder, name), encoding="utf-8") as f:
            css += f.read()
    app = set(re.findall(r"\.([a-zA-Z][\w-]*)", css))

    # Only the classes the page puts on elements, not the ones inside its own <style>.
    markup = page[page.index("</style>"):]
    mine = set()
    for group in re.findall(r'class="([^"]+)"', markup):
        mine.update(group.split())

    # Deliberately shared: these are the app's own tokens, borrowed on purpose.
    BORROWED = {"rest"}
    clash = (mine & app) - BORROWED
    assert not clash, (
        "web/legal.html uses class names the app's stylesheet already styles, so the page "
        "silently inherits whatever those rules do: %s" % sorted(clash))


def test_there_are_three_ways_to_the_notice_and_none_of_them_is_hidden():
    """A notice nobody can find is the same as no notice.

    Three, because each answers a different moment: the door, for somebody deciding
    whether to hand anything over; the rail, which is on every screen; and the foot of
    each page, for whoever has read to the end of one and wondered. Removing any of them
    is silent in a browser, so it is checked here instead.
    """
    door = _read("login.html")
    assert 'href="/legal"' in door, "the door no longer offers the terms"

    shell = _read("index.html")
    assert 'class="rail-legal"' in shell and 'href="/legal"' in shell
    # Icon only, so without this it is a link a screen reader announces as "link".
    assert 'aria-label="Terms and privacy"' in shell

    foot = ""
    with open(os.path.join(WEB, "js", "82-page-foot.js"), encoding="utf-8") as f:
        foot = f.read()
    assert 'href="/legal"' in foot

    # And the one call that puts it on every screen. Without it the module still loads,
    # nothing throws, and the foot is simply never on any page.
    with open(os.path.join(WEB, "js", "80-router.js"), encoding="utf-8") as f:
        assert "J.pageFoot.attach(" in f.read(), (
            "the router no longer attaches the page foot, so no screen has one")


def test_the_page_foot_is_owned_in_one_place():
    """It survives thirty four places writing root.innerHTML because a MutationObserver
    puts it back, not because each of those remembers to re-emit it.

    If a view ever hand writes its own, that view's copy stops being the one this module
    manages: two would show after an in place refresh, and only on that screen.
    """
    folder = os.path.join(WEB, "js")
    guilty = []
    for name in sorted(os.listdir(folder)):
        if name == "82-page-foot.js":
            continue
        with open(os.path.join(folder, name), encoding="utf-8") as f:
            if "page-foot" in f.read():
                guilty.append(name)
    assert not guilty, (
        "these write their own page foot instead of leaving it to 82-page-foot.js, which "
        "means two of them after an in place refresh: %s" % guilty)


def test_a_link_out_of_the_app_is_not_cancelled_by_the_lyric_editor():
    """The one real fault the three new links exposed.

    Every link in this app used to be a hash: the router handles it, no document unloads.
    A link to /legal is the first that actually leaves, and leaving is what broke it.

    Focus goes the moment a press goes down, so the lyric editor's blur starts saving
    while the button is still held, and the link does not begin navigating until it comes
    up. The history.back() that the save fires to give back its Back stop is queued rather
    than immediate, and the queued traversal lands after the navigation has begun and
    cancels it. Measured in a browser: with a stop entry pushed and back() queued on a
    zero timeout, a navigation started immediately after simply does not happen.

    So the editor asks first whether the press that started all this was on a link out of
    here. Checked statically because there is no JS runtime in this suite, and the
    alternative is that somebody deletes the guard and the only symptom is a link that
    quietly does nothing, but only while you happen to be writing words.
    """
    folder = os.path.join(WEB, "js")
    with open(os.path.join(folder, "00-util.js"), encoding="utf-8") as f:
        util = f.read()
    assert "J.pressIsLeaving" in util and "pointerdown" in util, (
        "00-util.js no longer tracks whether the press in progress leaves the document")
    # Set on the way down. On the way up is too late: the blur, and everything it starts,
    # has already happened by then.
    assert 'addEventListener("pointerdown"' in util

    with open(os.path.join(folder, "62-panel-lyrics.js"), encoding="utf-8") as f:
        lyrics = f.read()
    assert "J.pressIsLeaving()" in lyrics, (
        "the lyric editor no longer asks whether the press was on a link out of the "
        "document, so its history.back() will cancel that link's navigation and the "
        "terms link will silently do nothing while you are writing words")
    guard = lyrics.index("J.pressIsLeaving()")
    back = lyrics.index("window.history.back()")
    assert guard < back, (
        "the lyric editor calls history.back() without first asking whether the press "
        "was on a link out of the document, which cancels that link's navigation")


def test_no_stylesheet_reaches_for_a_token_that_does_not_exist():
    """A var() naming nothing is the quietest possible failure.

    The rule does not error, does not warn, and does not apply: the property keeps
    whatever it inherited, so the page looks almost right and nobody looks twice. This
    happened. --text-1 was invented by pattern from --text-2 and --text-3, which do
    exist, and shipped in four rules across two files. The terms page's sub-headings, its
    bold text and its code all quietly stayed body colour, and the rail icon's hover did
    nothing at all.

    The JavaScript counts as a definition. Several properties are only ever set as an
    inline style on the element that needs them, which is the right way to hand a number
    from a layout to a stylesheet, and a check that only read the CSS would call every
    one of those a fault.
    """
    def read_all(folder, *exts):
        # The material first, when a stylesheet is being asked for: it defines most of the
        # tokens now and a var() naming one of them is not a fault. Without this the check
        # would report the whole shared palette as undefined.
        out = ""
        if ".css" in exts:
            material = os.path.join(os.path.dirname(ROOT), "foyer", "shared", "glass.css")
            if os.path.isfile(material):
                with open(material, encoding="utf-8") as f:
                    out += f.read()
        for name in sorted(os.listdir(folder)):
            if os.path.splitext(name)[1] in exts:
                with open(os.path.join(folder, name), encoding="utf-8") as f:
                    out += f.read()
        return out

    css = read_all(os.path.join(WEB, "css"), ".css")
    js = read_all(os.path.join(WEB, "js"), ".js")
    pages = "".join(_read(n) for n in ("legal.html", "login.html", "index.html"))
    everything = css + js + pages

    defined = set(re.findall(r"(--[\w-]+)\s*:", everything))
    defined |= set(re.findall(r"""setProperty\(\s*["'](--[\w-]+)""", everything))
    used = set(re.findall(r"var\(\s*(--[\w-]+)", everything))
    # A var() carrying its own fallback is not relying on the name being there.
    with_fallback = set(re.findall(r"var\(\s*(--[\w-]+)\s*,", everything))

    missing = sorted((used - defined) - with_fallback)
    assert not missing, (
        "these custom properties are used but never defined, so every rule that reaches "
        "for one silently keeps whatever it inherited: %s" % missing)


def test_the_docs_say_guests_change_the_shared_song_itself():
    """Guests work on the owner's song, recorded in its edit history; they don't get a copy."""
    for rel in ("README.md", os.path.join("web", "legal.html"), os.path.join("ui", "public", "legal.html")):
        with open(os.path.join(ROOT, rel), encoding="utf-8") as f:
            text = re.sub(r"\s+", " ", f.read())
        assert "becomes a copy" not in text and "becomes their own copy" not in text, rel
        assert "edit history" in text, rel

def test_the_notice_and_the_doors_say_16_and_over_and_what_changed():
    """GDPR Article 8 (Hungary: 16): every way to make an account says who it is for, and
    the notice names how accounts come about, what is shared and what is kept."""
    stamps = []
    for rel in ("web/legal.html", "ui/public/legal.html"):
        with open(os.path.join(ROOT, *rel.split("/")), encoding="utf-8") as f:
            raw = f.read()
        text = re.sub(r"\s+", " ", raw)
        for word in ("16 and over", "share link", "Foyer", "fault log", "timetable", "Settings", "4.34.8"):
            assert word in text, (rel, word)
        assert "Signing up needs an invite" not in text, rel
        stamps.append(re.search(r'<p class="stamp">\s*(.*?)\s*<!--', raw, re.S).group(1))
    assert stamps[0] == stamps[1], "the two notices carry different dates"

    for rel in ("web/login.html", "ui/public/login.html", "ui/src/views/Join.svelte"):
        with open(os.path.join(ROOT, *rel.split("/")), encoding="utf-8") as f:
            text = f.read()
        assert "16 and over" in text, rel
        assert "your own copy" not in text, rel


def test_no_page_asks_google_for_a_font_and_the_fonts_are_ours():
    """The library page used to load Orbitron and Manrope from Google Fonts, which sent
    every visitor's address to Google on load (ePrivacy, German Google Fonts rulings).
    Both are served from JR!TER now; this keeps it that way, in the page the server
    sends and in the source the app is built from."""
    for base in ("web", "ui"):
        for here, dirs, names in os.walk(os.path.join(ROOT, base)):
            dirs[:] = [d for d in dirs if d not in ("node_modules", "assets")]
            for n in names:
                if not n.endswith((".html", ".css", ".svelte")):
                    continue
                with open(os.path.join(here, n), encoding="utf-8") as f:
                    text = f.read()
                if n in ("login.html", "legal.html"):
                    continue  # they talk about it, in comments and in the notice
                assert "fonts.googleapis.com" not in text and "fonts.gstatic.com" not in text, os.path.join(here, n)
    for rel in ("web/legal.html", "ui/public/legal.html"):
        with open(os.path.join(ROOT, *rel.split("/")), encoding="utf-8") as f:
            assert "fonts.googleapis.com" not in f.read(), rel
    for folder in ("web", os.path.join("ui", "public")):
        with open(os.path.join(ROOT, folder, "fonts", "fonts.css"), encoding="utf-8") as f:
            files = re.findall(r"url\(/fonts/([^)]+)\)", f.read())
        assert files, folder
        for name in files:
            assert os.path.isfile(os.path.join(ROOT, folder, "fonts", name)), (folder, name)
    for rel in ("web/index.html", "ui/index.html"):
        with open(os.path.join(ROOT, *rel.split("/")), encoding="utf-8") as f:
            assert "/fonts/fonts.css" in f.read(), rel


def test_the_two_notices_are_the_same_file():
    """Live serves ui/public/legal.html, these tests read web/legal.html: if they drift, the
    checks above pass on a page nobody sees."""
    def norm(rel):
        with open(os.path.join(ROOT, *rel.split("/")), "rb") as f:
            return f.read().replace(b"\r\n", b"\n")
    assert norm("web/legal.html") == norm("ui/public/legal.html"), (
        "web/legal.html and ui/public/legal.html differ: edit both the same way")
