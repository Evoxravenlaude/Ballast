// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {BallastTestBase} from "./helpers/BallastTestBase.sol";
import {BallastVault} from "../src/BallastVault.sol";
import {BallastBook} from "../src/BallastBook.sol";
import {BallastHedger} from "../src/BallastHedger.sol";
import {BallastHook} from "../src/BallastHook.sol";
import {BallastTypes as T} from "../src/BallastTypes.sol";
import {ICoreAccount} from "elysium-lib/interfaces/ICoreAccount.sol";
import {PoolManager} from "v4-core/PoolManager.sol";
import {IHooks} from "v4-core/interfaces/IHooks.sol";
import {Hooks} from "v4-core/libraries/Hooks.sol";
import {TickMath} from "v4-core/libraries/TickMath.sol";
import {PoolKey} from "v4-core/types/PoolKey.sol";
import {Currency} from "v4-core/types/Currency.sol";
import {SwapParams} from "v4-core/types/PoolOperation.sol";
import {PoolSwapTest} from "v4-core/test/PoolSwapTest.sol";

/// @notice The audit's proof-of-concept attacks (docs/AUDIT.md), rerun against the fixed contracts.
///         Each test shows the attack no longer pays.
contract AuditRegressionTest is BallastTestBase {
    address internal mallory = makeAddr("mallory");

    function _buyLt(uint256 amt) internal returns (uint256 hypePaid) {
        elo.mint(trader, amt);
        vm.startPrank(trader);
        elo.approve(address(vault), type(uint256).max);
        hypePaid = vault.swap(eloHype, true, amt, 0, trader);
        vm.stopPrank();
    }

    // C-01: tokens sent to the vault do not count in NAV, so the donation trick pays nothing.
    function test_C01_donationDoesNotInflateNav() public {
        seedUsdc(10_000e6);
        postElo(1e15, 50, 50, 0, 0);
        deposit(mallory, 2_500e6);
        vault.settle(10);
        uint256 navBefore = vault.nav();
        elo.mint(address(vault), 10_000_000e18);
        assertEq(vault.nav(), navBefore, "donation ignored");

        uint256 sh = vault.balanceOf(mallory);
        vm.prank(mallory);
        vault.requestWithdraw(sh);
        vault.settle(10);
        assertApproxEqAbs(usdc.balanceOf(mallory), 2_500e6, 2, "she gets back what she put in, no more");
        assertApproxEqAbs(usdc.balanceOf(address(vault)), 10_000e6, 2, "alice's USDC stays");
    }

    // H-01: repeating a market in one call cannot walk the mid past the step limit.
    function test_H01_repeatedPostsStayWithinStep() public {
        postElo(1e15, 50, 50, 0, 0);
        T.QuoteUpdate[] memory ups = new T.QuoteUpdate[](3);
        uint256 mid = 1e15;
        for (uint256 i; i < 3; ++i) {
            mid = mid * 10_299 / 10_000;
            ups[i] = T.QuoteUpdate(eloHype, uint128(mid), 50, 50, 0, 0);
        }
        vm.prank(quoter);
        vm.expectRevert(BallastBook.StepTooLarge.selector);
        book.postQuotes(ups);
    }

    // H-01: the guardian can stop a leaked quoter key at once; only the owner restarts quoting.
    function test_H01_guardianStopsQuoting() public {
        vm.prank(guardian);
        book.setQuotingPaused(true);
        vm.expectRevert(BallastBook.QuotingIsPaused.selector);
        postHype(3e7, 10, 10, 1e18, 1e18);
        vm.prank(guardian);
        vm.expectRevert(BallastBook.NotAuthorized.selector);
        book.setQuotingPaused(false);
        book.setQuotingPaused(false);
        postHype(3e7, 10, 10, 1e18, 1e18);
    }

    // H-01: even walking the mid up for an hour, NAV credits long-tail stock at no more than it cost.
    function test_H01_inflatedMidCannotPayWithdrawers() public {
        seedUsdc(10_000e6);
        vm.deal(address(vault), 200e18);
        postElo(1e15, 50, 50, 1e24, 1e24);
        _buyLt(15_000e18);
        uint256 navBeforeBuy = 10_000e6 + 200e18 * 30 / 1e12; // 16,000 USDC
        uint256 mid = 1e15;
        for (uint256 i; i < 30; ++i) {
            advance(61);
            mid = mid * 10_290 / 10_000;
            postElo(mid, 50, 50, 1e24, 1e24);
        }
        // Mid x2.4, but the LT counts at no more than the HYPE paid for it: NAV no higher than before the buy.
        assertLe(vault.nav(), navBeforeBuy);
    }

    // H-02: money leaving HyperCore without the vault knowing trips the circuit breaker.
    function test_H02_unseenOutflowBlocksSettle() public {
        seedUsdc(4_000e6);
        setCore(6_000e6, 0, 0);
        resetAnchor(); // NAV 10,000 accepted
        deposit(alice, 100e6);
        vault.settle(10);

        setCore(0, 0, 0); // the HyperEVM side bridged 6,000 out; Elysium saw nothing
        deposit(mallory, 2_500e6);
        vm.expectPartialRevert(BallastVault.PpsMoved.selector);
        vault.settle(10);
    }

    // H-02: the operator cannot close transit while the money is still in flight.
    function test_H02_cannotCloseTransitEarly() public {
        seedUsdc(10_000e6);
        vm.prank(operator);
        vault.sendUsdcToCore(9_000e6);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(BallastVault.TransitShort.selector, 1_000e6, 10_000e6));
        vault.closeTransit();
        deposit(mallory, 1_000e6);
        vm.expectRevert(BallastVault.TransitIsOpen.selector);
        vault.settle(10);
    }

    // M-03: changing a market keeps its mid, so NAV does not drop and the next post is still bounded.
    function test_M03_setMarketKeepsValuation() public {
        vm.deal(address(vault), 200e18);
        postElo(1e15, 50, 50, 1e24, 1e24);
        _buyLt(15_000e18);
        uint256 navBefore = vault.nav();
        T.Market memory m = book.getMarket(eloHype);
        m.feeBps = 40;
        book.setMarket(eloHype, m);
        assertEq(vault.nav(), navBefore);
        vm.expectRevert(BallastBook.StepTooLarge.selector);
        postElo(1e17, 50, 50, 1e24, 1e24); // 100x
    }

    // L-01: a dust whole-balance withdrawal is refused.
    function test_L01_dustWithdrawRefused() public {
        seedUsdc(1_000e6);
        vm.prank(alice);
        vault.transfer(mallory, 1);
        vm.prank(mallory);
        vm.expectRevert(BallastVault.BelowMinimum.selector);
        vault.requestWithdraw(1);
    }

    // L-05: config that needs more HyperCore reads than a transaction allows is refused.
    function test_L05_readBudgetEnforced() public {
        T.CoreSpot[] memory spots = new T.CoreSpot[](8);
        for (uint256 i; i < 8; ++i) spots[i] = T.CoreSpot(uint64(i), 8, T.Ref.PERP, HYPE_PERP);
        uint32[] memory dexes = new uint32[](4);
        vm.expectRevert();
        book.setCoreSpots(spots, dexes);
    }

    // M-02: hedges must leave room for the order deadline (half the cooldown).
    function test_M02_cooldownFloor() public {
        T.Hedge memory h = hedger.getHedge(0);
        h.cooldownMs = 500;
        vm.expectRevert(BallastHedger.BadParam.selector);
        hedger.setHedge(0, h);
    }

    // I-05: no standing Permit2 allowance on shares.
    function test_I05_noPermit2Allowance() public {
        seedUsdc(1_000e6);
        assertEq(vault.allowance(alice, 0x000000000022D473030F116dDEE9F6B43aC78BA3), 0);
    }

    // ------------------------------------------------------------------ round two (re-review)

    // R-01: small moves followed by settle(0) no longer walk the breaker; its anchor rolls at most once a day.
    function test_R01_breakerCannotBeWalked() public {
        seedUsdc(4_000e6);
        setCore(6_000e6, 0, 0);
        resetAnchor();
        int64 perp = 6_000e6;
        bool tripped;
        for (uint256 i; i < 20; ++i) {
            perp -= int64(int256(vault.nav() * 2 / 100));
            setCore(perp, 0, 0);
            advance(1);
            try vault.settle(0) {}
            catch {
                tripped = true;
                break;
            }
        }
        assertTrue(tripped, "the second 2% step trips the breaker");
    }

    // R-02: after the guardian bridges out of HyperCore, the operator cannot close transit.
    function test_R02_operatorCannotCloseAfterOutflowDispatch() public {
        seedUsdc(4_000e6);
        setCore(6_000e6, 0, 0);
        resetAnchor();
        bytes memory call = abi.encodeCall(ICoreAccount.bridgeFromCore, (USDC_CORE_TOKEN, uint64(200e8), uint32(0)));
        vm.prank(operator);
        vm.expectPartialRevert(BallastBook.DispatchNotAllowed.selector);
        vault.dispatchToCore(call); // the operator cannot move money off HyperCore at all
        vm.prank(guardian);
        vault.dispatchToCore(call);
        vm.prank(operator);
        vm.expectPartialRevert(BallastVault.TransitShort.selector);
        vault.closeTransit();
    }

    // R-02: small sends cannot each be closed at once: the tolerance is 0.25%.
    function test_R02_smallSendsCannotBeClosedEarly() public {
        seedUsdc(10_000e6);
        vm.startPrank(operator);
        vault.sendUsdcToCore(190e6); // 1.9%
        vm.expectPartialRevert(BallastVault.TransitShort.selector);
        vault.closeTransit();
        vm.stopPrank();
    }

    // R-03: the next hedge waits for a HyperCore snapshot newer than the last order's deadline.
    function test_R03_hedgeWaitsPastLastDeadline() public {
        vm.deal(address(vault), 100e18);
        uint64 t0 = uint64(block.timestamp) * 1_000;
        vault.rebalanceHedge(0); // deadline t0 + 500 ms
        vm.warp(block.timestamp + 1);
        pinAt(coreHeight + 1, t0 + 300); // newer height, but HyperCore time before the deadline
        vm.expectRevert(BallastHedger.HedgeCooldown.selector);
        vault.rebalanceHedge(0);
    }

    // R-04: a stale long-tail mid stops settlement instead of handing the stock to the next depositor.
    function test_R04_staleMidStopsSettle() public {
        vm.deal(address(vault), 100e18);
        seedUsdc(5_000e6);
        postElo(1e15, 50, 50, 1e24, 1e24);
        _buyLt(15_000e18);
        resetAnchor();
        vm.prank(guardian);
        book.setQuotingPaused(true);
        advance(3_601);
        deposit(bob, 2_500e6);
        vm.expectRevert(abi.encodeWithSelector(BallastBook.StaleMid.selector, eloHype));
        vault.settle(10);
        // If the token can no longer be priced, the owner writes it off with a 100% haircut; the breaker then
        // needs the guardian's check, and settlement resumes.
        book.setAsset(T.AssetCfg(address(elo), 18, T.Ref.NONE, 0, eloHype, 10_000, 1_000_000e18, 0));
        resetAnchor();
        vault.settle(10);
    }

    // R-05: after a profitable partial sale, the stock left still counts (at its remaining cost).
    function test_R05_remainingStockKeepsValue() public {
        vm.deal(address(vault), 100e18);
        seedUsdc(5_000e6);
        postElo(1e15, 50, 50, 1e24, 1e24);
        _buyLt(15_000e18);
        uint256 mid = 1e15;
        for (uint256 i; i < 9; ++i) {
            advance(61);
            mid = mid * 10_290 / 10_000;
            postElo(mid, 50, 50, 1e24, 1e24);
        }
        vm.deal(trader, 15.2e18);
        vm.prank(trader);
        vault.swap{value: 15.2e18}(eloHype, false, 15.2e18, 0, trader);
        uint256 cashOnly = usdc.balanceOf(address(vault)) + address(vault).balance * HYPE_USD / 1e12;
        assertGt(vault.nav(), cashOnly, "the LT left still counts");
        assertGt(book.costBasis(eloHype), 0);
    }

    // R-06: raising the minimum cannot lock a small holder out (dust floor is 1 USDC).
    function test_R06_smallHolderCanStillExit() public {
        seedUsdc(1_000e6);
        vm.prank(alice);
        vault.transfer(bob, 50e18);
        vault.setLimits(100_000e6, 25_000e6, 1_000e6, 1 days);
        vm.prank(bob);
        vault.requestWithdraw(50e18);
    }

    // R-07: the guardian can stop and restart settlement on its own; a deposit pause does not freeze withdrawals.
    function test_R07_settlePauseIsSeparate() public {
        seedUsdc(1_000e6);
        vm.prank(guardian);
        vault.pause(false, true); // deposits paused
        vm.prank(alice);
        vault.requestWithdraw(100e18);
        vault.settle(10); // withdrawals still settle
        vm.prank(guardian);
        vault.setSettlePaused(true);
        vm.expectRevert(BallastVault.SettlePaused.selector);
        vault.settle(10);
        vm.prank(guardian);
        vault.setSettlePaused(false);
        vault.settle(10);
    }

    // L-06: a hedge must name a listed asset with its real decimals.
    function test_L06_hedgeAssetChecked() public {
        T.Hedge memory h = hedger.getHedge(0);
        h.assetDecimals = 6;
        vm.expectRevert(BallastHedger.BadParam.selector);
        hedger.setHedge(0, h);
    }
}

