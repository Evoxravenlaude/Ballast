// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// @title BallastTypes
/// @notice Shared types for the Ballast vault and its book.
library BallastTypes {
    enum Ref {
        NONE, // no HyperCore price (USD stable quote, or a long-tail token)
        PERP, // HyperCore perp mark (index = perp index)
        SPOT // HyperCore spot price (index = spot market index)
    }

    struct Market {
        address base; // address(0) = native HYPE
        address quote; // USDC, or address(0) = native HYPE
        uint8 baseDec;
        uint8 quoteDec;
        Ref baseRef;
        uint32 baseRefIndex;
        Ref quoteRef; // NONE means the quote currency is worth $1
        uint32 quoteRefIndex;
        uint16 minEdgeBps; // HyperCore-priced: min distance of bid/ask from ref. Keeper-priced: min half-spread
        uint16 maxStepBps; // keeper-priced markets: max mid move per post
        uint16 feeBps; // charged on the input amount, on top of the quote
        uint32 maxQuoteAgeMs;
        uint128 maxFillQuote; // per-swap cap in quote units (0 = off)
        uint128 windowCapQuote; // rolling cap in quote units (0 = off)
        uint32 windowSecs;
        uint128 maxQuoteExposure; // max net quote paid out for base (0 = off; required for keeper-priced)
        bool active;
    }

    struct Quote {
        uint128 midX18; // quote raw units per base raw unit, scaled 1e18
        uint128 bidX18;
        uint128 askX18;
        uint128 bidSizeBase; // base the vault will still buy at this quote
        uint128 askSizeBase; // base the vault will still sell at this quote
        uint64 postedMs;
    }

    struct QuoteUpdate {
        uint256 marketId;
        uint128 midX18;
        uint16 bidBps;
        uint16 askBps;
        uint128 bidSizeBase;
        uint128 askSizeBase;
    }

    struct Window {
        uint64 start;
        uint128 used;
    }

    /// @notice An Elysium asset the vault may hold, and how NAV values it.
    struct AssetCfg {
        address token; // address(0) = native HYPE
        uint8 decimals;
        Ref ref; // HyperCore USD price source, or NONE (USD stable if `navMarketId == 0`)
        uint32 refIndex;
        uint256 navMarketId; // keeper-priced assets: market whose mid values it (0 = none)
        uint16 navHaircutBps; // keeper-priced: up to the market's minEdgeBps, or 10,000 (written off); other assets: 0 or 10,000
        uint128 maxHold; // swaps may not push the vault's balance above this (0 = no cap)
        uint128 reserve; // swaps may not push the balance below this
    }

    /// @notice A HyperCore spot token in the vault's HyperCore account, counted in NAV.
    struct CoreSpot {
        uint64 token; // HyperCore token index
        uint8 weiDecimals;
        Ref ref; // NONE = USD stable (USDC)
        uint32 refIndex;
    }

    struct Hedge {
        address asset; // Elysium asset whose exposure is hedged (native HYPE = address(0))
        uint8 assetDecimals;
        uint32 perp; // HyperCore perp index
        uint8 szDecimals; // HyperCore szDecimals of that perp
        uint16 ratioBps; // 10_000 = fully hedged
        uint16 slippageBps; // IOC limit distance from mark
        uint64 minSz1e8;
        uint64 maxSz1e8;
        uint32 cooldownMs;
        uint32 minCoreGap; // HyperCore heights that must pass between hedge orders
        int64 coreSpotIdx; // index into core spots counted as extra exposure (-1 = none)
        bool active;
        uint64 lastMs;
        uint64 lastCoreHeight;
        uint64 lastEpoch;
    }

    struct HedgePlan {
        bool isBuy;
        uint64 sz1e8;
        uint64 px1e8;
        int256 target1e8;
        int256 current1e8;
        int256 delta1e8;
        uint64 nowMs;
        uint64 coreHeight;
        uint64 epoch;
        bytes action;
    }
}
