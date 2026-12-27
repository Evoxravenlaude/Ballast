// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {EL1Read} from "elysium-lib/libraries/EL1Read.sol";
import {EL1Write} from "elysium-lib/libraries/el1write/EL1Write.sol";
import {MockEL1Write, MockEL1WriteRegistry} from "../../lib/elysium-lib/test/helpers/EL1WriteTestBase.sol";
import {PoolManager} from "v4-core/PoolManager.sol";
import {IHooks} from "v4-core/interfaces/IHooks.sol";
import {Hooks} from "v4-core/libraries/Hooks.sol";
import {TickMath} from "v4-core/libraries/TickMath.sol";
import {PoolKey} from "v4-core/types/PoolKey.sol";
import {Currency} from "v4-core/types/Currency.sol";
import {BallastVault} from "../../src/BallastVault.sol";
import {BallastBook} from "../../src/BallastBook.sol";
import {BallastHedger} from "../../src/BallastHedger.sol";
import {BallastHook} from "../../src/BallastHook.sol";
import {IBallastVault} from "../../src/interfaces/IBallastVault.sol";
import {BallastTypes as T} from "../../src/BallastTypes.sol";
import {MockToken, MockL2Gateway, MockArbSys} from "../../test/helpers/BallastTestBase.sol";
import {LocalPrecompile} from "./LocalMocks.sol";
import {BallastHookDeployer} from "../Deploy.s.sol";