/// @notice Hook-side regressions (M-01, L-02).
contract AuditRegressionHookTest is BallastTestBase {
    PoolManager internal manager;
    PoolSwapTest internal router;
    BallastHook internal hook;
    PoolKey internal key;

    function setUp() public override {
        super.setUp();
        manager = new PoolManager(address(this));
        router = new PoolSwapTest(manager);
        uint160 flags = uint160(
            Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_ADD_LIQUIDITY_FLAG | Hooks.BEFORE_SWAP_FLAG
                | Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG
        );
        address hookAddr = address(uint160(0xBA11A57) << 136 | flags);
        deployCodeTo("BallastHook.sol:BallastHook", abi.encode(address(manager), address(vault), address(this)), hookAddr);
        hook = BallastHook(payable(hookAddr));
        vault.setRole("hook", hookAddr);
        key = PoolKey(Currency.wrap(NATIVE), Currency.wrap(address(usdc)), 0, 1, IHooks(hookAddr));
        manager.initialize(key, TickMath.getSqrtPriceAtTick(0));
        hook.registerPool(key, hypeUsdc);
        seedUsdc(20_000e6);
        postHype(3e7, 10, 10, 1_000e18, 1_000e18);
    }

    function _sell(address who, uint256 amt) internal {
        vm.deal(who, amt);
        vm.prank(who);
        router.swap{value: amt}(
            key,
            SwapParams({zeroForOne: true, amountSpecified: -int256(amt), sqrtPriceLimitX96: TickMath.MIN_SQRT_PRICE + 1}),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ""
        );
    }

    // M-01: dust swaps after each sweep no longer hold settlement up; settle sweeps in the same transaction.
    function test_M01_dustSwapsCannotBlockSettle() public {
        address griefer = makeAddr("griefer");
        for (uint256 i; i < 3; ++i) {
            _sell(griefer, 1e11);
            deposit(alice, 100e6);
            resetAnchor();
            vault.settle(10);
            assertEq(hook.claimsPending(), 0);
        }
    }

    // L-02: a deferred fill counts the incoming input against the inventory cap.
    function test_L02_deferredFillRespectsInventoryCap() public {
        book.setAsset(T.AssetCfg(NATIVE, 18, T.Ref.PERP, HYPE_PERP, 0, 0, 1_000e18, 0.5e18));
        vm.deal(address(vault), 999e18);
        vm.deal(trader, 50e18);
        vm.prank(trader);
        vm.expectRevert();
        router.swap{value: 50e18}(
            key,
            SwapParams({zeroForOne: true, amountSpecified: -50e18, sqrtPriceLimitX96: TickMath.MIN_SQRT_PRICE + 1}),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ""
        );
    }
}
