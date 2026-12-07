#!/usr/bin/env node
// From Aevum Starter Kit (MIT, PQA Labs): https://github.com/qday-io/aevum-starter-kit
// Fails if any contract compiled from contracts/src uses an opcode Aevum (Shanghai EVM) doesn't have.
// Changed from the kit: only the first N instructions are scanned, N = the length of the source map. solc puts
// literal data (e.g. a 32-byte constant) after the last INVALID, and the kit's version reads that data as opcodes
// (a false BLOBBASEFEE on FairSettle). For creation code the embedded runtime is data too, so it is skipped.
// Usage: node tools/check-shanghai.mjs [out]
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const CANCUN_ONLY = { 0x49: "BLOBHASH", 0x4a: "BLOBBASEFEE", 0x5c: "TLOAD", 0x5d: "TSTORE", 0x5e: "MCOPY" };
const outDir = process.argv[2] ?? "out";

function* artifacts(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* artifacts(p);
    else if (name.endsWith(".json")) yield p;
  }
}

// Walk real instructions, skipping PUSH data and the trailing CBOR metadata.
function findBad(hex, sourceMap) {
  const code = Buffer.from(hex.replace(/^0x/, ""), "hex");
  if (code.length === 0) return [];
  const maxInstructions = sourceMap ? sourceMap.split(";").length : Infinity;
  const bad = [];
  let count = 0;
  for (let i = 0; i < code.length && count < maxInstructions; i++, count++) {
    const op = code[i];
    if (CANCUN_ONLY[op]) bad.push(`${CANCUN_ONLY[op]} at byte ${i}`);
    if (op >= 0x60 && op <= 0x7f) i += op - 0x5f;
  }
  return bad;
}

let checked = 0;
let failed = 0;
for (const file of artifacts(outDir)) {
  const a = JSON.parse(readFileSync(file, "utf8"));
  const source = Object.keys(a.metadata?.settings?.compilationTarget ?? {})[0] ?? "";
  if (!source.startsWith("src/")) continue; // only our contracts, not forge-std/test helpers
  for (const [kind, hex, map] of [
    ["runtime", a.deployedBytecode?.object, a.deployedBytecode?.sourceMap],
    ["creation", a.bytecode?.object, a.bytecode?.sourceMap],
  ]) {
    if (!hex || hex === "0x") continue;
    checked++;
    const bad = findBad(hex, map);
    if (bad.length) {
      failed++;
      console.error(`✗ ${source} (${kind}): ${bad.join(", ")}`);
    }
  }
}
if (checked === 0) {
  console.error(`No artifacts from src/ found in ${outDir}. Run \`forge build\` first.`);
  process.exit(1);
}
if (failed) {
  console.error("\nThese opcodes don't exist on Aevum. Set evm_version = \"shanghai\" in foundry.toml.");
  process.exit(1);
}
console.log(`✓ ${checked} bytecode blobs checked: Shanghai-safe.`);
