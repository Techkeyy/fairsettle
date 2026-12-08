// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {FairSettle} from "../src/FairSettle.sol";
import {MockUSD8} from "./mocks/MockUSD8.sol";
import {Signing} from "./Signing.sol";
import {console} from "forge-std/console.sol";

/// @dev Drives random leases through random paths. Reverts are expected and swallowed.
contract Handler is Test {
    FairSettle public fs;
    MockUSD8 public tok;

    address[2] internal landlords;
    address[2] internal tenants;
    uint256[2] internal tenantKeys;
    address internal referee = makeAddr("referee");
    address internal other = makeAddr("other referee");

    mapping(string => uint256) public ok_;
    string[] internal names;

    function _hit(string memory n) internal {
        if (ok_[n] == 0) names.push(n);
        ok_[n]++;
    }

    function report() external view returns (string[] memory, uint256[] memory c) {
        c = new uint256[](names.length);
        for (uint256 i; i < names.length; ++i) c[i] = ok_[names[i]];
        return (names, c);
    }

    constructor(FairSettle fs_, MockUSD8 tok_) {
        fs = fs_;
        tok = tok_;
        for (uint256 i; i < 2; ++i) {
            landlords[i] = makeAddr(string.concat("landlord", vm.toString(i)));
            (tenants[i], tenantKeys[i]) = makeAddrAndKey(string.concat("tenant", vm.toString(i)));
            tok.mint(landlords[i], 1e12);
            tok.mint(tenants[i], 1e12);
            vm.prank(landlords[i]);
            tok.approve(address(fs), type(uint256).max);
        }
    }

    function _id(uint256 seed) internal view returns (bool ok, uint256 id) {
        uint256 n = fs.leaseCount();
        if (n == 0) return (false, 0);
        return (true, seed % n);
    }

    function create(uint256 seed, uint256 deposit, uint256 endIn) external {
        uint256 i = seed % 2;
        FairSettle.Terms memory t = FairSettle.Terms({
            tenant: tenants[i],
            referee: referee,
            deposit: bound(deposit, 1, 5_000_000),
            moveInRoot: keccak256("in"),
            endDate: uint64(block.timestamp + bound(endIn, 1, 10 days)),
            claimWindow: 3 days,
            responseWindow: 2 days,
            decideWindow: 2 days
        });
        vm.prank(landlords[i]);
        try fs.createLease(t) {
            _hit("create");
            if (seed % 5 != 0) _lodge(fs.leaseCount() - 1);
        } catch {}
    }

    function lodge(uint256 idSeed) external {
        (bool ok, uint256 id) = _id(idSeed);
        if (!ok) return;
        _lodge(id);
    }

    function _lodge(uint256 id) internal {
        FairSettle.LeaseView memory v = fs.getLease(id);
        uint256 key = v.tenant == tenants[0] ? tenantKeys[0] : tenantKeys[1];
        Signing.Auth memory a = Signing.Auth({
            from: v.tenant,
            to: address(fs),
            value: v.deposit,
            validAfter: 0,
            validBefore: type(uint256).max,
            nonce: fs.termsHash(id)
        });
        (uint8 vv, bytes32 r, bytes32 s) = Signing.signReceive(vm, key, tok.DOMAIN_SEPARATOR(), a);
        try fs.lodge(id, 0, type(uint256).max, vv, r, s) {
            _hit("lodge");
        } catch {}
    }


    /// @dev Walks one lease deep into the state machine so the invariant sees claims, disputes and payouts.
    function journey(uint256 seed) external {
        uint256 before = fs.leaseCount();
        this.create(seed, seed >> 8, 1 days);
        if (fs.leaseCount() == before) return;
        uint256 id = before;
        _lodge(id);
        FairSettle.LeaseView memory v = fs.getLease(id);
        vm.warp(v.endDate + 1);
        this.claim(id, (seed >> 16) % 8 + 1, seed >> 24, false);
        uint256 path = (seed >> 32) % 5;
        if (path == 0) {
            vm.warp(block.timestamp + 3 days);
            try fs.settle(id) {} catch {}
        } else if (path == 1) {
            this.respond(id, seed >> 40, seed % 2 == 0);
            this.decide(id, seed >> 48);
        } else if (path == 2) {
            this.respond(id, seed >> 40, false);
            vm.warp(block.timestamp + 3 days);
            try fs.settle(id) {} catch {}
        } else if (path == 3) {
            vm.warp(block.timestamp + 3 days);
            try fs.settle(id) {} catch {}
            this.decide(id, seed >> 48);
        } else {
            this.release(id, seed >> 40, seed % 2 == 0);
        }
        _hit("journey");
    }

    function cancel(uint256 idSeed) external {
        (bool ok, uint256 id) = _id(idSeed);
        if (!ok || idSeed % 10 != 0) return;
        vm.prank(fs.getLease(id).landlord);
        try fs.cancel(id) {
            _hit("cancel");
        } catch {}
    }

    function warp(uint256 dt) external {
        vm.warp(block.timestamp + bound(dt, 1, 4 days));
    }

    function setMoveOut(uint256 idSeed, uint256 who, bytes32 root) external {
        (bool ok, uint256 id) = _id(idSeed);
        if (!ok) return;
        FairSettle.LeaseView memory v = fs.getLease(id);
        vm.prank(who % 2 == 0 ? v.landlord : v.tenant);
        try fs.setMoveOut(id, root) {
            _hit("setMoveOut");
        } catch {}
    }

    function claim(uint256 idSeed, uint256 n, uint256 seed, bool useMoveOut) external {
        (bool ok, uint256 id) = _id(idSeed);
        if (!ok) return;
        FairSettle.LeaseView memory v = fs.getLease(id);
        n = bound(n, 1, 8);
        uint256[] memory amounts = new uint256[](n);
        bytes32[] memory roots = new bytes32[](n);
        for (uint256 i; i < n; ++i) {
            amounts[i] = 1 + uint256(keccak256(abi.encode(seed, i))) % (v.deposit / n + 1);
            roots[i] = useMoveOut && v.landlordMoveOut != 0 ? v.landlordMoveOut : v.moveInRoot;
        }
        vm.prank(v.landlord);
        try fs.claim(id, amounts, roots, keccak256("doc")) {
            _hit("claim");
        } catch {}
    }

    function respond(uint256 idSeed, uint256 mask, bool viaSig) external {
        (bool ok, uint256 id) = _id(idSeed);
        if (!ok) return;
        FairSettle.LeaseView memory v = fs.getLease(id);
        mask = mask % (1 << v.amounts.length == 0 ? 1 : (1 << v.amounts.length));
        if (viaSig) {
            uint256 key = v.tenant == tenants[0] ? tenantKeys[0] : tenantKeys[1];
            uint256 dl = block.timestamp + 1 days;
            bytes32 domain = keccak256(
                abi.encode(
                    keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                    keccak256("FairSettle"),
                    keccak256("1"),
                    block.chainid,
                    address(fs)
                )
            );
            bytes32 sh = keccak256(
                abi.encode(
                    keccak256("Respond(uint256 leaseId,uint256 acceptMask,bytes32 noteHash,uint256 deadline)"),
                    id,
                    mask,
                    bytes32(0),
                    dl
                )
            );
            (uint8 vv, bytes32 r, bytes32 s) = vm.sign(key, keccak256(abi.encodePacked("\x19\x01", domain, sh)));
            try fs.respondWithSig(id, mask, bytes32(0), dl, abi.encodePacked(r, s, vv)) {
            _hit("respondSig");
        } catch {}
        } else {
            vm.prank(v.tenant);
            try fs.respond(id, mask, bytes32(0)) {
            _hit("respond");
        } catch {}
        }
    }

    function decide(uint256 idSeed, uint256 seed) external {
        (bool ok, uint256 id) = _id(idSeed);
        if (!ok) return;
        FairSettle.LeaseView memory v = fs.getLease(id);
        uint256[] memory awards = new uint256[](v.amounts.length);
        for (uint256 i; i < awards.length; ++i) {
            if (v.acceptMask >> i & 1 == 0) {
                awards[i] = uint256(keccak256(abi.encode(seed, i))) % (v.amounts[i] + 1);
            }
        }
        vm.prank(v.referee);
        try fs.decide(id, awards, keccak256("why")) {
            _hit("decide");
        } catch {}
    }

    function settle(uint256 idSeed) external {
        (bool ok, uint256 id) = _id(idSeed);
        if (!ok) return;
        try fs.settle(id) {
            _hit("settle");
        } catch {}
    }

    function release(uint256 idSeed, uint256 amount, bool landlordProposes) external {
        (bool ok, uint256 id) = _id(idSeed);
        if (!ok) return;
        FairSettle.LeaseView memory v = fs.getLease(id);
        vm.prank(landlordProposes ? v.landlord : v.tenant);
        uint256 split = amount % (v.deposit + 1);
        try fs.proposeRelease(id, split) {} catch {}
        vm.prank(landlordProposes ? v.tenant : v.landlord);
        try fs.acceptRelease(id, split) {
            _hit("release");
        } catch {}
    }

    function swapReferee(uint256 idSeed) external {
        (bool ok, uint256 id) = _id(idSeed);
        if (!ok) return;
        FairSettle.LeaseView memory v = fs.getLease(id);
        vm.prank(v.landlord);
        try fs.proposeReferee(id, other) {} catch {}
        vm.prank(v.tenant);
        try fs.acceptReferee(id, other) {
            _hit("swapReferee");
        } catch {}
    }

    function decideAsReferee(uint256 idSeed, uint256 seed) external {
        // after a swap the lease's referee is `other`; decide() above already uses the current referee
        (bool ok, uint256 id) = _id(idSeed);
        if (!ok) return;
        FairSettle.LeaseView memory v = fs.getLease(id);
        uint256[] memory awards = new uint256[](v.amounts.length);
        vm.prank(seed % 2 == 0 ? other : referee);
        try fs.decide(id, awards, keccak256("why")) {
            _hit("decide");
        } catch {}
    }
}

