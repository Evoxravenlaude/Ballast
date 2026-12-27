// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {EL1ReadTestBase} from "../../lib/elysium-lib/test/helpers/EL1ReadTestBase.sol";
import {EL1WriteTestBase} from "../../lib/elysium-lib/test/helpers/EL1WriteTestBase.sol";
import {EL1Read} from "elysium-lib/libraries/EL1Read.sol";
import {ERC20} from "solady/tokens/ERC20.sol";
import {BallastVault} from "../../src/BallastVault.sol";
import {BallastBook} from "../../src/BallastBook.sol";
import {BallastHedger} from "../../src/BallastHedger.sol";
import {BallastTypes as T} from "../../src/BallastTypes.sol";

contract MockToken is ERC20 {
    string internal _n;
    string internal _s;
    uint8 internal _d;

    constructor(string memory n_, string memory s_, uint8 d_) {
        _n = n_;
        _s = s_;
        _d = d_;
    }

    function name() public view override returns (string memory) {
        return _n;
    }

    function symbol() public view override returns (string memory) {
        return _s;
    }

    function decimals() public view override returns (uint8) {
        return _d;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    /// @dev Arbitrum-style bridge burn, called by the gateway without an allowance.
    function bridgeBurn(address from, uint256 amount) external {
        _burn(from, amount);
    }
}

/// @notice Stand-in for Elysium's L2 gateway router: burns the sender's tokens and records the withdrawal.
contract MockL2Gateway {
    MockToken public immutable l2Token;
    address public lastL1Token;
    address public lastTo;
    uint256 public lastAmount;

    constructor(MockToken l2Token_) {
        l2Token = l2Token_;
    }

    function outboundTransfer(address l1Token, address to, uint256 amount, bytes calldata)
        external
        payable
        returns (bytes memory)
    {
        l2Token.bridgeBurn(msg.sender, amount);
        lastL1Token = l1Token;
        lastTo = to;
        lastAmount = amount;
        return "";
    }
}

/// @notice Stand-in for ArbSys (0x64): records native withdrawals and L1 calls.
contract MockArbSys {
    address public lastDestination;
    uint256 public lastValue;
    bytes public lastData;
    uint256 public count;

    function withdrawEth(address destination) external payable returns (uint256) {
        lastDestination = destination;
        lastValue = msg.value;
        return ++count;
    }

    function sendTxToL1(address destination, bytes calldata data) external payable returns (uint256) {
        lastDestination = destination;
        lastValue = msg.value;
        lastData = data;
        return ++count;
    }
}

abstract contract BallastTestBase is EL1ReadTestBase, EL1WriteTestBase {
    address internal constant NATIVE = address(0);
    address internal constant CORE = address(0xC04E); // the vault's HyperCore account (separate-address link)
    address internal constant USDC_L1 = address(0x5dC1);
    uint32 internal constant HYPE_PERP = 159;
    uint8 internal constant HYPE_SZ_DEC = 2;
    uint64 internal constant USDC_CORE_TOKEN = 0;
    uint64 internal constant HYPE_CORE_TOKEN = 1105;
    uint256 internal constant HYPE_USD = 30; // $30, in the mocks

    address internal owner = address(this); // stands in for the timelock
    address internal quoter = makeAddr("quoter");
    address internal guardian = makeAddr("guardian");
    address internal operator = makeAddr("operator");
    address internal treasury = makeAddr("treasury");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal trader = makeAddr("trader");
    address internal refundTo = makeAddr("refundTo");

    MockToken internal usdc;
    MockToken internal elo; // long-tail HYPE-paired token (no HyperCore price)
    MockL2Gateway internal gateway;
    MockArbSys internal arbSys;
    BallastBook internal book;
    BallastHedger internal hedger;
    BallastVault internal vault;

    uint256 internal hypeUsdc; // market ids
    uint256 internal eloHype;

    uint64 internal coreHeight = 1_000;

    receive() external payable {}

    function setUp() public virtual override(EL1ReadTestBase, EL1WriteTestBase) {
        EL1ReadTestBase.setUp();
        EL1WriteTestBase.setUp();
        vm.warp(1_800_000_000);
        vm.roll(5_000);

        MockArbSys arb = new MockArbSys();
        vm.etch(address(0x64), address(arb).code);
        arbSys = MockArbSys(address(0x64));

        usdc = new MockToken("USD Coin", "USDC", 6);
        elo = new MockToken("Long Tail", "LT", 18);
        gateway = new MockL2Gateway(usdc);

        _pin();
        mockPerpAssetInfo(HYPE_PERP, EL1Read.PerpAssetInfo("HYPE", 1, HYPE_SZ_DEC, 10, false));
        setHypePx(HYPE_USD * 1e8);
        setCore(0, 0, 0);

        // Book and hedger first, at the vault's predicted address (the deploy script does this with CREATE3).
        uint256 n = vm.getNonce(address(this));
        address predicted = vm.computeCreateAddress(address(this), n + 2);
        book = new BallastBook(predicted, owner);
        hedger = new BallastHedger(predicted, book, owner);
        vault = new BallastVault(owner, book, hedger, address(usdc), USDC_L1, address(gateway), 1, address(0), CORE);
        assertEq(address(vault), predicted);

        _configure();
    }

    function _configure() internal virtual {
        book.setAsset(T.AssetCfg(address(usdc), 6, T.Ref.NONE, 0, 0, 0, 0, 0));
        book.setAsset(T.AssetCfg(NATIVE, 18, T.Ref.PERP, HYPE_PERP, 0, 0, 1_000e18, 0.5e18));
        hypeUsdc = book.setMarket(
            0,
            T.Market({
                base: NATIVE,
                quote: address(usdc),
                baseDec: 18,
                quoteDec: 6,
                baseRef: T.Ref.PERP,
                baseRefIndex: HYPE_PERP,
                quoteRef: T.Ref.NONE,
                quoteRefIndex: 0,
                minEdgeBps: 5,
                maxStepBps: 0,
                feeBps: 5,
                maxQuoteAgeMs: 3_000,
                maxFillQuote: 20_000e6,
                windowCapQuote: 0,
                windowSecs: 0,
                maxQuoteExposure: 0,
                active: true
            })
        );
        // Long-tail token, valued from its HYPE market (set below) with a 20% haircut.
        book.setAsset(T.AssetCfg(address(elo), 18, T.Ref.NONE, 0, 0, 0, 1_000_000e18, 0));
        eloHype = book.setMarket(
            0,
            T.Market({
                base: address(elo),
                quote: NATIVE,
                baseDec: 18,
                quoteDec: 18,
                baseRef: T.Ref.NONE,
                baseRefIndex: 0,
                quoteRef: T.Ref.PERP,
                quoteRefIndex: HYPE_PERP,
                minEdgeBps: 30,
                maxStepBps: 300,
                feeBps: 30,
                maxQuoteAgeMs: 3_000,
                maxFillQuote: 0,
                windowCapQuote: 50e18,
                windowSecs: 3_600,
                maxQuoteExposure: 20e18,
                active: true
            })
        );
        assertEq(eloHype, 2);
        book.setAsset(T.AssetCfg(address(elo), 18, T.Ref.NONE, 0, eloHype, 2_000, 1_000_000e18, 0));
        book.setCoreBridge(USDC_CORE_TOKEN, HYPE_CORE_TOKEN, refundTo, 0.05 ether);

        T.CoreSpot[] memory spots = new T.CoreSpot[](1);
        spots[0] = T.CoreSpot(USDC_CORE_TOKEN, 8, T.Ref.NONE, 0);
        uint32[] memory dexes = new uint32[](1);
        book.setCoreSpots(spots, dexes);

        hedger.setHedge(
            type(uint256).max,
            T.Hedge({
                asset: NATIVE,
                assetDecimals: 18,
                perp: HYPE_PERP,
                szDecimals: HYPE_SZ_DEC,
                ratioBps: 10_000,
                slippageBps: 50,
                minSz1e8: 0.1e8,
                maxSz1e8: 500e8,
                cooldownMs: 1_000,
                minCoreGap: 1,
                coreSpotIdx: -1,
                active: true,
                lastMs: 0,
                lastCoreHeight: 0,
                lastEpoch: 0
            })
        );

        book.setRole("quoter", quoter);
        book.setRole("guardian", guardian);
        vault.setRole("guardian", guardian);
        vault.setRole("operator", operator);
        vault.setTreasury(treasury, 2_000);
        vault.setLimits(100_000e6, 25_000e6, 10e6, 1 days);
    }

    // ------------------------------------------------------------------ helpers

    function _pin() internal {
        coreHeight += 1;
        pinLive(coreHeight);
    }

    /// @dev Moves time forward and pins a fresh HyperCore snapshot.
    function advance(uint256 secs) internal {
        vm.warp(block.timestamp + secs);
        vm.roll(block.number + secs * 10);
        _pin();
    }

    /// @param px1e8 HYPE USD price in 1e8 (raw perp px has 6 - szDecimals = 4 decimals).
    function setHypePx(uint256 px1e8) internal {
        mockMarkPx(HYPE_PERP, uint64(px1e8 / 1e4));
    }

    /// @param perpValue1e6 HyperCore perp account value (USD, 1e6). @param spotUsdc1e8 spot USDC (1e8).
    function setCore(int64 perpValue1e6, uint64 spotUsdc1e8, int64 hypeSzi1e2) internal {
        mockAccountMarginSummary(0, CORE, EL1Read.AccountMarginSummary(perpValue1e6, 0, 0, perpValue1e6));
        mockSpotBalance(CORE, USDC_CORE_TOKEN, EL1Read.SpotBalance(spotUsdc1e8, 0, 0));
        mockPosition2(CORE, HYPE_PERP, EL1Read.Position(hypeSzi1e2, 0, 0, 0, false));
    }

    /// @dev The guardian accepts the current share price for the circuit breaker (as it would after checking).
    function resetAnchor() internal {
        uint256 supply = vault.totalSupply();
        vm.prank(guardian);
        vault.resetPpsAnchor(supply == 0 ? 0 : vault.nav() * 1e18 / supply);
    }

    function deposit(address user, uint256 amount) internal returns (uint256 id) {
        usdc.mint(user, amount);
        vm.startPrank(user);
        usdc.approve(address(vault), amount);
        id = vault.requestDeposit(amount);
        vm.stopPrank();
    }

    /// @dev HYPE/USDC ref in quote raw per base raw (1e18): $px -> px * 1e6 * 1e18 / 1e18.
    function hypeRef() internal view returns (uint256) {
        return book.refPrice(hypeUsdc);
    }

    function postHype(uint256 midX18, uint16 bidBps, uint16 askBps, uint128 bidSize, uint128 askSize) internal {
        T.QuoteUpdate[] memory ups = new T.QuoteUpdate[](1);
        ups[0] = T.QuoteUpdate(hypeUsdc, uint128(midX18), bidBps, askBps, bidSize, askSize);
        vm.prank(quoter);
        book.postQuotes(ups);
    }

    function postElo(uint256 midX18, uint16 bidBps, uint16 askBps, uint128 bidSize, uint128 askSize) internal {
        T.QuoteUpdate[] memory ups = new T.QuoteUpdate[](1);
        ups[0] = T.QuoteUpdate(eloHype, uint128(midX18), bidBps, askBps, bidSize, askSize);
        vm.prank(quoter);
        book.postQuotes(ups);
    }

    /// @dev Seeds the vault: `usdcAmt` deposited by alice and settled, plus `hypeAmt` native HYPE inventory
    ///      bought at $30 (counted as a second depositor, bob, paying in USDC, then swapped by the test).
    function seedUsdc(uint256 usdcAmt) internal {
        deposit(alice, usdcAmt);
        vault.settle(10);
    }
}
