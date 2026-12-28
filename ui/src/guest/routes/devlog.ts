/* What changed, for a guest: GET /api/devlog, a copy of the server's DevlogController.
 *
 * A guest has no server to read jriter/devlog.json from, so the build carries the newest
 * entries (__JRITER_DEVLOG__, see vite.config.ts) and ?since is filtered here with the
 * server's rule: versions compare as numbers, so 4.10.0 is newer than 4.9.0.
 */
import type { Routes } from "../http";

declare const __JRITER_DEVLOG__: { version: string }[];

const all = (): { version: string }[] => (typeof __JRITER_DEVLOG__ === "undefined" ? [] : __JRITER_DEVLOG__);

/** 1 to 4 whole-number parts, else null. */
export function parse(version: unknown): number[] | null {
  const parts = String(version ?? "").split(".");
  if (parts.length > 4) return null;
  const out: number[] = [];
  for (const p of parts) {
    const t = p.trim();
    if (!/^[+-]?\d+$/.test(t)) return null;
    out.push(Number(t));
  }
  return out;
}

/** Element by element; a shorter prefix is smaller. */
export function compare(a: number[], b: number[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  return Math.sign(a.length - b.length);
}

export const routes: Routes = {
  "GET /api/devlog": (req) => {
    const entries = all();
    const since = req.q("since");
    let listing = entries;
    if (since) {
      const mark = parse(since);
      listing = mark ? entries.filter((e) => compare(parse(e.version) ?? [], mark) > 0) : [];
    }
    return { entries: listing, releases: entries.length };
  },
};