contract InvariantTest is Test {
    FairSettle internal fs;
    MockUSD8 internal tok;
    Handler internal handler;

    function setUp() public {
        vm.warp(1_700_000_000);
        tok = new MockUSD8();
        fs = new FairSettle(tok);
        handler = new Handler(fs, tok);
        targetContract(address(handler));
    }

    function afterInvariant() external view {
        (string[] memory n, uint256[] memory c) = handler.report();
        for (uint256 i; i < n.length; ++i) console.log(n[i], c[i]);
    }

    /// @dev The contract's balance equals what is still owed on open leases (deposit + bond - paid);
    ///      settled and cancelled leases hold nothing; per settled lease paid == deposit + bond.
    function invariant_balanceEqualsOpenObligations() public view {
        uint256 owed;
        uint256 n = fs.leaseCount();
        for (uint256 id; id < n; ++id) {
            FairSettle.LeaseView memory v = fs.getLease(id);
            uint256 paid = v.paidLandlord + v.paidTenant;
            if (v.state == FairSettle.State.Created || v.state == FairSettle.State.Cancelled) {
                assertEq(paid, 0, "unfunded lease paid something");
            } else if (v.state == FairSettle.State.Settled) {
                assertEq(paid, v.deposit + v.bond, "settled lease did not pay out exactly deposit + bond");
            } else {
                assertLe(paid, v.deposit + v.bond, "overpaid open lease");
                owed += v.deposit + v.bond - paid;
            }
        }
        assertEq(tok.balanceOf(address(fs)), owed, "contract balance != open obligations");
    }
}
