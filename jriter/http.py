"""The HTTP layer: routing, static files, and byte ranges for audio.

The CSS and JS directories are concatenated in filename order into /jriter.css and
/jriter.js, which is why the front end can be split into a file per feature with no build
step and no import graph to maintain. Delete a file from web/js and that feature stops
being served, which is the browser side of the same swappability the module registry
gives the server.
"""
import io
import re
import os
import gzip
import zlib
import sys
import socket
import json
import time
import hashlib
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from . import config, registry, problems, who, accounts
from .wire import Request, Response, Error

CONTENT_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".avif": "image/avif",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".flac": "audio/flac",
    ".m4a": "audio/mp4",
    ".aac": "audio/aac",
    ".ogg": "audio/ogg",
    ".opus": "audio/opus",
    ".txt": "text/plain; charset=utf-8",
}

CHUNK = 256 * 1024

#: What is worth compressing: text, which is most of what a page load is.
#:
#: The interface is one script and one stylesheet, and over the tunnel from a laptop they
#: are the difference between a page that opens and a page that arrives. Audio and images
#: are already compressed and are never touched; neither is anything asked for by range,
#: because a range is an offset into the bytes on disk and not into a compressed copy.
SQUEEZE = (".html", ".css", ".js", ".json", ".svg", ".txt")

#: Below this a reply is sent as it is: the gzip header costs more than it saves.
SQUEEZE_FROM = 1024

#: Compressed static files, by path, with the mtime and size they were made from. A
#: handful of entries: this is the built interface, not the library.
_SQUEEZED = {}


def squeezed(path, stat):
    """A static file's gzip, made once per version of the file."""
    key = (int(stat.st_mtime), stat.st_size)
    kept = _SQUEEZED.get(path)
    if kept and kept[0] == key:
        return kept[1]
    with open(path, "rb") as f:
        body = gzip.compress(f.read(), 6)
    if len(_SQUEEZED) > 64:
        _SQUEEZED.clear()
    _SQUEEZED[path] = (key, body)
    return body


def inside(root, path):
    """Is this path the directory or something under it.

    Not startswith. `web-next` starts with `web`, so a prefix test let a request for
    /../web-next/anything out of the directory being served and into its neighbour, and
    any sibling whose name merely begins the same way was readable. A path is inside a
    directory when the directory is their common ancestor, and that is what this asks.
    """
    root = os.path.abspath(root)
    try:
        return os.path.commonpath([root, os.path.abspath(path)]) == root
    except ValueError:
        return False        # different drives, or a path that is not one

#: Errors that only mean the other end went away.
#:
#: A browser cancels a range request every single time the player seeks, and a tab that
#: closes mid download does the same. Windows raises ConnectionAbortedError for this
#: where other systems raise ConnectionResetError, which is why catching the other two
#: was not enough: every seek in a long render printed a full stack trace, the noise
#: buried real errors, and on the host that output goes through a pipe.
GONE = (BrokenPipeError, ConnectionResetError, ConnectionAbortedError,
        TimeoutError)

# Reachable without signing in: the door itself, the stylesheet it wears, and the calls
# the door has to make. Everything else needs a session when the auth module is loaded.
#
# /legal is open on purpose. A page saying what this program does with what you give it is
# no use behind the thing you have to hand it over to first, and somebody deciding whether
# to sign up to a library a friend has pointed them at is exactly the person it is for. It
# says nothing about the library itself: no titles, no counts, not even its name.
OPEN_PAGES = {"/login", "/legal", "/jriter.css", "/glass.css", "/favicon.ico"}

#: The app itself, open to a signed out visitor, who gets a guest library kept in their own
#: browser (ui/src/guest). The page, its scripts and styles, the service worker that answers
#: a guest's /api/* from the browser, and the word lists the rhyme finder reads.
#:
#: Only GET, and only the built interface, which is the same for everybody and is in a public
#: repository anyway: it says nothing about any library, not even its name (the title is
#: fixed in index.html; the name comes from /api/state, which stays shut). THE API IS NOT
#: OPENED BY THIS. Every /api/* path not in OPEN_API still answers 401 to a signed out
#: caller, guest mode or not: a guest's requests never reach this server at all.
SHELL = {"/", "/index.html", "/sw.js"}
SHELL_UNDER = ("/assets/", "/lexicon/", "/img/", "/css/", "/daw/sounds/")

