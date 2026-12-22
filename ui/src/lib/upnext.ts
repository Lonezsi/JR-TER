/* "Keep playing" asks the server for the next song. No answer can mean two things:
 * the library has nothing else to offer (stay quiet), or the server could not be
 * reached (say so, and offer a retry). This tells them apart. */

/** A network failure (status 0) or a server fault (5xx). Other errors, such as a 404,
 *  are answers, not a missing server. */
export function unreachable(e: unknown): boolean {
  const status = (e as { status?: number } | null)?.status;
  return typeof status !== "number" || status === 0 || status >= 500;
}

/** Run `call`; `data` is what came back (null on any failure), `down` is true only when
 *  the failure was the server being unreachable. */
export async function ask<T>(call: () => Promise<T>): Promise<{ data: T | null; down: boolean }> {
  try { return { data: await call(), down: false }; }
  catch (e) { return { data: null, down: unreachable(e) }; }
}
