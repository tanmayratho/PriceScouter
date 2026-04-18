// build.mjs - esbuild bundler for PriceScout Chrome extension
//
// Usage:
//   node build.mjs           → production build  → dist/
//   node build.mjs --watch   → dev watch mode    → dist/ (with sourcemaps)
//   npm run build            → production build
//   npm run dev              → watch mode
//   npm run package          → build + zip dist/ → pricescout.zip

import * as esbuild from "esbuild";
import { cp, copyFile, mkdir, rm } from "fs/promises";

const SRC     = "pricescout";
const DIST    = "dist";
const isWatch = process.argv.includes("--watch");
const isProd  = !isWatch;

// ─── Entry points ─────────────────────────────────────────────────────────────
// Each script gets its own bundle. esbuild resolves all imports and inlines
// them — no runtime module loading needed in the extension.
const ENTRIES = [
  {
    // Service worker — must be an ES module (manifest "type":"module")
    in:     `${SRC}/js/background.js`,
    out:    `${DIST}/js/background.js`,
    format: "esm",
  },
  {
    // Content script — must be IIFE (classic script, no module loader available)
    // With bundling, content.js can now import from constants.js normally.
    in:     `${SRC}/js/content.js`,
    out:    `${DIST}/js/content.js`,
    format: "iife",
  },
  {
    // Side panel page — loaded as <script type="module">
    in:     `${SRC}/js/sidepanel.js`,
    out:    `${DIST}/js/sidepanel.js`,
    format: "esm",
  },
  {
    // Options page — loaded as <script>
    in:     `${SRC}/js/options.js`,
    out:    `${DIST}/js/options.js`,
    format: "iife",
  },
];

// ─── Static assets ────────────────────────────────────────────────────────────
// Copied verbatim — no transformation needed.
const STATIC = [
  { src: `${SRC}/manifest.json`, dest: `${DIST}/manifest.json` },
  { src: `${SRC}/css`,           dest: `${DIST}/css`           },
  { src: `${SRC}/html`,          dest: `${DIST}/html`          },
  { src: `${SRC}/icons`,         dest: `${DIST}/icons`         },
];

// ─── Build ────────────────────────────────────────────────────────────────────
async function copyStatics() {
  for (const asset of STATIC) {
    if (asset.src.endsWith(".json") || asset.src.endsWith(".html")) {
      await copyFile(asset.src, asset.dest);
    } else {
      await cp(asset.src, asset.dest, { recursive: true });
    }
  }
}

async function buildOnce() {
  // Clean dist/ on every fresh build
  await rm(DIST, { recursive: true, force: true });
  await mkdir(`${DIST}/js`, { recursive: true });
  await copyStatics();

  await Promise.all(
    ENTRIES.map((entry) =>
      esbuild.build({
        entryPoints: [entry.in],
        outfile:     entry.out,
        bundle:      true,
        format:      entry.format,
        target:      "chrome120",
        // Minify in production; keep readable in dev
        minify:      isProd,
        sourcemap:   isWatch ? "inline" : false,
        // Treat chrome.* as an external global — it's provided by the browser
        // Note: esbuild doesn't need to know about it, but this makes intent explicit
        define: {
          "process.env.NODE_ENV": isProd ? '"production"' : '"development"',
        },
      })
    )
  );
}

// ─── Watch mode ───────────────────────────────────────────────────────────────
async function buildWatch() {
  await mkdir(`${DIST}/js`, { recursive: true });
  await copyStatics();

  const contexts = await Promise.all(
    ENTRIES.map((entry) =>
      esbuild.context({
        entryPoints: [entry.in],
        outfile:     entry.out,
        bundle:      true,
        format:      entry.format,
        target:      "chrome120",
        minify:      false,
        sourcemap:   "inline",
        define: {
          "process.env.NODE_ENV": '"development"',
        },
        plugins: [
          {
            name: "log",
            setup(build) {
              build.onEnd((result) => {
                const time = new Date().toLocaleTimeString();
                if (result.errors.length) {
                  console.error(`[${time}] ✗ ${entry.in}`);
                } else {
                  console.log(`[${time}] ✓ ${entry.in}`);
                }
              });
            },
          },
        ],
      })
    )
  );

  await Promise.all(contexts.map((ctx) => ctx.watch()));
  console.log(`\nWatching for changes… (load dist/ in Chrome)\n`);
}

// ─── Run ──────────────────────────────────────────────────────────────────────
if (isWatch) {
  buildWatch().catch((err) => { console.error(err); process.exit(1); });
} else {
  buildOnce()
    .then(() => {
      console.log(`\n✓ Built to dist/  (${isProd ? "production" : "dev"})\n`);
    })
    .catch((err) => { console.error(err); process.exit(1); });
}
