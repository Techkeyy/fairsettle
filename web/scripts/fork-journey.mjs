// Local testing only. Seeds a local Aevum fork (anvil, chain 440050) with leases in every state, through the real API.
// Needs: anvil on :8555 with the contract deployed, `pnpm dev` on :5173 (api), and scripts/fake-openai.mjs for the referee.
// Uses anvil's public dev keys (accounts 0 landlord, 1 tenant). Never run against a real network.
import { createPublicClient, createWalletClient, http, parseSignature, keccak256, toBytes, concat, defineChain } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
const env = Object.fromEntries(readFileSync(new URL("../.env.local", import.meta.url), "utf8").split("\n").filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.split("=")[0], l.slice(l.indexOf("=") + 1)]));
const FS = env.VITE_FAIRSETTLE_ADDRESS, TUSD8 = "0x456569838f1d43009A91ebA4263147Afd7233483", API = "http://localhost:5173", RPC = "http://127.0.0.1:8555";
const { fairSettleAbi } = await import("../shared/abi.ts").catch(async () => ({ fairSettleAbi: JSON.parse(readFileSync(new URL("../../contracts/out/FairSettle.sol/FairSettle.json", import.meta.url), "utf8")).abi }));
const chain = defineChain({ id: 440050, name: "fork", nativeCurrency: { name: "t", symbol: "t", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
const pub = createPublicClient({ chain, transport: http(RPC) });
const L = privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");
const T = privateKeyToAccount("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d");
const wl = createWalletClient({ account: L, chain, transport: http(RPC) }), wt = createWalletClient({ account: T, chain, transport: http(RPC) });
const rpc = (m, p = []) => fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: m, params: p }) }).then((r) => r.json());
const now = async () => Number((await pub.getBlock()).timestamp);
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
async function photoSet(n, tag) {
  const photos = [];
  for (let i = 0; i < n; i++) {
    const bytes = Buffer.concat([PNG, Buffer.from(`${tag}-${i}-${randomBytes(6).toString("hex")}`)]);
    const sha = "0x" + createHash("sha256").update(bytes).digest("hex");
    const fd = new FormData(); fd.set("file", new File([bytes], "p.png", { type: "image/png" })); fd.set("sha256", sha);
    const j = await (await fetch(`${API}/api/upload`, { method: "POST", body: fd })).json();
    if (!j.path) throw new Error("upload " + JSON.stringify(j));
    photos.push({ sha256: sha, path: j.path, name: `${tag}-${i}.png`, capturedAt: new Date().toISOString() });
  }
  const root = keccak256(concat(photos.map((p) => p.sha256).sort()));
  const r = await fetch(`${API}/api/upload`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "set", root, photos }) });
  if (!r.ok) throw new Error("set " + (await r.text()));
  return root;
}
const doc = async (o) => { const text = JSON.stringify(o); const r = await (await fetch(`${API}/api/doc`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, hash: keccak256(toBytes(text)) }) })).json(); return r.hash; };
const send = async (w, fn, args) => { const h = await w.writeContract({ address: FS, abi: fairSettleAbi, functionName: fn, args, type: "legacy" }); await pub.waitForTransactionReceipt({ hash: h }); return h; };
async function create(endIn) {
  const t0 = await now(); const moveIn = await photoSet(3, "move-in");
  await send(wl, "createLease", [{ tenant: T.address, referee: env.VITE_REFEREE_ADDRESS, deposit: 1000_000000n, moveInRoot: moveIn, endDate: BigInt(t0 + endIn), claimWindow: 1800n, responseWindow: 1800n, decideWindow: 1800n }]);
  return Number(await pub.readContract({ address: FS, abi: fairSettleAbi, functionName: "leaseCount" })) - 1;
}
async function lodge(id) {
  const nonce = await pub.readContract({ address: FS, abi: fairSettleAbi, functionName: "termsHash", args: [BigInt(id)] });
  const validBefore = BigInt((await now()) + 600);
  const sig = await wt.signTypedData({ domain: { name: "tUSD8", version: "2", chainId: 440050, verifyingContract: TUSD8 }, types: { ReceiveWithAuthorization: [{ name: "from", type: "address" }, { name: "to", type: "address" }, { name: "value", type: "uint256" }, { name: "validAfter", type: "uint256" }, { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" }] }, primaryType: "ReceiveWithAuthorization", message: { from: T.address, to: FS, value: 1000_000000n, validAfter: 0n, validBefore, nonce } });
  const p = parseSignature(sig);
  const r = await (await fetch(`${API}/api/relay`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "lodge", leaseId: String(id), validAfter: "0", validBefore: String(validBefore), v: Number(p.v ?? 27n + BigInt(p.yParity)), r: p.r, s: p.s }) })).json();
  if (!r.hash) throw new Error("lodge " + JSON.stringify(r)); await pub.waitForTransactionReceipt({ hash: r.hash });
}
async function claim(id) {
  const lo = await photoSet(2, "landlord-out"), to = await photoSet(2, "tenant-out"), mi = (await pub.readContract({ address: FS, abi: fairSettleAbi, functionName: "getLease", args: [BigInt(id)] })).moveInRoot;
  await send(wl, "setMoveOut", [BigInt(id), lo]); await send(wt, "setMoveOut", [BigInt(id), to]);
  const h = await doc({ version: 1, leaseId: String(id), items: [{ description: "Stained carpet in the bedroom, about forty centimetres wide" }, { description: "Scratched oven door" }, { description: "Broken blind slat" }] });
  const w = createWalletClient({ account: L, chain, transport: http(RPC) });
  await pub.waitForTransactionReceipt({ hash: await w.writeContract({ address: TUSD8, abi: [{ type: "function", name: "approve", inputs: [{ type: "address" }, { type: "uint256" }], outputs: [{ type: "bool" }], stateMutability: "nonpayable" }], functionName: "approve", args: [FS, 125_000000n], type: "legacy" }) });
  await send(wl, "claim", [BigInt(id), [300_000000n, 200_000000n, 100_000000n], [mi, lo, to], h]);
}
const respond = async (id) => { await send(wt, "respond", [BigInt(id), 4n, "0x" + "00".repeat(32)]); };
const jump = async (s) => { await rpc("evm_increaseTime", [s]); await rpc("evm_mine"); };

const out = {};
out.settled = await create(100); out.disputed = await create(100); out.claimed = await create(100); out.noclaim = await create(100); out.created = await create(100000);
for (const k of ["settled", "disputed", "claimed", "noclaim"]) await lodge(out[k]);
await jump(110);
await claim(out.settled); await claim(out.disputed); await claim(out.claimed);
await respond(out.settled); await respond(out.disputed);
console.log("referee:", JSON.stringify(await (await fetch(`${API}/api/referee`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ leaseId: String(out.settled) }) })).json()).slice(0, 120));
out.active = await create(3000); await lodge(out.active);
console.log(JSON.stringify(out));
