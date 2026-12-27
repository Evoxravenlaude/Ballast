// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {ElysiumCoreLinked} from "elysium-lib/contracts/ElysiumCoreLinked.sol";
import {EL1Read} from "elysium-lib/libraries/EL1Read.sol";
import {ElysiumTokenLib} from "elysium-lib/libraries/ElysiumTokenLib.sol";
import {EL1Actions} from "elysium-lib/libraries/el1write/EL1Actions.sol";
import {EL1Write} from "elysium-lib/libraries/el1write/EL1Write.sol";
import {ERC20} from "solady/tokens/ERC20.sol";
import {SafeTransferLib} from "solady/utils/SafeTransferLib.sol";
import {ReentrancyGuard} from "solady/utils/ReentrancyGuard.sol";
import {FixedPointMathLib} from "solady/utils/FixedPointMathLib.sol";
import {IL2GatewayRouterWithdraw, IArbSysWithdraw, IBallastHookClaims} from "./interfaces/IBallastVault.sol";
import {BallastBook} from "./BallastBook.sol";
import {BallastHedger} from "./BallastHedger.sol";
import {BallastTypes as T} from "./BallastTypes.sol";

/// @title BallastVault
/// @notice A hedged market-making vault on Elysium. Depositors put in USDC and get shares. The vault quotes
///         pairs on Elysium from its own inventory, and hedges what it holds with perps on HyperCore, through a
///         HyperCore account that this contract owns (paired `CoreAccount` on HyperEVM, Kinetiq's `elysium-lib`).
///         This contract holds the funds and the shares. Its `BallastBook` holds the rules, quotes and prices.
///
/// @dev Design rules (see docs/DESIGN.md):
///      1. Swaps never read HyperCore. A transaction can only read HyperCore if it declares the reads in an
///         EIP-2930 access list, and routers do not do that. So the quoter posts quotes in its own transactions,
///         and the book checks each quote against live HyperCore prices before storing it.
///      2. For markets with a HyperCore reference price, a stored bid is never above `ref * (1 - minEdge)` and a
///         stored ask is never below `ref * (1 + minEdge)`.
///      3. Markets with no HyperCore price (long-tail tokens) are bounded by a per-post price step, inventory caps
///         and a cap on how much quote currency the vault may have paid out net for the token.
///      4. Deposits and withdrawals queue and settle at a NAV read from HyperCore in the settler's transaction.
///         Settlement stops while funds are moving between Elysium and HyperCore (`transitOpen`).
///      5. No function sends vault funds to an arbitrary address. Funds leave only to traders (swaps), withdrawers
///         (settle), the treasury (its fee share), and the vault's own HyperCore account.
contract BallastVault is ElysiumCoreLinked, ERC20, ReentrancyGuard {
    using SafeTransferLib for address;

    // ------------------------------------------------------------------ constants

    uint256 internal constant BPS = 10_000;
    address internal constant NATIVE = address(0);
    /// @dev Virtual shares/asset (OpenZeppelin-style offset). USDC has 6 decimals, shares 18.
    uint256 internal constant VIRTUAL_SHARES = 1e12;
    uint256 internal constant VIRTUAL_ASSETS = 1;
    uint256 internal constant MAX_TREASURY_SHARE_BPS = 5_000;
    uint64 internal constant SETTLE_CORE_AGE_MS = 5_000;

    struct DepositReq {
        address user;
        uint64 requestedAt;
        uint128 assets;
    }

    struct WithdrawReq {
        address user;
        uint64 requestedAt;
        uint128 shares;
    }

    // ------------------------------------------------------------------ immutables

    address public immutable USDC;
    /// @notice USDC's token address on HyperEVM (for Elysium -> HyperEVM gateway withdrawals).
    address public immutable USDC_L1;
    address public immutable L2_GATEWAY_ROUTER;
    BallastBook public immutable book;
    BallastHedger public immutable hedger;

    // ------------------------------------------------------------------ roles

    address public owner; // timelock
    address public pendingOwner;
    address public guardian; // can pause swaps and deposits
    address public operator; // margin moves, transit
    address public treasury;
    address public hook; // Uniswap v4 hook allowed to call `hookFill`

    // ------------------------------------------------------------------ state

    bool public swapsPaused;
    bool public depositsPaused;
    bool public transitOpen;
    uint64 public transitOpenedAt;

    uint16 public treasuryShareBps;
    uint128 public tvlCap; // USDC units (6 decimals)
    uint128 public userCap; // USDC units
    uint128 public minRequest;
    /// @notice A request can be cancelled only this long after it was made, so nobody holds a free option on NAV.
    uint32 public cancelDelaySecs = 1 days;
    /// @notice USDC owed to withdrawers whose payout transfer failed (e.g. a blocked address). Not part of NAV.
    uint256 public owedUsdc;
    mapping(address => uint256) public owedUsdcOf;
    /// @notice NAV per share when transit opened; `closeTransit` needs it back within `transitTolBps` (or the guardian).
    uint256 public navAtTransitOpen;
    /// @notice HYPE sent toward HyperCore in the open transit; still hedged as the vault's exposure.
    uint256 public transitHype;
    uint16 public transitTolBps = 25;
    /// @notice `settle` refuses to run if the share price is more than this away from the anchor.
    uint16 public maxPpsMoveBps = 300;
    /// @notice Share-price anchor for the circuit breaker: rolls forward at most once a day, or by the guardian.
    uint256 public ppsAnchorX18;
    uint64 public ppsAnchorAt;
    /// @notice Settlement stop the guardian can set and lift (separate from the deposit pause).
    bool public settlePaused;

    DepositReq[] public depositQueue;
    WithdrawReq[] public withdrawQueue;
    uint256 public depositHead;
    uint256 public withdrawHead;
    uint256 public pendingDepositAssets;
    uint256 public pendingWithdrawShares;
    mapping(address => uint256) public pendingDepositOf;
    mapping(address => uint256) public pendingWithdrawSharesOf;

    uint256 public lastNav; // USDC units, at last settle
    uint256 public lastPpsX18; // USDC units per share, 1e18-scaled, at last settle
    uint64 public lastSettleMs;

    // ------------------------------------------------------------------ events

    event Fill(
        uint256 indexed marketId,
        address indexed trader,
        bool sellBase,
        uint256 amountIn,
        uint256 amountOut,
        uint256 fee,
        bool viaHook
    );
    event DepositRequested(uint256 indexed id, address indexed user, uint256 assets);
    event DepositCancelled(uint256 indexed id, address indexed user, uint256 assets);
    event DepositSettled(uint256 indexed id, address indexed user, uint256 assets, uint256 shares);
    event WithdrawRequested(uint256 indexed id, address indexed user, uint256 shares);
    event WithdrawCancelled(uint256 indexed id, address indexed user, uint256 shares);
    event WithdrawSettled(uint256 indexed id, address indexed user, uint256 shares, uint256 assets);
    event Settled(uint256 nav, uint256 supply, uint256 ppsX18, uint256 deposits, uint256 withdrawals);
    event HedgeOrder(
        uint256 indexed hedgeId, bytes32 intentId, bool isBuy, uint64 sz1e8, uint64 px1e8, int256 target1e8, int256 current1e8
    );
    event CoreAction(bytes32 indexed intentId, uint24 actionId);
    event TransitOpened(address by);
    event TransitClosed(address by);
    event SentToCore(address token, uint256 amount);
    event CoreDispatch(bytes4 selector, uint256 withdrawalId);
    event RoleSet(bytes32 role, address account);
    event Paused(bool swaps, bool deposits);
    event LimitsSet(uint128 tvlCap, uint128 userCap, uint128 minRequest, uint32 cancelDelaySecs);
    event GuardsSet(uint16 transitTolBps, uint16 maxPpsMoveBps, uint256 lastPpsX18);
    event PayoutOwed(address indexed user, uint256 assets);
    event OwedClaimed(address indexed user, address to, uint256 assets);
    event OwnershipTransferStarted(address indexed from, address indexed to);
    event OwnershipTransferred(address indexed from, address indexed to);

    // ------------------------------------------------------------------ errors

    error NotAuthorized();
    error ZeroAddress();
    error BadParam();
    error SwapsPaused();
    error DepositsPaused();
    error InventoryCap();
    error InsufficientLiquidity();
    error Slippage();
    error WrongValue();
    error CapExceeded();
    error BelowMinimum();
    error NotRequester();
    error AlreadyProcessed();
    error TransitIsOpen();
    error TransitNotOpen();
    error HookMismatch();
    error BookMismatch();
    error TooEarly();
    error TransitShort(uint256 navPerShare, uint256 atOpen);
    error PpsMoved(uint256 pps, uint256 lastPps);
    error LowGas();
    error SettlePaused();

    // ------------------------------------------------------------------ modifiers

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotAuthorized();
        _;
    }

    modifier onlyOperator() {
        if (msg.sender != operator) revert NotAuthorized();
        _;
    }

    // ------------------------------------------------------------------ construction

    /// @param owner_ Timelock that controls configuration (never `msg.sender` under CREATE3).
    /// @param book_ The vault's `BallastBook`, deployed first with this vault's predicted address.
    /// @param hedger_ The vault's `BallastHedger`, deployed the same way.
    /// @param usdc_ USDC on Elysium (6 decimals).
    /// @param usdcL1_ The same USDC's address on HyperEVM.
    /// @param l2GatewayRouter_ Elysium's Arbitrum gateway router (ERC-20 withdrawals to HyperEVM).
    /// @param epoch_ Initial enclave key epoch.
    /// @param accountFactory_ Elysium `ElysiumAccountFactory` for same-address deployment, or 0.
    /// @param coreAccount_ Separate-address `CoreAccount`, or 0 (same-address or link later).
    constructor(
        address owner_,
        BallastBook book_,
        BallastHedger hedger_,
        address usdc_,
        address usdcL1_,
        address l2GatewayRouter_,
        uint32 epoch_,
        address accountFactory_,
        address coreAccount_
    ) {
        if (owner_ == address(0) || usdc_ == address(0)) revert ZeroAddress();
        if (address(book_).code.length == 0 || book_.vault() != address(this)) revert BookMismatch();
        if (address(hedger_).code.length == 0 || hedger_.vault() != address(this) || hedger_.book() != book_) {
            revert BookMismatch();
        }
        hedger = hedger_;
        owner = owner_;
        book = book_;
        USDC = usdc_;
        USDC_L1 = usdcL1_;
        L2_GATEWAY_ROUTER = l2GatewayRouter_;
        lastPpsX18 = 1e6; // 1 USDC unit per 1e18 share units before the first settle (6 vs 18 decimals)
        if (accountFactory_ != address(0)) {
            _initCoreLink(epoch_, address(this), accountFactory_);
        } else if (coreAccount_ != address(0)) {
            _initCoreLink(epoch_, coreAccount_, address(0));
        }
    }

    function name() public pure override returns (string memory) {
        return "Ballast Vault Share";
    }

    function symbol() public pure override returns (string memory) {
        return "BLST";
    }

    /// @dev No standing Permit2 allowance for shares.
    function _givePermit2InfiniteAllowance() internal pure override returns (bool) {
        return false;
    }

    // ================================================================== swaps

    /// @notice Direct swap against the vault's quote.
    /// @param sellBase true = trader sells base for quote (hits the bid); false = trader buys base (lifts the ask).
    function swap(uint256 marketId, bool sellBase, uint256 amountIn, uint256 minOut, address to)
        external
        payable
        nonReentrant
        returns (uint256 amountOut)
    {
        if (to == address(0)) revert ZeroAddress();
        if (swapsPaused) revert SwapsPaused();
        (address base, address quote,) = book.marketTokens(marketId);
        address tin = sellBase ? base : quote;
        if (tin == NATIVE) {
            if (msg.value != amountIn) revert WrongValue();
        } else {
            if (msg.value != 0) revert WrongValue();
            uint256 before = _balance(tin);
            tin.safeTransferFrom(msg.sender, address(this), amountIn);
            if (_balance(tin) - before != amountIn) revert WrongValue(); // no fee-on-transfer tokens
        }
        uint256 fee;
        address tout;
        (, amountOut, fee, tout) = _fill(marketId, sellBase, true, amountIn, false);
        if (amountOut < minOut) revert Slippage();
        _send(tout, to, amountOut);
        _payTreasury(tin, fee);
        emit Fill(marketId, msg.sender, sellBase, amountIn, amountOut, fee, false);
    }

    /// @notice Quote a fill without changing state. `exactIn`: `amount` is the input; else it is the output.
    function previewFill(uint256 marketId, bool sellBase, bool exactIn, uint256 amount)
        external
        view
        returns (uint256 amountIn, uint256 amountOut)
    {
        if (swapsPaused) revert SwapsPaused();
        (amountIn, amountOut,) = book.price(marketId, sellBase, exactIn, amount);
    }

    /// @notice Called by the registered Uniswap v4 hook inside a PoolManager swap. The hook has already sent
    ///         `expectedIn` of the input token to this contract (ERC-20 transfer, or as `msg.value` for HYPE),
    ///         or, when `deferred`, holds a PoolManager claim for it that `BallastHook.sweep` pays in later.
    function hookFill(
        uint256 marketId,
        bool sellBase,
        bool exactIn,
        uint256 amount,
        uint256 expectedIn,
        uint256 expectedOut,
        bool deferred
    ) external payable nonReentrant returns (uint256 amountIn, uint256 amountOut) {
        if (msg.sender != hook || hook == address(0)) revert NotAuthorized();
        if (swapsPaused) revert SwapsPaused();
        uint256 fee;
        address tout;
        (amountIn, amountOut, fee, tout) = _fill(marketId, sellBase, exactIn, amount, deferred);
        if (amountIn != expectedIn || amountOut != expectedOut) revert HookMismatch();
        (address base, address quote,) = book.marketTokens(marketId);
        address tin = sellBase ? base : quote;
        if (tin == NATIVE && !deferred) {
            if (msg.value != amountIn) revert WrongValue();
        } else if (msg.value != 0) {
            revert WrongValue();
        }
        _send(tout, msg.sender, amountOut);
        if (!deferred) _payTreasury(tin, fee); // a deferred fee stays in the vault
        emit Fill(marketId, tx.origin, sellBase, amountIn, amountOut, fee, true);
    }

    /// @dev Records the fill in the book, then checks inventory. Input has already arrived.
    function _fill(uint256 marketId, bool sellBase, bool exactIn, uint256 amount, bool deferred)
        internal
        returns (uint256 amountIn, uint256 amountOut, uint256 fee, address tout)
    {
        address tin;
        (amountIn, amountOut, fee, tin, tout) = book.recordFill(marketId, sellBase, exactIn, amount);
        uint256 outBal = _balance(tout);
        if (tout == USDC) {
            uint256 locked = _usdcNotNav();
            outBal = outBal > locked ? outBal - locked : 0;
        }
        (, uint128 outReserve) = book.assetLimits(tout);
        if (outBal < amountOut + outReserve) revert InsufficientLiquidity();
        (uint128 inMaxHold,) = book.assetLimits(tin);
        if (inMaxHold != 0 && _balance(tin) + (deferred ? amountIn : 0) > inMaxHold) revert InventoryCap();
    }

    function _payTreasury(address token, uint256 fee) internal {
        uint256 cut = fee * treasuryShareBps / BPS;
        if (cut != 0 && treasury != address(0)) _send(token, treasury, cut);
    }

    // ================================================================== deposits & withdrawals

    function requestDeposit(uint256 assets) external nonReentrant returns (uint256 id) {
        if (depositsPaused) revert DepositsPaused();
        if (assets < minRequest || assets == 0 || assets > type(uint128).max) revert BelowMinimum();
        uint256 userValue = pendingDepositOf[msg.sender] + assets + _sharesToAssetsAtLast(balanceOf(msg.sender));
        if (userCap != 0 && userValue > userCap) revert CapExceeded();
        if (tvlCap != 0 && lastNav + pendingDepositAssets + assets > tvlCap) revert CapExceeded();
        USDC.safeTransferFrom(msg.sender, address(this), assets);
        id = depositQueue.length;
        depositQueue.push(DepositReq(msg.sender, uint64(block.timestamp), uint128(assets)));
        pendingDepositAssets += assets;
        pendingDepositOf[msg.sender] += assets;
        emit DepositRequested(id, msg.sender, assets);
    }

    function cancelDeposit(uint256 id) external nonReentrant {
        DepositReq storage r = depositQueue[id];
        if (r.user != msg.sender) revert NotRequester();
        uint256 a = r.assets;
        if (a == 0 || id < depositHead) revert AlreadyProcessed();
        if (block.timestamp < uint256(r.requestedAt) + cancelDelaySecs) revert TooEarly();
        r.assets = 0;
        pendingDepositAssets -= a;
        pendingDepositOf[msg.sender] -= a;
        USDC.safeTransfer(msg.sender, a);
        emit DepositCancelled(id, msg.sender, a);
    }

    function requestWithdraw(uint256 shares) external nonReentrant returns (uint256 id) {
        if (shares == 0 || shares > type(uint128).max) revert BelowMinimum();
        uint256 v = _sharesToAssetsAtLast(shares);
        // Minimum size; a whole balance may be smaller, but not dust.
        if (v < minRequest && (shares != balanceOf(msg.sender) || v < 1e6)) revert BelowMinimum(); // dust under 1 USDC
        _transfer(msg.sender, address(this), shares);
        id = withdrawQueue.length;
        withdrawQueue.push(WithdrawReq(msg.sender, uint64(block.timestamp), uint128(shares)));
        pendingWithdrawShares += shares;
        pendingWithdrawSharesOf[msg.sender] += shares;
        emit WithdrawRequested(id, msg.sender, shares);
    }

    function cancelWithdraw(uint256 id) external nonReentrant {
        WithdrawReq storage r = withdrawQueue[id];
        if (r.user != msg.sender) revert NotRequester();
        uint256 s = r.shares;
        if (s == 0 || id < withdrawHead) revert AlreadyProcessed();
        if (block.timestamp < uint256(r.requestedAt) + cancelDelaySecs) revert TooEarly();
        r.shares = 0;
        pendingWithdrawShares -= s;
        pendingWithdrawSharesOf[msg.sender] -= s;
        _transfer(address(this), msg.sender, s);
        emit WithdrawCancelled(id, msg.sender, s);
    }

    /// @notice Settles queued deposits, then queued withdrawals, at NAV read from HyperCore now.
    ///         Anyone may call. Needs an EIP-2930 access list for the NAV reads.
    function settle(uint256 maxItems) external nonReentrant returns (uint256 deposits, uint256 withdrawals) {
        if (transitOpen) revert TransitIsOpen();
        if (settlePaused) revert SettlePaused();
        _sweep();
        EL1Read.requireLive(SETTLE_CORE_AGE_MS);
        // navNow: cautious value, paid to withdrawals. navUp: stock at mid with no markdown, charged to deposits,
        // so nobody can buy shares below what the vault can sell its stock for. The breaker watches navUp: a
        // markdown on new stock is not a move in value.
        (uint256 navNow, uint256 navUp) = _navs();
        uint256 supply = totalSupply();
        uint256 pps0 = _checkPps(navUp, supply);
        navUp -= navNow;
        uint256 processed;

        uint256 head = depositHead;
        uint256 len = depositQueue.length;
        while (head < len && processed < maxItems) {
            DepositReq storage r = depositQueue[head];
            uint256 a = r.assets;
            if (a != 0) {
                uint256 sh = FixedPointMathLib.fullMulDiv(a, supply + VIRTUAL_SHARES, navNow + navUp + VIRTUAL_ASSETS);
                r.assets = 0;
                pendingDepositAssets -= a;
                pendingDepositOf[r.user] -= a;
                _mint(r.user, sh);
                navNow += a;
                supply += sh;
                emit DepositSettled(head, r.user, a, sh);
                ++deposits;
            }
            ++head;
            ++processed;
        }
        depositHead = head;

        head = withdrawHead;
        len = withdrawQueue.length;
        while (head < len && processed < maxItems) {
            WithdrawReq storage r = withdrawQueue[head];
            uint256 s = r.shares;
            if (s != 0) {
                uint256 a = FixedPointMathLib.fullMulDiv(s, navNow + VIRTUAL_ASSETS, supply + VIRTUAL_SHARES);
                uint256 free = _freeUsdc();
                if (a > free) break; // wait for USDC; keeper frees liquidity
                r.shares = 0;
                pendingWithdrawShares -= s;
                pendingWithdrawSharesOf[r.user] -= s;
                _burn(address(this), s);
                _payout(r.user, a);
                navNow -= a;
                supply -= s;
                emit WithdrawSettled(head, r.user, s, a);
                ++withdrawals;
            }
            ++head;
            ++processed;
        }
        withdrawHead = head;

        if (supply != 0) {
            // Withdrawals leave their markdown behind, which lifts everyone else a little. That is not a price move,
            // so the breaker's anchor moves with it.
            unchecked {
                ppsAnchorX18 += FixedPointMathLib.fullMulDiv(navNow + navUp, 1e18, supply) - pps0;
            }
        }
        lastNav = navNow;
        lastPpsX18 = supply == 0 ? 1e6 : FixedPointMathLib.fullMulDiv(navNow, 1e18, supply);
        lastSettleMs = EL1Read.blockTimeMs();
        emit Settled(navNow, supply, lastPpsX18, deposits, withdrawals);
    }

    function _freeUsdc() internal view returns (uint256) {
        uint256 bal = USDC.balanceOf(address(this));
        (, uint128 reserve) = book.assetLimits(USDC);
        uint256 locked = pendingDepositAssets + owedUsdc + reserve;
        return bal > locked ? bal - locked : 0;
    }

    function _sharesToAssetsAtLast(uint256 shares) internal view returns (uint256) {
        if (shares == 0) return 0;
        return FixedPointMathLib.fullMulDiv(shares, lastPpsX18, 1e18);
    }

    // ================================================================== NAV

    /// @notice Net asset value in USDC units: Elysium balances + HyperCore perp account value(s) + HyperCore
    ///         spot balances, all at HyperCore prices. Excludes USDC waiting in the deposit queue.
    ///         Reads HyperCore: an `eth_call` near the chain head works without an access list.
    function nav() public view returns (uint256) {
        return book.nav(coreAccount(), _usdcNotNav(), USDC);
    }

    // ================================================================== hedging

    /// @notice Sends one IOC perp order toward the hedge target. Anyone may call; needs an EIP-2930 access list
    ///         for the HyperCore reads. A cooldown and a HyperCore-height gap make sure the previous order is
    ///         visible in the position before the next one goes out.
    function rebalanceHedge(uint256 hedgeId) external nonReentrant returns (bytes32 intentId) {
        T.HedgePlan memory p = hedger.hedgeOrder(hedgeId, coreAccount(), _usdcNotNav(), USDC, transitHype);
        intentId = EL1Write.CANONICAL.emitIntent(p.action);
        hedger.markHedged(hedgeId, p.nowMs, p.coreHeight, p.epoch);
        emit HedgeOrder(hedgeId, intentId, p.isBuy, p.sz1e8, p.px1e8, p.target1e8, p.current1e8);
    }

    // ================================================================== operator: margin and transit

    /// @notice Moves USD between the vault's HyperCore spot and perp balances (same account).
    function moveCoreUsd(uint64 usd1e6, bool toPerp) external onlyOperator returns (bytes32 intentId) {
        intentId = EL1Write.CANONICAL.emitIntent(EL1Actions.usdClassTransfer(usd1e6, toPerp));
        emit CoreAction(intentId, EL1Actions.USD_CLASS_TRANSFER);
    }

    /// @notice Starts a cross-chain move. Settlement stops until `closeTransit`, so NAV never misses money in flight.
    ///         Records NAV (reads HyperCore: send with an access list).
    function openTransit() external {
        if (msg.sender != operator && msg.sender != guardian) revert NotAuthorized();
        if (transitOpen) revert TransitIsOpen();
        _openTransit(msg.sender == operator);
    }

    /// @dev `snapshot` (operator moves) records NAV so the operator can close once it is whole. Moves by the
    ///      guardian or owner leave no snapshot, so only they can close.
    function _openTransit(bool snapshot) internal {
        if (!transitOpen) {
            transitOpen = true;
            uint256 at = type(uint256).max;
            if (snapshot) {
                _sweep(); // claims owed by the hook are part of NAV
                at = _navPerShare();
                // Moves less than a day apart keep the higher baseline, so many small shortfalls cannot add up.
                if (block.timestamp < uint256(transitOpenedAt) + 1 days && navAtTransitOpen > at) at = navAtTransitOpen;
            }
            navAtTransitOpen = at;
            transitOpenedAt = uint64(block.timestamp);
            emit TransitOpened(msg.sender);
        } else if (!snapshot) {
            navAtTransitOpen = type(uint256).max;
        }
    }

    /// @notice Ends a cross-chain move. The operator can close only once NAV is back within `transitTolBps` of
    ///         NAV at opening (so money still in flight cannot be left out of NAV); the guardian can always close.
    function closeTransit() external {
        if (!transitOpen) revert TransitNotOpen();
        if (msg.sender != guardian && msg.sender != owner) {
            if (msg.sender != operator) revert NotAuthorized();
            _sweep();
            uint256 n = _navPerShare();
            uint256 at = navAtTransitOpen;
            if (at == type(uint256).max || n * BPS < at * (BPS - transitTolBps)) revert TransitShort(n, at);
        } else {
            navAtTransitOpen = 0; // the guardian accepted today's NAV: start afresh
        }
        transitOpen = false;
        transitHype = 0;
        emit TransitClosed(msg.sender);
    }

    /// @notice Withdraws USDC from Elysium to this vault's own CoreAccount on HyperEVM (then `bridgeToCore`).
    ///         Opens transit if needed (reads HyperCore: send with an access list).
    function sendUsdcToCore(uint256 amount) external onlyOperator nonReentrant {
        if (amount > _freeUsdc()) revert InsufficientLiquidity();
        _openTransit(true);
        address core = coreAccount();
        if (core == address(0) || L2_GATEWAY_ROUTER == address(0)) revert ZeroAddress();
        IL2GatewayRouterWithdraw(L2_GATEWAY_ROUTER).outboundTransfer(USDC_L1, core, amount, "");
        emit SentToCore(USDC, amount);
    }

    /// @notice Withdraws native HYPE from Elysium to this vault's own CoreAccount on HyperEVM.
    function sendHypeToCore(uint256 amount) external onlyOperator nonReentrant {
        (, uint128 reserve) = book.assetLimits(NATIVE);
        if (address(this).balance < amount + reserve) revert InsufficientLiquidity();
        _openTransit(true);
        transitHype += amount;
        address core = coreAccount();
        if (core == address(0)) revert ZeroAddress();
        IArbSysWithdraw(ARB_SYS).withdrawEth{value: amount}(core);
        emit SentToCore(NATIVE, amount);
    }

    // ================================================================== owner (timelock)

    /// @notice Sends an Outbox call to the vault's CoreAccount, after `BallastBook.checkDispatch` checks it:
    ///         agent rotation and bridging HYPE or USDC between the vault's own accounts (owner or operator,
    ///         capped fees); shard-key migration and renouncing the HyperEVM owner (owner only). Bridging opens
    ///         transit, so NAV never misses money in flight.
    function dispatchToCore(bytes calldata callData) external payable nonReentrant returns (uint256 withdrawalId) {
        uint8 role = msg.sender == owner ? 2 : msg.sender == guardian ? 1 : 0;
        if (role == 0 && msg.sender != operator) revert NotAuthorized();
        if (book.checkDispatch(callData, role, USDC_L1)) _openTransit(role == 0);
        withdrawalId = _sendToCoreAccount(callData, msg.value);
        emit CoreDispatch(bytes4(callData[:4]), withdrawalId);
    }

    /// @notice Links a separate-address CoreAccount (only if none is linked yet).
    function linkCoreAccount(uint32 epoch_, address coreAccount_) external onlyOwner {
        if (coreAccount() != address(0)) revert BadParam();
        _initCoreLink(epoch_, coreAccount_, address(0));
    }

    function revokeAgent(address agent) external onlyOwner {
        _revokeAgent(agent);
    }

    /// @notice Sets HyperCore leverage for a hedge perp (cross margin recommended).
    function setCoreLeverage(uint32 perp, bool isCross, uint32 leverage) external onlyOwner returns (bytes32 intentId) {
        if (leverage == 0 || leverage > 10) revert BadParam();
        intentId = EL1Write.CANONICAL.emitIntent(
            EL1Actions.updateLeverage(ElysiumTokenLib.perpAsset(perp), isCross, leverage)
        );
        emit CoreAction(intentId, EL1Actions.UPDATE_LEVERAGE);
    }

    function setLimits(uint128 tvlCap_, uint128 userCap_, uint128 minRequest_, uint32 cancelDelaySecs_)
        external
        onlyOwner
    {
        if (cancelDelaySecs_ > 7 days) revert BadParam();
        tvlCap = tvlCap_;
        userCap = userCap_;
        minRequest = minRequest_;
        cancelDelaySecs = cancelDelaySecs_;
        emit LimitsSet(tvlCap_, userCap_, minRequest_, cancelDelaySecs_);
    }

    function setGuards(uint16 transitTolBps_, uint16 maxPpsMoveBps_) external onlyOwner {
        if (transitTolBps_ > 2_000 || maxPpsMoveBps_ == 0 || maxPpsMoveBps_ > 5_000) revert BadParam();
        transitTolBps = transitTolBps_;
        maxPpsMoveBps = maxPpsMoveBps_;
        emit GuardsSet(transitTolBps_, maxPpsMoveBps_, lastPpsX18);
    }

    /// @notice After checking why the share price moved (a long pause, a real loss), the guardian or owner sets
    ///         the anchor to the price they checked (USDC units per 1e18 shares, scaled 1e18). Reads no HyperCore
    ///         data, so a multisig can send it; a wrong value only keeps settlement stopped.
    function resetPpsAnchor(uint256 ppsX18) external {
        if (msg.sender != guardian && msg.sender != owner) revert NotAuthorized();
        ppsAnchorX18 = ppsX18;
        ppsAnchorAt = uint64(block.timestamp);
        emit GuardsSet(transitTolBps, maxPpsMoveBps, ppsX18);
    }

    function setSettlePaused(bool p) external {
        if (msg.sender != guardian && msg.sender != owner) revert NotAuthorized();
        settlePaused = p;
    }

    /// @notice Pays out USDC that a failed withdrawal transfer left owed, to an address the withdrawer picks.
    function claimOwed(address to) external nonReentrant {
        uint256 a = owedUsdcOf[msg.sender];
        if (a == 0 || to == address(0)) revert BadParam();
        owedUsdcOf[msg.sender] = 0;
        owedUsdc -= a;
        USDC.safeTransfer(to, a);
        emit OwedClaimed(msg.sender, to, a);
    }

    function setTreasury(address treasury_, uint16 shareBps) external onlyOwner {
        if (shareBps > MAX_TREASURY_SHARE_BPS) revert BadParam();
        treasury = treasury_;
        treasuryShareBps = shareBps;
        emit RoleSet("treasury", treasury_);
    }

    function setRole(bytes32 role, address account) external onlyOwner {
        if (role == "guardian") guardian = account;
        else if (role == "operator") operator = account;
        else if (role == "hook") {
            // A hook is set once to a contract wired to this vault; changing it means clearing it first.
            if (account != address(0) && (hook != address(0) || IBallastHookClaims(account).vault() != address(this))) {
                revert BadParam();
            }
            hook = account;
        }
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

    /// @notice Guardian or owner can pause; only the owner can unpause.
    function pause(bool swaps, bool deposits) external {
        bool isOwner = msg.sender == owner;
        if (!isOwner && msg.sender != guardian) revert NotAuthorized();
        if (!isOwner && ((!swaps && swapsPaused) || (!deposits && depositsPaused))) revert NotAuthorized();
        swapsPaused = swaps;
        depositsPaused = deposits;
        emit Paused(swaps, deposits);
    }

    // ================================================================== views

    function queueLengths() external view returns (uint256 depLen, uint256 depHead, uint256 wdLen, uint256 wdHead) {
        return (depositQueue.length, depositHead, withdrawQueue.length, withdrawHead);
    }

    // ================================================================== internals

    /// @dev Circuit breaker: NAV per share must be within `maxPpsMoveBps` of the anchor. The anchor rolls to the
    ///      current price at most once a day (so small steps cannot add up faster than that), or by the guardian.
    function _checkPps(uint256 navNow, uint256 supply) internal returns (uint256 pps) {
        if (supply < VIRTUAL_SHARES) {
            ppsAnchorX18 = 0;
            return 0;
        }
        pps = FixedPointMathLib.fullMulDiv(navNow, 1e18, supply);
        uint256 a = ppsAnchorX18;
        if (a == 0) a = lastPpsX18;
        uint256 diff = pps > a ? pps - a : a - pps;
        if (diff * BPS > a * maxPpsMoveBps) revert PpsMoved(pps, a);
        if (ppsAnchorX18 == 0 || block.timestamp >= uint256(ppsAnchorAt) + 1 days) {
            ppsAnchorX18 = pps;
            ppsAnchorAt = uint64(block.timestamp);
        }
    }

    /// @notice USDC held by the vault that is not NAV: queued deposits and payouts owed to withdrawers.
    ///         `book.navParts(coreAccount(), usdcNotNav(), USDC())` gives the NAV breakdown.
    function usdcNotNav() public view returns (uint256) {
        return _usdcNotNav();
    }

    function _usdcNotNav() internal view returns (uint256) {
        return pendingDepositAssets + owedUsdc;
    }

    /// @dev Pays a withdrawal. If the transfer fails (a blocked address, say), the USDC is kept aside for
    ///      `claimOwed` so one recipient cannot stall the queue for everyone.
    function _payout(address to, uint256 a) internal {
        if (gasleft() < 120_000) revert LowGas(); // a caller cannot starve the transfer into the owed bucket
        (bool ok, bytes memory ret) = USDC.call(abi.encodeWithSelector(0xa9059cbb, to, a));
        if (ok && (ret.length == 0 || (ret.length == 32 && abi.decode(ret, (bool))))) return;
        owedUsdc += a;
        owedUsdcOf[to] += a;
        emit PayoutOwed(to, a);
    }

    /// @dev Baseline for cross-chain moves: NAV per share at mid, so neither deposits, withdrawals nor a sale to the
    ///      vault pulls it down.
    function _navPerShare() internal view returns (uint256) {
        uint256 s = totalSupply();
        (, uint256 v) = _navs();
        return s < VIRTUAL_SHARES ? 0 : FixedPointMathLib.fullMulDiv(v, 1e18, s);
    }

    /// @dev (cautious, at mid); reverts while a price it needs is stale.
    function _navs() internal view returns (uint256, uint256) {
        return book.navStrict(coreAccount(), _usdcNotNav(), USDC);
    }

    /// @dev Collects router payments the hook still holds for the vault.
    function _sweep() internal {
        if (hook != address(0)) IBallastHookClaims(hook).sweepAll();
    }

    function _balance(address token) internal view returns (uint256) {
        return token == NATIVE ? address(this).balance : token.balanceOf(address(this));
    }

    function _send(address token, address to, uint256 amount) internal {
        if (amount == 0) return;
        if (token == NATIVE) to.safeTransferETH(amount);
        else token.safeTransfer(to, amount);
    }

    /// @dev Native HYPE arrives from swaps, the hook, and HyperEVM `bridgeToElysium` retryables.
    receive() external payable override {}
}