#: Screens that have an address of their own, and the route each one opens.
#:
#: The tunnel puts this app at / and Foyer at /foyer on one hostname, so the timetable needs
#: to be something you can type, send, or put on a home screen. Inside, this app routes on
#: the fragment, so each of these is one redirect rather than a second router that could
#: disagree with the first.
#:
#: The value is a fragment for a reason that is not cosmetic: see where this is answered,
#: above the door. A path is lost on the way to /login and a fragment is not.
PRETTY = {"/orarend": "/#/orarend"}
DAW_VIEWS = {"chords", "rack", "roll", "script", "song", "mixer", "sampler"}


def daw_address(query):
    """Where an old /daw.html?song=ID&share=S&view=V link goes now (the DAW is #/daw since
    4.66.0). Only plain numbers pass. Same as Door.dawAddress in the Spring server."""
    song, share, view = query.get("song", ""), query.get("share", ""), query.get("view", "")
    ok = lambda v: v.isascii() and v.isdigit()
    at = f"/#/shared/{share}/daw/{song}" if ok(song) and ok(share) else f"/#/daw/{song}" if ok(song) else "/#/daw"
    return at + (f"?v={view}" if view in DAW_VIEWS else "")
OPEN_API = {"/api/auth/state", "/api/auth/login", "/api/auth/setup", "/api/health",
            # Signing in with a Foyer account: Foyer checks the password and counts the
            # guesses; this only passes them on and hands Foyer's cookie back.
            "/api/auth/foyer-login",
            # Making an account, which by definition happens before you have one. It needs
            # an invite and it is behind the same guess limiter as a password, so being
            # open here is not being open: a stranger who reaches it still has to hold a
            # code this library gave out.
            "/api/auth/signup",
            # the door wears the same typeface as the library behind it
            "/api/appearance/font"}

#: Open routes whose last segment is a secret rather than a fixed word.
#:
#: OPEN_API is literal paths, which is the right shape for everything in it and cannot
#: match a share link: the token is the address. A prefix, and a deliberately narrow one,
#: rather than making the whole of /api/shares open.
#:
#: What stands in for the door here is the token itself. It is not guessable, it is kept
#: only as a digest, it is spent the first time it works, and both routes behind this are
#: under the same guess limiter as a password.
OPEN_API_UNDER = ("/api/shares/invitation/",)


def content_type_for(name):
    return CONTENT_TYPES.get(os.path.splitext(name)[1].lower(), "application/octet-stream")


def shared_glass():
    """The material, or a stylesheet that says why there is none.

    This app used to define the glass and now reads it, so the file missing is not a
    degraded look, it is no look: no colours, no radii, no spacing. That renders as
    unstyled text and presents as a hundred unrelated bugs, so it says so instead, in the
    three places somebody would look: the page, the console, and the app's own list of
    problems. The banner is inside the stylesheet because the stylesheet is the thing that
    failed.
    """
    try:
        with open(config.SHARED_GLASS, "rb") as f:
            return b"/* shared glass, from " + config.SHARED_GLASS.encode() + b" */\n" + f.read()
    except OSError as e:
        sys.stderr.write("the shared glass is missing: %s (%s)\n"
                         % (config.SHARED_GLASS, e))
        problems.record("shared glass: %s" % config.SHARED_GLASS, e)
        return (b"/* THE SHARED GLASS IS MISSING.\n"
                b"   Looked for it at: " + config.SHARED_GLASS.encode() + b"\n"
                b"   That file holds every colour, radius and space this app uses, so\n"
                b"   without it nothing below has anything to work with. Check out foyer\n"
                b"   beside this repo, or set JRITER_GLASS to wherever it is. */\n"
                b"body::before {\n"
                b"  content: 'The shared stylesheet is missing. See the console.';\n"
                b"  position: fixed; inset: 0 0 auto 0; z-index: 99999;\n"
                b"  padding: 10px 14px; font: 14px system-ui;\n"
                b"  background: #7f1d1d; color: #fff;\n"
                b"}\n")


