// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {EL1ReadTestBase} from "../lib/elysium-lib/test/helpers/EL1ReadTestBase.sol";
import {EL1WriteTestBase} from "../lib/elysium-lib/test/helpers/EL1WriteTestBase.sol";
import {ElysiumAccountFactory} from "elysium-lib/contracts/ElysiumAccountFactory.sol";
import {IElysiumAccountFactory} from "elysium-lib/interfaces/IElysiumAccountFactory.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {PoolManager} from "v4-core/PoolManager.sol";
import {Deploy} from "../script/Deploy.s.sol";
import {BallastVault} from "../src/BallastVault.sol";
import {BallastBook} from "../src/BallastBook.sol";
import {BallastHedger} from "../src/BallastHedger.sol";
import {BallastHook} from "../src/BallastHook.sol";
import {MockToken, MockL2Gateway, MockArbSys} from "./helpers/BallastTestBase.sol";

contract DeployScriptTest is EL1ReadTestBase, EL1WriteTestBase {
    address internal proposer = makeAddr("proposer");

    function setUp() public override(EL1ReadTestBase, EL1WriteTestBase) {
        EL1ReadTestBase.setUp();
        EL1WriteTestBase.setUp();
        vm.etch(address(0x64), address(new MockArbSys()).code);
    }

    function test_deployScript_endToEnd() public {
        ElysiumAccountFactory factory = new ElysiumAccountFactory();
        MockToken usdc = new MockToken("USD Coin", "USDC", 6);
        MockL2Gateway gw = new MockL2Gateway(usdc);
        PoolManager pm = new PoolManager(address(this));

        vm.setEnv("ACCOUNT_FACTORY", vm.toString(address(factory)));
        vm.setEnv("VAULT_SALT", vm.toString(keccak256("ballast-testnet-1")));
        vm.setEnv("USDC", vm.toString(address(usdc)));
        vm.setEnv("USDC_L1", vm.toString(address(0x5dC1)));
        vm.setEnv("L2_GATEWAY_ROUTER", vm.toString(address(gw)));
        vm.setEnv("EPOCH", "1");
        vm.setEnv("POOL_MANAGER", vm.toString(address(pm)));
        vm.setEnv("TIMELOCK_DELAY", "86400");
        vm.setEnv("TIMELOCK_PROPOSER", vm.toString(proposer));
        vm.setEnv("QUOTER", vm.toString(makeAddr("quoter")));
        vm.setEnv("GUARDIAN", vm.toString(makeAddr("guardian")));
        vm.setEnv("OPERATOR", vm.toString(makeAddr("operator")));
        vm.setEnv("TREASURY", vm.toString(makeAddr("treasury")));
        vm.setEnv("BRIDGE_REFUND_TO", vm.toString(makeAddr("refund")));

        Deploy script = new Deploy();
        vm.recordLogs();
        script.run();

        // Find what was deployed from the factory's event and the book's vault pointer.
        address vaultAddr;
        bytes32 salt = keccak256("ballast-testnet-1");
        // The broadcaster in tests is Foundry's default sender.
        vaultAddr = IElysiumAccountFactory(address(factory)).computeAddress(tx.origin, salt);
        BallastVault vault = BallastVault(payable(vaultAddr));
        assertGt(vaultAddr.code.length, 0, "vault deployed at the predicted address");
        assertEq(vault.coreAccount(), vaultAddr, "same-address CoreAccount link");

        BallastBook book = vault.book();
        BallastHedger hedger = vault.hedger();
        address hookAddr = vault.hook();
        assertEq(uint160(hookAddr) & uint160((1 << 14) - 1), uint160((1 << 13) | (1 << 11) | (1 << 7) | (1 << 3)));
        assertEq(book.marketsCount(), 2);
        assertEq(hedger.hedgesCount(), 1);

        // Handover: the timelock must accept.
        address timelock = vault.pendingOwner();
        assertEq(book.pendingOwner(), timelock);
        assertEq(hedger.pendingOwner(), timelock);
        assertEq(BallastHook(payable(hookAddr)).owner(), timelock);

        address[] memory targets = new address[](3);
        targets[0] = address(vault);
        targets[1] = address(book);
        targets[2] = address(hedger);
        uint256[] memory values = new uint256[](3);
        bytes[] memory data = new bytes[](3);
        for (uint256 i; i < 3; ++i) {
            data[i] = abi.encodeWithSignature("acceptOwnership()");
        }
        vm.prank(proposer);
        TimelockController(payable(timelock)).scheduleBatch(targets, values, data, 0, 0, 86_400);
        vm.warp(block.timestamp + 86_400);
        vm.expectRevert(); // only the named executor (the proposer by default) may execute
        TimelockController(payable(timelock)).executeBatch(targets, values, data, 0, 0);
        vm.prank(proposer);
        TimelockController(payable(timelock)).executeBatch(targets, values, data, 0, 0);
        assertEq(vault.owner(), timelock);
        assertEq(book.owner(), timelock);
        assertEq(hedger.owner(), timelock);
    }
}
