// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {BallastTestBase} from "./helpers/BallastTestBase.sol";
import {BallastVault} from "../src/BallastVault.sol";
import {BallastHook} from "../src/BallastHook.sol";
import {IBallastVault} from "../src/interfaces/IBallastVault.sol";
import {PoolManager} from "v4-core/PoolManager.sol";
import {IPoolManager} from "v4-core/interfaces/IPoolManager.sol";
import {IHooks} from "v4-core/interfaces/IHooks.sol";
import {Hooks} from "v4-core/libraries/Hooks.sol";
import {TickMath} from "v4-core/libraries/TickMath.sol";
import {PoolKey} from "v4-core/types/PoolKey.sol";
import {Currency} from "v4-core/types/Currency.sol";
import {SwapParams, ModifyLiquidityParams} from "v4-core/types/PoolOperation.sol";
import {PoolSwapTest} from "v4-core/test/PoolSwapTest.sol";
import {PoolModifyLiquidityTest} from "v4-core/test/PoolModifyLiquidityTest.sol";

contract BallastHookTest is BallastTestBase {
    PoolManager internal manager;
    PoolSwapTest internal router;
    BallastHook internal hook;
    PoolKey internal key;

    uint160 internal constant FLAGS = uint160(
        Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_ADD_LIQUIDITY_FLAG | Hooks.BEFORE_SWAP_FLAG
            | Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG
    );

    function setUp() public override {
        super.setUp();
        manager = new PoolManager(address(this));
        router = new PoolSwapTest(manager);

        address hookAddr = address(uint160(0xBA11A57) << 136 | FLAGS);
        deployCodeTo(
            "BallastHook.sol:BallastHook", abi.encode(address(manager), address(vault), address(this)), hookAddr
        );
        hook = BallastHook(payable(hookAddr));
        vault.setRole("hook", hookAddr);

        key = PoolKey({
            currency0: Currency.wrap(NATIVE),
            currency1: Currency.wrap(address(usdc)),
            fee: 0,
            tickSpacing: 1,
            hooks: IHooks(hookAddr)
        });
        manager.initialize(key, TickMath.getSqrtPriceAtTick(0));
        hook.registerPool(key, hypeUsdc);

        seedUsdc(20_000e6);
        postHype(3e7, 10, 10, 1_000e18, 1_000e18);
    }

    function _sellHype(uint256 amt) internal returns (uint256 usdcOut) {
        vm.deal(trader, amt);
        uint256 before = usdc.balanceOf(trader);
        vm.prank(trader);
        router.swap{value: amt}(
            key,
            SwapParams({zeroForOne: true, amountSpecified: -int256(amt), sqrtPriceLimitX96: TickMath.MIN_SQRT_PRICE + 1}),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ""
        );
        usdcOut = usdc.balanceOf(trader) - before;
    }

    function test_hook_sellHype_exactIn_takePath() public {
        vm.deal(address(manager), 50e18); // the PoolManager already holds HYPE from other pools
        uint256 out = _sellHype(1e18);
        assertEq(out, 29_955_015, "same price as a direct swap");
        assertEq(address(vault).balance, 1e18 - 1e14);
        assertEq(address(manager).balance, 50e18, "PoolManager ends where it started");
        assertEq(hook.claimsPending(), 0);
    }

    function test_hook_sellHype_claimPathThenSweep() public {
        // Empty PoolManager: the hook holds a claim until the router has paid in.
        uint256 out = _sellHype(1e18);
        assertEq(out, 29_955_015);
        assertEq(address(vault).balance, 0);
        assertEq(hook.claimsPending(), 1);
        assertEq(hook.claimsOf(NATIVE), 1e18);

        // settle collects the claim itself, in the same transaction, then settles.
        deposit(bob, 100e6);
        resetAnchor(); // the vault's NAV moved with the fill
        vault.settle(10);
        assertEq(address(vault).balance, 1e18, "whole input, fee stays in the vault");
        assertEq(hook.claimsPending(), 0);
        assertGt(vault.balanceOf(bob), 0);
    }

    function test_hook_sweepAllIsPermissionless() public {
        _sellHype(1e18);
        vm.prank(alice);
        hook.sweepAll();
        assertEq(address(vault).balance, 1e18);
        hook.sweepAll(); // nothing left: no-op
    }

    function test_hook_buyHype_exactOut() public {
        vm.deal(address(vault), 20e18);
        usdc.mint(address(manager), 1_000e6);
        usdc.mint(trader, 1_000e6);
        vm.startPrank(trader);
        usdc.approve(address(router), type(uint256).max);
        uint256 usdcBefore = usdc.balanceOf(trader);
        router.swap(
            key,
            SwapParams({zeroForOne: false, amountSpecified: 2e18, sqrtPriceLimitX96: TickMath.MAX_SQRT_PRICE - 1}),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ""
        );
        vm.stopPrank();
        assertEq(trader.balance, 2e18);
        // net = ceil(2e18 * 30_030_000 / 1e18) = 60_060_000; in = ceil(net / 0.9995)
        uint256 net = 60_060_000;
        uint256 expectedIn = (net * 10_000 + 9_994) / 9_995;
        assertEq(usdcBefore - usdc.balanceOf(trader), expectedIn);
    }

    function test_hook_staleQuoteFailsTheSwap() public {
        advance(4);
        vm.deal(trader, 1e18);
        vm.prank(trader);
        vm.expectRevert();
        router.swap{value: 1e18}(
            key,
            SwapParams({zeroForOne: true, amountSpecified: -1e18, sqrtPriceLimitX96: TickMath.MIN_SQRT_PRICE + 1}),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ""
        );
    }

    function test_hook_blocksLiquidity() public {
        PoolModifyLiquidityTest lp = new PoolModifyLiquidityTest(manager);
        vm.expectRevert();
        lp.modifyLiquidity(key, ModifyLiquidityParams({tickLower: -10, tickUpper: 10, liquidityDelta: 1e18, salt: 0}), "");
    }

    function test_hook_onlyOwnerCreatesPools() public {
        PoolKey memory k2 = key;
        k2.fee = 100;
        vm.prank(alice);
        vm.expectRevert();
        manager.initialize(k2, TickMath.getSqrtPriceAtTick(0));
    }

    function test_hook_unknownPoolReverts() public {
        PoolKey memory k2 = key;
        k2.fee = 100;
        manager.initialize(k2, TickMath.getSqrtPriceAtTick(0)); // not registered
        vm.deal(trader, 1e18);
        vm.prank(trader);
        vm.expectRevert();
        router.swap{value: 1e18}(
            k2,
            SwapParams({zeroForOne: true, amountSpecified: -1e18, sqrtPriceLimitX96: TickMath.MIN_SQRT_PRICE + 1}),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ""
        );
    }

    function test_vault_hookRoleNeedsWiredContract() public {
        vm.expectRevert(BallastVault.BadParam.selector);
        vault.setRole("hook", alice); // an EOA has no vault()
        vm.expectRevert(BallastVault.BadParam.selector);
        vault.setRole("hook", address(hook)); // already set: clear it first
        vault.setRole("hook", address(0));
        vault.setRole("hook", address(hook));
    }

    function test_registerPool_checksTokens() public {
        vm.expectRevert(BallastHook.TokenMismatch.selector);
        hook.registerPool(key, eloHype);
    }
}
