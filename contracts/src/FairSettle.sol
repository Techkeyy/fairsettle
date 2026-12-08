// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @notice EIP-3009 (USDC-style) signed transfers. tUSD8 on Aevum implements this.
interface IERC3009 {
    function receiveWithAuthorization(
        address from,
        address to,
        uint256 value,
        uint256 validAfter,
        uint256 validBefore,
        bytes32 nonce,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external;
}

/// @title FairSettle
/// @notice Rental security deposits held by fixed rules. The landlord can never withdraw on their own:
///         the undisputed part returns at once, a named referee may only split the disputed items
///         between the two parties, and every silence has a defined outcome that anyone can trigger.
/// @dev The rules are in README.md. No owner, no pause, no fees, no upgrade path.
///      Money invariant per lease: total paid out = deposit + bond.
contract FairSettle is EIP712, ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum State {
        Created,
        Active,
        Claimed,
        Disputed,
        Settled,
        Cancelled
    }

    uint256 public constant MAX_ITEMS = 8;
    uint64 public constant MIN_WINDOW = 60;
    uint64 public constant MAX_WINDOW = 60 days;

    bytes32 private constant RESPOND_TYPEHASH =
        keccak256("Respond(uint256 leaseId,uint256 acceptMask,bytes32 noteHash,uint256 deadline)");

    /// @dev Terms fixed at creation. The landlord is msg.sender.
    struct Terms {
        address tenant;
        address referee;
        uint256 deposit;
        bytes32 moveInRoot;
        uint64 endDate;
        uint64 claimWindow;
        uint64 responseWindow;
        uint64 decideWindow;
    }

    struct Item {
        uint256 amount;
        bytes32 evidenceRoot;
    }

    struct Lease {
        address landlord;
        address tenant;
        address referee;
        State state;
        uint64 endDate;
        uint64 claimWindow;
        uint64 responseWindow;
        uint64 decideWindow;
        uint64 createdBlock;
        uint64 responseDeadline;
        uint64 decideDeadline;
        uint256 deposit;
        bytes32 moveInRoot;
        bytes32 landlordMoveOut;
        bytes32 tenantMoveOut;
        bytes32 claimDocHash;
        bytes32 noteHash;
        uint256 claimTotal;
        uint256 bond;
        uint256 acceptMask;
        uint256 paidLandlord;
        uint256 paidTenant;
        address releaseProposer;
        uint256 releaseToLandlord;
        address refereeProposer;
        address proposedReferee;
        Item[] items;
    }

    /// @notice Everything the web needs about a lease, in one call.
    struct LeaseView {
        uint256 id;
        address landlord;
        address tenant;
        address referee;
        State state;
        uint256 deposit;
        bytes32 moveInRoot;
        uint64 endDate;
        uint64 claimWindow;
        uint64 responseWindow;
        uint64 decideWindow;
        uint64 createdBlock;
        uint64 responseDeadline;
        uint64 decideDeadline;
        bytes32 landlordMoveOut;
        bytes32 tenantMoveOut;
        uint256[] amounts;
        bytes32[] evidenceRoots;
        bytes32 claimDocHash;
        bytes32 noteHash;
        uint256 claimTotal;
        uint256 bond;
        uint256 acceptMask;
        uint256 paidLandlord;
        uint256 paidTenant;
        address releaseProposer;
        uint256 releaseToLandlord;
        address refereeProposer;
        address proposedReferee;
    }

    IERC20 public immutable token;
    Lease[] private _leases;

    // Every event carries the lease id as its first indexed topic.
    event LeaseCreated(
        uint256 indexed id,
        address indexed landlord,
        address indexed tenant,
        address referee,
        uint256 deposit,
        bytes32 moveInRoot,
        uint64 endDate,
        uint64 claimWindow,
        uint64 responseWindow,
        uint64 decideWindow
    );
    event Lodged(uint256 indexed id, address indexed tenant, uint256 deposit);
    event Cancelled(uint256 indexed id);
    event MoveOutSet(uint256 indexed id, address indexed party, bytes32 root);
    event Claimed(
        uint256 indexed id,
        uint256[] amounts,
        bytes32[] evidenceRoots,
        uint256 bond,
        bytes32 claimDocHash,
        uint64 responseDeadline
    );
    event Responded(
        uint256 indexed id,
        uint256 acceptMask,
        bytes32 noteHash,
        uint256 accepted,
        uint256 disputed,
        uint64 decideDeadline
    );
    event Decided(
        uint256 indexed id, uint256[] awards, bytes32 reasonHash, uint256 toLandlord, uint256 toTenant
    );
    /// @dev kind: 1 = no claim, deposit to tenant; 2 = tenant silent, all items to referee;
    ///      3 = referee silent, disputed money to tenant.
    event SettledByTimeout(uint256 indexed id, uint8 kind);
    event ReleaseProposed(uint256 indexed id, address indexed proposer, uint256 toLandlord);
    event RefereeProposed(uint256 indexed id, address indexed proposer, address newReferee);
    event RefereeChanged(uint256 indexed id, address indexed newReferee);
    /// @dev Last event on every terminal path. Totals cover the whole lease (deposit + bond).
    event Settled(uint256 indexed id, uint256 toLandlord, uint256 toTenant);