/// @title LocalDemo
/// @notice ANVIL ONLY. Installs stand-ins for Elysium's HyperCore precompiles on a local anvil chain, deploys the
///         whole Ballast stack against them, seeds a deposit, and writes the addresses for the keeper.
///         Every price here is demo data (HYPE fixed at $30). See scripts/local-demo.sh.
contract LocalDemo is Script {
    address internal constant CORE = address(0xC04E);
    uint32 internal constant HYPE_PERP = 159;

    MockToken internal usdc;
    BallastBook internal book;
    BallastHedger internal hedger;
    BallastVault internal vault;
    BallastHook internal hook;
    PoolManager internal pm;
    address internal me;

    function run() external {
        require(block.chainid == 99801 || block.chainid == 31337, "local anvil only");
        address quoter = vm.envAddress("DEMO_QUOTER");
        vm.startBroadcast();
        (, me,) = vm.readCallers();
        _installMocks();
        _setDemoCoreState();
        _deployStack(quoter);
        _deployHook();
        _seed();
        vm.stopBroadcast();

        // scripts/local-demo.sh then gives the vault 5 HYPE of inventory (after these transactions are mined).
        _write();
    }

    /// @dev The precompile stand-ins' code is installed by scripts/local-demo.sh (anvil_setCode) before this runs,
    ///      so Foundry's simulation and the chain see the same code. Here we only initialise them.
    function _installMocks() internal {
        for (uint256 i; i < 5; ++i) {
            address t = [EL1Read.MARK_PX, EL1Read.PERP_ASSET_INFO, EL1Read.ACCOUNT_MARGIN_SUMMARY, EL1Read.SPOT_BALANCE, EL1Read.POSITION2][i];
            require(t.code.length > 1, "run scripts/local-demo.sh (precompile stand-ins missing)");
        }
        MockEL1Write(EL1Write.CANONICAL_ADDRESS).setOperatorSubmitter(keccak256("local-submitter"));
    }

    /// @dev Demo HyperCore state: HYPE perp mark $30 (raw price has 4 decimals), empty account.
    function _setDemoCoreState() internal {
        LocalPrecompile(payable(EL1Read.MARK_PX)).setAnswer(abi.encode(HYPE_PERP), abi.encode(uint64(300_000)));
        LocalPrecompile(payable(EL1Read.PERP_ASSET_INFO)).setAnswer(
            abi.encode(HYPE_PERP), abi.encode(EL1Read.PerpAssetInfo("HYPE", 1, 2, 10, false))
        );
        LocalPrecompile(payable(EL1Read.ACCOUNT_MARGIN_SUMMARY)).setAnswer(
            abi.encode(uint32(0), CORE), abi.encode(EL1Read.AccountMarginSummary(0, 0, 0, 0))
        );
        LocalPrecompile(payable(EL1Read.SPOT_BALANCE)).setAnswer(
            abi.encode(CORE, uint64(0)), abi.encode(EL1Read.SpotBalance(0, 0, 0))
        );
        LocalPrecompile(payable(EL1Read.POSITION2)).setAnswer(
            abi.encode(CORE, HYPE_PERP), abi.encode(EL1Read.Position(0, 0, 0, 0, false))
        );
    }

    function _deployStack(address quoter) internal {
        usdc = new MockToken("Demo USDC", "USDC", 6);
        MockL2Gateway gw = new MockL2Gateway(usdc);
        uint64 n = vm.getNonce(me);
        address predicted = vm.computeCreateAddress(me, n + 2);
        book = new BallastBook(predicted, me);
        hedger = new BallastHedger(predicted, book, me);
        vault = new BallastVault(me, book, hedger, address(usdc), address(0x5dC1), address(gw), 1, address(0), CORE);
        require(address(vault) == predicted, "prediction");

        book.setAsset(T.AssetCfg(address(usdc), 6, T.Ref.NONE, 0, 0, 0, 0, 0));
        book.setAsset(T.AssetCfg(address(0), 18, T.Ref.PERP, HYPE_PERP, 0, 0, 1_000e18, 0.5e18));
        book.setMarket(
            0,
            T.Market(
                address(0), address(usdc), 18, 6, T.Ref.PERP, HYPE_PERP, T.Ref.NONE, 0, 3, 0, 2, 10_000, 2_500e6, 0, 0, 0, true
            )
        );
        T.CoreSpot[] memory spots = new T.CoreSpot[](1);
        spots[0] = T.CoreSpot(0, 8, T.Ref.NONE, 0);
        book.setCoreSpots(spots, new uint32[](1));
        hedger.setHedge(
            type(uint256).max, T.Hedge(address(0), 18, HYPE_PERP, 2, 10_000, 30, 0.1e8, 200e8, 1_000, 1, -1, true, 0, 0, 0)
        );
        book.setCoreBridge(0, 1105, me, 0.05 ether);
        book.setRole("quoter", quoter);
        vault.setRole("operator", me);
        vault.setRole("guardian", me);
        vault.setLimits(100_000e6, 50_000e6, 10e6, 1 days);
    }

    function _deployHook() internal {
        pm = new PoolManager(me);
        BallastHookDeployer d = new BallastHookDeployer();
        bytes memory init =
            abi.encodePacked(type(BallastHook).creationCode, abi.encode(address(pm), IBallastVault(address(vault)), me));
        uint160 flags = uint160(
            Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_ADD_LIQUIDITY_FLAG | Hooks.BEFORE_SWAP_FLAG
                | Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG
        );
        bytes32 codeHash = keccak256(init);
        bytes32 salt;
        for (uint256 i;; ++i) {
            if (uint160(vm.computeCreate2Address(bytes32(i), codeHash, address(d))) & Hooks.ALL_HOOK_MASK == flags) {
                salt = bytes32(i);
                break;
            }
        }
        hook = BallastHook(payable(d.deploy(salt, init)));
        vault.setRole("hook", address(hook));
        PoolKey memory key =
            PoolKey(Currency.wrap(address(0)), Currency.wrap(address(usdc)), 0, 1, IHooks(address(hook)));
        pm.initialize(key, TickMath.getSqrtPriceAtTick(0));
        hook.registerPool(key, 1);
    }

    /// @dev 10,000 demo USDC deposited and settled, then 2,000 more left queued for the keeper to settle.
    function _seed() internal {
        usdc.mint(me, 20_000e6);
        usdc.approve(address(vault), type(uint256).max);
        vault.requestDeposit(10_000e6);
        vault.settle(10);
        vault.requestDeposit(2_000e6);
    }

    function _write() internal {
        string memory o = "demo";
        vm.serializeAddress(o, "vault", address(vault));
        vm.serializeAddress(o, "book", address(book));
        vm.serializeAddress(o, "hedger", address(hedger));
        vm.serializeAddress(o, "hook", address(hook));
        vm.serializeAddress(o, "usdc", address(usdc));
        string memory json = vm.serializeAddress(o, "poolManager", address(pm));
        vm.writeJson(json, "./out/local-demo.json");
        console2.log("vault", address(vault));
    }
}
