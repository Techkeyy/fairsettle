import { isAddress, type Address } from "viem";
import { AEVUM_EXPLORER, AEVUM_ID, AEVUM_RPC, makeChain } from "../shared/chain";

const env = import.meta.env;
const pick = (v: string | undefined) => (v && v.trim() ? v.trim() : undefined);

export const CHAIN_ID = Number(pick(env.VITE_CHAIN_ID) ?? AEVUM_ID);
export const RPC_URL = pick(env.VITE_RPC_URL) ?? AEVUM_RPC;
/** Empty on a local fork, where there is no explorer. Transaction hashes then show without a link. */
export const EXPLORER = env.VITE_EXPLORER_URL !== undefined ? pick(env.VITE_EXPLORER_URL) : CHAIN_ID === AEVUM_ID ? AEVUM_EXPLORER : undefined;
export const chain = makeChain(CHAIN_ID, RPC_URL, EXPLORER);

const addr = pick(env.VITE_FAIRSETTLE_ADDRESS);
/** Undefined until the director deploys the contract. The app then shows a "not deployed yet" state. */
export const FAIRSETTLE: Address | undefined = addr && isAddress(addr) ? (addr as Address) : undefined;
export const DEPLOY_BLOCK = BigInt(pick(env.VITE_DEPLOY_BLOCK) ?? "0");
const ref = pick(env.VITE_REFEREE_ADDRESS);
export const REFEREE: Address | undefined = ref && isAddress(ref) ? (ref as Address) : undefined;

export const REPO = "https://github.com/Techkeyy/fairsettle";
export const IS_TESTNET = CHAIN_ID === AEVUM_ID;
