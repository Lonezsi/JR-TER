// What every browser check in tests/daw/e2e/ runs against, from the environment, with this
// machine's paths as the fallback:
//   WEB   the ui build the jar serves (default web-next/, from `npm run build` in ui/)
//   OUT   where screenshots go (default a fresh temp folder)
//   JAR   the Spring jar (default C:\JR-TER\server\run\jriter.jar, then server/target/jriter.jar)
//   JAVA  JDK 21's java (default C:\Java\jdk-21\bin\java.exe, then java on PATH)
//   EDGE  Edge or Chrome (default Edge's usual place)
// Each check starts its own jar on a throwaway data folder: nothing real is touched.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const first = (...xs) => xs.find((x) => x && fs.existsSync(x)) || xs[xs.length - 1];
// Page code (for js()) that opens the menu of the button `sel` and walks its rows by the start of their text,
// submenus included; true when every row was found and clicked.
export const menuPath = (sel, ...labels) => `(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const b = document.querySelector(${JSON.stringify(sel)}); if (!b) return false;
  b.click(); await wait(350);
  for (const l of ${JSON.stringify(labels)}) {
    // a row whose own label is exactly l wins ("Major" over "Major pentatonic"), else the last one starting with it
    const rows = [...document.querySelectorAll("[role=menu] [role=menuitem]")].reverse();
    const row = rows.find((e) => e.querySelector(".label")?.firstChild?.textContent?.trim() === l) || rows.find((e) => e.textContent.trim().startsWith(l));
    if (!row) { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); return false; }
    row.click(); await wait(400);
  }
  return true;
})()`;
// Page code that opens the menu under `sel`, says whether its row starting with `label` wears the check mark
// (MenuHost draws a checked row's icon as Icon's "check"), and closes the menu again.
const checkD = () => fs.readFileSync(path.join(ROOT, "ui/src/ui/Icon.svelte"), "utf8").match(/\bcheck: "([^"]+)"/)[1];
export const menuChecked = (sel, label) => `(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const b = document.querySelector(${JSON.stringify(sel)}); if (!b) return false;
  b.click(); await wait(350);
  const row = [...document.querySelectorAll("[role=menu] [role=menuitem]")].reverse().find((e) => (e.querySelector(".label")?.textContent || "").trim().startsWith(${JSON.stringify(label)}));
  const on = !!row && row.querySelector(".mark path")?.getAttribute("d") === ${JSON.stringify(checkD())};
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await wait(300);
  return on;
})()`;
// Page code that makes a track the picked one the way a person would: its strip in the Mixer, then back to the Roll.
// `label` is the track's name, or "2. Snare" (its number and name).
export const pickTrackIn = (label) => `(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const want = ${JSON.stringify(label)}.replace(/^[0-9]+[.] */, "");
  const to = (v) => { location.hash = location.hash.replace(/([?&])v=[a-z]+/, "$1v=" + v).replace(/^(#\\/daw[^?]*)$/, "$1?v=" + v); };
  to("mixer");
  for (let i = 0; i < 20 && !document.querySelector(".mx-name[role=option]"); i++) await wait(200);
  const b = [...document.querySelectorAll(".mx-name[role=option]")].find((e) => (e.querySelector(".label")?.textContent || e.textContent || "").trim().startsWith(want));
  b?.click(); await wait(300);
  to("roll");
  for (let i = 0; i < 20 && !document.querySelector("[data-daw=roll-canvas], [data-daw=rack]"); i++) await wait(200);
  await wait(400);
  return !!b;
})()`;

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
export const WEB = process.env.WEB || path.join(ROOT, "web-next");
export const OUT = process.env.OUT || fs.mkdtempSync(path.join(os.tmpdir(), "jr-daw-e2e-"));
export const JAR = process.env.JAR || first("C:/JR-TER/server/run/jriter.jar", path.join(ROOT, "server", "target", "jriter.jar"));
export const JAVA = process.env.JAVA || first("C:/Java/jdk-21/bin/java.exe", "java");
export const EDGE = process.env.EDGE || first(
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/usr/bin/google-chrome");
fs.mkdirSync(OUT, { recursive: true });
if (!fs.existsSync(path.join(WEB, "index.html"))) {
  console.error(`No ui build in ${WEB}: run npm run build in ui/ first, or set WEB.`);
  process.exit(1);
}
