# JR!TER desktop

The PC side of JR!TER, with no Python: a tray app that watches your render folders and sends new
renders to the library, starts FL Studio's render, and adds the right-click menu. Java 21, packaged
by `jpackage` into a folder with its own runtime (nothing else to install on the PC).

Two programs in one folder:

- `JRITER.exe` - the tray app (no console). Watches the folders every few minutes and puts new audio
  in the library's **Renders** list. Menu: Open library, Check now, Pause, Open log, Quit.
  `--minimised` starts it with no window (that is what start-at-logon uses).
- `jriter-cli.exe` - the commands, same names as the old Python client:

```
jriter-cli server http://127.0.0.1:7900     where the library is
jriter-cli login [--handle H] [--name N]    password once; keeps an upload-only token
jriter-cli add "C:\Users\you\Music\Renders" watch a folder
jriter-cli scan | push [--yes] | watch [--once]
jriter-cli push-file FILE | push-folder FOLDER
jriter-cli render X.flp|FOLDER              FL Studio renders, the audio goes to Renders
jriter-cli plugins X.flp|FOLDER [--json] [--vst-folder DIR]    which VSTs and FL plugins a project uses, VSTs not installed here marked
jriter-cli vst list|path EXE                 VSTs installed here; where Plugalyzer is
jriter-cli vst render PLUGIN IN.mid|IN.wav [--out F] [--tail S] [--param N:V] [--no-send]   play it through a real VST (Plugalyzer), result goes to Renders
jriter-cli release ALBUM_ID [--folder DIR]   Claude Code on a RouteNote release card from /release.html (docs/ROUTENOTE.md)
jriter-cli url jriter://release/ID           the same, from the link; `shell install` registers it
jriter-cli flpath "C:\...\FL64.exe"
jriter-cli shell install|remove             right-click menu (HKCU only)
jriter-cli autostart on|off                 start the tray at logon
```

Settings are the same `%APPDATA%\jriter\client.json` the Python client used (or the file named by
`JRITER_CLIENT_CONFIG`); the log is `watch.log` beside it. Unknown keys in the file are kept.

## Build

    powershell -File desktop\build.ps1      # needs JDK 21 (jpackage) and Maven; JRITER_JDK to point at it

Gives `desktop\target\dist\JRITER\` and `desktop\target\JRITER-0.1.0-win.zip`. Unzip anywhere.

    powershell -File desktop\build.ps1 -Msi   # also builds desktop\target\JRITER-0.1.0.msi
`python tools/check_desktop.py` drives the built `jriter-cli.exe` against the Spring server on a
scratch data folder.

## The window

JRITER.exe opens the library in its own app window (a chromeless Edge/Chrome `--app` window with a profile of its own), not a tab. The page runs in **desktop mode**: the same UI as the web, plus a slim strip on top (the tray's state, a Pause switch) and a "This PC" group in the sidebar and palette for what only the desktop can do: watched folders and Check now, Render an .flp, Plugins of a project, VST render, Open the log, Start at logon.

The buttons call the tray app on `127.0.0.1` (`Bridge.java`, a random port). Who may call it:

- the `Host` header must be `127.0.0.1:<port>` (no DNS rebinding);
- `Origin` must be the library's own address (`server` in client.json);
- every call carries `X-Jriter-Desktop: <key>`, a key made new each time the tray starts.

The key travels in the window address, `#/?desktop=PORT-KEY`. It is shaped like a route so it survives the sign-in page; the page keeps it in its own storage and removes it from the address at once (`ui/src/lib/desktop.svelte.ts`). A second `JRITER.exe` launch reads the running tray's port and key from `%LOCALAPPDATA%\JRITER\bridge.json`. The server's page policy allows `connect-src http://127.0.0.1:*` for this. Pickers (folder, .flp, .mid/.wav) open on the PC; renders run one at a time as jobs the page follows.

`jriter-cli bridge` starts the watcher and the endpoint without a tray and prints the window address, for testing.

## First run

The first time the window opens (`welcomed` is not in client.json yet) it shows a two-step welcome (`ui/src/views/desktop/Setup.svelte`, the same sheet as "This PC settings" later). Keys it writes to client.json: `fl_projects`, `fl_mode` (`watch` adds the folder to `folders`, `demand`, `leave`), `samples_dir`, `samples_mode` (`copy`, `link`, `leave`) and `welcomed`. Logic and checks are in `Setup.java`; the bridge adds `POST /setup/pick`, `POST /setup`, `GET /samples` and `GET /samples/file?path=` (only sounds under `samples_dir`, never outside it). The page, not the tray, uploads the sounds to `/api/samples`, because the tray's token is upload-scoped. In `link` mode nothing is copied: the DAW's Browser (`web/daw/thispc.js`, `samplerview.js`) shows a "This PC" root read through `GET /samples` and `/samples/file` with the key the window keeps in localStorage `jriter.desktop`; a This PC sound is uploaded into My one-shots only when it is added to a song, because a song must not point at a file on one PC.

## Notes

- Why Java and not Tauri (as `docs/REWORK.md` first said): no Rust or MSVC on the build machine.
- The Java HTTP client cannot put non-ASCII bytes in a header, so a file name like `Józsi dal.wav`
  goes as ASCII plus `X-Filename-Enc` (percent-encoded UTF-8); the Spring server reads that one first.
  The old Python server ignores it and would show `?` for such names.
- The token lives in Windows Credential Manager (generic credential `JRITER:<path of client.json>`); an old token in `client.json` moves there on first use. Off Windows it stays in `client.json`.
- The .msi needs WiX 3.14 binaries in `%USERPROFILE%\tools\wix314` (or `JRITER_WIX`). It installs per user (no admin), with a Start menu entry and a desktop shortcut; a fixed upgrade UUID lets newer versions install over it.
- `update`/`install`/`uninstall` from the Python client are gone: a new build replaces the app.
- `client/` stays until the app has been used on the owner's PC.
