// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Vm} from "forge-std/Vm.sol";
import {BallastTestBase} from "./helpers/BallastTestBase.sol";
import {BallastVault} from "../src/BallastVault.sol";
import {BallastHedger} from "../src/BallastHedger.sol";
import {BallastTypes as T} from "../src/BallastTypes.sol";
import {EL1Actions} from "elysium-lib/libraries/el1write/EL1Actions.sol";
import {IEL1Write} from "elysium-lib/interfaces/IEL1Write.sol";

contract BallastHedgerTest is BallastTestBase {
    bytes32 internal constant HEDGE_ORDER_SIG =
        keccak256("HedgeOrder(uint256,bytes32,bool,uint64,uint64,int256,int256)");

    function _sellHypeToVault(uint256 amt) internal {
        postHype(3e7, 10, 10, 1_000e18, 1_000e18);
        vm.deal(trader, amt);
        vm.prank(trader);
        vault.swap{value: amt}(hypeUsdc, true, amt, 0, trader);
    }

    function _lastHedge() internal returns (bool isBuy, uint64 sz, uint64 px, int256 target, int256 current) {
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i = logs.length; i > 0; --i) {
            Vm.Log memory l = logs[i - 1];
            if (l.emitter == address(vault) && l.topics[0] == HEDGE_ORDER_SIG) {
                (, isBuy, sz, px, target, current) = abi.decode(l.data, (bytes32, bool, uint64, uint64, int256, int256));
                return (isBuy, sz, px, target, current);
            }
        }
        revert("no HedgeOrder");
    }

    /// @dev One IOC order with a deadline of half the cooldown (1 s cooldown in the test config).
    function _order(bool isBuy, uint64 px, uint64 sz, bool reduceOnly, uint64 nowMs) internal pure returns (bytes memory) {
        IEL1Write.OrderElem[] memory o = new IEL1Write.OrderElem[](1);
        o[0] = IEL1Write.OrderElem(HYPE_PERP, isBuy, px, sz, reduceOnly, EL1Actions.TIF_IOC, 0);
        return EL1Actions.batchLimitOrderDeadline(nowMs + 500, o);
    }

    function test_hedge_countsHypeInTransit() public {
        vm.deal(address(vault), 10e18);
        vm.prank(operator);
        vault.sendHypeToCore(4e18); // leaves Elysium, not yet on HyperCore
        (int256 target,,) = hedger.hedgeDelta(0, CORE, vault.usdcNotNav(), address(usdc), vault.transitHype());
        assertEq(target, -10e8, "HYPE in flight is still hedged");
    }

    function test_hedge_shortsWhatTheVaultBought() public {
        seedUsdc(10_000e6);
        _sellHypeToVault(10e18); // vault keeps 10 HYPE less the treasury's fee share (1e15)
        (int256 target, int256 current, int256 delta) = hedger.hedgeDelta(0, CORE, vault.usdcNotNav(), address(usdc), vault.transitHype());
        assertEq(target, -999_900_000);
        assertEq(current, 0);
        assertEq(delta, -999_900_000);

        vm.recordLogs();
        vault.rebalanceHedge(0);
        (bool isBuy, uint64 sz, uint64 px, int256 t, int256 c) = _lastHedge();
        assertFalse(isBuy);
        assertEq(sz, 999_000_000, "rounded down to the 0.01 HYPE lot");
        assertEq(px, 2_985_000_000, "mark less 50 bp, on tick");
        assertEq(t, -999_900_000);
        assertEq(c, 0);
    }

    function test_hedge_actionIsIocWithDeadline() public {
        seedUsdc(10_000e6);
        _sellHypeToVault(10e18);
        T.HedgePlan memory p = hedger.hedgeOrder(0, CORE, 0, address(usdc), 0);
        assertEq(p.action, _order(false, 2_985_000_000, 999_000_000, false, p.nowMs));
    }

    function test_hedge_cooldownAndCoreGap() public {
        seedUsdc(10_000e6);
        _sellHypeToVault(10e18);
        vault.rebalanceHedge(0);
        vm.expectRevert(BallastHedger.HedgeCooldown.selector);
        vault.rebalanceHedge(0);

        // Time passes but HyperCore has not moved on: still blocked.
        vm.warp(block.timestamp + 2);
        pinAt(coreHeight, uint64(block.timestamp) * 1_000);
        vm.expectRevert(BallastHedger.HedgeCooldown.selector);
        vault.rebalanceHedge(0);
    }

    function test_hedge_nothingToDoOnceFilled() public {
        seedUsdc(10_000e6);
        _sellHypeToVault(10e18);
        vault.rebalanceHedge(0);
        advance(2);
        setCore(0, 0, -999); // short 9.99 HYPE now visible
        vm.expectRevert(BallastHedger.NoHedgeNeeded.selector);
        vault.rebalanceHedge(0);
    }

    function test_hedge_buysBackReduceOnlyWhenInventoryLeaves() public {
        seedUsdc(10_000e6);
        setCore(0, 0, -1_000); // short 10 HYPE, but the vault holds none
        T.HedgePlan memory p = hedger.hedgeOrder(0, CORE, 0, address(usdc), 0);
        assertTrue(p.isBuy);
        assertEq(p.sz1e8, 1_000_000_000);
        assertEq(p.px1e8, 3_015_000_000);
        assertEq(p.action, _order(true, 3_015_000_000, 1_000_000_000, true, p.nowMs));
    }

    function test_hedge_clampsToMaxSize() public {
        T.Hedge memory h = hedger.getHedge(0);
        h.maxSz1e8 = 2e8;
        hedger.setHedge(0, h);
        seedUsdc(10_000e6);
        _sellHypeToVault(10e18);
        T.HedgePlan memory p = hedger.hedgeOrder(0, CORE, 0, address(usdc), 0);
        assertEq(p.sz1e8, 2e8);
    }

    function test_hedge_partialRatio() public {
        T.Hedge memory h = hedger.getHedge(0);
        h.ratioBps = 5_000;
        hedger.setHedge(0, h);
        vm.deal(address(vault), 10e18);
        (int256 target,,) = hedger.hedgeDelta(0, CORE, vault.usdcNotNav(), address(usdc), vault.transitHype());
        assertEq(target, -5e8);
    }

    function test_hedge_countsCoreSpotWhenAsked() public {
        // Treat the HyperCore USDC spot balance as exposure (any spot token works the same way).
        T.Hedge memory h = hedger.getHedge(0);
        h.coreSpotIdx = 0;
        hedger.setHedge(0, h);
        vm.deal(address(vault), 1e18);
        setCore(0, 2e8, 0);
        (int256 target,,) = hedger.hedgeDelta(0, CORE, vault.usdcNotNav(), address(usdc), vault.transitHype());
        assertEq(target, -3e8);
    }

    function test_hedge_needsLiveHyperCore() public {
        vm.deal(address(vault), 10e18);
        vm.warp(block.timestamp + 5);
        vm.expectRevert();
        vault.rebalanceHedge(0);
    }

    function test_hedge_inactive() public {
        T.Hedge memory h = hedger.getHedge(0);
        h.active = false;
        hedger.setHedge(0, h);
        vm.deal(address(vault), 10e18);
        vm.expectRevert(BallastHedger.BadParam.selector);
        vault.rebalanceHedge(0);
    }

    function test_markHedged_onlyVault() public {
        vm.expectRevert(BallastHedger.NotAuthorized.selector);
        hedger.markHedged(0, 1, 1, 1);
    }

    function test_setHedge_rejectsBadParams() public {
        T.Hedge memory h = hedger.getHedge(0);
        h.slippageBps = 501;
        vm.expectRevert(BallastHedger.BadParam.selector);
        hedger.setHedge(0, h);
        h = hedger.getHedge(0);
        h.coreSpotIdx = 5;
        vm.expectRevert(BallastHedger.BadParam.selector);
        hedger.setHedge(0, h);
        h = hedger.getHedge(0);
        vm.prank(alice);
        vm.expectRevert(BallastHedger.NotAuthorized.selector);
        hedger.setHedge(0, h);
    }
}
