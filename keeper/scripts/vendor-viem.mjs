// Bundles the pinned viem version into one ES module for the site, so the page loads no third-party CDN.
// Run: npm run vendor
import { build } from "esbuild";
import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, "..", "..", "site", "vendor");
mkdirSync(outDir, { recursive: true });
const entry = join(here, "_viem-entry.mjs");
writeFileSync(
  entry,
  `export { createPublicClient, createWalletClient, custom, http, parseAbi, formatUnits, parseUnits, defineChain, getAddress, isAddress, zeroAddress } from "viem";\n`,
);
await build({
  entryPoints: [entry],
  bundle: true,
  format: "esm",
  minify: true,
  target: "es2020",
  outfile: join(outDir, "viem.js"),
  legalComments: "eof",
});
console.log("wrote site/vendor/viem.js");
