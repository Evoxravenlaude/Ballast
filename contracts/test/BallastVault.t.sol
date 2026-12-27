// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {BallastTestBase} from "./helpers/BallastTestBase.sol";
import {BallastVault} from "../src/BallastVault.sol";
import {BallastBook} from "../src/BallastBook.sol";
import {BallastHedger} from "../src/BallastHedger.sol";
import {BallastTypes as T} from "../src/BallastTypes.sol";
import {ICoreAccount} from "elysium-lib/interfaces/ICoreAccount.sol";
import {EL1Read} from "elysium-lib/libraries/EL1Read.sol";
import {ERC20} from "solady/tokens/ERC20.sol";

/// @dev USDC-like token that can block an address from receiving.
contract BlockingToken is ERC20 {
    mapping(address => bool) public blocked;

    function name() public pure override returns (string memory) {
        return "Blocking USD";
    }

    function symbol() public pure override returns (string memory) {
        return "BUSD";
    }

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 a) external {
        _mint(to, a);
    }

    function setBlocked(address who, bool b) external {
        blocked[who] = b;
    }

    function _beforeTokenTransfer(address, address to, uint256) internal view override {
        require(!blocked[to], "blocked");
    }
}

/// @dev Takes 1% on every transfer.
contract TaxToken is ERC20 {
    function name() public pure override returns (string memory) {
        return "Tax";
    }

    function symbol() public pure override returns (string memory) {
        return "TAX";
    }

    function mint(address to, uint256 a) external {
        _mint(to, a);
    }

    function transferFrom(address from, address to, uint256 a) public override returns (bool) {
        uint256 cut = a / 100;
        super.transferFrom(from, to, a - cut);
        _burn(from, cut);
        return true;
    }
}

