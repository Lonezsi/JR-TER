import { defineConfig, build, type Plugin } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";

// The server this interface talks to while it is being worked on. `npm run dev` serves
// the source with hot reload and passes everything that is not source to a running
// JR!TER, so the library on screen is a real one.
const SERVER = process.env.JRITER_SERVER || "http://127.0.0.1:7900";

const alias = {
  $lib: fileURLToPath(new URL("./src/lib", import.meta.url)),
  $ui: fileURLToPath(new URL("./src/ui", import.meta.url)),
};

// The version a guest library reports. On a server it is the top of the devlog, read by
// Python; a guest has no server to ask, so the build reads the same line.
function version(): string {
  try {
    const devlog = readFileSync(fileURLToPath(new URL("../jriter/devlog.py", import.meta.url)), "utf-8");
    return /"version":\s*"([^"]+)"/.exec(devlog)?.[1] || "";
  } catch {
    return "";
  }
}
const define = { __JRITER_VERSION__: JSON.stringify(version()) };

// The service worker that answers a guest's /api/* (src/sw.ts). Built on its own, as one
// classic script at the root of the output, after the app: a worker's scope is the folder
// its script is served from, and the guest backend has to cover all of /api.
function serviceWorker(): Plugin {
  let outDir = "";
  return {
    name: "jriter-service-worker",
    apply: "build",
    configResolved(config) { outDir = config.build.outDir; },
    async closeBundle() {
      await build({
        configFile: false,
        logLevel: "warn",
        resolve: { alias },
        define,
        publicDir: false,
        build: {
          outDir,
          emptyOutDir: false,
          target: "es2022",
          copyPublicDir: false,
          lib: { entry: fileURLToPath(new URL("./src/sw.ts", import.meta.url)), formats: ["iife"], name: "jriterGuest", fileName: () => "sw.js" },
        },
      });
    },
  };
}

// fx.js is a script, not a page, so nothing links the styles its components need: it links
// them itself, from the CSS files the build made for it.
function fxStyles(): Plugin {
  return {
    name: "jriter-fx-styles",
    apply: "build",
    generateBundle(_, bundle) {
      const fx = Object.values(bundle).find((c) => c.type === "chunk" && c.isEntry && c.name === "fx");
      if (!fx || fx.type !== "chunk") return;
      const css = new Set<string>(), seen = new Set<string>();
      const walk = (name: string) => {
        const c = bundle[name];
        if (!c || c.type !== "chunk" || seen.has(name)) return;
        seen.add(name);
        for (const f of c.viteMetadata?.importedCss || []) css.add(f);
        c.imports.forEach(walk);
      };
      walk(fx.fileName);
      fx.code = `for (const h of ${JSON.stringify([...css])}) { const u = new URL(h, import.meta.url).href;
  if (![...document.styleSheets].some((s) => s.href === u)) { const l = document.createElement("link"); l.rel = "stylesheet"; l.href = u; document.head.append(l); } }
` + fx.code;
    },
  };
}

export default defineConfig({
  plugins: [svelte(), serviceWorker(), fxStyles()],
  resolve: { alias },
  define,
  build: {
    // JRITER_OUT is how a build is made beside the shipped one instead of over it.
    outDir: process.env.JRITER_OUT || "../web-next",
    emptyOutDir: true,
    target: "es2022",
    assetsDir: "assets",
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      // Two more under names that do not change, for pages outside the app (the DAW): fx.js,
      // the effects chain, and look.css, the app's type, controls and colours. They sit at
      // the root, not in assets/, because assets/ is served as never changing.
      input: {
        index: fileURLToPath(new URL("./index.html", import.meta.url)),
        fx: fileURLToPath(new URL("./src/fx-mount.svelte.ts", import.meta.url)),
        look: fileURLToPath(new URL("./src/styles/look.css", import.meta.url)),
      },
      // fx.js is imported by the DAW, so it keeps its exports (an app build drops them).
      preserveEntrySignatures: "exports-only",
      output: {
        entryFileNames: (c) => (c.name === "fx" ? "fx.js" : "assets/[name]-[hash].js"),
        assetFileNames: (a) => (a.names?.includes("look.css") ? "look.css" : "assets/[name]-[hash][extname]"),
      },
    },
  },
  server: {
    port: 5173,
    proxy: Object.fromEntries(
      ["/api", "/glass.css", "/jriter.css", "/login", "/legal", "/favicon.ico"]
        .map((path) => [path, { target: SERVER, changeOrigin: false }])),
  },
});
