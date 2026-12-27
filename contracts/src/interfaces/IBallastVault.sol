// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice What the Uniswap v4 hook needs from the vault.
interface IBallastVault {
    function previewFill(uint256 marketId, bool sellBase, bool exactIn, uint256 amount)
        external
        view
        returns (uint256 amountIn, uint256 amountOut);

    function hookFill(
        uint256 marketId,
        bool sellBase,
        bool exactIn,
        uint256 amount,
        uint256 expectedIn,
        uint256 expectedOut,
        bool deferred
    ) external payable returns (uint256 amountIn, uint256 amountOut);

    function book() external view returns (address);
}

/// @notice What the hook reads from the book.
interface IBallastBookTokens {
    function marketTokens(uint256 marketId) external view returns (address base, address quote, bool active);
}

/// @notice Arbitrum Nitro child-chain gateway router (Elysium side) for ERC-20 withdrawals to HyperEVM.
interface IL2GatewayRouterWithdraw {
    function outboundTransfer(address l1Token, address to, uint256 amount, bytes calldata data)
        external
        payable
        returns (bytes memory);
}

/// @notice Arbitrum Nitro `ArbSys` (0x64) native withdrawal.
interface IArbSysWithdraw {
    function withdrawEth(address destination) external payable returns (uint256);
}

/// @notice What the vault reads from its hook.
interface IBallastHookClaims {
    function claimsPending() external view returns (uint256);
    function sweepAll() external;
    function vault() external view returns (address);
}
