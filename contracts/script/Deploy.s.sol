// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {IElysiumAccountFactory} from "elysium-lib/interfaces/IElysiumAccountFactory.sol";
import {IEL1WriteRegistry} from "elysium-lib/interfaces/IEL1WriteRegistry.sol";
import {EL1Write} from "elysium-lib/libraries/el1write/EL1Write.sol";
import {IPoolManager} from "v4-core/interfaces/IPoolManager.sol";
import {IHooks} from "v4-core/interfaces/IHooks.sol";
import {Hooks} from "v4-core/libraries/Hooks.sol";
import {TickMath} from "v4-core/libraries/TickMath.sol";
import {PoolKey} from "v4-core/types/PoolKey.sol";
import {Currency} from "v4-core/types/Currency.sol";
import {BallastVault} from "../src/BallastVault.sol";
import {BallastBook} from "../src/BallastBook.sol";
import {BallastHedger} from "../src/BallastHedger.sol";
import {BallastHook} from "../src/BallastHook.sol";
import {IBallastVault} from "../src/interfaces/IBallastVault.sol";
import {BallastTypes as T} from "../src/BallastTypes.sol";

/// @notice Deploys the hook with CREATE2 so its address can carry the v4 permission bits.
contract BallastHookDeployer {
    address internal immutable creator = msg.sender;

    event Deployed(address hook, bytes32 salt);

    function deploy(bytes32 salt, bytes calldata initCode) external returns (address hook) {
        require(msg.sender == creator, "creator only");
        assembly {
            let p := mload(0x40)
            calldatacopy(p, initCode.offset, initCode.length)
            hook := create2(0, p, initCode.length, salt)
        }
        require(hook != address(0), "create2 failed");
        emit Deployed(hook, salt);
    }
}

