// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {EL1Read} from "elysium-lib/libraries/EL1Read.sol";
import {ElysiumTokenLib} from "elysium-lib/libraries/ElysiumTokenLib.sol";
import {SafeTransferLib} from "solady/utils/SafeTransferLib.sol";
import {ICoreAccount} from "elysium-lib/interfaces/ICoreAccount.sol";
import {FixedPointMathLib} from "solady/utils/FixedPointMathLib.sol";
import {BallastTypes as T} from "./BallastTypes.sol";

/// @title BallastBook
/// @notice The rules and prices for one Ballast vault: markets, quotes, inventory limits, and the HyperCore
///         reads for reference prices and NAV. It holds no funds. The vault calls it to price fills, record
///         them and value itself. Hedging lives in `BallastHedger`.
/// @dev Rules (see docs/DESIGN.md):
///      - For markets with a HyperCore reference, a stored bid is never above `ref * (1 - minEdge)` and a stored
///        ask never below `ref * (1 + minEdge)`, checked against live HyperCore data when the quote is posted.
///      - Markets without a HyperCore price are bounded by a price step per time window, inventory caps, and a
///        cap on the net quote currency the vault may pay out for the token.
///      - In NAV, a keeper-priced token counts only what fills bought (never a transfer to the vault), at the
///        keeper's mid less a haircut, capped at the net quote currency the vault paid for it, and only while
///        the mid is fresh.
contract BallastBook {
    using SafeTransferLib for address;

    uint256 internal constant BPS = 10_000;
    address internal constant NATIVE = address(0);
    uint256 internal constant MAX_ASSETS = 16;
    uint256 internal constant MAX_CORE_SPOT = 8;
    uint256 internal constant MAX_FEE_BPS = 100;
    uint32 internal constant MAX_QUOTE_AGE_CAP_MS = 10_000;

    address public immutable vault;
    address public owner; // timelock (same as the vault's)
    address public pendingOwner;
    address public quoter;
    address public guardian;
    uint32 public maxCoreAgeMs = 2_000;
    /// @notice Keeper-priced mids may move at most `maxStepBps` from the anchor within one window.
    uint32 public stepWindowSecs = 60;
    /// @notice A keeper-priced mid older than this counts as zero in NAV.
    uint32 public navMaxMidAgeSecs = 3_600;
    /// @notice Guardian can stop all quote posts at once; only the owner restarts them.
    bool public quotingPaused;
    /// @notice HyperCore token indices the vault may bridge, the refund address for ERC-20 bridging retryables,
    ///         and the most a single retryable may spend on fees (HYPE wei).
    uint64 public usdcCoreToken;
    uint64 public hypeCoreToken;
    address public bridgeRefundTo;
    uint128 public maxRetryableFee;

    T.Market[] internal _markets;
    mapping(uint256 => T.Quote) public quotes;
    mapping(uint256 => T.Window) public windows;
    mapping(uint256 => int256) public quoteExposure;
    /// @notice Base bought through fills minus base sold, per market (never counts transfers to the vault).
    mapping(uint256 => uint256) public baseHeld;
    /// @notice Cost (quote raw) of the base still held from fills, per market: the cap on its NAV value.
    mapping(uint256 => uint256) public costBasis;
    /// @notice Step anchor per keeper-priced market: the mid at the start of the current window.
    mapping(uint256 => T.Window) public stepAnchor; // start = window start (s), used = anchor mid

    T.AssetCfg[] internal _assets;
    mapping(address => uint256) public assetIndexPlusOne;
    T.CoreSpot[] internal _coreSpots;
    uint32[] internal _perpDexes;

    event QuotePosted(uint256 indexed marketId, uint128 midX18, uint128 bidX18, uint128 askX18, uint128 refX18);
    event QuotesCleared(address by);
    event MarketSet(uint256 indexed marketId);
    event AssetSet(address indexed token);
    event CoreSpotsSet(uint256 spots, uint256 perpDexes);
    event RoleSet(bytes32 role, address account);
    event QuotingPaused(bool paused);
    event ConfigSet();
    event OwnershipTransferStarted(address indexed from, address indexed to);
    event OwnershipTransferred(address indexed from, address indexed to);

    error NotAuthorized();
    error BadParam();
    error MarketInactive();
    error StaleQuote();
    error BidAboveEdge(uint256 bid, uint256 limit);
    error AskBelowEdge(uint256 ask, uint256 limit);
    error StepTooLarge();
    error SizeExceeded();
    error WindowCapExceeded();
    error ExposureCap();
    error NegativeNav();
    error QuotingIsPaused();
    error TooManyReads(uint256 reads);
    error DispatchNotAllowed(bytes4 selector);
    error StaleMid(uint256 marketId);

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotAuthorized();
        _;
    }

    modifier onlyVault() {
        if (msg.sender != vault) revert NotAuthorized();
        _;
    }

    constructor(address vault_, address owner_) {
        if (vault_ == address(0) || owner_ == address(0)) revert BadParam();
        vault = vault_;
        owner = owner_;
        _markets.push(); // id 0 = none
    }

    // ================================================================== quoting

    /// @notice Posts quotes. Markets with a HyperCore reference are checked against live HyperCore prices, so
    ///         this transaction must carry an EIP-2930 access list for those reads.
    function postQuotes(T.QuoteUpdate[] calldata ups) external {
        if (msg.sender != quoter) revert NotAuthorized();
        if (quotingPaused) revert QuotingIsPaused();
        bool live;
        uint64 nowMs = EL1Read.blockTimeMs();
        for (uint256 i; i < ups.length; ++i) {
            T.QuoteUpdate calldata u = ups[i];
            T.Market storage m = _market(u.marketId);
            if (!m.active) revert MarketInactive();
            if (u.midX18 == 0 || u.bidBps >= BPS) revert BadParam();
            uint256 bid = uint256(u.midX18) * (BPS - u.bidBps) / BPS;
            uint256 ask = uint256(u.midX18) * (BPS + u.askBps) / BPS;
            if (bid == 0 || ask <= bid || ask > type(uint128).max) revert BadParam();

            uint256 ref;
            if (m.baseRef != T.Ref.NONE) {
                if (!live) {
                    EL1Read.requireLive(maxCoreAgeMs);
                    live = true;
                }
                ref = _refX18(m);
                uint256 bidLimit = ref * (BPS - m.minEdgeBps) / BPS;
                uint256 askLimit = FixedPointMathLib.divUp(ref * (BPS + m.minEdgeBps), BPS);
                if (bid > bidLimit) revert BidAboveEdge(bid, bidLimit);
                if (ask < askLimit) revert AskBelowEdge(ask, askLimit);
            } else {
                if (u.bidBps < m.minEdgeBps || u.askBps < m.minEdgeBps) revert BadParam();
                _checkStep(u.marketId, u.midX18, m.maxStepBps);
            }
            quotes[u.marketId] = T.Quote({
                midX18: u.midX18,
                bidX18: uint128(bid),
                askX18: uint128(ask),
                bidSizeBase: u.bidSizeBase,
                askSizeBase: u.askSizeBase,
                postedMs: nowMs
            });
            emit QuotePosted(u.marketId, u.midX18, uint128(bid), uint128(ask), uint128(ref));
        }
    }

    /// @dev The mid may move at most `maxStepBps` from the anchor, which resets to the last posted mid once per
    ///      `stepWindowSecs`. Repeating a market in one call or posting many times cannot move it further.
    function _checkStep(uint256 id, uint256 mid, uint256 maxStepBps) internal {
        uint256 prev = quotes[id].midX18;
        if (prev == 0) return; // first listing
        T.Window storage a = stepAnchor[id];
        if (a.used == 0 || block.timestamp >= uint256(a.start) + stepWindowSecs) {
            a.start = uint64(block.timestamp);
            a.used = uint128(prev);
        }
        uint256 anchor = a.used;
        uint256 diff = mid > anchor ? mid - anchor : anchor - mid;
        if (diff * BPS > anchor * maxStepBps) revert StepTooLarge();
    }

    /// @notice Guardian can stop quote posts (and pull quotes with `clearQuotes`); only the owner restarts them.
    function setQuotingPaused(bool p) external {
        if (msg.sender != owner && (msg.sender != guardian || !p)) revert NotAuthorized();
        quotingPaused = p;
        emit QuotingPaused(p);
    }

    /// @notice Pulls quote sizes to zero (quoter or guardian), keeping the last mid for valuation.
    function clearQuotes(uint256[] calldata marketIds) external {
        if (msg.sender != quoter && msg.sender != guardian) revert NotAuthorized();
        for (uint256 i; i < marketIds.length; ++i) {
            T.Quote storage q = quotes[marketIds[i]];
            q.bidSizeBase = 0;
            q.askSizeBase = 0;
        }
        emit QuotesCleared(msg.sender);
    }

    // ================================================================== pricing fills

    /// @notice Prices a fill against the stored quote. `exactIn`: `amount` is the input; else the output.
    /// @return amountIn total input incl. fee; amountOut output; fee part of input kept as fee.
    function price(uint256 marketId, bool sellBase, bool exactIn, uint256 amount)
        public
        view
        returns (uint256 amountIn, uint256 amountOut, uint256 fee)
    {
        T.Market storage m = _market(marketId);
        if (!m.active) revert MarketInactive();
        if (amount == 0) revert BadParam();
        T.Quote storage q = quotes[marketId];
        uint64 nowMs = EL1Read.blockTimeMs();
        if (q.postedMs == 0 || nowMs < q.postedMs || nowMs - q.postedMs > m.maxQuoteAgeMs) revert StaleQuote();

        uint256 feeBps = m.feeBps;
        uint256 net;
        if (exactIn) {
            amountIn = amount;
            fee = amountIn * feeBps / BPS;
            net = amountIn - fee;
            amountOut = sellBase ? net * q.bidX18 / 1e18 : net * 1e18 / q.askX18;
        } else {
            amountOut = amount;
            net = sellBase
                ? FixedPointMathLib.divUp(amountOut * 1e18, q.bidX18)
                : FixedPointMathLib.divUp(amountOut * q.askX18, 1e18);
            amountIn = FixedPointMathLib.divUp(net * BPS, BPS - feeBps);
            fee = amountIn - net;
        }
        if (amountOut == 0) revert BadParam();
        uint256 baseAmt = sellBase ? net : amountOut;
        uint256 quoteAmt = sellBase ? amountOut : net;
        if (sellBase ? baseAmt > q.bidSizeBase : baseAmt > q.askSizeBase) revert SizeExceeded();
        if (m.maxFillQuote != 0 && quoteAmt > m.maxFillQuote) revert SizeExceeded();
    }

    /// @notice Prices and records a fill (quote size, rolling cap, net exposure). Vault only.
    function recordFill(uint256 marketId, bool sellBase, bool exactIn, uint256 amount)
        external
        onlyVault
        returns (uint256 amountIn, uint256 amountOut, uint256 fee, address tin, address tout)
    {
        (amountIn, amountOut, fee) = price(marketId, sellBase, exactIn, amount);
        uint256 net = amountIn - fee;
        _consume(marketId, sellBase, sellBase ? net : amountOut, sellBase ? amountOut : net);
        T.Market storage m = _markets[marketId];
        tin = sellBase ? m.base : m.quote;
        tout = sellBase ? m.quote : m.base;
    }

    function _consume(uint256 marketId, bool sellBase, uint256 baseAmt, uint256 quoteAmt) internal {
        T.Market storage m = _markets[marketId];
        T.Quote storage q = quotes[marketId];
        if (sellBase) {
            q.bidSizeBase -= uint128(baseAmt);
            baseHeld[marketId] += baseAmt;
            costBasis[marketId] += quoteAmt;
        } else {
            q.askSizeBase -= uint128(baseAmt);
            uint256 h = baseHeld[marketId];
            if (h != 0) {
                uint256 sold = baseAmt < h ? baseAmt : h;
                // The cost of what is left shrinks in proportion to what was sold (not by the proceeds).
                costBasis[marketId] -= FixedPointMathLib.fullMulDiv(costBasis[marketId], sold, h);
                baseHeld[marketId] = h - sold;
            }
        }

        if (m.windowCapQuote != 0) {
            T.Window storage w = windows[marketId];
            if (block.timestamp >= uint256(w.start) + m.windowSecs) {
                w.start = uint64(block.timestamp);
                w.used = 0;
            }
            uint256 used = uint256(w.used) + quoteAmt;
            if (used > m.windowCapQuote) revert WindowCapExceeded();
            w.used = uint128(used);
        }

        int256 exp = quoteExposure[marketId] + (sellBase ? int256(quoteAmt) : -int256(quoteAmt));
        if (m.maxQuoteExposure != 0 && exp > int256(uint256(m.maxQuoteExposure))) revert ExposureCap();
        quoteExposure[marketId] = exp;
    }

    // ================================================================== NAV

    /// @notice NAV parts in USDC units (6 decimals) for `vault`, excluding `pendingUsdc` (queued deposits).
    function navParts(address core, uint256 pendingUsdc, address usdc)
        public
        view
        returns (int256 elysiumUsd, int256 corePerpUsd, int256 coreSpotUsd)
    {
        (elysiumUsd, corePerpUsd, coreSpotUsd,) = _navParts(core, pendingUsdc, usdc, false);
    }

    /// @notice NAV for settlement: reverts while a keeper-priced token the vault holds has a stale mid, rather
    ///         than counting it as zero (unless written off, or under 1 USDC of cost).
    /// @return cautious keeper-priced stock marked down and capped at cost; atMid the same stock at plain mid.
    function navStrict(address core, uint256 pendingUsdc, address usdc) external view returns (uint256 cautious, uint256 atMid) {
        (int256 e, int256 p, int256 s, uint256 up) = _navParts(core, pendingUsdc, usdc, true);
        int256 t = e + p + s;
        if (t < 0) revert NegativeNav();
        return (uint256(t), uint256(t) + up);
    }

    function _navParts(address core, uint256 pendingUsdc, address usdc, bool strict)
        internal
        view
        returns (int256 elysiumUsd, int256 corePerpUsd, int256 coreSpotUsd, uint256 up)
    {
        for (uint256 i; i < _assets.length; ++i) {
            T.AssetCfg storage a = _assets[i];
            uint256 bal = a.token == NATIVE ? vault.balance : a.token.balanceOf(vault);
            if (a.token == usdc) bal = bal > pendingUsdc ? bal - pendingUsdc : 0;
            if (bal == 0) continue;
            if (a.ref != T.Ref.NONE) {
                elysiumUsd += int256(_usdValue(bal, a.decimals, _usdPx1e8(a.ref, a.refIndex)));
            } else if (a.navMarketId != 0) {
                (uint256 lo, uint256 hi) = _keeperPricedUsd(a, bal, strict);
                elysiumUsd += int256(lo);
                up += hi - lo;
            } else {
                elysiumUsd += int256(_usdValue(bal, a.decimals, 1e8) * (BPS - a.navHaircutBps) / BPS); // USD stable
            }
        }
        if (core != address(0)) {
            for (uint256 i; i < _perpDexes.length; ++i) {
                corePerpUsd += int256(EL1Read.accountMarginSummary(_perpDexes[i], core).accountValue);
            }
            for (uint256 i; i < _coreSpots.length; ++i) {
                T.CoreSpot storage c = _coreSpots[i];
                uint256 w = EL1Read.spotBalance(core, c.token).total;
                if (w == 0) continue;
                uint256 px = c.ref == T.Ref.NONE ? 1e8 : _usdPx1e8(c.ref, c.refIndex);
                coreSpotUsd += int256(_usdValue(w, c.weiDecimals, px));
            }
        }
    }

    /// @dev Keeper-priced token: only what fills bought, fresh mid only. `lo` is mid less haircut, capped at its cost;
    ///      `hi` is plain mid.
    function _keeperPricedUsd(T.AssetCfg storage a, uint256 bal, bool strict) internal view returns (uint256 lo, uint256 hi) {
        uint256 id = a.navMarketId;
        T.Quote storage q = quotes[id];
        uint256 cost = costBasis[id];
        uint256 held = baseHeld[id];
        if (bal < held) held = bal;
        if (held == 0 || cost == 0 || q.midX18 == 0) return (0, 0);
        T.Market storage m = _markets[id];
        uint256 usd = _quoteUsd1e8(m);
        if (EL1Read.blockTimeMs() > uint256(q.postedMs) + uint256(navMaxMidAgeSecs) * 1_000) {
            if (strict && a.navHaircutBps != BPS && _usdValue(cost, m.quoteDec, usd) >= 1e6) revert StaleMid(id); // under 1 USDC of cost: ignore
            return (0, 0);
        }
        hi = FixedPointMathLib.fullMulDiv(held, q.midX18, 1e18);
        lo = hi * (BPS - a.navHaircutBps) / BPS;
        if (lo > cost) lo = cost;
        lo = _usdValue(lo, m.quoteDec, usd);
        hi = _usdValue(hi, m.quoteDec, usd);
    }

    function nav(address core, uint256 pendingUsdc, address usdc) external view returns (uint256) {
        (int256 e, int256 p, int256 s) = navParts(core, pendingUsdc, usdc);
        int256 t = e + p + s;
        if (t < 0) revert NegativeNav();
        return uint256(t);
    }

    // ================================================================== owner (timelock)

    function setMarket(uint256 marketId, T.Market calldata m) external onlyOwner returns (uint256 id) {
        if (m.feeBps > MAX_FEE_BPS || m.maxQuoteAgeMs == 0 || m.maxQuoteAgeMs > MAX_QUOTE_AGE_CAP_MS) revert BadParam();
        if (m.base == m.quote || m.minEdgeBps >= BPS) revert BadParam();
        if (assetIndexPlusOne[m.base] == 0 || assetIndexPlusOne[m.quote] == 0) revert BadParam();
        if (m.baseDec != _assets[assetIndexPlusOne[m.base] - 1].decimals) revert BadParam();
        if (m.quoteDec != _assets[assetIndexPlusOne[m.quote] - 1].decimals) revert BadParam();
        T.AssetCfg storage ba = _assets[assetIndexPlusOne[m.base] - 1];
        T.AssetCfg storage qa = _assets[assetIndexPlusOne[m.quote] - 1];
        if (m.baseRef != ba.ref || m.baseRefIndex != ba.refIndex) revert BadParam();
        if (m.quoteRef != qa.ref || m.quoteRefIndex != qa.refIndex) revert BadParam();
        if (m.baseRef == T.Ref.NONE && (m.maxStepBps == 0 || m.maxQuoteExposure == 0)) revert BadParam();
        // A HyperCore spot price can be pushed: such markets need exposure and window caps.
        if (m.baseRef == T.Ref.SPOT && (m.maxQuoteExposure == 0 || m.windowCapQuote == 0)) revert BadParam();
        if (m.windowCapQuote != 0 && m.windowSecs == 0) revert BadParam();
        if (marketId == 0) {
            id = _markets.length;
            _markets.push(m);
        } else {
            id = marketId;
            T.Market storage o = _market(id);
            if (o.base != m.base || o.quote != m.quote) revert BadParam(); // stock and cost belong to the pair
            _markets[id] = m;
            if (ba.navMarketId == id) _checkHaircut(ba.navHaircutBps, id);
            // New terms need fresh quotes; the mid stays so NAV and the step limit keep working.
            quotes[id].bidSizeBase = 0;
            quotes[id].askSizeBase = 0;
        }
        emit MarketSet(id);
    }

    /// @dev A markdown is either everything (written off) or no more than the market's smallest edge. The vault buys
    ///      at least that far under mid, so a sale to it never lowers NAV, and nobody can shrink someone else's payout.
    function _checkHaircut(uint256 cut, uint256 navMarketId) internal view {
        if (cut == BPS) return;
        if (cut > _markets[navMarketId].minEdgeBps) revert BadParam(); // id 0 is empty: only 0 or 100% there
    }

    function setAsset(T.AssetCfg calldata a) external onlyOwner {
        if (a.navMarketId != 0 && (a.ref != T.Ref.NONE || _market(a.navMarketId).base != a.token)) revert BadParam();
        _checkHaircut(a.navHaircutBps, a.navMarketId);
        uint256 ip1 = assetIndexPlusOne[a.token];
        if (ip1 == 0) {
            if (_assets.length >= MAX_ASSETS) revert BadParam();
            _assets.push(a);
            assetIndexPlusOne[a.token] = _assets.length;
        } else {
            _assets[ip1 - 1] = a;
        }
        _checkReads();
        emit AssetSet(a.token);
    }

    /// @notice Guardian: value a keeper-priced token at zero and stop its market, so a dead token cannot hold up
    ///         withdrawals. Only the owner can bring it back.
    function writeOff(address token) external {
        if (msg.sender != guardian) revert NotAuthorized();
        T.AssetCfg storage a = _assets[assetIndexPlusOne[token] - 1];
        if (a.navMarketId == 0) revert BadParam();
        a.navHaircutBps = uint16(BPS);
        _markets[a.navMarketId].active = false;
        emit AssetSet(token);
    }

    function setCoreSpots(T.CoreSpot[] calldata spots, uint32[] calldata perpDexes) external onlyOwner {
        if (spots.length > MAX_CORE_SPOT || perpDexes.length > 4) revert BadParam();
        delete _coreSpots;
        for (uint256 i; i < spots.length; ++i) {
            _coreSpots.push(spots[i]);
        }
        _perpDexes = perpDexes;
        _checkReads();
        emit CoreSpotsSet(spots.length, perpDexes.length);
    }

    function setTiming(uint32 maxCoreAgeMs_, uint32 stepWindowSecs_, uint32 navMaxMidAgeSecs_) external onlyOwner {
        if (maxCoreAgeMs_ == 0 || maxCoreAgeMs_ > 10_000 || stepWindowSecs_ < 10 || navMaxMidAgeSecs_ == 0) {
            revert BadParam();
        }
        maxCoreAgeMs = maxCoreAgeMs_;
        stepWindowSecs = stepWindowSecs_;
        navMaxMidAgeSecs = navMaxMidAgeSecs_;
        emit ConfigSet();
    }

    function setCoreBridge(uint64 usdcCoreToken_, uint64 hypeCoreToken_, address refundTo_, uint128 maxRetryableFee_)
        external
        onlyOwner
    {
        usdcCoreToken = usdcCoreToken_;
        hypeCoreToken = hypeCoreToken_;
        bridgeRefundTo = refundTo_;
        maxRetryableFee = maxRetryableFee_;
        emit ConfigSet();
    }

    // ================================================================== CoreAccount calls

    /// @notice Checks a call the vault is about to send to its CoreAccount, by the caller's role
    ///         (0 operator, 1 guardian, 2 owner).
    ///         - Operator: bridge HYPE or USDC from HyperEVM into HyperCore (core perp or spot only).
    ///         - Guardian: also bridge out of HyperCore and back to Elysium (fixed refund address, capped fees),
    ///           and rotate the trading agent (capped fees).
    ///         - Owner: also migrate the shard key and renounce the CoreAccount's HyperEVM owner.
    ///         Everything else (`execute`, `executeBatch`, `setOwnerActionsEnabled`, ownership to anyone) is refused.
    /// @return movesFunds true when the call moves money between chains (the vault then opens transit).
    function checkDispatch(bytes calldata data, uint8 role, address usdcL1) external view returns (bool movesFunds) {
        if (data.length < 4) revert BadParam();
        bytes4 sel = bytes4(data[:4]);
        bytes calldata args = data[4:];
        if (sel == ICoreAccount.bridgeToCore.selector) {
            (address token, uint64 coreToken,, uint32 dex) = abi.decode(args, (address, uint64, uint256, uint32));
            _checkToken(token, coreToken, usdcL1);
            _checkDex(dex, sel);
            return true;
        }
        if (role == 0) revert DispatchNotAllowed(sel);
        if (sel == ICoreAccount.rotateAndSync.selector || sel == ICoreAccount.syncRotationToElysium.selector) {
            (uint256 sub, uint256 gasLimit, uint256 feePerGas) = abi.decode(args, (uint256, uint256, uint256));
            _checkFee(sub, gasLimit, feePerGas);
            return false;
        }
        if (sel == ICoreAccount.bridgeFromCore.selector) {
            (uint64 coreToken,, uint32 dex) = abi.decode(args, (uint64, uint64, uint32));
            if (coreToken != usdcCoreToken && coreToken != hypeCoreToken) revert DispatchNotAllowed(sel);
            _checkDex(dex, sel);
            return true;
        }
        if (sel == ICoreAccount.bridgeToElysium.selector) {
            (address token, address refundTo,, uint256 sub, uint256 gasLimit, uint256 feePerGas) =
                abi.decode(args, (address, address, uint256, uint256, uint256, uint256));
            if (token != usdcL1 && token != NATIVE) revert DispatchNotAllowed(sel);
            if (token != NATIVE && refundTo != bridgeRefundTo) revert DispatchNotAllowed(sel);
            _checkFee(sub, gasLimit, feePerGas);
            return true;
        }
        if (role == 2) {
            if (sel == ICoreAccount.updateShardParent.selector) return false;
            if (sel == bytes4(keccak256("renounceOwnership()"))) return false;
            if (sel == bytes4(keccak256("transferOwnership(address)")) && abi.decode(args, (address)) == address(0)) {
                return false;
            }
        }
        revert DispatchNotAllowed(sel);
    }

    /// @dev Only the HyperCore balances NAV reads: the core perp dex (0) or spot (type(uint32).max).
    function _checkDex(uint32 dex, bytes4 sel) internal pure {
        if (dex != 0 && dex != type(uint32).max) revert DispatchNotAllowed(sel);
    }

    function _checkFee(uint256 sub, uint256 gasLimit, uint256 feePerGas) internal view {
        if (sub + gasLimit * feePerGas > maxRetryableFee) revert DispatchNotAllowed(bytes4(0));
    }

    function _checkToken(address token, uint64 coreToken, address usdcL1) internal view {
        if (token == usdcL1 ? coreToken != usdcCoreToken : (token != NATIVE || coreToken != hypeCoreToken)) {
            revert DispatchNotAllowed(ICoreAccount.bridgeToCore.selector);
        }
    }

    /// @notice HyperCore reads NAV needs per transaction (conservative count; Elysium allows 32).
    function navReads() public view returns (uint256 n) {
        for (uint256 i; i < _assets.length; ++i) {
            T.AssetCfg storage a = _assets[i];
            if (a.ref == T.Ref.PERP) n += 2;
            else if (a.ref == T.Ref.SPOT) n += 3;
            else if (a.navMarketId != 0) n += 3; // quote currency price (up to 3)
        }
        n += _perpDexes.length;
        for (uint256 i; i < _coreSpots.length; ++i) {
            T.Ref r = _coreSpots[i].ref;
            n += 1 + (r == T.Ref.PERP ? 2 : r == T.Ref.SPOT ? 3 : 0);
        }
    }

    function _checkReads() internal view {
        uint256 n = navReads();
        if (n > 26) revert TooManyReads(n); // leaves room for the hedge or quote reads in the same tx
    }

    function setRole(bytes32 role, address account) external onlyOwner {
        // (the guardian can also stop quoting through setQuotingPaused)
        if (role == "quoter") quoter = account;
        else if (role == "guardian") guardian = account;
        else revert BadParam();
        emit RoleSet(role, account);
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

    function marketsCount() external view returns (uint256) {
        return _markets.length;
    }

    function getMarket(uint256 id) external view returns (T.Market memory) {
        return _market(id);
    }

    function marketTokens(uint256 id) external view returns (address base, address quote, bool active) {
        T.Market storage m = _market(id);
        return (m.base, m.quote, m.active);
    }

    function assetsCount() external view returns (uint256) {
        return _assets.length;
    }

    function getAsset(uint256 i) external view returns (T.AssetCfg memory) {
        return _assets[i];
    }

    /// @notice Inventory limits for `token` (reverts if not listed).
    function assetLimits(address token) external view returns (uint128 maxHold, uint128 reserve) {
        uint256 ip1 = assetIndexPlusOne[token];
        if (ip1 == 0) revert BadParam();
        T.AssetCfg storage a = _assets[ip1 - 1];
        return (a.maxHold, a.reserve);
    }

    function getCoreSpots() external view returns (T.CoreSpot[] memory, uint32[] memory) {
        return (_coreSpots, _perpDexes);
    }

    /// @notice HyperCore reference price (quote raw per base raw, 1e18). Reads HyperCore.
    function refPrice(uint256 marketId) external view returns (uint256) {
        T.Market storage m = _market(marketId);
        if (m.baseRef == T.Ref.NONE) return 0;
        return _refX18(m);
    }

    // ================================================================== internals

    function _market(uint256 id) internal view returns (T.Market storage m) {
        if (id == 0 || id >= _markets.length) revert BadParam();
        m = _markets[id];
    }

    function _usdPx1e8(T.Ref r, uint32 idx) internal view returns (uint256) {
        if (r == T.Ref.PERP) return ElysiumTokenLib.markPx1e8(idx);
        if (r == T.Ref.SPOT) return ElysiumTokenLib.spotPx1e8(idx);
        return 1e8;
    }

    function _quoteUsd1e8(T.Market storage m) internal view returns (uint256) {
        return m.quoteRef == T.Ref.NONE ? 1e8 : _usdPx1e8(m.quoteRef, m.quoteRefIndex);
    }

    /// @dev ref = baseUsd * 10^quoteDec * 1e18 / (quoteUsd * 10^baseDec)
    function _refX18(T.Market storage m) internal view returns (uint256) {
        uint256 baseUsd = _usdPx1e8(m.baseRef, m.baseRefIndex);
        uint256 quoteUsd = _quoteUsd1e8(m);
        if (baseUsd == 0 || quoteUsd == 0) revert BadParam();
        return FixedPointMathLib.fullMulDiv(baseUsd * 10 ** uint256(m.quoteDec), 1e18, quoteUsd * 10 ** uint256(m.baseDec));
    }

    /// @dev USDC units (1e6) of `amount` (10^dec) at `usd1e8`.
    function _usdValue(uint256 amount, uint8 dec, uint256 usd1e8) internal pure returns (uint256) {
        return FixedPointMathLib.fullMulDiv(amount, usd1e8, 10 ** (uint256(dec) + 2));
    }

}