    error NoSuchLease();
    error ZeroAddress();
    error ZeroDeposit();
    error BadEndDate();
    error BadWindow();
    error BadParty();
    error NotLandlord();
    error NotTenant();
    error NotParty();
    error NotReferee();
    error WrongState();
    error OutOfWindow();
    error TooLate();
    error NothingDue();
    error BadItems();
    error ZeroAmount();
    error OverDeposit();
    error BadEvidence();
    error ZeroDocHash();
    error ZeroRoot();
    error AlreadySet();
    error BadMask();
    error BadAwards();
    error SignatureExpired();
    error BadSignature();
    error NoProposal();
    /// @dev The pending proposal is not the one the caller meant to accept (it was replaced).
    error ProposalChanged();
    error NotCounterparty();

    constructor(IERC20 token_) EIP712("FairSettle", "1") {
        if (address(token_) == address(0)) revert ZeroAddress();
        token = token_;
    }

    // ------------------------------------------------------------------ create / lodge / cancel

    function createLease(Terms calldata t) external returns (uint256 id) {
        if (t.deposit == 0) revert ZeroDeposit();
        if (t.endDate <= block.timestamp) revert BadEndDate();
        _checkWindow(t.claimWindow);
        _checkWindow(t.responseWindow);
        _checkWindow(t.decideWindow);
        if (t.tenant == address(0) || t.referee == address(0)) revert ZeroAddress();
        if (t.tenant == msg.sender || t.referee == msg.sender || t.referee == t.tenant) revert BadParty();

        id = _leases.length;
        Lease storage L = _leases.push();
        L.landlord = msg.sender;
        L.tenant = t.tenant;
        L.referee = t.referee;
        L.deposit = t.deposit;
        L.moveInRoot = t.moveInRoot;
        L.endDate = t.endDate;
        L.claimWindow = t.claimWindow;
        L.responseWindow = t.responseWindow;
        L.decideWindow = t.decideWindow;
        L.createdBlock = uint64(block.number);
        emit LeaseCreated(
            id,
            msg.sender,
            t.tenant,
            t.referee,
            t.deposit,
            t.moveInRoot,
            t.endDate,
            t.claimWindow,
            t.responseWindow,
            t.decideWindow
        );
    }

    /// @notice Hash of every term. The tenant's EIP-3009 signature uses it as its nonce, so
    ///         signing the deposit also signs the terms and the move-in photo root.
    function termsHash(uint256 id) public view returns (bytes32) {
        Lease storage L = _lease(id);
        // Two halves of static words: identical bytes to abi.encode of all twelve values.
        return keccak256(
            bytes.concat(
                abi.encode(block.chainid, address(this), id, L.landlord, L.tenant, L.referee),
                abi.encode(
                    L.deposit, L.moveInRoot, L.endDate, L.claimWindow, L.responseWindow, L.decideWindow
                )
            )
        );
    }

    /// @notice Anyone (a relayer) may submit the tenant's signed deposit.
    function lodge(uint256 id, uint256 validAfter, uint256 validBefore, uint8 v, bytes32 r, bytes32 s)
        external
        nonReentrant
    {
        Lease storage L = _lease(id);
        if (L.state != State.Created) revert WrongState();
        if (block.timestamp >= L.endDate) revert TooLate();
        L.state = State.Active;
        IERC3009(address(token)).receiveWithAuthorization(
            L.tenant, address(this), L.deposit, validAfter, validBefore, termsHash(id), v, r, s
        );
        emit Lodged(id, L.tenant, L.deposit);
    }

    function cancel(uint256 id) external {
        Lease storage L = _lease(id);
        if (msg.sender != L.landlord) revert NotLandlord();
        if (L.state != State.Created) revert WrongState();
        L.state = State.Cancelled;
        emit Cancelled(id);
    }

