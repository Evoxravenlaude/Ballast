// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {BallastTestBase, MockToken} from "./helpers/BallastTestBase.sol";
import {BallastVault} from "../src/BallastVault.sol";
import {BallastBook} from "../src/BallastBook.sol";
import {BallastTypes as T} from "../src/BallastTypes.sol";

/// @notice The fourth review's attacks (docs/AUDIT.md, F4-xx), rerun against the fixed contracts.
contract AuditRound4Test is BallastTestBase {
    address internal m = makeAddr("mallory");

    function _wealth(address who) internal view returns (uint256) {
        return usdc.balanceOf(who) + who.balance * 30 / 1e12 + elo.balanceOf(who) * 30 / 1e15;
    }

    function _worth(address who) internal view returns (uint256) {
        return _wealth(who) + vault.balanceOf(who) * vault.nav() / vault.totalSupply();
    }

    function _quote() internal {
        postElo(1e15, 50, 50, 1e24, uint128(elo.balanceOf(address(vault))));
    }

    function _sell(address who, uint256 amt) internal {
        elo.mint(who, amt);
        vm.startPrank(who);
        elo.approve(address(vault), type(uint256).max);
        vault.swap(eloHype, true, amt, 0, who);
        vm.stopPrank();
    }

    function _anchorAtMid() internal {
        (, uint256 hi) = book.navStrict(CORE, vault.usdcNotNav(), address(usdc));
        uint256 p = hi * 1e18 / vault.totalSupply();
        vm.prank(guardian);
        vault.resetPpsAnchor(p);
    }

    // F4-01: selling to the vault cannot shrink someone else's payout.
    function test_F401_withdrawalSandwichGainsNothing() public {
        deposit(alice, 1_500e6);
        deposit(m, 1_500e6);
        vault.settle(10);
        vm.deal(address(vault), 20e18);
        resetAnchor(); // NAV 3,600, half each
        vm.deal(m, 1e18);
        elo.mint(m, 19_500e18);
        uint256 start = _worth(m);
        vm.prank(alice);
        vault.requestWithdraw(1_500e18);

        _quote();
        vm.startPrank(m);
        elo.approve(address(vault), type(uint256).max);
        vault.swap(eloHype, true, 19_500e18, 0, m);
        vm.stopPrank();
        advance(1);
        _quote();
        vault.settle(10);
        uint256 pay = 19_500e18 * uint256(1_007) / 1e6;
        vm.prank(m);
        vault.swap{value: pay}(eloHype, false, pay, 0, m);

        assertGe(usdc.balanceOf(alice), 1_800e6 - 2, "alice gets her half");
        assertLt(_worth(m), start, "and the attempt costs money");
    }

    // F4-01: the rule is in the contract, for new listings and for later changes to the market.
    function test_F401b_markdownCannotExceedEdge() public {
        vm.expectRevert(BallastBook.BadParam.selector);
        book.setAsset(T.AssetCfg(address(elo), 18, T.Ref.NONE, 0, eloHype, 31, 1_000_000e18, 0));
        book.setAsset(T.AssetCfg(address(elo), 18, T.Ref.NONE, 0, eloHype, 30, 1_000_000e18, 0));
        T.Market memory k = book.getMarket(eloHype);
        k.minEdgeBps = 29;
        vm.expectRevert(BallastBook.BadParam.selector);
        book.setMarket(eloHype, k);
        book.setAsset(T.AssetCfg(address(elo), 18, T.Ref.NONE, 0, eloHype, 10_000, 1_000_000e18, 0)); // written off
    }

    // F4-01: whatever the stock is worth, one more sale to the vault never lowers its cautious value.
    function testFuzz_F401c_saleNeverLowersNav(uint256 first, uint256 second, uint256 move, bool up) public {
        first = bound(first, 1e18, 9_000e18);
        second = bound(second, 1e18, 9_000e18);
        move = bound(move, 0, 290);
        seedUsdc(5_000e6);
        vm.deal(address(vault), 60e18);
        postElo(1e15, 30, 30, 1e24, 0);
        _sell(trader, first);
        advance(61);
        postElo(up ? 1e15 * (10_000 + move) / 10_000 : 1e15 * (10_000 - move) / 10_000, 30, 30, 1e24, 0);
        uint256 n0 = vault.nav();
        _sell(trader, second);
        assertGe(vault.nav() + 2, n0);
    }

    // F4-02: a large ordinary withdrawal does not trip the breaker for the people who stay.
    function test_F402_withdrawalDoesNotTripBreaker() public {
        deposit(alice, 4_500e6);
        deposit(bob, 4_900e6);
        vault.settle(10);
        vm.deal(address(vault), 20e18);
        resetAnchor();
        _quote();
        _sell(trader, 19_000e18);
        uint256 mid = 1e15;
        for (uint256 i; i < 24; ++i) {
            advance(61);
            mid = mid * 10_290 / 10_000;
            postElo(mid, 50, 50, 0, 0);
        }
        _anchorAtMid(); // the guardian accepted the gain
        vault.settle(0);
        uint256 sh = vault.balanceOf(alice);
        vm.prank(alice);
        vault.requestWithdraw(sh);
        vault.settle(10);
        assertGt(usdc.balanceOf(alice), 0);
        vm.prank(bob);
        vault.requestWithdraw(500e18);
        vault.settle(10);
        assertGt(usdc.balanceOf(bob), 0);
    }

    // F4-03: trading with the vault during a move neither hides missing money nor blocks an honest close.
    function test_F403_tradesDoNotMoveTransitBaseline() public {
        seedUsdc(9_400e6);
        vm.deal(address(vault), 20e18);
        resetAnchor();
        elo.mint(operator, 19_500e18);
        vm.deal(operator, 1e18);
        _quote();
        vm.startPrank(operator);
        elo.approve(address(vault), type(uint256).max);
        vault.swap(eloHype, true, 19_500e18, 0, operator);
        vm.stopPrank();
        advance(1);
        _quote();
        uint256 pay = 19_500e18 * uint256(1_007) / 1e6;
        vm.startPrank(operator);
        vault.sendUsdcToCore(135e6);
        vault.swap{value: pay}(eloHype, false, pay, 0, operator);
        vm.expectPartialRevert(BallastVault.TransitShort.selector);
        vault.closeTransit();
        vm.stopPrank();
        advance(3_601); // past the hourly cap
        _quote();
        _sell(trader, 19_000e18); // anyone sells in the middle
        setCore(135e6, 0, 0); // the money lands
        vm.prank(operator);
        vault.closeTransit();
    }

    // F4-04: a move made before the first deposit leaves no impossible starting point behind.
    function test_F404_baselineWithNoShares() public {
        vm.deal(address(vault), 1e18);
        vm.startPrank(operator);
        vault.openTransit();
        vault.closeTransit();
        vm.stopPrank();
        deposit(alice, 1_000e6);
        vault.settle(10);
        advance(3_600);
        vm.startPrank(operator);
        vault.openTransit();
        vault.closeTransit();
        vm.stopPrank();
    }

    // F4-05: one leftover unit of shares does not jam an empty vault.
    function test_F405_dustShareDoesNotJamVault() public {
        deposit(m, 10e6);
        vault.settle(10);
        uint256 all = vault.balanceOf(m);
        vm.startPrank(m);
        vault.transfer(address(0xdead), 1);
        vault.requestWithdraw(all - 1);
        vm.stopPrank();
        vault.settle(10);
        assertEq(vault.totalSupply(), 1);
        deposit(alice, 1_000e6);
        vault.settle(10);
        deposit(bob, 1_000e6);
        vault.settle(10);
        assertApproxEqRel(vault.balanceOf(bob), vault.balanceOf(alice), 1e14);
    }

    // F4-06: a 1 USD token counts in full or not at all.
    function test_F406_noPartialMarkdownOnDollarTokens() public {
        MockToken usdx = new MockToken("USDX", "USDX", 6);
        vm.expectRevert(BallastBook.BadParam.selector);
        book.setAsset(T.AssetCfg(address(usdx), 6, T.Ref.NONE, 0, 0, 1_000, 0, 0));
        book.setAsset(T.AssetCfg(address(usdx), 6, T.Ref.NONE, 0, 0, 10_000, 0, 0));
        book.setAsset(T.AssetCfg(address(usdx), 6, T.Ref.NONE, 0, 0, 0, 0, 0));
    }
}
