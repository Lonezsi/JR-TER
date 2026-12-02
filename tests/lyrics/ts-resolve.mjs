// Lets the tests import ui/src/lib/lyrics/*.ts, which import each other without the ".ts"
// (Vite adds it; Node doesn't). Run with --import ./tests/lyrics/ts-resolve.mjs.
import { register } from "node:module";
register("data:text/javascript," + encodeURIComponent(`
  export async function resolve(spec, ctx, next) {
    try { return await next(spec, ctx); }
    catch (e) { if (spec.startsWith(".") && !/\.[cm]?[jt]s$/.test(spec)) return next(spec + ".ts", ctx); throw e; }
  }`));
