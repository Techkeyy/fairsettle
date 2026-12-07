// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {FairSettle} from "../src/FairSettle.sol";

/// @notice Deploys FairSettle against tUSD8. Reads DEPLOYER_PRIVATE_KEY from the environment (root .env).
///         Local fork dry-run (never the live testnet):
///           anvil --fork-url https://rpc-test.qday.info --hardfork shanghai --chain-id 440050
///           forge script script/Deploy.s.sol --rpc-url http://127.0.0.1:8545 --broadcast --legacy
///         Testnet (director only, after audit): same with --rpc-url aevum.
contract Deploy is Script {
    address constant TUSD8 = 0x456569838f1d43009A91ebA4263147Afd7233483;

    function run() external returns (FairSettle fs) {
        uint256 pk = vm.envUint("DEPLOYER_PRIVATE_KEY");
        require(TUSD8.code.length > 0, "tUSD8 not found on this chain. Check the RPC.");
        vm.startBroadcast(pk);
        fs = new FairSettle(IERC20(TUSD8));
        vm.stopBroadcast();
        console.log("chainId   ", block.chainid);
        console.log("tUSD8     ", TUSD8);
        console.log("FairSettle", address(fs));
    }
}
