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