    // ------------------------------------------------------------------ move-out and claim

    function setMoveOut(uint256 id, bytes32 root) external {
        Lease storage L = _lease(id);
        if (msg.sender != L.landlord && msg.sender != L.tenant) revert NotParty();
        if (L.state != State.Active) revert WrongState();
        if (block.timestamp < L.endDate || block.timestamp > L.endDate + L.claimWindow) revert OutOfWindow();
        if (root == bytes32(0)) revert ZeroRoot();
        if (msg.sender == L.landlord) {
            if (L.landlordMoveOut != 0) revert AlreadySet();
            L.landlordMoveOut = root;
        } else {
            if (L.tenantMoveOut != 0) revert AlreadySet();
            L.tenantMoveOut = root;
        }
        emit MoveOutSet(id, msg.sender, root);
    }

    /// @param claimDocHash keccak256 of the off-chain JSON with each item's description.
    function claim(
        uint256 id,
        uint256[] calldata amounts,
        bytes32[] calldata evidenceRoots,
        bytes32 claimDocHash
    ) external nonReentrant {
        Lease storage L = _lease(id);
        if (msg.sender != L.landlord) revert NotLandlord();
        if (L.state != State.Active) revert WrongState();
        if (block.timestamp <= L.endDate || block.timestamp > L.endDate + L.claimWindow) revert OutOfWindow();
        uint256 n = amounts.length;
        if (n == 0 || n > MAX_ITEMS || n != evidenceRoots.length) revert BadItems();
        if (claimDocHash == bytes32(0)) revert ZeroDocHash();

        uint256 total;
        for (uint256 i; i < n; ++i) {
            if (amounts[i] == 0) revert ZeroAmount();
            bytes32 root = evidenceRoots[i];
            if (
                root == bytes32(0)
                    || (root != L.moveInRoot && root != L.landlordMoveOut && root != L.tenantMoveOut)
            ) revert BadEvidence();
            L.items.push(Item(amounts[i], root));
            total += amounts[i];
        }
        if (total > L.deposit) revert OverDeposit();

        uint256 tenth = L.deposit / 10;
        uint256 bond = total > tenth ? (total - tenth) * 25 / 100 : 0;
        L.claimTotal = total;
        L.bond = bond;
        L.claimDocHash = claimDocHash;
        L.state = State.Claimed;
        L.responseDeadline = uint64(block.timestamp + L.responseWindow);
        // A release proposed before the claim no longer reflects what the parties know.
        delete L.releaseProposer;
        delete L.releaseToLandlord;
        if (bond > 0) token.safeTransferFrom(msg.sender, address(this), bond);
        emit Claimed(id, amounts, evidenceRoots, bond, claimDocHash, L.responseDeadline);
    }

    // ------------------------------------------------------------------ respond

    function respond(uint256 id, uint256 acceptMask, bytes32 noteHash) external nonReentrant {
        Lease storage L = _lease(id);
        if (msg.sender != L.tenant) revert NotTenant();
        _respond(id, L, acceptMask, noteHash);
    }

    /// @notice Same as `respond`, submitted by anyone with the tenant's EIP-712 signature (gasless for the tenant).
    /// @dev A signature cannot be replayed: `_respond` only runs once per lease (state must be Claimed).
    function respondWithSig(
        uint256 id,
        uint256 acceptMask,
        bytes32 noteHash,
        uint256 deadline,
        bytes calldata signature
    ) external nonReentrant {
        Lease storage L = _lease(id);
        if (block.timestamp > deadline) revert SignatureExpired();
        bytes32 digest =
            _hashTypedDataV4(keccak256(abi.encode(RESPOND_TYPEHASH, id, acceptMask, noteHash, deadline)));
        if (ECDSA.recover(digest, signature) != L.tenant) revert BadSignature();
        _respond(id, L, acceptMask, noteHash);
    }

