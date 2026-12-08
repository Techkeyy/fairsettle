// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Base} from "./Base.sol";
import {FairSettle} from "../src/FairSettle.sol";

/// @notice One test per row of the payoff table in director.md. D = 1_000_000, C = 333_333 (items 200_000 +
///         133_333), so the bond is (333_333 - 100_000) * 25 / 100 = 58_333 and the ratios round.
contract PayoffTest is Base {
    uint256 internal constant C = 333_333;
    uint256 internal constant B = 58_333;

    function _bal() internal view returns (uint256 l, uint256 t, uint256 c) {
        return (tok.balanceOf(landlord), tok.balanceOf(tenant), tok.balanceOf(address(fs)));
    }

    function _settledTotals(uint256 id, uint256 toLandlord, uint256 toTenant) internal view {
        FairSettle.LeaseView memory v = fs.getLease(id);
        assertEq(uint8(v.state), uint8(FairSettle.State.Settled));
        assertEq(v.paidLandlord, toLandlord);
        assertEq(v.paidTenant, toTenant);
        assertEq(toLandlord + toTenant, D + v.bond, "everything paid out");
    }

    // Row 1: mutual release L: landlord L (+ bond back if any), tenant D - L
    function test_row1_mutualRelease_noClaim() public {
        uint256 id = _active();
        vm.prank(tenant);
        fs.proposeRelease(id, 400_000);
        vm.prank(landlord);
        fs.acceptRelease(id, 400_000);
        (uint256 l, uint256 t, uint256 c) = _bal();
        assertEq(l, LANDLORD_START + 400_000);
        assertEq(t, 600_000);
        assertEq(c, 0);
        _settledTotals(id, 400_000, 600_000);
    }

    function test_row1_mutualRelease_afterClaim_bondBack() public {
        uint256 id = _claimed();
        vm.prank(landlord);
        fs.proposeRelease(id, 250_000);
        vm.prank(tenant);
        fs.acceptRelease(id, 250_000);
        (uint256 l, uint256 t, uint256 c) = _bal();
        assertEq(l, LANDLORD_START + 250_000); // bond posted and returned
        assertEq(t, 750_000);
        assertEq(c, 0);
        _settledTotals(id, 250_000 + B, 750_000);
    }

    // Row 2: no claim by the deadline: landlord 0, tenant D (anyone settles)
    function test_row2_noClaim() public {
        uint256 id = _active();
        vm.warp(endDate + CLAIM_W + 1);
        vm.prank(stranger);
        fs.settle(id);
        (uint256 l, uint256 t, uint256 c) = _bal();
        assertEq(l, LANDLORD_START);
        assertEq(t, D);
        assertEq(c, 0);
        _settledTotals(id, 0, D);
    }

    // Row 3: claim C, tenant accepts all: landlord C and the bond back, tenant D - C
    function test_row3_acceptAll() public {
        uint256 id = _claimed();
        vm.prank(tenant);
        fs.respond(id, 3, NOTE);
        (uint256 l, uint256 t, uint256 c) = _bal();
        assertEq(l, LANDLORD_START + C);
        assertEq(t, 666_667);
        assertEq(c, 0);
        _settledTotals(id, C + B, 666_667);
    }

    // Row 4: claim C, tenant silent: D - C at once, after decide W + B*W/C to the landlord, rest to the tenant
    function test_row4_tenantSilent_thenDecide() public {
        uint256 id = _claimed();
        vm.warp(fs.getLease(id).responseDeadline + 1);
        fs.settle(id);
        (uint256 l, uint256 t, uint256 c) = _bal();
        assertEq(l, LANDLORD_START - B); // bond still held
        assertEq(t, 666_667); // D - C at once
        assertEq(c, C + B);

        uint256 w = 150_000; // award 100_000 on item 0 and 50_000 on item 1
        vm.prank(referee);
        fs.decide(id, _a2(100_000, 50_000), REASON);
        uint256 bondL = B * w / C; // 26_249
        (l, t, c) = _bal();
        assertEq(bondL, 26_249);
        assertEq(l, LANDLORD_START - B + w + bondL);
        assertEq(t, 666_667 + (C - w) + (B - bondL));
        assertEq(c, 0);
        _settledTotals(id, w + bondL, 666_667 + (C - w) + (B - bondL));
    }

    // Row 5: claim C, tenant accepts A and disputes X: A at once; after decide W + B*W/X; tenant D - C at once, then X - W + (B - B*W/X)
    function test_row5_acceptSome_disputeRest() public {
        uint256 id = _claimed();
        vm.prank(tenant);
        fs.respond(id, 1, NOTE); // accepts item 0 (A = 200_000), disputes item 1 (X = 133_333)
        (uint256 l, uint256 t, uint256 c) = _bal();
        assertEq(l, LANDLORD_START - B + 200_000);
        assertEq(t, 666_667);
        assertEq(c, 133_333 + B);

        uint256 w = 100_000;
        uint256 x = 133_333;
        vm.prank(referee);
        fs.decide(id, _a2(0, w), REASON);
        uint256 bondL = B * w / x; // 43_749
        assertEq(bondL, 43_749);
        (l, t, c) = _bal();
        assertEq(l, LANDLORD_START - B + 200_000 + w + bondL);
        assertEq(t, 666_667 + (x - w) + (B - bondL));
        assertEq(c, 0);
        _settledTotals(id, 200_000 + w + bondL, 666_667 + (x - w) + (B - bondL));
    }

    // Row 6: referee silent: landlord A only with the bond back, tenant D - A
    function test_row6_refereeSilent() public {
        uint256 id = _claimed();
        vm.prank(tenant);
        fs.respond(id, 1, NOTE); // A = 200_000
        vm.warp(fs.getLease(id).decideDeadline + 1);
        vm.prank(stranger);
        fs.settle(id);
        (uint256 l, uint256 t, uint256 c) = _bal();
        assertEq(l, LANDLORD_START + 200_000);
        assertEq(t, D - 200_000);
        assertEq(c, 0);
        _settledTotals(id, 200_000 + B, D - 200_000);
    }

    function test_row6_refereeSilent_tenantAlsoSilent() public {
        uint256 id = _claimed();
        vm.warp(fs.getLease(id).responseDeadline + 1);
        fs.settle(id); // (b)
        vm.warp(block.timestamp + DEC_W + 1);
        fs.settle(id); // (c)
        (uint256 l, uint256 t, uint256 c) = _bal();
        assertEq(l, LANDLORD_START); // A = 0, bond back
        assertEq(t, D);
        assertEq(c, 0);
        _settledTotals(id, B, D);
    }

    // Row 7: lease never paid: nothing moves
    function test_row7_neverPaid() public {
        uint256 id = _create();
        vm.prank(landlord);
        fs.cancel(id);
        (uint256 l, uint256 t, uint256 c) = _bal();
        assertEq(l, LANDLORD_START);
        assertEq(t, D);
        assertEq(c, 0);
        vm.expectRevert(FairSettle.NothingDue.selector);
        fs.settle(id);
        // lodge window closes at endDate: an unpaid, uncancelled lease cannot be funded later
        uint256 id2 = _create();
        vm.warp(endDate);
        vm.expectRevert(FairSettle.NothingDue.selector);
        fs.settle(id2);
        (l, t, c) = _bal();
        assertEq(c, 0);
    }

    // Rounding edge: the bond share rounds down against the landlord; dust goes to the tenant, never lost.
    function test_rounding_noDustLeftInContract() public {
        uint256 id = _claimed();
        vm.prank(tenant);
        fs.respond(id, 0, NOTE);
        vm.prank(referee);
        fs.decide(id, _a2(1, 1), REASON);
        (,, uint256 c) = _bal();
        assertEq(c, 0);
        FairSettle.LeaseView memory v = fs.getLease(id);
        assertEq(v.paidLandlord + v.paidTenant, D + B);
    }

    // The final event on a terminal path carries whole-lease totals.
    function test_settledEvent_totals() public {
        uint256 id = _claimed();
        vm.prank(tenant);
        fs.respond(id, 1, NOTE);
        vm.expectEmit(true, false, false, true);
        emit FairSettle.Settled(id, 200_000 + 100_000 + 43_749, 666_667 + 33_333 + 14_584);
        vm.prank(referee);
        fs.decide(id, _a2(0, 100_000), REASON);
    }
}