def bundle(directory, ext):
    """Every file in a directory, in filename order, joined into one response.

    Ordering is the numeric prefix on each filename, which is how a plain directory gets
    a dependency order without a module system.

    For CSS the shared glass goes in front of all of it, so the material is defined before
    anything in this repo refers to it and this repo can still override any of it.
    """
    parts = [shared_glass()] if ext == ".css" else []
    try:
        names = sorted(n for n in os.listdir(directory) if n.endswith(ext))
    except OSError:
        return b""
    for name in names:
        with open(os.path.join(directory, name), "rb") as f:
            parts.append(b"/* " + name.encode() + b" */\n" + f.read())
    return b"\n\n".join(parts)


def _match(pattern, path):
    """Match /api/songs/<id>/versions against a real path, returning captures or None."""
    if "<" not in pattern:
        return {} if pattern == path else None
    want = pattern.strip("/").split("/")
    got = path.strip("/").split("/")
    if len(want) != len(got):
        return None
    params = {}
    for w, g in zip(want, got):
        if w.startswith("<") and w.endswith(">"):
            params[w[1:-1]] = urllib.parse.unquote(g)
        elif w != g:
            return None
    return params


SHARED_ON = re.compile(r"^/api/shared/(\d+)/on/(.+)$")


def resolve(method, path):
    """Find the handler for a request. Exact routes win over patterned ones."""
    table = registry.routes()
    handler = table.get((method, path))
    if handler:
        return handler, {}
    for (route_method, pattern), fn in table.items():
        if route_method != method:
            continue
        params = _match(pattern, path)
        if params is not None:
            return fn, params
    return None, {}


class Body:
    """The request body, which remembers how much of it has been read.

    Whether a handler reads the body is the handler's business. What is not is leaving
    unread bytes in the socket: this server speaks HTTP/1.1, so a browser reuses one
    connection for many requests, and anything left over gets parsed as the start of the
    next one. The browser is then told 501 for a request it made perfectly well, at a
    moment that has nothing to do with the request that actually caused it.

    Most routes hit this. "Put this render back", "make this version current" and
    "delete this song" are all sent with a JSON body by the browser and have no reason
    to read it.
    """

    #: Worth draining to keep a connection alive. Past this, closing beats reading a
    #: refused upload all the way to the end out of politeness.
    DRAIN_LIMIT = 1024 * 1024

    def __init__(self, rfile, length):
        self._rfile = rfile
        self.remaining = max(0, length)

    def read(self, size=-1):
        if self.remaining <= 0:
            return b""
        if size is None or size < 0:
            size = self.remaining
        chunk = self._rfile.read(min(size, self.remaining))
        self.remaining -= len(chunk)
        return chunk

    def readline(self, size=-1):
        if self.remaining <= 0:
            return b""
        limit = self.remaining if size is None or size < 0 else min(size, self.remaining)
        line = self._rfile.readline(limit)
        self.remaining -= len(line)
        return line

    def finish(self):
        """Swallow whatever is left. False means the connection has to be closed."""
        if self.remaining <= 0:
            return True
        if self.remaining > self.DRAIN_LIMIT:
            return False
        while self.remaining > 0:
            chunk = self._rfile.read(min(CHUNK, self.remaining))
            if not chunk:
                return False
            self.remaining -= len(chunk)
        return True


