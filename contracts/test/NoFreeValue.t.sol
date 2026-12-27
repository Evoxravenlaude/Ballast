// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {BallastTestBase} from "./helpers/BallastTestBase.sol";
import {BallastVault} from "../src/BallastVault.sol";

/// Random deposit / settle / trade / withdraw sequences at constant fair prices: the attacker must never end richer.
contract NoFreeValueFuzz is BallastTestBase {
    address internal mallory = makeAddr("mallory");
    uint256 internal constant START_LT = 40_000e18;

    function _wealth() internal view returns (uint256) {
        return usdc.balanceOf(mallory) + mallory.balance * 30 / 1e12 + elo.balanceOf(mallory) * 30 / 1e15;
    }

    function _run(uint256 seed, bool lt) internal {
        seedUsdc(10_000e6);
        vm.deal(address(vault), 80e18);
        vault.setGuards(25, 5_000);
        resetAnchor();
        elo.mint(mallory, START_LT);
        vm.deal(mallory, 200e18);
        usdc.mint(mallory, 60_000e6);
        vm.startPrank(mallory);
        elo.approve(address(vault), type(uint256).max);
        usdc.approve(address(vault), type(uint256).max);
        vm.stopPrank();
        vault.setLimits(1_000_000e6, 0, 10e6, 1 days);
        uint256 w0 = _wealth();
        for (uint256 i; i < 24; ++i) {
            seed = uint256(keccak256(abi.encode(seed, i)));
            uint256 op = seed % 7;
            uint256 x = (seed >> 16);
            advance(i % 5 == 4 ? 3_601 : 1);
            postHype(3e7, 5, 5, 1_000e18, 1_000e18);
            postElo(1e15, 30, 30, 1e24, 1e24);
            vm.startPrank(mallory);
            if (op == 0) {
                try vault.requestDeposit(10e6 + x % 20_000e6) {} catch {}
            } else if (op == 1) {
                uint256 b = vault.balanceOf(mallory);
                if (b > 100e18) try vault.requestWithdraw(50e18 + x % (b - 50e18)) {} catch {}
            } else if (op == 2) {
                uint256 a = 1e15 + x % 60e18;
                if (a < mallory.balance) try vault.swap{value: a}(hypeUsdc, true, a, 0, mallory) {} catch {}
            } else if (op == 3) {
                try vault.swap(hypeUsdc, false, 1e6 + x % 2_000e6, 0, mallory) {} catch {}
            } else if (op == 4 && lt) {
                try vault.swap(eloHype, true, 1e15 + x % 15_000e18, 0, mallory) {} catch {}
            } else if (op == 5 && lt) {
                uint256 a = 1e12 + x % 15e18;
                if (a < mallory.balance) try vault.swap{value: a}(eloHype, false, a, 0, mallory) {} catch {}
            } else {
                try vault.settle(1 + x % 4) {} catch {}
            }
            vm.stopPrank();
        }
        // leave entirely
        vault.settle(100);
        uint256 all = vault.balanceOf(mallory);
        if (all != 0) {
            vm.prank(mallory);
            try vault.requestWithdraw(all) {} catch {}
        }
        vault.settle(100);
        // count anything still queued or held at the withdrawal price
        uint256 left = (vault.balanceOf(mallory) + vault.pendingWithdrawSharesOf(mallory)) * vault.lastPpsX18() / 1e18;
        left += vault.pendingDepositOf(mallory);
        assertLe(_wealth() + left, w0 + 5, "free value");
        // books stay consistent
        assertEq(book.baseHeld(eloHype) == 0, book.costBasis(eloHype) == 0, "cost and stock go to zero together");
        assertGe(elo.balanceOf(address(vault)), book.baseHeld(eloHype), "tracked stock is really there");
        assertEq(vault.usdcNotNav(), vault.pendingDepositAssets() + vault.owedUsdc());
        assertGe(usdc.balanceOf(address(vault)), vault.usdcNotNav());
    }

    /// forge-config: default.fuzz.runs = 256
    function testFuzz_noFreeValue_hypeOnly(uint256 seed) public {
        _run(seed, false);
    }

    /// forge-config: default.fuzz.runs = 256
    function testFuzz_noFreeValue_withLongTail(uint256 seed) public {
        _run(seed, true);
    }
}
