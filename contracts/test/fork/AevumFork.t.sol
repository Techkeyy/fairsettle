// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {FairSettle} from "../../src/FairSettle.sol";
import {Signing} from "../Signing.sol";

interface ITUSD8 is IERC20 {
    function DOMAIN_SEPARATOR() external view returns (bytes32);
    function authorizationState(address, bytes32) external view returns (bool);
}

/// @notice FairSettle against the REAL tUSD8 on a local fork of Aevum testnet. Nothing is sent to the chain:
///         `deal` writes balances into the fork only. Skipped unless run with --fork-url (chain 44005):
///         forge test --match-path 'test/fork/*' --fork-url https://rpc-test.qday.info -vv
contract AevumForkTest is Test {
    ITUSD8 constant TUSD8 = ITUSD8(0x456569838f1d43009A91ebA4263147Afd7233483);
    uint256 constant D = 1_000_000;

    FairSettle fs;
    address landlord = makeAddr("landlord");
    address referee = makeAddr("referee");
    address relayer = makeAddr("relayer");
    address tenant;
    uint256 tenantKey;

    function setUp() public {
        if (block.chainid != 44005) {
            vm.skip(true);
            return;
        }
        (tenant, tenantKey) = makeAddrAndKey("tenant");
        fs = new FairSettle(TUSD8);
        deal(address(TUSD8), tenant, D);
        deal(address(TUSD8), landlord, 5_000_000);
        vm.prank(landlord);
        TUSD8.approve(address(fs), type(uint256).max);
    }

    function test_realTusd8_domain() public view {
        bytes32 expected = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256("tUSD8"),
                keccak256("2"),
                uint256(44005),
                address(TUSD8)
            )
        );
        assertEq(TUSD8.DOMAIN_SEPARATOR(), expected);
    }

    function test_fullDisputedJourney_realToken() public {
        uint64 endDate = uint64(block.timestamp + 30 days);
        bytes32 moveIn = keccak256("move-in");
        vm.prank(landlord);
        uint256 id = fs.createLease(
            FairSettle.Terms({
                tenant: tenant,
                referee: referee,
                deposit: D,
                moveInRoot: moveIn,
                endDate: endDate,
                claimWindow: 7 days,
                responseWindow: 3 days,
                decideWindow: 5 days
            })
        );

        // Lodge: real EIP-3009 signature from the tenant, submitted by a relayer holding no tUSD8.
        bytes32 nonce = fs.termsHash(id);
        (uint8 v, bytes32 r, bytes32 s) = Signing.signReceive(
            vm,
            tenantKey,
            TUSD8.DOMAIN_SEPARATOR(),
            Signing.Auth({
                from: tenant, to: address(fs), value: D, validAfter: 0, validBefore: endDate, nonce: nonce
            })
        );
        vm.prank(relayer);
        fs.lodge(id, 0, endDate, v, r, s);
        assertEq(TUSD8.balanceOf(address(fs)), D);
        assertEq(TUSD8.balanceOf(tenant), 0);
        assertTrue(TUSD8.authorizationState(tenant, nonce));

        // Claim 333_333 in two items (bond 58_333).
        vm.warp(endDate + 1);
        uint256[] memory amounts = new uint256[](2);
        amounts[0] = 200_000;
        amounts[1] = 133_333;
        bytes32[] memory roots = new bytes32[](2);
        roots[0] = moveIn;
        roots[1] = moveIn;
        vm.prank(landlord);
        fs.claim(id, amounts, roots, keccak256("doc"));
        assertEq(TUSD8.balanceOf(address(fs)), D + 58_333);

        // Tenant accepts item 0, disputes item 1. Undisputed money moves in the same transaction.
        vm.prank(tenant);
        fs.respond(id, 1, bytes32(0));
        assertEq(TUSD8.balanceOf(tenant), 666_667);
        assertEq(TUSD8.balanceOf(landlord), 5_000_000 - 58_333 + 200_000);

        // Referee awards 100_000 of the disputed 133_333.
        uint256[] memory awards = new uint256[](2);
        awards[1] = 100_000;
        vm.prank(referee);
        fs.decide(id, awards, keccak256("reasons"));
        uint256 bondL = uint256(58_333) * 100_000 / 133_333;
        assertEq(TUSD8.balanceOf(address(fs)), 0);
        assertEq(TUSD8.balanceOf(landlord), 5_000_000 - 58_333 + 200_000 + 100_000 + bondL);
        assertEq(TUSD8.balanceOf(tenant), 666_667 + 33_333 + (58_333 - bondL));
    }

    function test_fork_timeoutSettleByStranger() public {
        uint64 endDate = uint64(block.timestamp + 1 days);
        vm.prank(landlord);
        uint256 id = fs.createLease(
            FairSettle.Terms({
                tenant: tenant,
                referee: referee,
                deposit: D,
                moveInRoot: keccak256("x"),
                endDate: endDate,
                claimWindow: 1 days,
                responseWindow: 1 days,
                decideWindow: 1 days
            })
        );
        (uint8 v, bytes32 r, bytes32 s) = Signing.signReceive(
            vm,
            tenantKey,
            TUSD8.DOMAIN_SEPARATOR(),
            Signing.Auth({
                from: tenant, to: address(fs), value: D, validAfter: 0, validBefore: endDate, nonce: fs.termsHash(id)
            })
        );
        fs.lodge(id, 0, endDate, v, r, s);
        vm.warp(endDate + 1 days + 1);
        vm.prank(makeAddr("stranger"));
        fs.settle(id);
        assertEq(TUSD8.balanceOf(tenant), D);
    }
}