class Handler(BaseHTTPRequestHandler):
    server_version = "JR!TER"
    protocol_version = "HTTP/1.1"

    #: How long a connection may sit saying nothing before it is closed.
    #:
    #: Without this a kept alive connection holds its thread in a read that never
    #: returns. A browser opens several per tab and gives none of them back while the
    #: tab is open, and one that dies without saying so, which is what a phone going to
    #: sleep or a tunnel dropping looks like, holds its thread for the life of the
    #: process. Measured: forty idle connections took the server from eight threads to
    #: forty eight, and it stayed there.
    #:
    #: On a machine nobody is sitting at, that ends as a library that has stopped
    #: answering for no reason anyone can see. Sixty seconds is roughly what a web
    #: server in front of an application would use, and a browser reopens without
    #: noticing. It is per read and per write, not per request, so a slow forty
    #: megabyte render is unaffected.
    timeout = 60

    def log_message(self, fmt, *args):
        pass  # the access log is noise for a single user tool

    def end_headers(self):
        """Every reply says two things about itself, whatever it is.

        nosniff: this server stores what people upload and serves it back under the type
        its extension names. Without this a browser may decide a file is really a page and
        run it, and an upload is then a way to put script on this origin.

        The referrer stays on this origin: a share link's token is in the address, and a
        link out of the app (the terms, Foyer, YouTube) must not carry it along.
        """
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "same-origin")
        super().end_headers()

    def _takes_gzip(self):
        return "gzip" in (self.headers.get("Accept-Encoding") or "").lower()

    # ── replies ──────────────────────────────────────────────────────────────
    def _send(self, status, body, content_type, extra=None):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        for key, value in (extra or {}).items():
            self.send_header(key, value)
        try:
            self.end_headers()
            if self.command != "HEAD" and body:
                self.wfile.write(body)
        except GONE:
            self.close_connection = True

    def _etag_hit(self, etag):
        """Answer 304 when the caller already holds exactly this body.

        Revalidation rather than a long max-age. A document cached for a day means an
        update lands on disk and the browser keeps showing yesterday's page, which is a
        very confusing way to ship a fix.
        """
        if self.headers.get("If-None-Match") != etag:
            return False
        self.send_response(304)
        self.send_header("ETag", etag)
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Content-Length", "0")
        self.end_headers()
        return True

    def _json(self, data, status=200):
        body = json.dumps(data, default=str).encode("utf-8")
        extra = {"Cache-Control": "no-store"}
        # A list of takes carries a waveform per take, and a library of a few hundred
        # songs is a few hundred kilobytes of JSON that is nearly all repeated keys.
        if len(body) >= SQUEEZE_FROM and self._takes_gzip():
            body = gzip.compress(body, 5)
            extra["Content-Encoding"] = "gzip"
            extra["Vary"] = "Accept-Encoding"
        self._send(status, body, "application/json", extra)

    #: The one marker a page uses to say where the shared filter goes.
    DEFS_MARK = b"<!-- GLASS-DEFS -->"

    def _page_with_glass(self, path, stat):
        """A page with the shared filter dropped in, and a tag that knows about both files.

        Returns None when this file does not want it, which is every file but the three
        pages, so the ordinary streaming path is untouched.

        The tag is the part that is easy to get wrong. A document's ETag is its own mtime
        and size, and the filter is not in the document, so editing the shared fragment
        would change nothing any browser could notice and every page would keep the old
        one. Both mtimes go in.
        """
        try:
            with open(path, "rb") as f:
                body = f.read()
        except OSError:
            return None
        if self.DEFS_MARK not in body:
            return None
        try:
            defs_stat = os.stat(config.SHARED_DEFS)
            with open(config.SHARED_DEFS, "rb") as f:
                defs = f.read()
            defs_mtime = int(defs_stat.st_mtime)
        except OSError as e:
            # No filter to inject. The page still works: the stylesheet's own tiers
            # already cover engines that cannot bend light, and this is now one of them.
            # Said out loud anyway, because "looks flat" is not a thing anybody reports.
            sys.stderr.write("the shared glass filter is missing: %s (%s)\n"
                             % (config.SHARED_DEFS, e))
            problems.record("shared glass filter: %s" % config.SHARED_DEFS, e)
            defs, defs_mtime = b"", 0
        etag = '"%x-%x-%x"' % (int(stat.st_mtime), stat.st_size, defs_mtime)
        return body.replace(self.DEFS_MARK, defs), etag

    def _file(self, path, content_type=None, download_name=None, once=False):
        """Serve a file, honouring Range so the player can seek without refetching."""
        try:
            stat = os.stat(path)
            size = stat.st_size
        except OSError:
            return self._json({"error": "not found"}, 404)
        ctype = content_type or content_type_for(path)

        # A page that wants the shared filter is built rather than streamed. Before the
        # Range handling below, because a built body has no file to seek in and no page
        # is ever asked for by range anyway.
        built = self._page_with_glass(path, stat)
        if built is not None:
            body, etag = built
            if self._etag_hit(etag):
                return
            return self._send(200, body, ctype,
                              {"ETag": etag, "Cache-Control": "no-cache"})

        # Everything revalidates. Audio and artwork used to be held for a day on the
        # grounds that an id can never come to mean different bytes, and it can: SQLite
        # hands the newest row's id out again once that row is deleted, so deleting the
        # latest mix and uploading another played the old one out of the cache. The ETag
        # is the stored file's own, so asking again costs a 304 and nothing more.
        is_document = os.path.splitext(path)[1].lower() in (".html", ".htm")
        # The path as well: a blob's path is its digest, so two takes of the same length
        # stored in the same second still have different tags.
        etag = '"%x-%x-%x"' % (int(stat.st_mtime), size, zlib.crc32(path.encode("utf-8", "replace")))
        if not once and self._etag_hit(etag):
            return
        # `once` is a file built for this one reply, which is never the same file twice and
        # is gone straight afterwards. Holding it would be wrong in both directions: the
        # export was served immutable for a day, so a second Take a copy after adding a
        # song handed back the older zip out of the browser's cache without a request ever
        # reaching the server, and the file the cache entry pointed at no longer existed.
        keep = "no-cache" if is_document else "private, no-cache"
        # The one exception to "everything revalidates". The build names each of these
        # after its own contents, so a given address can never come to mean other bytes:
        # a new build is a new name, and index.html, which does revalidate, is what
        # points at it. Asking again would be a round trip per file per visit for an
        # answer that cannot change.
        if getattr(self, "_hashed_asset", False) and not once:
            keep = "private, max-age=31536000, immutable"
        extra = {
            "Accept-Ranges": "bytes",
            "ETag": etag,
            "Cache-Control": "no-store" if once else keep,
        }
        if download_name:
            extra["Content-Disposition"] = 'attachment; filename="%s"' % download_name

        header = self.headers.get("Range")
        if (not header and not once and size >= SQUEEZE_FROM and self._takes_gzip()
                and os.path.splitext(path)[1].lower() in SQUEEZE):
            try:
                packed = squeezed(path, stat)
            except OSError:
                packed = None
            if packed is not None:
                extra["Content-Encoding"] = "gzip"
                extra["Vary"] = "Accept-Encoding"
                # A compressed reply is not seekable by the offsets of the file on disk.
                extra.pop("Accept-Ranges", None)
                return self._send(200, packed, ctype, extra)

        start, end = 0, size - 1
        status = 200
        if header and header.startswith("bytes="):
            spec = header[6:].split(",")[0].strip()
            first, _, last = spec.partition("-")
            try:
                if first:
                    start = int(first)
                    end = int(last) if last else size - 1
                elif last:
                    # A suffix range: the last N bytes.
                    start = max(0, size - int(last))
                if start >= size or start > end:
                    self.send_response(416)
                    self.send_header("Content-Range", "bytes */%d" % size)
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
                end = min(end, size - 1)
                status = 206
                extra["Content-Range"] = "bytes %d-%d/%d" % (start, end, size)
            except ValueError:
                start, end, status = 0, size - 1, 200

        length = end - start + 1
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(length))
        for key, value in extra.items():
            self.send_header(key, value)
        self.end_headers()
        if self.command == "HEAD":
            return
        with open(path, "rb") as f:
            f.seek(start)
            remaining = length
            while remaining > 0:
                chunk = f.read(min(CHUNK, remaining))
                if not chunk:
                    break
                remaining -= len(chunk)
                try:
                    self.wfile.write(chunk)
                except GONE:
                    return  # the player seeked away or the tab closed

    # ── verbs ────────────────────────────────────────────────────────────────
    def _serve(self, method):
        """Handle one request and leave the connection fit for the next one."""
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        self._hashed_asset = False
        self.body = Body(self.rfile, length)
        try:
            self._dispatch(method)
        finally:
            try:
                if not self.body.finish():
                    self.close_connection = True
            except GONE:
                self.close_connection = True

    def do_GET(self):
        self._serve("GET")

    def do_HEAD(self):
        self._serve("GET")

    def do_POST(self):
        self._serve("POST")

    def do_PUT(self):
        self._serve("PUT")

    def do_PATCH(self):
        self._serve("PATCH")

    def do_DELETE(self):
        self._serve("DELETE")

    def _locked_out(self, path):
        """Is this request allowed through the door.

        With the auth module switched off there is no door at all, which is what makes a
        purely local install as simple as running the script.
        """
        if not registry.has("auth"):
            return False
        if path in OPEN_PAGES or path in OPEN_API:
            return False
        if getattr(self, "_method_now", None) == "GET" and not path.startswith("/api/") and (
                path in SHELL or any(path.startswith(under) and len(path) > len(under)
                                     for under in SHELL_UNDER)):
            return False
        if any(path.startswith(under) and len(path) > len(under)
               for under in OPEN_API_UNDER):
            return False
        from .modules import auth
        if who.now() is not None:
            return False
        # A machine credential, scoped to what a machine actually does. Checked with the
        # method and path so a token can never reach past what it was made for.
        #
        # A token belongs to one account's library, the same as a session does, so a token
        # that is allowed in binds this thread to its owner. Without that the agent would
        # be through the door and holding no library at all.
        owner = auth.token_account(self.headers, self._method_now, path)
        if owner is None:
            return True
        who.bind(owner)
        return False

    def _door_is_broken(self):
        """The stored password exists and cannot be read.

        Everything stops, including the login page and the setup flow, because both of
        those write to the file and the file is the only copy of a password and a session
        secret. Health still answers, so the watchdog can tell a wedged server from this
        one and whoever comes looking is told what to repair. Note the door is *shut*
        here, not opened: a library that cannot check a password must not let anyone in.
        """
        if not registry.has("auth"):
            return None
        from .modules import auth
        try:
            return auth.damaged()
        except Exception:
            return "the auth module could not read its own state"

    def _dispatch(self, method):
        """Every request passes through here, which is why the binding happens here.

        A thread is handed back to the pool at the end of a request and picks up the next
        one, which very probably belongs to somebody else. So whose library this thread is
        allowed to open is set once, at the top, from the cookie, and unset again in the
        finally below whatever happens in between. There is no default and no fallback: an
        unbound thread that reaches db.connect raises rather than opening the owner's
        library on a guess.
        """
        try:
            self._bind()
            return self._route(method)
        finally:
            who.unbind()

    def _bind(self):
        from .modules import auth
        if not registry.has("auth"):
            # No door means no accounts, which is the single library this project began as
            # and the shape the tests run in. Everything belongs to the owner.
            who.bind(accounts.OWNER)
            return
        who.bind(auth.account_for(self.headers))

    def _route(self, method):
        """Everything after the account is known.

        Named _route and not _serve: this class already has a _serve, forty lines up, which
        is the one the do_ verbs call and which wraps the request body handling. A second
        method of that name in the same class body silently replaces the first, and what
        that looks like from outside is every request arriving with no account bound.
        """
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        # The door has to know which verb is being attempted, not just where.
        self._method_now = method
        query = {k: v[-1] for k, v in urllib.parse.parse_qs(parsed.query).items()}

        # Before anything else, including the login page and the setup flow.
        broken = self._door_is_broken()
        if broken and path != "/api/health":
            body = ("JR!TER will not open. %s"
                    "\n\nNothing has been changed or overwritten. Repair or restore "
                    "data/auth.json and this message goes away without a restart."
                    % broken)
            if path.startswith("/api/"):
                return self._json({"error": body, "locked": True}, 503)
            return self._send(503, body.encode("utf-8"), "text/plain; charset=utf-8")

        # A screen with an address of its own, sent to the route that draws it.
        #
        # Before the door on purpose. A redirect says nothing about the library, and going
        # through the door first would lose where you were going: the server sends an
        # unauthenticated caller to /login, and a path does not survive that the way a
        # fragment does. This turns the path into a fragment first, and a fragment is never
        # sent to a server at all, so the browser carries it across both redirects and
        # /orarend arrives at /login#/orarend with the destination intact.
        if method == "GET" and (path in PRETTY or path == "/daw.html"):
            self.send_response(303)
            self.send_header("Location", PRETTY[path] if path in PRETTY else daw_address(query))
            self.send_header("Content-Length", "0")
            self.end_headers()
            return

        if self._locked_out(path):
            if path.startswith("/api/"):
                return self._json({"error": "Sign in to use this library."}, 401)
            self.send_response(303)
            self.send_header("Location", "/login")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return

        if path.startswith("/api/"):
            return self._api(method, path, query)
        if method != "GET":
            return self._json({"error": "not found"}, 404)
        return self._static(path)

    def _api(self, method, path, query):
        # A guest working on a shared song: /api/shared/<share>/on/<the owner's route>.
        # sharing.proxy decides whether that route may run, on which song, and records it.
        doorway = SHARED_ON.match(path)
        if doorway and registry.has("sharing"):
            from .modules import sharing
            rest = "/api/" + doorway.group(2)
            handler = lambda req: sharing.proxy(req, doorway.group(1), rest)  # noqa: E731
            params = {}
        else:
            handler, params = resolve(method, path)
        if not handler:
            return self._json({"error": "no such endpoint", "path": path}, 404)
        request = Request(method, path, query, self.headers,
                          getattr(self, "body", self.rfile), params)
        # Used only to tell one guesser from another when rate limiting.
        request.client = self.client_address[0] if self.client_address else "local"
        try:
            result = handler(request)
        except Error as e:
            return self._json({"error": e.message}, e.status)
        except Exception as e:
            # The message is worth more than a 500 with nothing in it, and this server
            # only ever listens to one person. The traceback goes where it can be read
            # afterwards, and the reference in the reply is what lines the two up.
            ref = problems.record(path, e, method)
            return self._json({"error": "%s: %s" % (type(e).__name__, e), "ref": ref}, 500)

        if isinstance(result, Response):
            if getattr(result, "path", None):
                try:
                    return self._file(result.path, result.content_type,
                                      result.headers.pop("download", None),
                                      once=getattr(result, "temporary", False))
                finally:
                    # Only when the whole thing went in one reply. A Range request is one
                    # part of a download that is still happening, and removing the file
                    # between two of them turns the rest of it into a 404.
                    if getattr(result, "temporary", False) and not self.headers.get("Range"):
                        try:
                            os.remove(result.path)
                        except OSError:
                            pass
            if result.stream is not None:
                self.send_response(result.status)
                self.send_header("Content-Type", result.content_type)
                if result.length is not None:
                    self.send_header("Content-Length", str(result.length))
                for key, value in result.headers.items():
                    self.send_header(key, value)
                self.end_headers()
                try:
                    while True:
                        chunk = result.stream.read(CHUNK)
                        if not chunk:
                            break
                        self.wfile.write(chunk)
                finally:
                    result.stream.close()
                return
            return self._send(result.status, result.body, result.content_type, result.headers)
        if result is None:
            return self._json({"ok": True})
        return self._json(result)

    def _static(self, path):
        for name, directory, ext in (("/jriter.css", "css", ".css"),
                                     ("/jriter.js", "js", ".js")):
            if path != name:
                continue
            body = bundle(os.path.join(config.WEB, directory), ext)
            # The tag is the content, so an unchanged bundle costs one small round trip
            # and a changed one is picked up immediately.
            etag = '"%s"' % hashlib.sha256(body).hexdigest()[:16]
            if self._etag_hit(etag):
                return
            return self._send(200, body, CONTENT_TYPES[ext],
                              {"Cache-Control": "no-cache", "ETag": etag})

        # The material on its own, for the built interface: it carries its own styles in
        # its bundle and needs only the glass every site on this machine shares.
        if path == "/glass.css":
            body = shared_glass()
            etag = '"%s"' % hashlib.sha256(body).hexdigest()[:16]
            if self._etag_hit(etag):
                return
            return self._send(200, body, CONTENT_TYPES[".css"],
                              {"Cache-Control": "no-cache", "ETag": etag})

        if path == "/login":
            return self._file(os.path.join(config.WEB, "login.html"))
        if path == "/legal":
            return self._file(os.path.join(config.WEB, "legal.html"))
        rel = "index.html" if path == "/" else urllib.parse.unquote(path).lstrip("/" + chr(92))
        full = os.path.normpath(os.path.join(config.WEB, rel))
        if chr(0) in rel or not inside(config.WEB, full):
            return self._json({"error": "not found"}, 404)
        if os.path.isfile(full):
            self._hashed_asset = path.startswith("/assets/")
            return self._file(full)
        # A missing file under /assets/ is a missing file. Handing back the app there
        # would answer a request for a script with a page, which the browser refuses with
        # an error about MIME types that says nothing about what is actually wrong: the
        # tab is holding an index.html from before an update.
        if path.startswith("/assets/") or path == "/sw.js":
            return self._json({"error": "not found"}, 404)
        # Unknown paths are client side routes, so hand back the app and let it decide.
        index = os.path.join(config.WEB, "index.html")
        if os.path.isfile(index):
            return self._file(index)
        return self._json({"error": "not found"}, 404)


