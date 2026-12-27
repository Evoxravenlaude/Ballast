// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {BallastTestBase, MockToken} from "./helpers/BallastTestBase.sol";
import {BallastVault} from "../src/BallastVault.sol";
import {BallastBook} from "../src/BallastBook.sol";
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

/// @notice The third review's attacks (docs/AUDIT.md, C3-xx), rerun against the fixed contracts.
contract AuditRound3Test is BallastTestBase {
    address internal m = makeAddr("mallory");

    /// Mallory's wealth in USDC units: LT at the keeper's mid (0.001 HYPE), HYPE at 30 USDC.
    function _wealth() internal view returns (uint256) {
        return usdc.balanceOf(m) + m.balance * 30 / 1e12 + elo.balanceOf(m) * 30 / 1e15;
    }

    function _setup() internal {
        seedUsdc(10_000e6);
        vm.deal(address(vault), 50e18);
        resetAnchor(); // NAV 11,500
        elo.mint(m, 19_900e18);
        vm.deal(m, 10e18);
        usdc.mint(m, 25_000e6);
        vm.startPrank(m);
        elo.approve(address(vault), type(uint256).max);
        usdc.approve(address(vault), type(uint256).max);
        vm.stopPrank();
    }

    function _quote() internal {
        postElo(1e15, 50, 50, 1e24, uint128(elo.balanceOf(address(vault))));
    }

    function _sellLt(uint256 amt) internal {
        elo.mint(trader, amt);
        vm.startPrank(trader);
        elo.approve(address(vault), type(uint256).max);
        vault.swap(eloHype, true, amt, 0, trader);
        vm.stopPrank();
    }

    /// Sell LT (NAV drops by the markdown), buy shares, buy the LT back, leave.
    function round() external {
        _quote();
        uint256 lt = elo.balanceOf(m);
        vm.prank(m);
        vault.swap(eloHype, true, lt, 0, m);
        advance(1);
        _quote();
        uint256 pay = elo.balanceOf(address(vault)) * 1_007 / 1e6;
        vm.prank(m);
        vault.requestDeposit(25_000e6);
        vault.settle(10);
        vm.prank(m);
        vault.swap{value: pay}(eloHype, false, pay, 0, m);
        uint256 sh = vault.balanceOf(m);
        vm.prank(m);
        vault.requestWithdraw(sh);
        vault.settle(10);
    }

    // C3-01: deposits pay for stock at mid, so the markdown cannot be captured.
    function test_C301_haircutRoundTripLosesMoney() public {
        _setup();
        uint256 w0 = _wealth();
        uint256 n0 = vault.nav();
        this.round();
        assertLt(_wealth(), w0, "one round costs money");
        assertGe(vault.nav(), n0, "the vault does not pay");
        for (uint256 h; h < 72; ++h) {
            advance(3_601);
            try this.round() {} catch {
                _quote();
                try vault.settle(0) {} catch {}
            }
        }
        assertLt(_wealth(), w0, "repeating it costs more");
        assertGe(vault.nav(), n0, "nor does it over time");
    }

    // C3-01b: a gain above cost belongs to the people already in.
    function test_C301b_gainAboveCostCannotBeBoughtCheaply() public {
        _setup();
        postElo(1e15, 50, 50, 1e24, 0);
        _sellLt(19_900e18);
        uint256 mid = 1e15;
        for (uint256 i; i < 10; ++i) {
            advance(61);
            mid = mid * 10_290 / 10_000;
            postElo(mid, 50, 50, 1e24, uint128(elo.balanceOf(address(vault))));
        }
        resetPpsToMid();
        vm.deal(m, 40e18);
        uint256 w0 = usdc.balanceOf(m) + m.balance * 30 / 1e12 + elo.balanceOf(m) * mid / 1e18 * 30 / 1e12;
        vm.startPrank(m);
        vault.requestDeposit(25_000e6);
        vault.settle(10);
        vault.swap{value: 26e18}(eloHype, false, 26e18, 0, m);
        vault.requestWithdraw(vault.balanceOf(m));
        vault.settle(10);
        vm.stopPrank();
        uint256 w1 = usdc.balanceOf(m) + m.balance * 30 / 1e12 + elo.balanceOf(m) * mid / 1e18 * 30 / 1e12;
        assertLe(w1, w0);
    }

    function resetPpsToMid() internal {
        (, uint256 atMid) = book.navStrict(CORE, vault.usdcNotNav(), address(usdc));
        uint256 pps = atMid * 1e18 / vault.totalSupply();
        vm.prank(guardian);
        vault.resetPpsAnchor(pps);
    }

    // C3-01: selling a marked-down token to the vault no longer looks like a crash to the circuit breaker.
    function test_C301c_oneSaleDoesNotTripBreaker() public {
        seedUsdc(3_000e6);
        vm.deal(address(vault), 20e18);
        resetAnchor(); // NAV 3,600
        postElo(1e15, 50, 50, 1e24, 0);
        _sellLt(19_000e18);
        assertGe(vault.nav(), 3_600e6, "selling to the vault does not lower its value");
        vault.settle(0);
    }

    // The breaker still sees a real move in the keeper's price.
    function test_C301d_breakerStillStopsPriceMoves() public {
        seedUsdc(1_000e6);
        vm.deal(address(vault), 60e18);
        resetAnchor(); // NAV 2,800
        postElo(1e15, 50, 50, 1e24, 0);
        _sellLt(19_900e18);
        vault.settle(0);
        uint256 mid = 1e15;
        for (uint256 i; i < 6; ++i) {
            advance(61);
            mid = mid * 9_710 / 10_000;
            postElo(mid, 50, 50, 1e24, 0);
        }
        vm.expectPartialRevert(BallastVault.PpsMoved.selector);
        vault.settle(0);
    }

    // C3-02: dust in a stale token does not freeze withdrawals when the guardian stops quoting.
    function test_C302_dustDoesNotFreezeWithdrawals() public {
        seedUsdc(10_000e6);
        vm.deal(address(vault), 50e18);
        resetAnchor();
        postElo(1e15, 50, 50, 1e24, 0);
        _sellLt(2_000);
        vm.prank(guardian);
        book.setQuotingPaused(true);
        advance(3_601);
        vm.prank(alice);
        vault.requestWithdraw(1_000e18);
        vault.settle(10);
        assertGt(usdc.balanceOf(alice), 1_000e6);
    }

    // C3-02: with real stock, the guardian can write a dead token off and let people out.
    function test_C302b_guardianCanWriteOff() public {
        seedUsdc(10_000e6);
        vm.deal(address(vault), 50e18);
        resetAnchor();
        postElo(1e15, 50, 50, 1e24, 0);
        _sellLt(15_000e18);
        advance(3_601);
        vm.expectRevert(abi.encodeWithSelector(BallastBook.StaleMid.selector, eloHype));
        vault.settle(0);

        vm.prank(alice);
        vm.expectRevert(BallastBook.NotAuthorized.selector);
        book.writeOff(address(elo));
        vm.startPrank(guardian);
        vm.expectRevert(BallastBook.BadParam.selector);
        book.writeOff(address(usdc)); // only keeper-priced tokens
        book.writeOff(address(elo));
        vm.stopPrank();
        assertFalse(book.getMarket(eloHype).active, "and nobody can buy it at an old price");
        resetAnchor();
        vm.prank(alice);
        vault.requestWithdraw(1_000e18);
        vault.settle(10);
        assertGt(usdc.balanceOf(alice), 900e6);
    }

    // C3-03: small moves close together share one baseline, so shortfalls cannot add up.
    function test_C303_smallSendsDoNotAddUp() public {
        seedUsdc(10_000e6);
        resetAnchor();
        uint256 n0 = vault.nav();
        vm.startPrank(operator);
        vault.sendUsdcToCore(24e6);
        vault.closeTransit(); // 0.24% is inside the allowance once
        vault.sendUsdcToCore(24e6);
        vm.expectPartialRevert(BallastVault.TransitShort.selector);
        vault.closeTransit(); // twice is not
        vm.stopPrank();
        assertGt(vault.nav(), n0 * 9_950 / 10_000);
        // The money lands: the operator can close again.
        setCore(0, 48e8, 0);
        vm.prank(operator);
        vault.closeTransit();
    }

    // The guardian's own close starts a fresh baseline.
    function test_C303c_guardianCloseResetsBaseline() public {
        seedUsdc(10_000e6);
        vm.prank(operator);
        vault.sendUsdcToCore(1_000e6);
        vm.prank(guardian);
        vault.closeTransit();
        assertEq(vault.navAtTransitOpen(), 0);
        vm.startPrank(operator);
        vault.openTransit();
        vault.closeTransit();
        vm.stopPrank();
        assertApproxEqAbs(vault.navAtTransitOpen(), 0.9e6, 1);
    }

    // C3-04: a token listed at a full markdown counts for nothing until its market is ready.
    function test_C304_newTokenCountsForNothing() public {
        seedUsdc(10_000e6);
        MockToken junk = new MockToken("Junk", "JNK", 18);
        book.setAsset(T.AssetCfg(address(junk), 18, T.Ref.NONE, 0, 0, 10_000, 0, 0));
        junk.mint(address(vault), 1_000e18);
        assertEq(vault.nav(), 10_000e6);
    }

    // C3-05: an emptied vault starts over without a stale anchor.
    function test_C305_emptyVaultForgetsAnchor() public {
        seedUsdc(1_000e6);
        setCore(25e6, 0, 0);
        vault.settle(0);
        advance(1 days);
        setCore(50e6, 0, 0);
        vault.settle(0);
        assertEq(vault.ppsAnchorX18(), 1.05e6);
        usdc.mint(address(vault), 50e6);
        setCore(0, 0, 0);
        uint256 sh = vault.balanceOf(alice);
        vm.prank(alice);
        vault.requestWithdraw(sh);
        vault.settle(10);
        assertEq(vault.totalSupply(), 0);
        deposit(bob, 500e6);
        vault.settle(10);
        deposit(alice, 500e6);
        vault.settle(10);
        assertGt(vault.balanceOf(alice), 0);
    }

    // C3-06: one address holding both roles can close what it opened as guardian.
    function test_C306_sameKeyGuardianOperatorCanClose() public {
        seedUsdc(1_000e6);
        vault.setRole("operator", guardian);
        bytes memory c = abi.encodeCall(ICoreAccount.bridgeFromCore, (USDC_CORE_TOKEN, uint64(2e8), uint32(0)));
        vm.startPrank(guardian);
        vault.dispatchToCore(c);
        vault.closeTransit();
        vm.stopPrank();
        assertFalse(vault.transitOpen());
    }

    // C3-07: a market keeps its pair for life.
    function test_C307_marketPairCannotChange() public {
        MockToken b = new MockToken("B", "B", 18);
        book.setAsset(T.AssetCfg(address(b), 18, T.Ref.NONE, 0, 0, 10_000, 0, 0));
        T.Market memory k = book.getMarket(eloHype);
        k.base = address(b);
        vm.expectRevert(BallastBook.BadParam.selector);
        book.setMarket(eloHype, k);
    }
}

contract AuditRound3HookTest is BallastTestBase {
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

    // C3-03b: router payments are collected before the baseline is taken, so they cannot hide money in flight.
    function test_C303b_pendingClaimCountsInBaseline() public {
        vault.settle(0);
        vm.deal(trader, 19e18);
        vm.prank(trader);
        router.swap{value: 19e18}(
            key,
            SwapParams({zeroForOne: true, amountSpecified: -19e18, sqrtPriceLimitX96: TickMath.MIN_SQRT_PRICE + 1}),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ""
        );
        assertEq(hook.claimsPending(), 1);
        vm.startPrank(operator);
        vault.sendUsdcToCore(570e6);
        assertEq(hook.claimsPending(), 0);
        vm.expectPartialRevert(BallastVault.TransitShort.selector);
        vault.closeTransit();
        vm.stopPrank();
    }
}
