#!/usr/bin/env bash
# Local testing only. Gives anvil accounts 0 (landlord) and 1 (tenant) tUSD8 on a local fork of Aevum testnet.
# tUSD8's balance mapping sits at storage slot 11 (found by probing). Usage: scripts/fork-fund.sh [rpc-url]
set -euo pipefail
R=${1:-http://127.0.0.1:8555}
T=0x456569838f1d43009A91ebA4263147Afd7233483
for A in 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266 0x70997970C51812dc3A010C7d01b50e0d17dc79C8; do
  cast rpc anvil_setStorageAt "$T" "$(cast index address "$A" 11)" 0x$(printf '%064x' 5000000000) --rpc-url "$R" >/dev/null
  echo "$A holds $(cast call "$T" 'balanceOf(address)(uint256)' "$A" --rpc-url "$R")"
done
