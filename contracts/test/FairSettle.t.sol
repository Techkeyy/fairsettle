// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Base} from "./Base.sol";
import {FairSettle} from "../src/FairSettle.sol";
import {Signing} from "./Signing.sol";

contract FairSettleUnitTest is Base {
    // ---------------------------------------------------------------- createLease

    function test_create_storesTermsAndCreatedBlock() public {
        vm.roll(777);
        uint256 id = _create();
        FairSettle.LeaseView memory v = fs.getLease(id);
        assertEq(id, 0);
        assertEq(fs.leaseCount(), 1);
        assertEq(v.landlord, landlord);
        assertEq(v.tenant, tenant);
        assertEq(v.referee, referee);
        assertEq(v.deposit, D);
        assertEq(v.moveInRoot, ROOT_IN);
        assertEq(v.endDate, endDate);
        assertEq(v.createdBlock, 777);
        assertEq(uint8(v.state), uint8(FairSettle.State.Created));
    }

    function test_create_emitsEventWithIndexedIdLandlordTenant() public {
        vm.expectEmit(true, true, true, true);
        emit FairSettle.LeaseCreated(0, landlord, tenant, referee, D, ROOT_IN, endDate, CLAIM_W, RESP_W, DEC_W);
        _create();
    }

    function test_create_reverts() public {
        FairSettle.Terms memory t = _terms();
        vm.startPrank(landlord);

        t.deposit = 0;
        vm.expectRevert(FairSettle.ZeroDeposit.selector);
        fs.createLease(t);
        t = _terms();

        t.endDate = uint64(block.timestamp);
        vm.expectRevert(FairSettle.BadEndDate.selector);
        fs.createLease(t);
        t = _terms();

        t.claimWindow = 59;
        vm.expectRevert(FairSettle.BadWindow.selector);
        fs.createLease(t);
        t = _terms();
        t.responseWindow = 60 days + 1;
        vm.expectRevert(FairSettle.BadWindow.selector);
        fs.createLease(t);
        t = _terms();
        t.decideWindow = 0;
        vm.expectRevert(FairSettle.BadWindow.selector);
        fs.createLease(t);
        t = _terms();

        t.tenant = address(0);
        vm.expectRevert(FairSettle.ZeroAddress.selector);
        fs.createLease(t);
        t = _terms();
        t.referee = address(0);
        vm.expectRevert(FairSettle.ZeroAddress.selector);
        fs.createLease(t);
        t = _terms();

        t.tenant = landlord;
        vm.expectRevert(FairSettle.BadParty.selector);
        fs.createLease(t);
        t = _terms();
        t.referee = landlord;
        vm.expectRevert(FairSettle.BadParty.selector);
        fs.createLease(t);
        t = _terms();
        t.referee = tenant;
        vm.expectRevert(FairSettle.BadParty.selector);
        fs.createLease(t);
        vm.stopPrank();
    }

    function test_create_windowBoundariesAccepted() public {
        FairSettle.Terms memory t = _terms();
        t.claimWindow = 60;
        t.responseWindow = 60 days;
        vm.prank(landlord);
        fs.createLease(t);
    }

    function test_noSuchLease() public {
        vm.expectRevert(FairSettle.NoSuchLease.selector);
        fs.getLease(0);
        vm.expectRevert(FairSettle.NoSuchLease.selector);
        fs.settle(5);
    }

    function test_constructor_zeroToken() public {
        vm.expectRevert(FairSettle.ZeroAddress.selector);
        new FairSettle(IERC20(address(0)));
    }

    // ---------------------------------------------------------------- lodge / cancel

    function test_lodge_movesDepositAndActivates() public {
        uint256 id = _create();
        vm.expectEmit(true, true, false, true);
        emit FairSettle.Lodged(id, tenant, D);
        _lodge(id);
        assertEq(tok.balanceOf(address(fs)), D);
        assertEq(tok.balanceOf(tenant), 0);
        assertEq(uint8(fs.getLease(id).state), uint8(FairSettle.State.Active));
    }

    function test_lodge_doubleLodgeReverts() public {
        uint256 id = _active();
        (uint8 v, bytes32 r, bytes32 s) = _sigFor(id);
        vm.expectRevert(FairSettle.WrongState.selector);
        fs.lodge(id, 0, endDate, v, r, s);
    }

    function test_lodge_afterEndDateReverts() public {
        uint256 id = _create();
        (uint8 v, bytes32 r, bytes32 s) = _sigFor(id);
        vm.warp(endDate);
        vm.expectRevert(FairSettle.TooLate.selector);
        fs.lodge(id, 0, endDate + 1, v, r, s);
    }

    function test_lodge_signatureForOtherTermsFails() public {
        // Same lease, but the move-in photo root differs: the tenant's signature does not cover it.
        uint256 honest = _create();
        FairSettle.Terms memory t = _terms();
        t.moveInRoot = keccak256("different photos");
        vm.prank(landlord);
        uint256 changed = fs.createLease(t);
        assertTrue(fs.termsHash(honest) != fs.termsHash(changed));
        (uint8 v, bytes32 r, bytes32 s) = _sigFor(honest);
        vm.expectRevert(); // tUSD8: invalid signature (the nonce is part of what was signed)
        fs.lodge(changed, 0, endDate, v, r, s);
        // the honest lease still works with the same signature
        fs.lodge(honest, 0, endDate, v, r, s);
    }

    function test_lodge_signatureFromWrongSignerFails() public {
        uint256 id = _create();
        (, uint256 k) = makeAddrAndKey("impostor");
        (uint8 v, bytes32 r, bytes32 s) = _signAs(k, tenant, fs.termsHash(id));
        vm.expectRevert();
        fs.lodge(id, 0, endDate, v, r, s);
    }

    function test_termsHash_matchesAbiEncodeOfTwelveValues() public {
        uint256 id = _create();
        bytes32 expected = keccak256(
            abi.encode(
                block.chainid, address(fs), id, landlord, tenant, referee, D, ROOT_IN, endDate, CLAIM_W, RESP_W, DEC_W
            )
        );
        assertEq(fs.termsHash(id), expected);
    }

    function test_cancel() public {
        uint256 id = _create();
        vm.prank(stranger);
        vm.expectRevert(FairSettle.NotLandlord.selector);
        fs.cancel(id);
        vm.prank(landlord);
        fs.cancel(id);
        assertEq(uint8(fs.getLease(id).state), uint8(FairSettle.State.Cancelled));
        (uint8 v, bytes32 r, bytes32 s) = _sigFor(id);
        vm.expectRevert(FairSettle.WrongState.selector);
        fs.lodge(id, 0, endDate, v, r, s);
        vm.prank(landlord);
        vm.expectRevert(FairSettle.WrongState.selector);
        fs.cancel(id);
    }

    function test_cancel_afterLodgeReverts() public {
        uint256 id = _active();
        vm.prank(landlord);
        vm.expectRevert(FairSettle.WrongState.selector);
        fs.cancel(id);
    }

    // ---------------------------------------------------------------- setMoveOut

    function test_setMoveOut_happyAndOnce() public {
        uint256 id = _active();
        vm.warp(endDate); // boundary: endDate <= now
        vm.prank(landlord);
        fs.setMoveOut(id, ROOT_L);
        vm.prank(tenant);
        fs.setMoveOut(id, ROOT_T);
        FairSettle.LeaseView memory v = fs.getLease(id);
        assertEq(v.landlordMoveOut, ROOT_L);
        assertEq(v.tenantMoveOut, ROOT_T);
        vm.prank(landlord);
        vm.expectRevert(FairSettle.AlreadySet.selector);
        fs.setMoveOut(id, ROOT_L);
        vm.prank(tenant);
        vm.expectRevert(FairSettle.AlreadySet.selector);
        fs.setMoveOut(id, ROOT_T);
    }

    function test_setMoveOut_reverts() public {
        uint256 created = _create();
        uint256 id = _active();
        vm.prank(landlord);
        vm.expectRevert(FairSettle.OutOfWindow.selector); // before endDate
        fs.setMoveOut(id, ROOT_L);
        vm.warp(endDate);
        vm.prank(stranger);
        vm.expectRevert(FairSettle.NotParty.selector);
        fs.setMoveOut(id, ROOT_L);
        vm.prank(landlord);
        vm.expectRevert(FairSettle.ZeroRoot.selector);
        fs.setMoveOut(id, bytes32(0));
        vm.warp(endDate + CLAIM_W + 1);
        vm.prank(landlord);
        vm.expectRevert(FairSettle.OutOfWindow.selector); // after claim window
        fs.setMoveOut(id, ROOT_L);
        vm.prank(landlord);
        vm.expectRevert(FairSettle.WrongState.selector);
        fs.setMoveOut(created, ROOT_L);
    }

    // ---------------------------------------------------------------- claim

    function test_claim_happy_bondAndEvent() public {
        uint256 id = _active();
        _afterEnd();
        uint256[] memory amounts = _a2(200_000, 133_333);
        bytes32[] memory roots = _roots(2);
        vm.expectEmit(true, false, false, true);
        emit FairSettle.Claimed(id, amounts, roots, 58_333, DOC, uint64(block.timestamp) + RESP_W);
        vm.prank(landlord);
        fs.claim(id, amounts, roots, DOC);
        FairSettle.LeaseView memory v = fs.getLease(id);
        assertEq(v.bond, 58_333); // (333_333 - 100_000) * 25 / 100
        assertEq(v.claimTotal, 333_333);
        assertEq(v.claimDocHash, DOC);
        assertEq(v.responseDeadline, block.timestamp + RESP_W);
        assertEq(uint8(v.state), uint8(FairSettle.State.Claimed));
        assertEq(tok.balanceOf(address(fs)), D + 58_333);
        assertEq(tok.balanceOf(landlord), LANDLORD_START - 58_333);
    }

    function test_claim_noBondAtOrBelowTenPercent() public {
        uint256 id = _active();
        _afterEnd();
        _claim(id, _a1(100_000)); // exactly D / 10
        assertEq(fs.getLease(id).bond, 0);
        assertEq(tok.balanceOf(landlord), LANDLORD_START);
    }

    function test_claim_bondFullDeposit() public {
        uint256 id = _active();
        _afterEnd();
        _claim(id, _a1(D));
        assertEq(fs.getLease(id).bond, 225_000); // 900_000 * 25%
    }

    function test_claim_reverts() public {
        uint256 id = _active();
        vm.startPrank(landlord);
        vm.expectRevert(FairSettle.OutOfWindow.selector); // before endDate
        fs.claim(id, _a1(1), _roots(1), DOC);
        vm.warp(endDate);
        vm.expectRevert(FairSettle.OutOfWindow.selector); // at endDate
        fs.claim(id, _a1(1), _roots(1), DOC);
        vm.warp(endDate + 1);

        vm.expectRevert(FairSettle.BadItems.selector); // none
        fs.claim(id, new uint256[](0), new bytes32[](0), DOC);
        vm.expectRevert(FairSettle.BadItems.selector); // length mismatch
        fs.claim(id, _a2(1, 1), _roots(1), DOC);
        uint256[] memory nine = new uint256[](9);
        for (uint256 i; i < 9; ++i) {
            nine[i] = 1;
        }
        vm.expectRevert(FairSettle.BadItems.selector); // more than 8
        fs.claim(id, nine, _roots(9), DOC);
        vm.expectRevert(FairSettle.ZeroAmount.selector);
        fs.claim(id, _a2(1, 0), _roots(2), DOC);
        vm.expectRevert(FairSettle.OverDeposit.selector); // C > D
        fs.claim(id, _a1(D + 1), _roots(1), DOC);
        vm.expectRevert(FairSettle.OverDeposit.selector);
        fs.claim(id, _a2(D, 1), _roots(2), DOC);
        vm.expectRevert(FairSettle.ZeroDocHash.selector); // no claim document
        fs.claim(id, _a1(1), _roots(1), bytes32(0));

        bytes32[] memory bad = _roots(1);
        bad[0] = keccak256("photos nobody committed");
        vm.expectRevert(FairSettle.BadEvidence.selector);
        fs.claim(id, _a1(1), bad, DOC);
        bad[0] = bytes32(0);
        vm.expectRevert(FairSettle.BadEvidence.selector);
        fs.claim(id, _a1(1), bad, DOC);
        bad[0] = ROOT_T; // a move-out root nobody has set is not committed
        vm.expectRevert(FairSettle.BadEvidence.selector);
        fs.claim(id, _a1(1), bad, DOC);
        vm.stopPrank();

        vm.prank(tenant);
        vm.expectRevert(FairSettle.NotLandlord.selector);
        fs.claim(id, _a1(1), _roots(1), DOC);

        vm.warp(endDate + CLAIM_W + 1);
        vm.prank(landlord);
        vm.expectRevert(FairSettle.OutOfWindow.selector); // after the window
        fs.claim(id, _a1(1), _roots(1), DOC);
    }

    function test_claim_maxItemsAndMoveOutEvidence() public {
        uint256 id = _active();
        vm.warp(endDate);
        vm.prank(landlord);
        fs.setMoveOut(id, ROOT_L);
        vm.prank(tenant);
        fs.setMoveOut(id, ROOT_T);
        vm.warp(endDate + 1);
        uint256[] memory amounts = new uint256[](8);
        bytes32[] memory roots = new bytes32[](8);
        for (uint256 i; i < 8; ++i) {
            amounts[i] = 10_000;
        }
        roots[0] = ROOT_IN;
        roots[1] = ROOT_L;
        roots[2] = ROOT_T;
        roots[3] = ROOT_IN;
        roots[4] = ROOT_L;
        roots[5] = ROOT_T;
        roots[6] = ROOT_IN;
        roots[7] = ROOT_L;
        vm.prank(landlord);
        fs.claim(id, amounts, roots, DOC);
        assertEq(fs.getLease(id).amounts.length, 8);
    }

    function test_claim_wrongStateReverts() public {
        uint256 id = _create();
        _afterEnd();
        vm.prank(landlord);
        vm.expectRevert(FairSettle.WrongState.selector);
        fs.claim(id, _a1(1), _roots(1), DOC);
    }

    function test_claim_secondClaimReverts() public {
        uint256 id = _active();
        _afterEnd();
        _claim(id, _a1(1));
        vm.prank(landlord);
        vm.expectRevert(FairSettle.WrongState.selector);
        fs.claim(id, _a1(1), _roots(1), DOC);
    }

    function test_claim_noAllowanceReverts() public {
        uint256 id = _active();
        _afterEnd();
        vm.startPrank(landlord);
        tok.approve(address(fs), 0);
        vm.expectRevert();
        fs.claim(id, _a1(D), _roots(1), DOC);
        vm.stopPrank();
    }

    // ---------------------------------------------------------------- respond

    function test_respond_notTenantAndWrongState() public {
        uint256 id = _active();
        vm.prank(tenant);
        vm.expectRevert(FairSettle.WrongState.selector); // not claimed yet
        fs.respond(id, 0, NOTE);
        _afterEnd();
        _claim(id, _a2(200_000, 133_333));
        vm.prank(landlord);
        vm.expectRevert(FairSettle.NotTenant.selector);
        fs.respond(id, 0, NOTE);
    }

    function test_respond_maskBitsBeyondItemsReverts() public {
        uint256 id = _claimed();
        vm.prank(tenant);
        vm.expectRevert(FairSettle.BadMask.selector);
        fs.respond(id, 4, NOTE); // 2 items: bit 2 is out of range
        vm.prank(tenant);
        vm.expectRevert(FairSettle.BadMask.selector);
        fs.respond(id, 1 << 255, NOTE);
    }

    function test_respond_deadlineBoundary() public {
        uint256 id = _claimed();
        uint64 dl = fs.getLease(id).responseDeadline;
        vm.warp(dl + 1);
        vm.prank(tenant);
        vm.expectRevert(FairSettle.TooLate.selector);
        fs.respond(id, 0, NOTE);
        vm.warp(dl); // exactly the deadline still works
        vm.prank(tenant);
        fs.respond(id, 0, NOTE);
    }

    function test_respond_partial_paysUndisputedAtOnceAndStoresNote() public {
        uint256 id = _claimed();
        uint256 landlordBefore = tok.balanceOf(landlord);
        vm.expectEmit(true, false, false, true);
        emit FairSettle.Responded(id, 1, NOTE, 200_000, 133_333, uint64(block.timestamp) + DEC_W);
        vm.prank(tenant);
        fs.respond(id, 1, NOTE);
        assertEq(tok.balanceOf(landlord), landlordBefore + 200_000);
        assertEq(tok.balanceOf(tenant), 666_667);
        assertEq(tok.balanceOf(address(fs)), 133_333 + 58_333);
        FairSettle.LeaseView memory v = fs.getLease(id);
        assertEq(uint8(v.state), uint8(FairSettle.State.Disputed));
        assertEq(v.noteHash, NOTE);
        assertEq(v.acceptMask, 1);
        assertEq(v.decideDeadline, block.timestamp + DEC_W);
    }

    function test_respond_zeroNoteAllowed() public {
        uint256 id = _claimed();
        vm.prank(tenant);
        fs.respond(id, 0, bytes32(0));
        assertEq(fs.getLease(id).noteHash, bytes32(0));
    }

    function test_respond_acceptAll_settlesWithBondBack() public {
        uint256 id = _claimed();
        vm.expectEmit(true, false, false, true);
        emit FairSettle.Settled(id, 333_333 + 58_333, 666_667);
        vm.prank(tenant);
        fs.respond(id, 3, NOTE);
        assertEq(uint8(fs.getLease(id).state), uint8(FairSettle.State.Settled));
        assertEq(tok.balanceOf(address(fs)), 0);
    }

    // ---------------------------------------------------------------- respondWithSig

    function test_respondWithSig_happy_relayerSubmits() public {
        uint256 id = _claimed();
        uint256 dl = block.timestamp + 1 hours;
        bytes memory sig = _respondSig(id, 1, NOTE, dl, tenantKey);
        vm.prank(relayer);
        fs.respondWithSig(id, 1, NOTE, dl, sig);
        assertEq(uint8(fs.getLease(id).state), uint8(FairSettle.State.Disputed));
        assertEq(fs.getLease(id).noteHash, NOTE);
        assertEq(tok.balanceOf(tenant), 666_667);
    }

    function test_respondWithSig_differentNoteHashFails() public {
        uint256 id = _claimed();
        uint256 dl = block.timestamp + 1 hours;
        bytes memory sig = _respondSig(id, 1, NOTE, dl, tenantKey);
        vm.expectRevert(FairSettle.BadSignature.selector);
        fs.respondWithSig(id, 1, keccak256("a different statement"), dl, sig);
        vm.expectRevert(FairSettle.BadSignature.selector);
        fs.respondWithSig(id, 1, bytes32(0), dl, sig);
    }

    function test_respondWithSig_differentMaskOrDeadlineOrSignerFails() public {
        uint256 id = _claimed();
        uint256 dl = block.timestamp + 1 hours;
        bytes memory sig = _respondSig(id, 1, NOTE, dl, tenantKey);
        vm.expectRevert(FairSettle.BadSignature.selector);
        fs.respondWithSig(id, 3, NOTE, dl, sig); // a relayer cannot widen what the tenant accepted
        vm.expectRevert(FairSettle.BadSignature.selector);
        fs.respondWithSig(id, 1, NOTE, dl + 1, sig);
        (, uint256 otherKey) = makeAddrAndKey("not the tenant");
        bytes memory bad = _respondSig(id, 1, NOTE, dl, otherKey);
        vm.expectRevert(FairSettle.BadSignature.selector);
        fs.respondWithSig(id, 1, NOTE, dl, bad);
    }

    function test_respondWithSig_expiredFails() public {
        uint256 id = _claimed();
        uint256 dl = block.timestamp + 1 hours;
        bytes memory sig = _respondSig(id, 1, NOTE, dl, tenantKey);
        vm.warp(dl + 1);
        vm.expectRevert(FairSettle.SignatureExpired.selector);
        fs.respondWithSig(id, 1, NOTE, dl, sig);
    }

    function test_respondWithSig_replayFails() public {
        uint256 id = _claimed();
        uint256 dl = block.timestamp + 1 hours;
        bytes memory sig = _respondSig(id, 1, NOTE, dl, tenantKey);
        fs.respondWithSig(id, 1, NOTE, dl, sig);
        vm.expectRevert(FairSettle.WrongState.selector);
        fs.respondWithSig(id, 1, NOTE, dl, sig);
    }

    function test_respondWithSig_signatureForOtherLeaseFails() public {
        uint256 other = _create();
        uint256 id = _claimed();
        uint256 dl = block.timestamp + 1 hours;
        bytes memory sig = _respondSig(other, 1, NOTE, dl, tenantKey);
        vm.expectRevert(FairSettle.BadSignature.selector);
        fs.respondWithSig(id, 1, NOTE, dl, sig);
    }

    function test_respondWithSig_afterResponseDeadlineReverts() public {
        uint256 id = _claimed();
        uint64 rd = fs.getLease(id).responseDeadline;
        uint256 dl = rd + 1 days;
        bytes memory sig = _respondSig(id, 1, NOTE, dl, tenantKey);
        vm.warp(rd + 1);
        vm.expectRevert(FairSettle.TooLate.selector);
        fs.respondWithSig(id, 1, NOTE, dl, sig);
    }

    // ---------------------------------------------------------------- decide

    function _disputed() internal returns (uint256 id) {
        id = _claimed();
        vm.prank(tenant);
        fs.respond(id, 1, NOTE); // item 0 (200_000) accepted, item 1 (133_333) disputed
    }

    function test_decide_happy() public {
        uint256 id = _disputed();
        uint256 landlordBefore = tok.balanceOf(landlord);
        uint256 w = 100_000;
        uint256 x = 133_333;
        uint256 bondL = 58_333 * w / x;
        vm.expectEmit(true, false, false, true);
        emit FairSettle.Decided(id, _a2(0, w), REASON, w + bondL, x - w + 58_333 - bondL);
        vm.prank(referee);
        fs.decide(id, _a2(0, w), REASON);
        assertEq(tok.balanceOf(landlord), landlordBefore + w + bondL);
        assertEq(tok.balanceOf(tenant), 666_667 + x - w + 58_333 - bondL);
        assertEq(tok.balanceOf(address(fs)), 0);
        assertEq(uint8(fs.getLease(id).state), uint8(FairSettle.State.Settled));
    }

    function test_decide_reverts() public {
        uint256 id = _disputed();
        vm.prank(landlord);
        vm.expectRevert(FairSettle.NotReferee.selector);
        fs.decide(id, _a2(0, 1), REASON);
        vm.prank(tenant);
        vm.expectRevert(FairSettle.NotReferee.selector);
        fs.decide(id, _a2(0, 1), REASON);
        vm.prank(stranger);
        vm.expectRevert(FairSettle.NotReferee.selector);
        fs.decide(id, _a2(0, 1), REASON);

        vm.startPrank(referee);
        vm.expectRevert(FairSettle.BadAwards.selector); // over-award on a disputed item
        fs.decide(id, _a2(0, 133_334), REASON);
        vm.expectRevert(FairSettle.BadAwards.selector); // award on an accepted item
        fs.decide(id, _a2(1, 0), REASON);
        vm.expectRevert(FairSettle.BadAwards.selector); // wrong length
        fs.decide(id, _a1(0), REASON);
        vm.stopPrank();
    }

    function test_decide_wrongState() public {
        uint256 id = _claimed(); // still Claimed
        vm.prank(referee);
        vm.expectRevert(FairSettle.WrongState.selector);
        fs.decide(id, _a2(0, 0), REASON);
    }

    function test_decide_refereeOfOtherLeaseCannotDecide() public {
        address other = makeAddr("other referee");
        FairSettle.Terms memory t = _terms();
        t.referee = other;
        vm.prank(landlord);
        fs.createLease(t); // lease 0 names `other`; lease 1 (below) names `referee`
        uint256 id = _disputed();
        vm.prank(other);
        vm.expectRevert(FairSettle.NotReferee.selector);
        fs.decide(id, _a2(0, 133_333), REASON);
    }

    function test_decide_zeroAward() public {
        uint256 id = _disputed();
        vm.prank(referee);
        fs.decide(id, _a2(0, 0), REASON); // landlord loses the item; the bond goes to the tenant
        assertEq(tok.balanceOf(tenant), 666_667 + 133_333 + 58_333);
    }

    function test_decide_fullAward() public {
        uint256 id = _disputed();
        uint256 landlordBefore = tok.balanceOf(landlord);
        vm.prank(referee);
        fs.decide(id, _a2(0, 133_333), REASON); // landlord wins the item; the bond comes back
        assertEq(tok.balanceOf(landlord), landlordBefore + 133_333 + 58_333);
        assertEq(tok.balanceOf(tenant), 666_667);
    }

    function test_decide_afterDeadlineReverts_thenSettleApplies() public {
        uint256 id = _disputed();
        uint64 dd = fs.getLease(id).decideDeadline;
        vm.warp(dd + 1);
        vm.prank(referee);
        vm.expectRevert(FairSettle.TooLate.selector);
        fs.decide(id, _a2(0, 133_333), REASON);
        uint256 landlordBefore = tok.balanceOf(landlord);
        vm.prank(stranger);
        fs.settle(id);
        assertEq(tok.balanceOf(landlord), landlordBefore + 58_333); // bond back
        assertEq(tok.balanceOf(tenant), 666_667 + 133_333);
        assertEq(tok.balanceOf(address(fs)), 0);
    }

    function test_decide_atDeadlineAllowed() public {
        uint256 id = _disputed();
        vm.warp(fs.getLease(id).decideDeadline);
        vm.prank(referee);
        fs.decide(id, _a2(0, 1), REASON);
    }

    // ---------------------------------------------------------------- settle

    function test_settle_a_noClaim() public {
        uint256 id = _active();
        vm.warp(endDate + CLAIM_W); // boundary: a claim is still possible
        vm.expectRevert(FairSettle.NothingDue.selector);
        fs.settle(id);
        vm.warp(endDate + CLAIM_W + 1);
        vm.prank(stranger);
        fs.settle(id);
        assertEq(tok.balanceOf(tenant), D);
        assertEq(tok.balanceOf(address(fs)), 0);
        vm.expectRevert(FairSettle.NothingDue.selector); // already settled
        fs.settle(id);
    }

    function test_settle_a_claimRevertsAfterWindowThenSettle() public {
        uint256 id = _active();
        vm.warp(endDate + CLAIM_W + 1);
        vm.prank(landlord);
        vm.expectRevert(FairSettle.OutOfWindow.selector);
        fs.claim(id, _a1(1), _roots(1), DOC);
        fs.settle(id);
        assertEq(tok.balanceOf(tenant), D);
    }

    function test_settle_b_tenantSilent_thenReferee() public {
        uint256 id = _claimed();
        uint64 rd = fs.getLease(id).responseDeadline;
        vm.warp(rd);
        vm.expectRevert(FairSettle.NothingDue.selector); // not late yet
        fs.settle(id);
        vm.warp(rd + 1);
        vm.prank(tenant);
        vm.expectRevert(FairSettle.TooLate.selector); // respond is closed
        fs.respond(id, 3, NOTE);
        fs.settle(id);
        FairSettle.LeaseView memory v = fs.getLease(id);
        assertEq(uint8(v.state), uint8(FairSettle.State.Disputed));
        assertEq(v.acceptMask, 0);
        assertEq(v.decideDeadline, block.timestamp + DEC_W);
        assertEq(tok.balanceOf(tenant), 666_667); // the undisputed part is back
        assertEq(tok.balanceOf(address(fs)), 333_333 + 58_333);
        vm.expectRevert(FairSettle.NothingDue.selector); // nothing more is due yet
        fs.settle(id);
        vm.prank(referee);
        fs.decide(id, _a2(100_000, 0), REASON); // silent tenant accepted nothing: awards on item 0 are legal
    }

    function test_settle_b_then_c_afterReferee_window() public {
        uint256 id = _claimed();
        vm.warp(fs.getLease(id).responseDeadline + DEC_W + 1);
        fs.settle(id); // (b), called late
        vm.expectRevert(FairSettle.NothingDue.selector); // the referee window opens now, (c) is not due
        fs.settle(id);
        vm.warp(block.timestamp + DEC_W + 1);
        fs.settle(id); // (c)
        assertEq(uint8(fs.getLease(id).state), uint8(FairSettle.State.Settled));
        assertEq(tok.balanceOf(tenant), D);
        assertEq(tok.balanceOf(landlord), LANDLORD_START);
    }

    function test_settle_b_calledLate_thenDecideSucceeds() public {
        uint256 id = _claimed();
        uint64 rd = fs.getLease(id).responseDeadline;
        vm.warp(rd + DEC_W + 10 days); // long after response and decide windows would have lapsed
        fs.settle(id); // (b)
        assertEq(fs.getLease(id).decideDeadline, block.timestamp + DEC_W);
        vm.warp(block.timestamp + DEC_W); // last allowed second
        uint256 landlordBefore = tok.balanceOf(landlord);
        vm.prank(referee);
        fs.decide(id, _a2(200_000, 0), REASON);
        assertEq(uint8(fs.getLease(id).state), uint8(FairSettle.State.Settled));
        assertEq(tok.balanceOf(landlord), landlordBefore + 200_000 + uint256(58_333) * 200_000 / 333_333);
    }

    function test_settle_beforeAnyDeadlineReverts() public {
        uint256 created = _create();
        vm.expectRevert(FairSettle.NothingDue.selector);
        fs.settle(created);
        uint256 active = _active();
        vm.expectRevert(FairSettle.NothingDue.selector);
        fs.settle(active);
    }

    function test_settle_claimedAndDisputedBeforeDeadlinesRevert() public {
        uint256 claimed = _claimed();
        vm.expectRevert(FairSettle.NothingDue.selector);
        fs.settle(claimed);
        vm.prank(tenant);
        fs.respond(claimed, 1, NOTE);
        vm.expectRevert(FairSettle.NothingDue.selector);
        fs.settle(claimed);
    }

    // ---------------------------------------------------------------- release

    function test_release_active() public {
        uint256 id = _active();
        vm.prank(stranger);
        vm.expectRevert(FairSettle.NotParty.selector);
        fs.proposeRelease(id, 1);
        vm.prank(tenant);
        vm.expectRevert(FairSettle.OverDeposit.selector);
        fs.proposeRelease(id, D + 1);
        vm.prank(landlord);
        vm.expectRevert(FairSettle.NoProposal.selector);
        fs.acceptRelease(id, 250_000);

        vm.prank(landlord);
        fs.proposeRelease(id, 250_000);
        vm.prank(landlord);
        vm.expectRevert(FairSettle.NotCounterparty.selector); // cannot accept your own proposal
        fs.acceptRelease(id, 250_000);
        vm.prank(stranger);
        vm.expectRevert(FairSettle.NotParty.selector);
        fs.acceptRelease(id, 250_000);
        vm.prank(tenant);
        fs.acceptRelease(id, 250_000);
        assertEq(tok.balanceOf(landlord), LANDLORD_START + 250_000);
        assertEq(tok.balanceOf(tenant), 750_000);
        assertEq(tok.balanceOf(address(fs)), 0);
    }

    function test_release_onCreatedOrSettledReverts() public {
        uint256 created = _create();
        vm.prank(landlord);
        vm.expectRevert(FairSettle.WrongState.selector);
        fs.proposeRelease(created, 0);
        uint256 id = _active();
        vm.prank(landlord);
        fs.proposeRelease(id, 0);
        vm.prank(tenant);
        fs.acceptRelease(id, 0);
        vm.prank(landlord);
        vm.expectRevert(FairSettle.WrongState.selector);
        fs.proposeRelease(id, 0);
        vm.prank(tenant);
        vm.expectRevert(FairSettle.WrongState.selector);
        fs.acceptRelease(id, 0);
    }

    function test_release_proposalBeforeClaimIsCleared() public {
        uint256 id = _active();
        vm.prank(tenant);
        fs.proposeRelease(id, D); // tenant offers everything
        _afterEnd();
        _claim(id, _a1(5));
        vm.prank(landlord);
        vm.expectRevert(FairSettle.NoProposal.selector);
        fs.acceptRelease(id, D);
    }

    function test_release_swappedProposalRevertsOldAccept() public {
        uint256 id = _active();
        vm.prank(landlord);
        fs.proposeRelease(id, 100_000);
        vm.prank(landlord); // landlord swaps in a worse split before the tenant's accept lands
        fs.proposeRelease(id, 900_000);
        vm.prank(tenant);
        vm.expectRevert(FairSettle.ProposalChanged.selector);
        fs.acceptRelease(id, 100_000);
        assertEq(uint8(fs.getLease(id).state), uint8(FairSettle.State.Active));
        vm.prank(tenant);
        fs.acceptRelease(id, 900_000); // matching the stored proposal works
        assertEq(tok.balanceOf(landlord), LANDLORD_START + 900_000);
        assertEq(tok.balanceOf(tenant), 100_000);
    }

    // ---------------------------------------------------------------- referee replacement

    function test_referee_swappedProposalRevertsOldAccept() public {
        uint256 id = _disputedLocal();
        address good = makeAddr("good referee");
        address bad = makeAddr("bad referee");
        vm.prank(landlord);
        fs.proposeReferee(id, good);
        vm.prank(landlord); // landlord swaps the referee before the tenant's accept lands
        fs.proposeReferee(id, bad);
        vm.prank(tenant);
        vm.expectRevert(FairSettle.ProposalChanged.selector);
        fs.acceptReferee(id, good);
        assertEq(fs.getLease(id).referee, referee);
        vm.prank(tenant);
        fs.acceptReferee(id, bad); // matching the stored proposal works
        assertEq(fs.getLease(id).referee, bad);
    }

    function test_referee_replace() public {
        uint256 id = _disputedLocal();
        address fresh = makeAddr("fresh referee");
        vm.prank(stranger);
        vm.expectRevert(FairSettle.NotParty.selector);
        fs.proposeReferee(id, fresh);
        vm.prank(landlord);
        vm.expectRevert(FairSettle.ZeroAddress.selector);
        fs.proposeReferee(id, address(0));
        vm.prank(landlord);
        vm.expectRevert(FairSettle.BadParty.selector);
        fs.proposeReferee(id, tenant);
        vm.prank(tenant);
        vm.expectRevert(FairSettle.NoProposal.selector);
        fs.acceptReferee(id, fresh);

        vm.prank(landlord);
        fs.proposeReferee(id, fresh);
        vm.prank(landlord);
        vm.expectRevert(FairSettle.NotCounterparty.selector);
        fs.acceptReferee(id, fresh);
        assertEq(fs.getLease(id).referee, referee); // the old referee keeps power until both agree
        vm.prank(tenant);
        fs.acceptReferee(id, fresh);
        assertEq(fs.getLease(id).referee, fresh);

        vm.prank(referee);
        vm.expectRevert(FairSettle.NotReferee.selector);
        fs.decide(id, _a2(0, 1), REASON);
        vm.prank(fresh);
        fs.decide(id, _a2(0, 1), REASON);
    }

    function _disputedLocal() internal returns (uint256 id) {
        id = _claimed();
        vm.prank(tenant);
        fs.respond(id, 1, NOTE);
    }

    function test_referee_replaceOnSettledReverts() public {
        uint256 id = _active();
        vm.warp(endDate + CLAIM_W + 1);
        fs.settle(id);
        vm.prank(landlord);
        vm.expectRevert(FairSettle.WrongState.selector);
        fs.proposeReferee(id, makeAddr("x"));
    }

    // ---------------------------------------------------------------- helpers

    function _signAs(uint256 key, address from, bytes32 nonce) internal view returns (uint8, bytes32, bytes32) {
        return Signing.signReceive(
            vm,
            key,
            tok.DOMAIN_SEPARATOR(),
            Signing.Auth({from: from, to: address(fs), value: D, validAfter: 0, validBefore: endDate, nonce: nonce})
        );
    }
}