    function _respond(uint256 id, Lease storage L, uint256 acceptMask, bytes32 noteHash) private {
        if (L.state != State.Claimed) revert WrongState();
        if (block.timestamp > L.responseDeadline) revert TooLate();
        uint256 n = L.items.length;
        if (acceptMask >> n != 0) revert BadMask();

        uint256 accepted;
        for (uint256 i; i < n; ++i) {
            if (acceptMask >> i & 1 == 1) accepted += L.items[i].amount;
        }
        uint256 disputed = L.claimTotal - accepted;
        L.acceptMask = acceptMask;
        L.noteHash = noteHash;

        if (disputed == 0) {
            L.state = State.Settled;
            emit Responded(id, acceptMask, noteHash, accepted, 0, 0);
            _pay(L, accepted + L.bond, L.deposit - L.claimTotal);
            emit Settled(id, L.paidLandlord, L.paidTenant);
        } else {
            L.state = State.Disputed;
            L.decideDeadline = uint64(block.timestamp + L.decideWindow);
            emit Responded(id, acceptMask, noteHash, accepted, disputed, L.decideDeadline);
            _pay(L, accepted, L.deposit - L.claimTotal);
        }
    }

    // ------------------------------------------------------------------ decide

    /// @notice The lease's referee rules per item: 0 to the item's amount for disputed items, 0 for accepted ones.
    function decide(uint256 id, uint256[] calldata awards, bytes32 reasonHash) external nonReentrant {
        Lease storage L = _lease(id);
        if (msg.sender != L.referee) revert NotReferee();
        if (L.state != State.Disputed) revert WrongState();
        if (block.timestamp > L.decideDeadline) revert TooLate();
        uint256 n = L.items.length;
        if (awards.length != n) revert BadAwards();

        uint256 disputed;
        uint256 won;
        for (uint256 i; i < n; ++i) {
            uint256 amount = L.items[i].amount;
            if (L.acceptMask >> i & 1 == 1) {
                if (awards[i] != 0) revert BadAwards();
            } else {
                if (awards[i] > amount) revert BadAwards();
                disputed += amount;
                won += awards[i];
            }
        }
        uint256 bondToLandlord = L.bond * won / disputed;
        uint256 toLandlord = won + bondToLandlord;
        uint256 toTenant = disputed - won + L.bond - bondToLandlord;
        L.state = State.Settled;
        emit Decided(id, awards, reasonHash, toLandlord, toTenant);
        _pay(L, toLandlord, toTenant);
        emit Settled(id, L.paidLandlord, L.paidTenant);
    }

    // ------------------------------------------------------------------ timeouts (anyone)

    function settle(uint256 id) external nonReentrant {
        Lease storage L = _lease(id);
        State s = L.state;
        if (s == State.Active && block.timestamp > L.endDate + L.claimWindow) {
            // (a) The landlord never claimed.
            L.state = State.Settled;
            emit SettledByTimeout(id, 1);
            _pay(L, 0, L.deposit);
            emit Settled(id, L.paidLandlord, L.paidTenant);
        } else if (s == State.Claimed && block.timestamp > L.responseDeadline) {
            // (b) The tenant stayed silent: the undisputed remainder returns, every item goes to the referee.
            L.state = State.Disputed;
            L.decideDeadline = uint64(block.timestamp + L.decideWindow); // from now, so a late call cannot starve the referee
            emit SettledByTimeout(id, 2);
            _pay(L, 0, L.deposit - L.claimTotal);
        } else if (s == State.Disputed && block.timestamp > L.decideDeadline) {
            // (c) The referee stayed silent: disputed money to the tenant, the bond back to the landlord.
            uint256 disputed = L.claimTotal;
            for (uint256 i; i < L.items.length; ++i) {
                if (L.acceptMask >> i & 1 == 1) disputed -= L.items[i].amount;
            }
            L.state = State.Settled;
            emit SettledByTimeout(id, 3);
            _pay(L, L.bond, disputed);
            emit Settled(id, L.paidLandlord, L.paidTenant);
        } else {
            revert NothingDue();
        }
    }

    // ------------------------------------------------------------------ mutual release

    /// @notice Either party proposes that `toLandlord` goes to the landlord and the rest to the tenant.
    function proposeRelease(uint256 id, uint256 toLandlord) external {
        Lease storage L = _lease(id);
        if (msg.sender != L.landlord && msg.sender != L.tenant) revert NotParty();
        if (L.state != State.Active && L.state != State.Claimed) revert WrongState();
        if (toLandlord > L.deposit) revert OverDeposit();
        L.releaseProposer = msg.sender;
        L.releaseToLandlord = toLandlord;
        emit ReleaseProposed(id, msg.sender, toLandlord);
    }

