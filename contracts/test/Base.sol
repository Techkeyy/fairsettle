// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {FairSettle} from "../src/FairSettle.sol";
import {MockUSD8} from "./mocks/MockUSD8.sol";
import {Signing} from "./Signing.sol";

abstract contract Base is Test {
    MockUSD8 internal tok;
    FairSettle internal fs;

    address internal landlord = makeAddr("landlord");
    address internal referee = makeAddr("referee");
    address internal relayer = makeAddr("relayer");
    address internal stranger = makeAddr("stranger");
    address internal tenant;
    uint256 internal tenantKey;

    uint256 internal constant D = 1_000_000;
    uint256 internal constant LANDLORD_START = 10_000_000;
    bytes32 internal constant ROOT_IN = keccak256("move-in photos");
    bytes32 internal constant ROOT_L = keccak256("landlord move-out photos");
    bytes32 internal constant ROOT_T = keccak256("tenant move-out photos");
    bytes32 internal constant DOC = keccak256("claim doc");
    bytes32 internal constant NOTE = keccak256("tenant statement");
    bytes32 internal constant REASON = keccak256("referee reasons");
    uint64 internal constant CLAIM_W = 7 days;
    uint64 internal constant RESP_W = 3 days;
    uint64 internal constant DEC_W = 5 days;
    uint64 internal endDate;

    function setUp() public virtual {
        vm.warp(1_700_000_000);
        (tenant, tenantKey) = makeAddrAndKey("tenant");
        tok = new MockUSD8();
        fs = new FairSettle(tok);
        tok.mint(landlord, LANDLORD_START);
        tok.mint(tenant, D);
        vm.prank(landlord);
        tok.approve(address(fs), type(uint256).max);
        endDate = uint64(block.timestamp + 30 days);
    }

    function _terms() internal view returns (FairSettle.Terms memory) {
        return FairSettle.Terms({
            tenant: tenant,
            referee: referee,
            deposit: D,
            moveInRoot: ROOT_IN,
            endDate: endDate,
            claimWindow: CLAIM_W,
            responseWindow: RESP_W,
            decideWindow: DEC_W
        });
    }

    function _create() internal returns (uint256) {
        vm.prank(landlord);
        return fs.createLease(_terms());
    }

    function _sigFor(uint256 id) internal view returns (uint8, bytes32, bytes32) {
        Signing.Auth memory a = Signing.Auth({
            from: tenant,
            to: address(fs),
            value: D,
            validAfter: 0,
            validBefore: endDate,
            nonce: fs.termsHash(id)
        });
        return Signing.signReceive(vm, tenantKey, tok.DOMAIN_SEPARATOR(), a);
    }

    function _lodge(uint256 id) internal {
        (uint8 v, bytes32 r, bytes32 s) = _sigFor(id);
        vm.prank(relayer);
        fs.lodge(id, 0, endDate, v, r, s);
    }

    function _active() internal returns (uint256 id) {
        id = _create();
        _lodge(id);
    }

    function _afterEnd() internal {
        vm.warp(endDate + 1);
    }

    function _a1(uint256 x) internal pure returns (uint256[] memory a) {
        a = new uint256[](1);
        a[0] = x;
    }

    function _a2(uint256 x, uint256 y) internal pure returns (uint256[] memory a) {
        a = new uint256[](2);
        a[0] = x;
        a[1] = y;
    }

    function _roots(uint256 n) internal pure returns (bytes32[] memory r) {
        r = new bytes32[](n);
        for (uint256 i; i < n; ++i) {
            r[i] = ROOT_IN;
        }
    }

    function _claim(uint256 id, uint256[] memory amounts) internal {
        vm.prank(landlord);
        fs.claim(id, amounts, _roots(amounts.length), DOC);
    }

    /// @dev Active lease, past endDate, claimed with two items summing to 333_333 (bond 58_333).
    function _claimed() internal returns (uint256 id) {
        id = _active();
        _afterEnd();
        _claim(id, _a2(200_000, 133_333));
    }

    function _respondSig(uint256 id, uint256 mask, bytes32 note, uint256 deadline, uint256 key)
        internal
        view
        returns (bytes memory)
    {
        bytes32 domain = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256("FairSettle"),
                keccak256("1"),
                block.chainid,
                address(fs)
            )
        );
        bytes32 structHash = keccak256(
            abi.encode(
                keccak256("Respond(uint256 leaseId,uint256 acceptMask,bytes32 noteHash,uint256 deadline)"),
                id,
                mask,
                note,
                deadline
            )
        );
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, keccak256(abi.encodePacked("\x19\x01", domain, structHash)));
        return abi.encodePacked(r, s, v);
    }
}
