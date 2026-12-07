// Fair Settle keeper: one pass per run, then exit.
// 1. Settles every timeout that is due (settle(id) is public; anyone may call it).
// 2. Wakes the referee for every disputed lease that is still inside its decide window.
// Plain Node 22+ ESM. Dependency: viem only.

import { createPublicClient, createWalletClient, defineChain, http, parseAbi } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const DEFAULT_RPC = "https://rpc-test.qday.info";
const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11";
const REFEREE_TIMEOUT_MS = 30_000;

// Lease states, in the order the contract declares them.
const STATE = { Created: 0, Active: 1, Claimed: 2, Disputed: 3, Settled: 4, Cancelled: 5 };
const STATE_NAME = Object.fromEntries(Object.entries(STATE).map(([k, v]) => [v, k]));

const ABI = [
  {
    "type": "function",
    "name": "getLease",
    "inputs": [
      {
        "name": "id",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "outputs": [
      {
        "name": "v",
        "type": "tuple",
        "internalType": "struct FairSettle.LeaseView",
        "components": [
          {
            "name": "id",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "landlord",
            "type": "address",
            "internalType": "address"
          },
          {
            "name": "tenant",
            "type": "address",
            "internalType": "address"
          },
          {
            "name": "referee",
            "type": "address",
            "internalType": "address"
          },
          {
            "name": "state",
            "type": "uint8",
            "internalType": "enum FairSettle.State"
          },
          {
            "name": "deposit",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "moveInRoot",
            "type": "bytes32",
            "internalType": "bytes32"
          },
          {
            "name": "endDate",
            "type": "uint64",
            "internalType": "uint64"
          },
          {
            "name": "claimWindow",
            "type": "uint64",
            "internalType": "uint64"
          },
          {
            "name": "responseWindow",
            "type": "uint64",
            "internalType": "uint64"
          },
          {
            "name": "decideWindow",
            "type": "uint64",
            "internalType": "uint64"
          },
          {
            "name": "createdBlock",
            "type": "uint64",
            "internalType": "uint64"
          },
          {
            "name": "responseDeadline",
            "type": "uint64",
            "internalType": "uint64"
          },
          {
            "name": "decideDeadline",
            "type": "uint64",
            "internalType": "uint64"
          },
          {
            "name": "landlordMoveOut",
            "type": "bytes32",
            "internalType": "bytes32"
          },
          {
            "name": "tenantMoveOut",
            "type": "bytes32",
            "internalType": "bytes32"
          },
          {
            "name": "amounts",
            "type": "uint256[]",
            "internalType": "uint256[]"
          },
          {
            "name": "evidenceRoots",
            "type": "bytes32[]",
            "internalType": "bytes32[]"
          },
          {
            "name": "claimDocHash",
            "type": "bytes32",
            "internalType": "bytes32"
          },
          {
            "name": "noteHash",
            "type": "bytes32",
            "internalType": "bytes32"
          },
          {
            "name": "claimTotal",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "bond",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "acceptMask",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "paidLandlord",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "paidTenant",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "releaseProposer",
            "type": "address",
            "internalType": "address"
          },
          {
            "name": "releaseToLandlord",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "refereeProposer",
            "type": "address",
            "internalType": "address"
          },
          {
            "name": "proposedReferee",
            "type": "address",
            "internalType": "address"
          }
        ]
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "leaseCount",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "settle",
    "inputs": [
      {
        "name": "id",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "outputs": [],
    "stateMutability": "nonpayable"
  }
];

const log = (...parts) => console.log(new Date().toISOString(), ...parts);

function exitWith(code, message) {
  if (message) log(message);
  process.exit(code);
}

// Which timeout, if any, is due for this lease at chain time `now` (seconds).
function dueTimeout(lease, now) {
  if (lease.state === STATE.Active && now > lease.endDate + lease.claimWindow) return "no claim (settle a)";
  if (lease.state === STATE.Claimed && now > lease.responseDeadline) return "tenant silent (settle b)";
  if (lease.state === STATE.Disputed && now > lease.decideDeadline) return "referee silent (settle c)";
  return null;
}

async function main() {
  const address = (process.env.FAIRSETTLE_ADDRESS ?? "").trim();
  if (!address) exitWith(0, "not configured: FAIRSETTLE_ADDRESS is not set");

  const rpcUrl = (process.env.RPC_URL ?? "").trim() || DEFAULT_RPC;
  const refereeUrl = (process.env.REFEREE_URL ?? "").trim();
  const keyHex = (process.env.KEEPER_PRIVATE_KEY ?? "").trim();

  // The RPC check comes first: if the chain is unreachable, the run fails loudly.
  const probe = createPublicClient({ transport: http(rpcUrl) });
  let chainId;
  try {
    chainId = await probe.getChainId();
  } catch (err) {
    exitWith(1, `RPC unreachable (${rpcUrl}): ${err.shortMessage ?? err.message}`);
  }
  const chain = defineChain({
    id: chainId,
    name: "aevum-keeper",
    nativeCurrency: { name: "tQDAY", symbol: "tQDAY", decimals: 18 },
    rpcUrls: { default: { http: [rpcUrl] } },
    contracts: { multicall3: { address: MULTICALL3 } },
  });
  const publicClient = createPublicClient({ chain, transport: http(rpcUrl) });
  const fs = { address, abi: ABI };
  log(`chain ${chainId} via ${rpcUrl}, FairSettle ${address}`);

  const block = await publicClient.getBlock({ blockTag: "latest" });
  const now = block.timestamp;
  const count = await publicClient.readContract({ ...fs, functionName: "leaseCount" });
  log(`chain time ${now}, leases ${count}`);

  const ids = Array.from({ length: Number(count) }, (_, i) => BigInt(i));
  const readAll = async () => {
    if (ids.length === 0) return [];
    return publicClient.multicall({
      multicallAddress: MULTICALL3,
      allowFailure: false,
      contracts: ids.map((id) => ({ ...fs, functionName: "getLease", args: [id] })),
    });
  };

  // Step 1: settle timeouts that are due.
  const leases = await readAll();
  const settled = [];
  let walletClient = null;
  if (keyHex) {
    const account = privateKeyToAccount(keyHex.startsWith("0x") ? keyHex : `0x${keyHex}`);
    walletClient = createWalletClient({ account, chain, transport: http(rpcUrl) });
    log(`keeper account ${account.address}`);
  } else {
    log("KEEPER_PRIVATE_KEY not set: timeouts will not be settled this run");
  }

  for (const lease of leases) {
    const reason = dueTimeout(lease, now);
    if (!reason) continue;
    const id = lease.id;
    log(`lease ${id} due: ${reason}, state ${STATE_NAME[lease.state]}`);
    if (!walletClient) continue;
    try {
      const { request } = await publicClient.simulateContract({
        ...fs,
        functionName: "settle",
        args: [id],
        account: walletClient.account,
      });
      const hash = await walletClient.writeContract({ ...request, type: "legacy" });
      log(`lease ${id} settle sent: ${hash}`);
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      log(`lease ${id} settle ${receipt.status} in block ${receipt.blockNumber}`);
      settled.push(id);
    } catch (err) {
      log(`lease ${id} settle failed: ${err.shortMessage ?? err.message}`);
    }
  }

  // Step 2: wake the referee for disputed leases still inside their decide window.
  // Re-read after settling, so leases that just became Disputed (settle b) are included.
  const after = settled.length ? await readAll() : leases;
  const nowAfter = settled.length ? (await publicClient.getBlock({ blockTag: "latest" })).timestamp : now;
  const disputed = after.filter((l) => l.state === STATE.Disputed && nowAfter <= l.decideDeadline);
  log(`disputed leases awaiting referee: ${disputed.length}`);

  if (!refereeUrl) log("REFEREE_URL not set: referee not pinged");
  for (const lease of disputed) {
    if (!refereeUrl) break;
    const id = lease.id.toString();
    try {
      const res = await fetch(refereeUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ leaseId: id }),
        signal: AbortSignal.timeout(REFEREE_TIMEOUT_MS),
      });
      log(`lease ${id} referee ping: HTTP ${res.status}`);
    } catch (err) {
      log(`lease ${id} referee ping failed: ${err.message}`);
    }
  }
  log("pass complete");
}

main().catch((err) => {
  // Anything unexpected outside the per-lease handling is an RPC or setup problem.
  log(`keeper error: ${err.shortMessage ?? err.message}`);
  process.exit(1);
});