    /// @param toLandlord The split the caller saw; must equal the pending proposal, so a proposal
    ///        swapped in just before this call cannot be accepted by surprise.
    function acceptRelease(uint256 id, uint256 toLandlord) external nonReentrant {
        Lease storage L = _lease(id);
        if (msg.sender != L.landlord && msg.sender != L.tenant) revert NotParty();
        if (L.state != State.Active && L.state != State.Claimed) revert WrongState();
        if (L.releaseProposer == address(0)) revert NoProposal();
        if (L.releaseProposer == msg.sender) revert NotCounterparty();
        if (L.releaseToLandlord != toLandlord) revert ProposalChanged();
        L.state = State.Settled;
        delete L.releaseProposer;
        delete L.releaseToLandlord;
        // Any bond posted for a claim goes back to the landlord.
        _pay(L, toLandlord + L.bond, L.deposit - toLandlord);
        emit Settled(id, L.paidLandlord, L.paidTenant);
    }

    // ------------------------------------------------------------------ referee replacement

    function proposeReferee(uint256 id, address newReferee) external {
        Lease storage L = _lease(id);
        if (msg.sender != L.landlord && msg.sender != L.tenant) revert NotParty();
        _requireOpen(L);
        if (newReferee == address(0)) revert ZeroAddress();
        if (newReferee == L.landlord || newReferee == L.tenant) revert BadParty();
        L.refereeProposer = msg.sender;
        L.proposedReferee = newReferee;
        emit RefereeProposed(id, msg.sender, newReferee);
    }

    /// @param newReferee The referee the caller saw; must equal the pending proposal.
    function acceptReferee(uint256 id, address newReferee) external {
        Lease storage L = _lease(id);
        if (msg.sender != L.landlord && msg.sender != L.tenant) revert NotParty();
        _requireOpen(L);
        if (L.refereeProposer == address(0)) revert NoProposal();
        if (L.refereeProposer == msg.sender) revert NotCounterparty();
        if (L.proposedReferee != newReferee) revert ProposalChanged();
        L.referee = newReferee;
        delete L.refereeProposer;
        delete L.proposedReferee;
        emit RefereeChanged(id, L.referee);
    }

    // ------------------------------------------------------------------ views

    function leaseCount() external view returns (uint256) {
        return _leases.length;
    }

    function getLease(uint256 id) external view returns (LeaseView memory v) {
        Lease storage L = _lease(id);
        v.id = id;
        v.landlord = L.landlord;
        v.tenant = L.tenant;
        v.referee = L.referee;
        v.state = L.state;
        v.deposit = L.deposit;
        v.moveInRoot = L.moveInRoot;
        v.endDate = L.endDate;
        v.claimWindow = L.claimWindow;
        v.responseWindow = L.responseWindow;
        v.decideWindow = L.decideWindow;
        v.createdBlock = L.createdBlock;
        v.responseDeadline = L.responseDeadline;
        v.decideDeadline = L.decideDeadline;
        v.landlordMoveOut = L.landlordMoveOut;
        v.tenantMoveOut = L.tenantMoveOut;
        uint256 n = L.items.length;
        v.amounts = new uint256[](n);
        v.evidenceRoots = new bytes32[](n);
        for (uint256 i; i < n; ++i) {
            v.amounts[i] = L.items[i].amount;
            v.evidenceRoots[i] = L.items[i].evidenceRoot;
        }
        v.claimDocHash = L.claimDocHash;
        v.noteHash = L.noteHash;
        v.claimTotal = L.claimTotal;
        v.bond = L.bond;
        v.acceptMask = L.acceptMask;
        v.paidLandlord = L.paidLandlord;
        v.paidTenant = L.paidTenant;
        v.releaseProposer = L.releaseProposer;
        v.releaseToLandlord = L.releaseToLandlord;
        v.refereeProposer = L.refereeProposer;
        v.proposedReferee = L.proposedReferee;
    }

    // ------------------------------------------------------------------ internals

    function _lease(uint256 id) private view returns (Lease storage) {
        if (id >= _leases.length) revert NoSuchLease();
        return _leases[id];
    }

    function _checkWindow(uint64 w) private pure {
        if (w < MIN_WINDOW || w > MAX_WINDOW) revert BadWindow();
    }

    function _requireOpen(Lease storage L) private view {
        if (L.state == State.Settled || L.state == State.Cancelled) revert WrongState();
    }

    /// @dev Records and sends money. Callers have already written the new state.
    function _pay(Lease storage L, uint256 toLandlord, uint256 toTenant) private {
        L.paidLandlord += toLandlord;
        L.paidTenant += toTenant;
        if (toLandlord > 0) token.safeTransfer(L.landlord, toLandlord);
        if (toTenant > 0) token.safeTransfer(L.tenant, toTenant);
    }
}
