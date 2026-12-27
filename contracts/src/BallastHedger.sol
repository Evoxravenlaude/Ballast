// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {EL1Read} from "elysium-lib/libraries/EL1Read.sol";
import {ElysiumTokenLib} from "elysium-lib/libraries/ElysiumTokenLib.sol";
import {EL1Actions} from "elysium-lib/libraries/el1write/EL1Actions.sol";
import {IEL1Write} from "elysium-lib/interfaces/IEL1Write.sol";
import {SafeTransferLib} from "solady/utils/SafeTransferLib.sol";
import {BallastBook} from "./BallastBook.sol";
import {BallastTypes as T} from "./BallastTypes.sol";

/// @title BallastHedger
/// @notice Hedge settings for one Ballast vault, and the maths that turns what the vault holds into the next
///         HyperCore perp order. It holds no funds and sends nothing: the vault emits the order it returns.
/// @dev Exposure = the vault's Elysium balance of the hedged asset (+ optionally a HyperCore spot balance).
///      Target perp position = -exposure * ratio. Each call moves the position toward the target by at most
///      `maxSz1e8`, with an IOC limit at mark +/- slippage, and only after a cooldown and a HyperCore-height gap
///      so the previous order is already reflected in the position read. Each order carries a deadline of half
///      the cooldown: if Kinetiq's enclave has not submitted it by then it is dropped, so a slow enclave cannot
///      let the same delta go out twice.
contract BallastHedger {
    using SafeTransferLib for address;

    uint256 internal constant BPS = 10_000;
    address internal constant NATIVE = address(0);

    address public immutable vault;
    BallastBook public immutable book;
    address public owner; // timelock (same as the vault's)
    address public pendingOwner;

    T.Hedge[] internal _hedges;

    event HedgeSet(uint256 indexed hedgeId);
    event OwnershipTransferStarted(address indexed from, address indexed to);
    event OwnershipTransferred(address indexed from, address indexed to);

    error NotAuthorized();
    error BadParam();
    error NoHedgeNeeded();
    error HedgeCooldown();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotAuthorized();
        _;
    }

    constructor(address vault_, BallastBook book_, address owner_) {
        if (vault_ == address(0) || owner_ == address(0) || book_.vault() != vault_) revert BadParam();
        vault = vault_;
        book = book_;
        owner = owner_;
    }

    /// @notice Hedge target, current HyperCore position and difference, in 1e8 perp size units.
    /// @param transitNative HYPE the vault sent toward HyperCore that has not arrived yet (still its exposure).
    function hedgeDelta(uint256 hedgeId, address core, uint256 pendingUsdc, address usdc, uint256 transitNative)
        public
        view
        returns (int256 target1e8, int256 current1e8, int256 delta1e8)
    {
        T.Hedge storage h = _hedges[hedgeId];
        uint256 bal = h.asset == NATIVE ? vault.balance + transitNative : h.asset.balanceOf(vault);
        if (h.asset == usdc) bal = bal > pendingUsdc ? bal - pendingUsdc : 0;
        int256 exposure = int256(_toSz1e8(bal, h.assetDecimals));
        if (h.coreSpotIdx >= 0) {
            (T.CoreSpot[] memory spots,) = book.getCoreSpots();
            T.CoreSpot memory c = spots[uint256(int256(h.coreSpotIdx))];
            exposure += int256(_toSz1e8(EL1Read.spotBalance(core, c.token).total, c.weiDecimals));
        }
        target1e8 = -(exposure * int256(uint256(h.ratioBps)) / int256(BPS));
        current1e8 = int256(EL1Read.position2(core, h.perp).szi) * int256(10 ** (8 - uint256(h.szDecimals)));
        delta1e8 = target1e8 - current1e8;
    }

    /// @notice Builds the next hedge order (IOC limit at mark +/- slippage) after checking the cooldown.
    function hedgeOrder(uint256 hedgeId, address core, uint256 pendingUsdc, address usdc, uint256 transitNative)
        external
        view
        returns (T.HedgePlan memory p)
    {
        T.Hedge storage h = _hedges[hedgeId];
        if (!h.active) revert BadParam();
        EL1Read.requireLive(book.maxCoreAgeMs());
        EL1Read.CoreStatus memory st = EL1Read.status();
        p.nowMs = EL1Read.blockTimeMs();
        p.coreHeight = st.coreHeight;
        p.epoch = st.epoch;
        if (h.lastMs != 0) {
            if (p.nowMs < h.lastMs + h.cooldownMs) revert HedgeCooldown();
            if (st.epoch == h.lastEpoch && st.coreHeight < h.lastCoreHeight + h.minCoreGap) revert HedgeCooldown();
            // The snapshot must be newer than the last order's deadline: that order has either filled (and shows
            // in the position) or expired.
            if (st.coreTimeMs <= h.lastMs + h.cooldownMs / 2) revert HedgeCooldown();
        }
        (p.target1e8, p.current1e8, p.delta1e8) = hedgeDelta(hedgeId, core, pendingUsdc, usdc, transitNative);
        _fillOrder(h, p);
    }

    function _fillOrder(T.Hedge storage h, T.HedgePlan memory p) internal view {
        uint256 absDelta = _abs(p.delta1e8);
        if (absDelta < h.minSz1e8) revert NoHedgeNeeded();
        uint256 lot = 10 ** (8 - uint256(h.szDecimals));
        uint256 sz = absDelta > h.maxSz1e8 ? h.maxSz1e8 : absDelta;
        sz = (sz / lot) * lot;
        if (sz == 0) revert NoHedgeNeeded();
        p.sz1e8 = uint64(sz);
        p.isBuy = p.delta1e8 > 0;
        uint256 mark = ElysiumTokenLib.markPx1e8(h.perp);
        uint256 px = p.isBuy ? mark * (BPS + h.slippageBps) / BPS : mark * (BPS - h.slippageBps) / BPS;
        p.px1e8 = ElysiumTokenLib.roundPxToTick1e8(uint64(px), h.szDecimals, false, !p.isBuy);
        // Reduce-only when the order only shrinks an existing position toward a smaller target on the same side.
        bool reduceOnly = (p.target1e8 == 0)
            || (p.current1e8 != 0 && (p.target1e8 > 0) == (p.current1e8 > 0) && _abs(p.target1e8) < _abs(p.current1e8));
        IEL1Write.OrderElem[] memory o = new IEL1Write.OrderElem[](1);
        o[0] = IEL1Write.OrderElem(ElysiumTokenLib.perpAsset(h.perp), p.isBuy, p.px1e8, p.sz1e8, reduceOnly, EL1Actions.TIF_IOC, 0);
        p.action = EL1Actions.batchLimitOrderDeadline(p.nowMs + h.cooldownMs / 2, o);
    }

    /// @notice Records that a hedge order went out. Vault only.
    function markHedged(uint256 hedgeId, uint64 nowMs, uint64 coreHeight, uint64 epoch) external {
        if (msg.sender != vault) revert NotAuthorized();
        T.Hedge storage h = _hedges[hedgeId];
        h.lastMs = nowMs;
        h.lastCoreHeight = coreHeight;
        h.lastEpoch = epoch;
    }

    // ================================================================== owner (timelock)

    /// @param hedgeId existing id, or `type(uint256).max` to add.
    function setHedge(uint256 hedgeId, T.Hedge calldata h) external onlyOwner returns (uint256 id) {
        if (h.szDecimals > 6 || h.ratioBps > BPS || h.slippageBps > 500 || h.maxSz1e8 < h.minSz1e8) revert BadParam();
        if (h.assetDecimals > 36 || h.cooldownMs < 1_000) revert BadParam();
        uint256 ip1 = book.assetIndexPlusOne(h.asset);
        if (ip1 == 0 || book.getAsset(ip1 - 1).decimals != h.assetDecimals) revert BadParam();
        (T.CoreSpot[] memory spots,) = book.getCoreSpots();
        if (h.coreSpotIdx >= int64(int256(spots.length))) revert BadParam();
        T.Hedge memory n = h;
        n.lastMs = 0;
        n.lastCoreHeight = 0;
        n.lastEpoch = 0;
        if (hedgeId == type(uint256).max) {
            id = _hedges.length;
            _hedges.push(n);
        } else {
            id = hedgeId;
            _hedges[id] = n;
        }
        emit HedgeSet(id);
    }

    function transferOwnership(address newOwner) external onlyOwner {
        pendingOwner = newOwner;
        emit OwnershipTransferStarted(owner, newOwner);
    }

    function acceptOwnership() external {
        if (msg.sender != pendingOwner) revert NotAuthorized();
        emit OwnershipTransferred(owner, msg.sender);
        owner = msg.sender;
        pendingOwner = address(0);
    }

    // ================================================================== views

    function hedgesCount() external view returns (uint256) {
        return _hedges.length;
    }

    function getHedge(uint256 id) external view returns (T.Hedge memory) {
        return _hedges[id];
    }

    function _toSz1e8(uint256 amount, uint8 decimals) internal pure returns (uint256) {
        if (decimals >= 8) return amount / 10 ** (uint256(decimals) - 8);
        return amount * 10 ** (8 - uint256(decimals));
    }

    function _abs(int256 x) internal pure returns (uint256) {
        return uint256(x >= 0 ? x : -x);
    }
}
