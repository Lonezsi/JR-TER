/* The desktop window opens the library at  #/?desktop=PORT-KEY  (see desktop/Bridge.java).
 * It is shaped like a route on purpose: the sign-in page (public/login.html) keeps a hash
 * that looks like one, so the key survives a sign-in. This is the part that reads it, kept
 * apart from anything that touches the page so a plain Node test can import it. */

export interface DesktopHash {
  port: number;
  key: string;
  /** The same address without the desktop part: the route is kept, the key is not. */
  hash: string;
}

export function takeDesktop(hash: string): DesktopHash | null {
  const m = /^#(\/[^?]*)\?(.*)$/.exec(hash || "");
  if (!m) return null;
  const query = new URLSearchParams(m[2]);
  const mm = /^(\d{1,5})-([\w-]{8,128})$/.exec(query.get("desktop") || "");
  if (!mm) return null;
  const port = Number(mm[1]);
  if (port < 1 || port > 65535) return null;
  query.delete("desktop");
  const rest = query.toString();
  return { port, key: mm[2], hash: "#" + m[1] + (rest ? "?" + rest : "") };
}