class Server(ThreadingHTTPServer):
    """The socket server, quiet about disconnections.

    socketserver prints a full traceback for every exception a handler raises, including
    the ones that only mean a browser went away. Seeking around a forty megabyte render
    produced pages of them, which is slow in itself and hides anything that matters.
    """

    daemon_threads = True

    #: How many connections may be waiting to be accepted. The stdlib allows five.
    #:
    #: Opening the library fires a page, a stylesheet, a script and a dozen calls at
    #: once, several of them on new connections, and a second device doing the same at
    #: the same moment is enough to overflow a backlog of five. What overflows is not
    #: refused politely; it is dropped, and the caller sits there until it gives up.
    request_queue_size = 128

    #: On Windows this must be off, and the stdlib turns it on.
    #:
    #: SO_REUSEADDR on Windows does not mean what it means elsewhere: it lets a second
    #: process bind a port another process is already serving, and the two then split
    #: the incoming connections between them at random. With a scheduled task that
    #: retries every minute, that is how you end up with several servers, requests
    #: landing on whichever one happened to get them, and a library that looks like it
    #: keeps crashing. A second copy should fail to start and say why.
    allow_reuse_address = os.name != "nt"

    def server_bind(self):
        if os.name == "nt":
            try:
                self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            except (AttributeError, OSError):
                pass      # older Windows without it; the flag above still does the work
        super().server_bind()

    def handle_error(self, request, client_address):
        kind = sys.exc_info()[0]
        if kind is not None and issubclass(kind, GONE):
            return
        super().handle_error(request, client_address)


def serve(host=None, port=None):
    config.ensure_dirs()
    registry.load()
    return Server((host or config.HOST, port or config.PORT), Handler)