/// @title Deploy (Elysium)
/// @notice Deploys a Ballast vault on Elysium: timelock, book, hedger, vault (same address as its HyperEVM
///         CoreAccount, through Kinetiq's ElysiumAccountFactory), and the Uniswap v4 hook with the HYPE/USDC pool.
///         Then configures the first market and hands every contract to the timelock.
///
///         Run with a keystore account, never a raw key in the environment. Elysium's precompiles hold `0xfe`
///         sentinel code, so skip Foundry's on-fork simulation and let the node execute:
///           forge script script/Deploy.s.sol --rpc-url $ELYSIUM_RPC --account ballast-deployer \
///             --skip-simulation --broadcast
///         Activate the vault address on HyperCore BEFORE this runs (see docs/RUNBOOK.md, anti-squat step).
///
///         The same deployer EOA and VAULT_SALT must then run script/DeployCoreAccount.s.sol on HyperEVM.
contract Deploy is Script {
    uint160 internal constant HOOK_FLAGS = uint160(
        Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_ADD_LIQUIDITY_FLAG | Hooks.BEFORE_SWAP_FLAG
            | Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG
    );

    struct Cfg {
        address factory;
        bytes32 vaultSalt;
        address usdc;
        address usdcL1;
        address gatewayRouter;
        uint32 epoch;
        address poolManager;
        uint256 timelockDelay;
        address proposer;
        address executor;
        address quoter;
        address guardian;
        address operator;
        address treasury;
        uint32 hypePerp;
        uint8 hypeSzDec;
        uint128 tvlCap;
        uint128 userCap;
        uint128 minRequest;
        uint64 usdcCoreToken;
        uint64 hypeCoreToken;
        address bridgeRefundTo;
        uint128 maxRetryableFee;
    }

    function _cfg() internal view returns (Cfg memory c) {
        c.factory = vm.envAddress("ACCOUNT_FACTORY");
        c.vaultSalt = vm.envBytes32("VAULT_SALT");
        c.usdc = vm.envAddress("USDC");
        c.usdcL1 = vm.envAddress("USDC_L1");
        c.gatewayRouter = vm.envAddress("L2_GATEWAY_ROUTER");
        c.epoch = uint32(vm.envUint("EPOCH"));
        c.poolManager = vm.envAddress("POOL_MANAGER");
        c.timelockDelay = vm.envOr("TIMELOCK_DELAY", uint256(2 days));
        c.proposer = vm.envAddress("TIMELOCK_PROPOSER");
        c.executor = vm.envOr("TIMELOCK_EXECUTOR", c.proposer); // a named executor, not "anyone"
        c.quoter = vm.envAddress("QUOTER");
        c.guardian = vm.envAddress("GUARDIAN");
        c.operator = vm.envAddress("OPERATOR");
        c.treasury = vm.envAddress("TREASURY");
        c.hypePerp = uint32(vm.envOr("HYPE_PERP", uint256(159)));
        c.hypeSzDec = uint8(vm.envOr("HYPE_SZ_DECIMALS", uint256(2)));
        c.tvlCap = uint128(vm.envOr("TVL_CAP", uint256(25_000e6)));
        c.userCap = uint128(vm.envOr("USER_CAP", uint256(2_500e6)));
        c.minRequest = uint128(vm.envOr("MIN_REQUEST", uint256(10e6)));
        c.usdcCoreToken = uint64(vm.envOr("USDC_CORE_TOKEN", uint256(0)));
        c.hypeCoreToken = uint64(vm.envOr("HYPE_CORE_TOKEN", uint256(1105))); // testnet; mainnet is 150
        c.bridgeRefundTo = vm.envAddress("BRIDGE_REFUND_TO"); // an EOA (no code on HyperEVM)
        c.maxRetryableFee = uint128(vm.envOr("MAX_RETRYABLE_FEE", uint256(0.05 ether)));
    }

    function run() external {
        Cfg memory c = _cfg();
        vm.startBroadcast();
        (, address deployer,) = vm.readCallers();

        // 1. Timelock (no admin; proposer is the team multisig).
        address[] memory proposers = new address[](1);
        proposers[0] = c.proposer;
        address[] memory executors = new address[](1);
        executors[0] = c.executor;
        TimelockController timelock = new TimelockController(c.timelockDelay, proposers, executors, address(0));

        // 2-3. Book, hedger and vault (same address as its HyperEVM CoreAccount).
        (BallastBook book, BallastHedger hedger, BallastVault vault) = _deployCore(c, deployer);

        // 4. First market: HYPE/USDC, hedged on the HYPE perp.
        _configure(c, book, hedger, vault);

        // 5. Hook with mined address bits, then the HYPE/USDC pool.
        BallastHook hook = _deployHook(c, vault, deployer);
        vault.setRole("hook", address(hook));
        PoolKey memory key = PoolKey({
            currency0: Currency.wrap(address(0)),
            currency1: Currency.wrap(c.usdc),
            fee: 0,
            tickSpacing: 1,
            hooks: IHooks(address(hook))
        });
        IPoolManager(c.poolManager).initialize(key, TickMath.getSqrtPriceAtTick(0));
        hook.registerPool(key, 1);

        // 6. Hand over to the timelock. Vault, book and hedger need `acceptOwnership` through the timelock.
        vault.transferOwnership(address(timelock));
        book.transferOwnership(address(timelock));
        hedger.transferOwnership(address(timelock));
        hook.setOwner(address(timelock));
        vm.stopBroadcast();

        _logHandover(timelock, vault, book, hedger);
        console2.log("timelock", address(timelock));
        console2.log("book    ", address(book));
        console2.log("hedger  ", address(hedger));
        console2.log("vault   ", address(vault));
        console2.log("hook    ", address(hook));
    }

    function _deployCore(Cfg memory c, address deployer)
        internal
        returns (BallastBook book, BallastHedger hedger, BallastVault vault)
    {
        // Book and hedger point at the vault's predicted address. The deployer owns them until handover.
        address predicted = IElysiumAccountFactory(c.factory).computeAddress(deployer, c.vaultSalt);
        book = new BallastBook(predicted, deployer);
        hedger = new BallastHedger(predicted, book, deployer);
        bytes memory initCode = abi.encodePacked(type(BallastVault).creationCode, _vaultArgs(c, deployer, book, hedger));
        // Local script collection cannot run the real 0x3335 registry (sentinel code onchain); stand it in.
        if (EL1Write.REGISTRY_ADDRESS.code.length == 1) {
            uint256 word = EL1Write.encodeLink(c.epoch, 0, predicted);
            vm.mockCall(EL1Write.REGISTRY_ADDRESS, abi.encodeCall(IEL1WriteRegistry.setLink, (word)), "");
            vm.mockCall(
                EL1Write.REGISTRY_ADDRESS, abi.encodeCall(IEL1WriteRegistry.linkOf, (predicted)), abi.encode(word)
            );
        }
        address v = IElysiumAccountFactory(c.factory).deployElysium(c.vaultSalt, initCode);
        require(v == predicted, "vault address mismatch");
        vault = BallastVault(payable(v));
    }

    function _vaultArgs(Cfg memory c, address deployer, BallastBook book, BallastHedger hedger)
        internal
        pure
        returns (bytes memory)
    {
        return abi.encode(deployer, book, hedger, c.usdc, c.usdcL1, c.gatewayRouter, c.epoch, c.factory, address(0));
    }

    function _configure(Cfg memory c, BallastBook book, BallastHedger hedger, BallastVault vault) internal {
        book.setAsset(T.AssetCfg(c.usdc, 6, T.Ref.NONE, 0, 0, 0, 0, 0));
        book.setAsset(T.AssetCfg(address(0), 18, T.Ref.PERP, c.hypePerp, 0, 0, 1_000e18, 1e18));
        uint256 id = book.setMarket(
            0,
            T.Market({
                base: address(0),
                quote: c.usdc,
                baseDec: 18,
                quoteDec: 6,
                baseRef: T.Ref.PERP,
                baseRefIndex: c.hypePerp,
                quoteRef: T.Ref.NONE,
                quoteRefIndex: 0,
                minEdgeBps: 6, // at or above the cost of the hedge on HyperCore
                maxStepBps: 0,
                feeBps: 2,
                maxQuoteAgeMs: 2_000,
                maxFillQuote: 2_500e6,
                windowCapQuote: 50_000e6,
                windowSecs: 3_600,
                maxQuoteExposure: 0,
                active: true
            })
        );
        require(id == 1, "market id");
        T.CoreSpot[] memory spots = new T.CoreSpot[](1);
        spots[0] = T.CoreSpot(0, 8, T.Ref.NONE, 0); // USDC on HyperCore spot
        uint32[] memory dexes = new uint32[](1); // core perp dex
        book.setCoreSpots(spots, dexes);
        hedger.setHedge(
            type(uint256).max,
            T.Hedge({
                asset: address(0),
                assetDecimals: 18,
                perp: c.hypePerp,
                szDecimals: c.hypeSzDec,
                ratioBps: 10_000,
                slippageBps: 30,
                minSz1e8: 1e8,
                maxSz1e8: 200e8,
                cooldownMs: 1_500,
                minCoreGap: 2,
                coreSpotIdx: -1,
                active: true,
                lastMs: 0,
                lastCoreHeight: 0,
                lastEpoch: 0
            })
        );
        book.setCoreBridge(c.usdcCoreToken, c.hypeCoreToken, c.bridgeRefundTo, c.maxRetryableFee);
        book.setRole("quoter", c.quoter);
        book.setRole("guardian", c.guardian);
        vault.setRole("guardian", c.guardian);
        vault.setRole("operator", c.operator);
        vault.setTreasury(c.treasury, 2_000);
        vault.setLimits(c.tvlCap, c.userCap, c.minRequest, 1 days);
    }

    function _deployHook(Cfg memory c, BallastVault vault, address owner) internal returns (BallastHook) {
        BallastHookDeployer d = new BallastHookDeployer();
        bytes memory initCode = abi.encodePacked(
            type(BallastHook).creationCode, abi.encode(c.poolManager, IBallastVault(address(vault)), owner)
        );
        bytes32 codeHash = keccak256(initCode);
        for (uint256 i; i < 400_000; ++i) {
            bytes32 salt = bytes32(i);
            address a = address(
                uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), address(d), salt, codeHash))))
            );
            if (uint160(a) & Hooks.ALL_HOOK_MASK == HOOK_FLAGS && a.code.length == 0) {
                return BallastHook(payable(d.deploy(salt, initCode)));
            }
        }
        revert("no hook salt found");
    }

    function _logHandover(TimelockController timelock, BallastVault vault, BallastBook book, BallastHedger hedger)
        internal
        view
    {
        address[] memory targets = new address[](3);
        targets[0] = address(vault);
        targets[1] = address(book);
        targets[2] = address(hedger);
        uint256[] memory values = new uint256[](3);
        bytes[] memory data = new bytes[](3);
        for (uint256 i; i < 3; ++i) {
            data[i] = abi.encodeWithSignature("acceptOwnership()");
        }
        bytes memory schedule = abi.encodeCall(
            TimelockController.scheduleBatch, (targets, values, data, bytes32(0), bytes32(0), timelock.getMinDelay())
        );
        bytes memory execute =
            abi.encodeCall(TimelockController.executeBatch, (targets, values, data, bytes32(0), bytes32(0)));
        console2.log("Proposer: send this to the timelock to schedule the handover:");
        console2.logBytes(schedule);
        console2.log("After the delay, anyone (or the executor) sends:");
        console2.logBytes(execute);
    }
}
