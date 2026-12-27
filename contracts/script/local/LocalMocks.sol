// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// @notice Local-only stand-in for Elysium's 0xE15 metadata precompile: always live, height = block number.
/// @dev For anvil demos. Never deploy to a real network.
contract LocalCore {
    function readCost(address, uint64, uint64) external pure returns (uint64 gas, uint64 calldataGas) {
        return (40_000, 0); // enough for the stand-in's storage reads
    }

    function coreBlock(uint64)
        external
        view
        returns (uint64 height, uint64 timestampMs, uint64 pinnedAt, uint64 pinnedBlock, uint64 epoch)
    {
        return (uint64(block.number), uint64(block.timestamp) * 1_000, uint64(block.timestamp), uint64(block.number), 0);
    }

    function coreBlockAt(uint64 at)
        external
        view
        returns (uint64 height, uint64 timestampMs, uint64 pinnedAt, uint64 pinnedBlock, uint64 epoch)
    {
        return (at, uint64(block.timestamp) * 1_000, uint64(block.timestamp), uint64(block.number), 0);
    }

    function status()
        external
        view
        returns (
            uint8 st,
            uint8 reason,
            uint64 since,
            uint64 coreHeight,
            uint64 coreTimeMs,
            uint64 blocksSincePin,
            uint64 coreAgeMs,
            uint64 epoch
        )
    {
        return (0, 0, 0, uint64(block.number), uint64(block.timestamp) * 1_000, 0, 0, 0);
    }

    function requireLive(uint64) external view returns (uint64 coreHeight, uint64 coreTimeMs) {
        return (uint64(block.number), uint64(block.timestamp) * 1_000);
    }

    function blockTimeMs() external view returns (uint64) {
        return uint64(block.timestamp) * 1_000;
    }
}

/// @notice Local-only stand-in for a HyperCore read precompile: returns a stored answer for an exact input.
contract LocalPrecompile {
    mapping(bytes32 => bytes) internal _answers;

    function setAnswer(bytes calldata input, bytes calldata answer) external {
        _answers[keccak256(input)] = answer;
    }

    fallback(bytes calldata input) external returns (bytes memory) {
        bytes memory a = _answers[keccak256(input)];
        require(a.length != 0, "no answer");
        return a;
    }
}
