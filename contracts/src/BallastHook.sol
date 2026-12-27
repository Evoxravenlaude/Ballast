// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IHooks} from "v4-core/interfaces/IHooks.sol";
import {IUnlockCallback} from "v4-core/interfaces/callback/IUnlockCallback.sol";
import {IPoolManager} from "v4-core/interfaces/IPoolManager.sol";
import {Hooks} from "v4-core/libraries/Hooks.sol";
import {PoolKey} from "v4-core/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "v4-core/types/PoolId.sol";
import {Currency, CurrencyLibrary} from "v4-core/types/Currency.sol";
import {BalanceDelta} from "v4-core/types/BalanceDelta.sol";
import {BeforeSwapDelta, toBeforeSwapDelta} from "v4-core/types/BeforeSwapDelta.sol";
import {ModifyLiquidityParams, SwapParams} from "v4-core/types/PoolOperation.sol";
import {SafeTransferLib} from "solady/utils/SafeTransferLib.sol";
import {IBallastVault, IBallastBookTokens} from "./interfaces/IBallastVault.sol";

/// @title BallastHook
/// @notice Uniswap v4 hook that fills every swap in a registered pool from the Ballast vault's quote, so the
///         aggregators and routers already routing on Elysium reach the vault without a new integration.
///         The pool's own curve is never used: `beforeSwap` returns a delta that settles the whole swap, and
///         adding liquidity is blocked.
/// @dev Address must carry the permission bits for beforeInitialize, beforeAddLiquidity, beforeSwap and
///      beforeSwapReturnDelta (mine the CREATE2 salt; see script/Deploy.s.sol).
///      The trader's input reaches the PoolManager only after the swap returns (routers settle afterwards). The
///      hook takes it from the PoolManager's own balance when it can. When the PoolManager does not hold enough of
///      that token (a long-tail token with no other v4 pool, say), the hook mints a claim instead, and `sweepAll`
///      turns the claims into tokens for the vault once the router has paid. The vault's `settle` calls
///      `sweepAll` first, in the same transaction, so NAV never misses a claim and a dust swap cannot hold
///      settlement up.
contract BallastHook is IHooks, IUnlockCallback {
    using PoolIdLibrary for PoolKey;
    using CurrencyLibrary for Currency;
    using SafeTransferLib for address;

    struct Route {
        uint256 marketId;
        bool baseIsCurrency0;
        bool set;
    }

    IPoolManager public immutable poolManager;
    IBallastVault public immutable vault;
    IBallastBookTokens public immutable book;
    address public owner;
    mapping(PoolId => Route) public routes;
    /// @notice ERC-6909 claims the hook holds per token, owed to the vault.
    mapping(address => uint256) public claimsOf;
    address[] internal _pendingTokens;

    event PoolRegistered(PoolId indexed id, uint256 marketId, bool baseIsCurrency0);
    event OwnerSet(address owner);
    event ClaimDeferred(address indexed token, uint256 amount);
    event Swept(address indexed token, uint256 amount);

    error NotPoolManager();
    error NotOwner();
    error UnknownPool();
    error LiquidityDisabled();
    error NotSupported();
    error TokenMismatch();
    error AmountTooLarge();

    modifier onlyPoolManager() {
        if (msg.sender != address(poolManager)) revert NotPoolManager();
        _;
    }

    constructor(IPoolManager poolManager_, IBallastVault vault_, address owner_) {
        poolManager = poolManager_;
        vault = vault_;
        book = IBallastBookTokens(vault_.book());
        owner = owner_;
        Hooks.validateHookPermissions(
            IHooks(address(this)),
            Hooks.Permissions({
                beforeInitialize: true,
                afterInitialize: false,
                beforeAddLiquidity: true,
                afterAddLiquidity: false,
                beforeRemoveLiquidity: false,
                afterRemoveLiquidity: false,
                beforeSwap: true,
                afterSwap: false,
                beforeDonate: false,
                afterDonate: false,
                beforeSwapReturnDelta: true,
                afterSwapReturnDelta: false,
                afterAddLiquidityReturnDelta: false,
                afterRemoveLiquidityReturnDelta: false
            })
        );
    }

    function setOwner(address owner_) external {
        if (msg.sender != owner) revert NotOwner();
        owner = owner_;
        emit OwnerSet(owner_);
    }

    /// @notice Maps a pool to a vault market. The pool's currencies must be the market's base and quote.
    function registerPool(PoolKey calldata key, uint256 marketId) external {
        if (msg.sender != owner) revert NotOwner();
        if (address(key.hooks) != address(this)) revert UnknownPool();
        (address base, address quote,) = book.marketTokens(marketId);
        address c0 = Currency.unwrap(key.currency0);
        address c1 = Currency.unwrap(key.currency1);
        bool baseIs0;
        if (c0 == base && c1 == quote) baseIs0 = true;
        else if (c0 == quote && c1 == base) baseIs0 = false;
        else revert TokenMismatch();
        PoolId id = key.toId();
        routes[id] = Route(marketId, baseIs0, true);
        emit PoolRegistered(id, marketId, baseIs0);
    }

    // ------------------------------------------------------------------ hooks in use

    /// @dev Only the hook owner may create pools that use this hook.
    function beforeInitialize(address sender, PoolKey calldata, uint160) external view onlyPoolManager returns (bytes4) {
        if (sender != owner) revert NotOwner();
        return IHooks.beforeInitialize.selector;
    }

    function beforeAddLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        revert LiquidityDisabled();
    }

    function beforeSwap(address, PoolKey calldata key, SwapParams calldata params, bytes calldata)
        external
        onlyPoolManager
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        Route memory r = routes[key.toId()];
        if (!r.set) revert UnknownPool();
        bool sellBase = params.zeroForOne == r.baseIsCurrency0;
        bool exactIn = params.amountSpecified < 0;
        uint256 amount = exactIn ? uint256(-params.amountSpecified) : uint256(params.amountSpecified);
        if (amount > uint256(uint128(type(int128).max))) revert AmountTooLarge();

        (uint256 amountIn, uint256 amountOut) = vault.previewFill(r.marketId, sellBase, exactIn, amount);
        if (amountIn > uint256(uint128(type(int128).max)) || amountOut > uint256(uint128(type(int128).max))) {
            revert AmountTooLarge();
        }
        Currency cin = params.zeroForOne ? key.currency0 : key.currency1;
        Currency cout = params.zeroForOne ? key.currency1 : key.currency0;

        // 1. Take the trader's input from the PoolManager and hand it to the vault, or hold a claim for it.
        address tin = Currency.unwrap(cin);
        if (cin.balanceOf(address(poolManager)) >= amountIn) {
            poolManager.take(cin, address(this), amountIn);
            if (tin == address(0)) {
                vault.hookFill{value: amountIn}(r.marketId, sellBase, exactIn, amount, amountIn, amountOut, false);
            } else {
                tin.safeTransfer(address(vault), amountIn);
                vault.hookFill(r.marketId, sellBase, exactIn, amount, amountIn, amountOut, false);
            }
        } else {
            poolManager.mint(address(this), cin.toId(), amountIn);
            if (claimsOf[tin] == 0) _pendingTokens.push(tin);
            claimsOf[tin] += amountIn;
            emit ClaimDeferred(tin, amountIn);
            vault.hookFill(r.marketId, sellBase, exactIn, amount, amountIn, amountOut, true);
        }

        // 2. The vault sent the output here. Pay it into the PoolManager for the trader.
        poolManager.sync(cout);
        address tout = Currency.unwrap(cout);
        if (tout == address(0)) {
            poolManager.settle{value: amountOut}();
        } else {
            tout.safeTransfer(address(poolManager), amountOut);
            poolManager.settle();
        }

        // 3. The hook took the specified side and paid the unspecified side (or the reverse for exact output).
        BeforeSwapDelta delta = exactIn
            ? toBeforeSwapDelta(int128(uint128(amountIn)), -int128(uint128(amountOut)))
            : toBeforeSwapDelta(-int128(uint128(amountOut)), int128(uint128(amountIn)));
        return (IHooks.beforeSwap.selector, delta, 0);
    }

    // ------------------------------------------------------------------ claims

    /// @notice Number of tokens with an outstanding claim.
    function claimsPending() external view returns (uint256) {
        return _pendingTokens.length;
    }

    /// @notice Turns every claim the hook holds into tokens sent to the vault. Anyone may call.
    function sweepAll() external {
        if (_pendingTokens.length == 0) return;
        poolManager.unlock("");
    }

    function unlockCallback(bytes calldata) external onlyPoolManager returns (bytes memory) {
        address[] memory tokens = _pendingTokens;
        delete _pendingTokens;
        for (uint256 i; i < tokens.length; ++i) {
            address token = tokens[i];
            uint256 amount = claimsOf[token];
            claimsOf[token] = 0;
            Currency c = Currency.wrap(token);
            poolManager.burn(address(this), c.toId(), amount);
            poolManager.take(c, address(vault), amount);
            emit Swept(token, amount);
        }
        return "";
    }

    // ------------------------------------------------------------------ unused hooks

    function afterInitialize(address, PoolKey calldata, uint160, int24) external pure returns (bytes4) {
        revert NotSupported();
    }

    function afterAddLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, BalanceDelta, BalanceDelta, bytes calldata)
        external
        pure
        returns (bytes4, BalanceDelta)
    {
        revert NotSupported();
    }

    function beforeRemoveLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        revert NotSupported();
    }

    function afterRemoveLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, BalanceDelta, BalanceDelta, bytes calldata)
        external
        pure
        returns (bytes4, BalanceDelta)
    {
        revert NotSupported();
    }

    function afterSwap(address, PoolKey calldata, SwapParams calldata, BalanceDelta, bytes calldata)
        external
        pure
        returns (bytes4, int128)
    {
        revert NotSupported();
    }

    function beforeDonate(address, PoolKey calldata, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        revert NotSupported();
    }

    function afterDonate(address, PoolKey calldata, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        revert NotSupported();
    }

    /// @dev Native HYPE from `PoolManager.take` and from the vault.
    receive() external payable {}
}
