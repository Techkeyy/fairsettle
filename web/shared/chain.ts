// Chain facts for QDay Aevum testnet (chain 44005). Shanghai EVM, legacy transactions, eth_getLogs limited to 1,000 blocks.
// Facts follow the Aevum Starter Kit (MIT, PQA Labs): github.com/qday-io/aevum-starter-kit
import { defineChain, type Address } from "viem";

export const AEVUM_ID = 44005;
export const AEVUM_RPC = "https://rpc-test.qday.info";
export const AEVUM_EXPLORER = "https://explorer-test.qday.info";
export const TUSD8: Address = "0x456569838f1d43009A91ebA4263147Afd7233483";
export const TUSD8_DECIMALS = 6;
export const MULTICALL3: Address = "0xcA11bde05977b3631167028862bE2a173976CA11";
export const MAX_LOG_RANGE = 1000n;

export function makeChain(id: number, rpc: string, explorer?: string) {
  return defineChain({
    id,
    name: id === AEVUM_ID ? "QDay Aevum Testnet" : `Aevum fork (${id})`,
    nativeCurrency: { name: "Test QDAY", symbol: "tQDAY", decimals: 18 },
    rpcUrls: { default: { http: [rpc] } },
    blockExplorers: explorer ? { default: { name: "Aevum Explorer", url: explorer } } : undefined,
    contracts: { multicall3: { address: MULTICALL3 } },
    testnet: true,
  });
}

/** EIP-712 domain of tUSD8 (name "tUSD8", version "2"). Same on the local fork. */
export const tusd8Domain = (chainId: number, verifyingContract: Address = TUSD8) =>
  ({ name: "tUSD8", version: "2", chainId, verifyingContract }) as const;

export const receiveWithAuthorizationTypes = {
  ReceiveWithAuthorization: [
    { name: "from", type: "address" },
    { name: "to", type: "address" },
    { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;

/** EIP-712 for FairSettle.respondWithSig. Domain "FairSettle" "1". */
export const fairSettleDomain = (chainId: number, verifyingContract: Address) =>
  ({ name: "FairSettle", version: "1", chainId, verifyingContract }) as const;

export const respondTypes = {
  Respond: [
    { name: "leaseId", type: "uint256" },
    { name: "acceptMask", type: "uint256" },
    { name: "noteHash", type: "bytes32" },
    { name: "deadline", type: "uint256" },
  ],
} as const;