contract BallastVaultTest is BallastTestBase {
    // ================================================================== setup and wiring

    function test_constructor_rejectsBookForAnotherVault() public {
        BallastBook other = new BallastBook(address(0xBEEF), owner);
        vm.expectRevert(BallastVault.BookMismatch.selector);
        new BallastVault(owner, other, hedger, address(usdc), USDC_L1, address(gateway), 1, address(0), CORE);
    }

    function test_linkedToCoreAccount() public view {
        assertEq(vault.coreAccount(), CORE);
        assertEq(vault.book().vault(), address(vault));
        assertEq(vault.hedger().vault(), address(vault));
    }

    function test_refPrice_matchesHyperCoreMark() public view {
        // $30 HYPE -> 30e6 USDC units per 1e18 wei -> 3e7 scaled by 1e18.
        assertEq(hypeRef(), 3e7);
    }

    // ================================================================== deposits and settlement

    function test_firstDeposit_mintsOneSharePerUsdc() public {
        uint256 id = deposit(alice, 1_000e6);
        assertEq(id, 0);
        assertEq(vault.pendingDepositAssets(), 1_000e6);
        assertEq(vault.nav(), 0, "queued USDC is not NAV");

        (uint256 d, uint256 w) = vault.settle(10);
        assertEq(d, 1);
        assertEq(w, 0);
        assertEq(vault.balanceOf(alice), 1_000e18);
        assertEq(vault.lastNav(), 1_000e6);
        assertEq(vault.lastPpsX18(), 1e6);
        assertEq(vault.pendingDepositAssets(), 0);
    }

    function test_secondDeposit_pricesAtNav() public {
        seedUsdc(1_000e6);
        setCore(100e6, 0, 0); // HyperCore account worth $100 (e.g. hedge profit)
        assertEq(vault.nav(), 1_100e6);

        deposit(bob, 1_100e6);
        // A 10% jump since the last settle trips the circuit breaker until the guardian accepts it.
        vm.expectRevert(abi.encodeWithSelector(BallastVault.PpsMoved.selector, 1.1e6, 1e6));
        vault.settle(10);
        resetAnchor();
        vault.settle(10);
        assertApproxEqRel(vault.balanceOf(bob), 1_000e18, 1e9);
        assertEq(vault.lastNav(), 2_200e6);
    }

    function test_deposit_caps() public {
        usdc.mint(alice, 1_000_000e6);
        vm.startPrank(alice);
        usdc.approve(address(vault), type(uint256).max);
        vm.expectRevert(BallastVault.BelowMinimum.selector);
        vault.requestDeposit(5e6);
        vm.expectRevert(BallastVault.CapExceeded.selector);
        vault.requestDeposit(30_000e6); // user cap 25k
        vault.requestDeposit(25_000e6);
        vm.expectRevert(BallastVault.CapExceeded.selector);
        vault.requestDeposit(10e6);
        vm.stopPrank();
    }

    function test_deposit_tvlCap() public {
        vault.setLimits(30_000e6, 25_000e6, 10e6, 1 days);
        deposit(alice, 20_000e6);
        usdc.mint(bob, 20_000e6);
        vm.startPrank(bob);
        usdc.approve(address(vault), type(uint256).max);
        vm.expectRevert(BallastVault.CapExceeded.selector);
        vault.requestDeposit(15_000e6);
        vm.stopPrank();
    }

    function test_cancelDeposit_refunds() public {
        uint256 id = deposit(alice, 500e6);
        vm.prank(bob);
        vm.expectRevert(BallastVault.NotRequester.selector);
        vault.cancelDeposit(id);
        vm.prank(alice);
        vm.expectRevert(BallastVault.TooEarly.selector); // no free option on NAV
        vault.cancelDeposit(id);
        vm.warp(block.timestamp + 1 days);
        _pin();
        vm.prank(alice);
        vault.cancelDeposit(id);
        assertEq(usdc.balanceOf(alice), 500e6);
        assertEq(vault.pendingDepositAssets(), 0);
        vault.settle(10);
        assertEq(vault.balanceOf(alice), 0);
    }

    function test_withdraw_paysAtNav() public {
        seedUsdc(1_000e6);
        vm.prank(alice);
        vault.requestWithdraw(400e18);
        assertEq(vault.balanceOf(alice), 600e18);
        assertEq(vault.balanceOf(address(vault)), 400e18);

        (, uint256 w) = vault.settle(10);
        assertEq(w, 1);
        assertEq(usdc.balanceOf(alice), 400e6);
        assertEq(vault.totalSupply(), 600e18);
        assertEq(vault.lastNav(), 600e6);
    }

    function test_cancelWithdraw_returnsShares() public {
        seedUsdc(1_000e6);
        vm.prank(alice);
        uint256 id = vault.requestWithdraw(400e18);
        vm.prank(alice);
        vm.expectRevert(BallastVault.TooEarly.selector);
        vault.cancelWithdraw(id);
        vm.warp(block.timestamp + 1 days);
        vm.prank(alice);
        vault.cancelWithdraw(id);
        assertEq(vault.balanceOf(alice), 1_000e18);
    }

    function test_withdraw_waitsForUsdcThenPays() public {
        seedUsdc(1_000e6);
        // Operator moves 900 USDC to the HyperCore account.
        vm.startPrank(operator);
        vault.openTransit();
        vault.sendUsdcToCore(900e6);
        vm.stopPrank();
        assertEq(gateway.lastTo(), CORE);
        assertEq(gateway.lastL1Token(), USDC_L1);
        assertEq(usdc.balanceOf(address(vault)), 100e6);

        vm.prank(alice);
        vault.requestWithdraw(500e18);
        vm.expectRevert(BallastVault.TransitIsOpen.selector);
        vault.settle(10);

        // Funds land on HyperCore spot; transit closes; NAV is whole again.
        setCore(0, 900e8, 0);
        vm.prank(operator);
        vault.closeTransit();
        assertEq(vault.nav(), 1_000e6);

        (, uint256 w) = vault.settle(10);
        assertEq(w, 0, "only 100 USDC free on Elysium");
        (,, uint256 wdLen, uint256 wdHead) = vault.queueLengths();
        assertEq(wdLen, 1);
        assertEq(wdHead, 0);

        // Funds come back to Elysium.
        usdc.mint(address(vault), 900e6);
        setCore(0, 0, 0);
        (, w) = vault.settle(10);
        assertEq(w, 1);
        assertEq(usdc.balanceOf(alice), 500e6);
    }

    function test_settle_needsLiveHyperCore() public {
        deposit(alice, 1_000e6);
        vm.warp(block.timestamp + 10); // snapshot now 10s old
        vm.expectRevert();
        vault.settle(10);
    }

    function test_settle_respectsMaxItems() public {
        deposit(alice, 100e6);
        deposit(bob, 100e6);
        (uint256 d,) = vault.settle(1);
        assertEq(d, 1);
        (uint256 depLen, uint256 depHead,,) = vault.queueLengths();
        assertEq(depLen, 2);
        assertEq(depHead, 1);
        (d,) = vault.settle(5);
        assertEq(d, 1);
    }

    // ================================================================== quotes

    function test_postQuotes_rejectsBidTooCloseToHyperCore() public {
        // mid above the HyperCore mark; a 10 bp bid is above ref * (1 - 5 bp)
        uint256 bid = uint256(3.01e7) * 9_990 / 10_000;
        uint256 limit = uint256(3e7) * 9_995 / 10_000;
        vm.expectRevert(abi.encodeWithSelector(BallastBook.BidAboveEdge.selector, bid, limit));
        postHype(3.01e7, 10, 10, 1e18, 1e18);
    }

    function test_postQuotes_rejectsAskTooCloseToHyperCore() public {
        uint256 ask = uint256(2.99e7) * 10_010 / 10_000;
        uint256 limit = (uint256(3e7) * 10_005 + 9_999) / 10_000;
        vm.expectRevert(abi.encodeWithSelector(BallastBook.AskBelowEdge.selector, ask, limit));
        postHype(2.99e7, 10, 10, 1e18, 1e18);
    }

    function test_postQuotes_onlyQuoter() public {
        T.QuoteUpdate[] memory ups = new T.QuoteUpdate[](1);
        ups[0] = T.QuoteUpdate(hypeUsdc, 3e7, 10, 10, 1e18, 1e18);
        vm.expectRevert(BallastBook.NotAuthorized.selector);
        book.postQuotes(ups);
    }

    function test_postQuotes_needsLiveHyperCore() public {
        vm.warp(block.timestamp + 5);
        vm.expectRevert();
        postHype(3e7, 10, 10, 1e18, 1e18);
    }

    function test_longTail_stepLimit() public {
        postElo(1e15, 50, 50, 1e24, 1e24);
        vm.expectRevert(BallastBook.StepTooLarge.selector);
        postElo(1.04e15, 50, 50, 1e24, 1e24); // +4% > 3% step
        postElo(1.02e15, 50, 50, 1e24, 1e24);
        vm.expectRevert(BallastBook.StepTooLarge.selector);
        postElo(1.04e15, 50, 50, 1e24, 1e24); // still within the same window: 4% from the anchor
        advance(61);
        postElo(1.05e15, 50, 50, 1e24, 1e24); // new window, anchored at 1.02e15
    }

    function test_longTail_minSpread() public {
        vm.expectRevert(BallastBook.BadParam.selector);
        postElo(1e15, 20, 50, 1e24, 1e24); // below 30 bp
    }

    // ================================================================== swaps

    function test_swap_sellHypeForUsdc() public {
        seedUsdc(10_000e6);
        postHype(3e7, 10, 10, 100e18, 100e18);
        vm.deal(trader, 1e18);
        vm.prank(trader);
        uint256 out = vault.swap{value: 1e18}(hypeUsdc, true, 1e18, 29e6, trader);
        // bid = 3e7 * 0.999; fee 5 bp of input
        assertEq(out, 29_955_015);
        assertEq(usdc.balanceOf(trader), out);
        assertEq(treasury.balance, 1e14, "20% of the 5e14 fee");
        assertEq(address(vault).balance, 1e18 - 1e14);
        (,,, uint128 bidLeft,,) = book.quotes(hypeUsdc);
        assertEq(bidLeft, 100e18 - 0.9995e18);
    }

    function test_swap_buyHypeWithUsdc() public {
        seedUsdc(10_000e6);
        vm.deal(address(vault), 20e18);
        postHype(3e7, 10, 10, 100e18, 100e18);
        usdc.mint(trader, 1_000e6);
        vm.startPrank(trader);
        usdc.approve(address(vault), 1_000e6);
        uint256 out = vault.swap(hypeUsdc, false, 300e6, 9.9e18, trader);
        vm.stopPrank();
        // ask = 3e7 * 1.001 = 30_030_000; net = 300e6 * 0.9995
        assertEq(out, uint256(299_850_000) * 1e18 / 30_030_000);
        assertEq(trader.balance, out);
    }

    function test_swap_keepsReserve() public {
        seedUsdc(10_000e6);
        vm.deal(address(vault), 1e18); // reserve is 0.5 HYPE
        postHype(3e7, 10, 10, 100e18, 100e18);
        usdc.mint(trader, 1_000e6);
        vm.startPrank(trader);
        usdc.approve(address(vault), 1_000e6);
        vm.expectRevert(BallastVault.InsufficientLiquidity.selector);
        vault.swap(hypeUsdc, false, 18e6, 0, trader); // ~0.6 HYPE
        vault.swap(hypeUsdc, false, 12e6, 0, trader); // ~0.4 HYPE
        vm.stopPrank();
    }

    function test_swap_queuedDepositsAreNotLiquidity() public {
        deposit(alice, 1_000e6); // queued, not settled
        postHype(3e7, 10, 10, 100e18, 100e18);
        vm.deal(trader, 1e18);
        vm.prank(trader);
        vm.expectRevert(BallastVault.InsufficientLiquidity.selector);
        vault.swap{value: 1e18}(hypeUsdc, true, 1e18, 0, trader);
    }

    function test_swap_staleQuoteReverts() public {
        seedUsdc(10_000e6);
        postHype(3e7, 10, 10, 100e18, 100e18);
        advance(4);
        vm.deal(trader, 1e18);
        vm.prank(trader);
        vm.expectRevert(BallastBook.StaleQuote.selector);
        vault.swap{value: 1e18}(hypeUsdc, true, 1e18, 0, trader);
    }

    function test_swap_quoteSizeIsConsumed() public {
        seedUsdc(10_000e6);
        postHype(3e7, 10, 10, 1.5e18, 1.5e18);
        vm.deal(trader, 3e18);
        vm.startPrank(trader);
        vault.swap{value: 1e18}(hypeUsdc, true, 1e18, 0, trader);
        vm.expectRevert(BallastBook.SizeExceeded.selector);
        vault.swap{value: 1e18}(hypeUsdc, true, 1e18, 0, trader);
        vm.stopPrank();
    }

    function test_swap_slippage() public {
        seedUsdc(10_000e6);
        postHype(3e7, 10, 10, 100e18, 100e18);
        vm.deal(trader, 1e18);
        vm.prank(trader);
        vm.expectRevert(BallastVault.Slippage.selector);
        vault.swap{value: 1e18}(hypeUsdc, true, 1e18, 30e6, trader);
    }

    function test_swap_wrongValue() public {
        seedUsdc(10_000e6);
        postHype(3e7, 10, 10, 100e18, 100e18);
        vm.deal(trader, 2e18);
        vm.prank(trader);
        vm.expectRevert(BallastVault.WrongValue.selector);
        vault.swap{value: 2e18}(hypeUsdc, true, 1e18, 0, trader);
    }

    function test_swap_paused() public {
        seedUsdc(10_000e6);
        postHype(3e7, 10, 10, 100e18, 100e18);
        vm.prank(guardian);
        vault.pause(true, false);
        vm.deal(trader, 1e18);
        vm.prank(trader);
        vm.expectRevert(BallastVault.SwapsPaused.selector);
        vault.swap{value: 1e18}(hypeUsdc, true, 1e18, 0, trader);
    }

    function test_longTail_exposureCap() public {
        vm.deal(address(vault), 100e18);
        postElo(1e15, 50, 50, 1e24, 1e24);
        elo.mint(trader, 100_000e18);
        vm.startPrank(trader);
        elo.approve(address(vault), type(uint256).max);
        vault.swap(eloHype, true, 15_000e18, 0, trader); // ~14.9 HYPE paid out
        vm.expectRevert(BallastBook.ExposureCap.selector);
        vault.swap(eloHype, true, 10_000e18, 0, trader); // would pass 20 HYPE net
        vm.stopPrank();
        assertGt(book.quoteExposure(eloHype), 14e18);
    }

    function test_longTail_windowCap() public {
        // exposure cap off for this test; window cap 50 HYPE per hour (both directions count)
        T.Market memory m = book.getMarket(eloHype);
        m.maxQuoteExposure = 1_000e18;
        book.setMarket(eloHype, m);
        vm.deal(address(vault), 100e18);
        postElo(1e15, 50, 50, 1e24, 1e24);
        elo.mint(trader, 100_000e18);
        vm.startPrank(trader);
        elo.approve(address(vault), type(uint256).max);
        vault.swap(eloHype, true, 45_000e18, 0, trader);
        vm.expectRevert(BallastBook.WindowCapExceeded.selector);
        vault.swap(eloHype, true, 10_000e18, 0, trader);
        vm.stopPrank();
    }

    function test_longTail_inventoryCap() public {
        T.AssetCfg memory a = book.getAsset(2);
        a.maxHold = 10_000e18;
        book.setAsset(a);
        vm.deal(address(vault), 100e18);
        postElo(1e15, 50, 50, 1e24, 1e24);
        elo.mint(trader, 100_000e18);
        vm.startPrank(trader);
        elo.approve(address(vault), type(uint256).max);
        vm.expectRevert(BallastVault.InventoryCap.selector);
        vault.swap(eloHype, true, 11_000e18, 0, trader);
        vm.stopPrank();
    }

    function test_setMarket_clearsSizesKeepsMid() public {
        postHype(3e7, 10, 10, 1e18, 1e18);
        T.Market memory m = book.getMarket(hypeUsdc);
        m.feeBps = 10;
        book.setMarket(hypeUsdc, m);
        (uint128 mid,,, uint128 bidSize, uint128 askSize,) = book.quotes(hypeUsdc);
        assertEq(mid, 3e7);
        assertEq(bidSize, 0);
        assertEq(askSize, 0);
    }

    function test_setMarket_refsMustMatchAssets() public {
        T.Market memory m = book.getMarket(eloHype);
        m.quoteRef = T.Ref.NONE; // would price HYPE at $1
        m.quoteRefIndex = 0;
        vm.expectRevert(BallastBook.BadParam.selector);
        book.setMarket(eloHype, m);
    }

    function test_setMarket_longTailNeedsCaps() public {
        T.Market memory m = book.getMarket(eloHype);
        m.maxQuoteExposure = 0;
        vm.expectRevert(BallastBook.BadParam.selector);
        book.setMarket(eloHype, m);
    }

    // ================================================================== NAV

    function _breakdown() internal view returns (int256 e, int256 p, int256 s) {
        return book.navParts(CORE, vault.usdcNotNav(), address(usdc));
    }

    function test_nav_countsEverything() public {
        seedUsdc(1_000e6);
        vm.deal(address(vault), 20e18); // $600
        setCore(250e6, 100e8, 0); // perp account $250, spot USDC $100
        // The vault buys 10,000 LT for about 9.95 HYPE through a fill.
        postElo(1e15, 50, 50, 1e24, 1e24);
        elo.mint(trader, 10_000e18);
        vm.startPrank(trader);
        elo.approve(address(vault), type(uint256).max);
        uint256 paid = vault.swap(eloHype, true, 10_000e18, 0, trader);
        vm.stopPrank();
        // LT counts at mid less 0.30%, and never above what it cost: here the cost, so buying it moved nothing.
        (int256 e, int256 p, int256 s) = _breakdown();
        uint256 hypeLeft = 20e18 - paid;
        uint256 expectedE = 1_000e6 + hypeLeft * 30 / 1e12 + paid * 30 / 1e12;
        assertApproxEqAbs(uint256(e), expectedE, 2);
        assertEq(p, 250e6);
        assertEq(s, 100e6);
        assertEq(vault.nav(), uint256(e + p + s));

        // The price falls 2.9%: now the marked-down mid is below cost. 9,970 LT x 0.000971 x 0.997 = 9.65182 HYPE.
        advance(61);
        postElo(0.971e15, 50, 50, 1e24, 1e24);
        (e,,) = _breakdown();
        assertApproxEqAbs(uint256(e), 1_000e6 + hypeLeft * 30 / 1e12 + 289_554_821, 3);
    }

    function test_nav_ignoresTokensSentToVault() public {
        seedUsdc(1_000e6);
        postElo(1e15, 50, 50, 1e24, 1e24);
        elo.mint(address(vault), 10_000_000e18); // a "donation" the vault never bought
        assertEq(vault.nav(), 1_000e6);
    }

    function test_nav_longTailCappedAtWhatItCost() public {
        vm.deal(address(vault), 20e18);
        postElo(1e15, 50, 50, 1e24, 1e24);
        elo.mint(trader, 10_000e18);
        vm.startPrank(trader);
        elo.approve(address(vault), type(uint256).max);
        uint256 paid = vault.swap(eloHype, true, 10_000e18, 0, trader);
        vm.stopPrank();
        // The quoter walks the mid up 3% per minute for an hour: the value stays capped at the HYPE paid.
        uint256 mid = 1e15;
        for (uint256 i; i < 60; ++i) {
            advance(61);
            mid = mid * 10_290 / 10_000;
            postElo(mid, 50, 50, 1e24, 1e24);
        }
        (int256 e,,) = _breakdown();
        uint256 hypeUsdNoLt = (20e18 - paid) * 30 / 1e12;
        assertApproxEqAbs(uint256(e) - hypeUsdNoLt, paid * 30 / 1e12, 2, "LT valued at no more than it cost");
    }

    function test_nav_staleLongTailMidCountsZero() public {
        vm.deal(address(vault), 20e18);
        postElo(1e15, 50, 50, 1e24, 1e24);
        elo.mint(trader, 1_000e18);
        vm.startPrank(trader);
        elo.approve(address(vault), type(uint256).max);
        uint256 paid = vault.swap(eloHype, true, 1_000e18, 0, trader);
        vm.stopPrank();
        advance(3_601);
        (int256 e,,) = _breakdown();
        assertEq(uint256(e), (20e18 - paid) * 30 / 1e12);
    }

    function test_nav_followsHypePrice() public {
        vm.deal(address(vault), 10e18);
        setHypePx(25e8);
        assertEq(vault.nav(), 250e6);
    }

    function test_nav_negativeReverts() public {
        setCore(-1e6, 0, 0);
        vm.expectRevert(BallastBook.NegativeNav.selector);
        vault.nav();
    }

    // ================================================================== operator and owner

    function test_transit_onlyOperatorOrGuardian() public {
        vm.expectRevert(BallastVault.NotAuthorized.selector);
        vm.prank(alice);
        vault.openTransit();
        vm.prank(guardian);
        vault.openTransit();
        assertTrue(vault.transitOpen());
    }

    function test_sendUsdcToCore_needsTransitAndKeepsQueuedDeposits() public {
        seedUsdc(1_000e6);
        deposit(bob, 500e6);
        vm.startPrank(operator);
        vm.expectRevert(BallastVault.InsufficientLiquidity.selector);
        vault.sendUsdcToCore(1_200e6); // only 1,000 free; bob's 500 is queued
        vault.sendUsdcToCore(1_000e6); // opens transit by itself
        vm.stopPrank();
        assertTrue(vault.transitOpen());
        assertApproxEqAbs(vault.navAtTransitOpen(), 1e6, 1, "1 USDC a share");
        // Money in flight: the operator cannot close transit until NAV is whole again.
        vm.prank(operator);
        vm.expectPartialRevert(BallastVault.TransitShort.selector);
        vault.closeTransit();
        setCore(0, 1_000e8, 0);
        vm.prank(operator);
        vault.closeTransit();
    }

    function test_sendHypeToCore_keepsReserve() public {
        vm.deal(address(vault), 5e18);
        vm.startPrank(operator);
        vault.openTransit();
        vm.expectRevert(BallastVault.InsufficientLiquidity.selector);
        vault.sendHypeToCore(4.6e18);
        vault.sendHypeToCore(4.5e18);
        vm.stopPrank();
        assertEq(arbSys.lastDestination(), CORE);
        assertEq(arbSys.lastValue(), 4.5e18);
    }

    function test_moveCoreUsd_emitsIntent() public {
        vm.prank(operator);
        bytes32 id = vault.moveCoreUsd(100e6, true);
        assertTrue(id != bytes32(0));
    }

    function test_dispatchToCore_onlySelfDirectedCalls() public {
        bytes memory bad = abi.encodeWithSelector(ICoreAccount.execute.selector, address(1), 0, bytes(""));
        vm.expectRevert(abi.encodeWithSelector(BallastBook.DispatchNotAllowed.selector, ICoreAccount.execute.selector));
        vault.dispatchToCore(bad);

        bytes memory bad2 = abi.encodeWithSelector(ICoreAccount.executeBatch.selector, new bytes[](0));
        vm.expectRevert(
            abi.encodeWithSelector(BallastBook.DispatchNotAllowed.selector, ICoreAccount.executeBatch.selector)
        );
        vault.dispatchToCore(bad2);

        // Unknown HyperCore token: refused.
        bytes memory other = abi.encodeWithSelector(ICoreAccount.bridgeFromCore.selector, uint64(7), uint64(2), uint32(0));
        vm.expectRevert(
            abi.encodeWithSelector(BallastBook.DispatchNotAllowed.selector, ICoreAccount.bridgeFromCore.selector)
        );
        vault.dispatchToCore(other);

        // USDC off HyperCore: allowed, and it opens transit.
        bytes memory ok = abi.encodeWithSelector(ICoreAccount.bridgeFromCore.selector, USDC_CORE_TOKEN, uint64(2), uint32(0));
        vault.dispatchToCore(ok);
        assertEq(arbSys.lastDestination(), CORE);
        assertEq(arbSys.lastData(), ok);
        assertTrue(vault.transitOpen());
    }

    function test_dispatchToCore_argumentChecks() public {
        bytes4 own = bytes4(keccak256("transferOwnership(address)"));
        vm.expectRevert(abi.encodeWithSelector(BallastBook.DispatchNotAllowed.selector, own));
        vault.dispatchToCore(abi.encodeWithSelector(own, alice)); // only renouncing is allowed
        vault.dispatchToCore(abi.encodeWithSelector(own, address(0)));

        bytes memory badRefund = abi.encodeWithSelector(
            ICoreAccount.bridgeToElysium.selector, USDC_L1, alice, 1e6, uint256(1e9), uint256(1e5), uint256(1e9)
        );
        vm.expectRevert(
            abi.encodeWithSelector(BallastBook.DispatchNotAllowed.selector, ICoreAccount.bridgeToElysium.selector)
        );
        vault.dispatchToCore(badRefund);

        bytes memory bigFee = abi.encodeWithSelector(
            ICoreAccount.rotateAndSync.selector, uint256(1 ether), uint256(1e5), uint256(1e9)
        );
        vm.expectRevert(abi.encodeWithSelector(BallastBook.DispatchNotAllowed.selector, bytes4(0)));
        vault.dispatchToCore(bigFee);
    }

    function test_dispatchToCore_roles() public {
        bytes memory into = abi.encodeWithSelector(ICoreAccount.bridgeToCore.selector, USDC_L1, USDC_CORE_TOKEN, uint256(1e6), uint32(0));
        bytes memory outOf = abi.encodeWithSelector(ICoreAccount.bridgeFromCore.selector, USDC_CORE_TOKEN, uint64(2), uint32(0));
        bytes memory shard = abi.encodeWithSelector(ICoreAccount.updateShardParent.selector, uint32(2), bytes32(uint256(5)), true);
        vm.prank(alice);
        vm.expectRevert(BallastVault.NotAuthorized.selector);
        vault.dispatchToCore(into);

        // Operator: into HyperCore only, and the transit it opens records NAV.
        vm.prank(operator);
        vault.dispatchToCore(into);
        assertEq(vault.navAtTransitOpen(), 0);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(BallastBook.DispatchNotAllowed.selector, ICoreAccount.bridgeFromCore.selector));
        vault.dispatchToCore(outOf);

        // Guardian: out of HyperCore too; afterwards only the guardian or owner can close transit.
        vm.prank(guardian);
        vault.dispatchToCore(outOf);
        assertEq(vault.navAtTransitOpen(), type(uint256).max);
        vm.prank(operator);
        vm.expectPartialRevert(BallastVault.TransitShort.selector);
        vault.closeTransit();
        vm.prank(guardian);
        vm.expectRevert(abi.encodeWithSelector(BallastBook.DispatchNotAllowed.selector, ICoreAccount.updateShardParent.selector));
        vault.dispatchToCore(shard);
        vault.dispatchToCore(shard); // owner only
        vm.prank(guardian);
        vault.closeTransit();
    }

    function test_dispatchToCore_onlyNavDexes() public {
        bytes memory hip3 = abi.encodeWithSelector(ICoreAccount.bridgeToCore.selector, USDC_L1, USDC_CORE_TOKEN, uint256(1e6), uint32(1));
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(BallastBook.DispatchNotAllowed.selector, ICoreAccount.bridgeToCore.selector));
        vault.dispatchToCore(hip3);
    }

    function test_pause_guardianCannotUnpause() public {
        vm.prank(guardian);
        vault.pause(true, true);
        vm.prank(guardian);
        vm.expectRevert(BallastVault.NotAuthorized.selector);
        vault.pause(false, true);
        vault.pause(false, false);
        assertFalse(vault.swapsPaused());
    }

    function test_hookFill_onlyHook() public {
        vm.expectRevert(BallastVault.NotAuthorized.selector);
        vault.hookFill(hypeUsdc, true, true, 1e18, 0, 0, false);
    }

    function test_ownership_twoStep() public {
        vault.transferOwnership(alice);
        assertEq(vault.owner(), address(this));
        vm.prank(alice);
        vault.acceptOwnership();
        assertEq(vault.owner(), alice);
        vm.expectRevert(BallastVault.NotAuthorized.selector);
        vault.setLimits(1, 1, 1, 0);
    }

    function test_treasuryShareCapped() public {
        vm.expectRevert(BallastVault.BadParam.selector);
        vault.setTreasury(treasury, 5_001);
    }

    function test_withdraw_minimumUnlessFullBalance() public {
        seedUsdc(1_000e6);
        vm.prank(alice);
        vm.expectRevert(BallastVault.BelowMinimum.selector);
        vault.requestWithdraw(1e18); // worth 1 USDC, minimum is 10
        vm.prank(alice);
        vault.requestWithdraw(1_000e18); // whole balance is always allowed
    }

    function test_blockedWithdrawerDoesNotStallQueue() public {
        BlockingToken busd = new BlockingToken();
        // A second vault whose USDC can block an address, wired like the main one.
        uint256 n = vm.getNonce(address(this));
        address predicted = vm.computeCreateAddress(address(this), n + 2);
        BallastBook b2 = new BallastBook(predicted, owner);
        BallastHedger h2 = new BallastHedger(predicted, b2, owner);
        BallastVault v2 = new BallastVault(owner, b2, h2, address(busd), USDC_L1, address(gateway), 1, address(0), CORE);
        b2.setAsset(T.AssetCfg(address(busd), 6, T.Ref.NONE, 0, 0, 0, 0, 0));
        v2.setLimits(0, 0, 10e6, 1 days);

        address[2] memory users = [alice, bob];
        for (uint256 i; i < 2; ++i) {
            busd.mint(users[i], 100e6);
            vm.startPrank(users[i]);
            busd.approve(address(v2), 100e6);
            v2.requestDeposit(100e6);
            vm.stopPrank();
        }
        v2.settle(10);
        vm.prank(alice);
        v2.requestWithdraw(100e18);
        vm.prank(bob);
        v2.requestWithdraw(100e18);
        busd.setBlocked(alice, true);

        (, uint256 w) = v2.settle(10);
        assertEq(w, 2, "both settled");
        assertEq(busd.balanceOf(bob), 100e6, "bob paid despite alice being blocked");
        assertEq(v2.owedUsdcOf(alice), 100e6);
        assertEq(v2.nav(), 0, "owed USDC is not NAV");

        address fresh = makeAddr("aliceFresh");
        vm.prank(alice);
        v2.claimOwed(fresh);
        assertEq(busd.balanceOf(fresh), 100e6);
        assertEq(v2.owedUsdc(), 0);
    }

    function test_swap_rejectsFeeOnTransferInput() public {
        TaxToken tax = new TaxToken();
        book.setAsset(T.AssetCfg(address(tax), 18, T.Ref.NONE, 0, 0, 0, 0, 0));
        uint256 id = book.setMarket(
            0,
            T.Market(address(tax), NATIVE, 18, 18, T.Ref.NONE, 0, T.Ref.PERP, HYPE_PERP, 30, 300, 30, 3_000, 0, 0, 0, 10e18, true)
        );
        vm.deal(address(vault), 10e18);
        T.QuoteUpdate[] memory ups = new T.QuoteUpdate[](1);
        ups[0] = T.QuoteUpdate(id, 1e15, 50, 50, 1e24, 1e24);
        vm.prank(quoter);
        book.postQuotes(ups);
        tax.mint(trader, 1_000e18);
        vm.startPrank(trader);
        tax.approve(address(vault), type(uint256).max);
        vm.expectRevert(BallastVault.WrongValue.selector);
        vault.swap(id, true, 1_000e18, 0, trader);
        vm.stopPrank();
    }

    // ================================================================== fuzz

    /// @dev Depositing then withdrawing at an unchanged NAV never returns more than was paid in.
    function testFuzz_depositWithdraw_noFreeValue(uint256 a, uint256 b) public {
        a = bound(a, 10e6, 25_000e6);
        b = bound(b, 10e6, 25_000e6);
        deposit(alice, a);
        vault.settle(10);
        deposit(bob, b);
        vault.settle(10);
        uint256 sh = vault.balanceOf(bob);
        vm.prank(bob);
        vault.requestWithdraw(sh);
        vault.settle(10);
        assertLe(usdc.balanceOf(bob), b);
        assertApproxEqAbs(usdc.balanceOf(bob), b, 2);
    }

    /// @dev A fill never pays out more than the quoted price allows.
    function testFuzz_sellFill_atOrBelowBid(uint256 amt) public {
        amt = bound(amt, 1e12, 50e18);
        seedUsdc(25_000e6);
        postHype(3e7, 10, 10, 100e18, 100e18);
        vm.deal(trader, amt);
        vm.prank(trader);
        uint256 out = vault.swap{value: amt}(hypeUsdc, true, amt, 0, trader);
        uint256 bound_ = amt * 29_970_000 / 1e18;
        assertLe(out, bound_);
    }
}
