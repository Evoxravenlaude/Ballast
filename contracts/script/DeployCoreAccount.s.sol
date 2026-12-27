// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {ICoreAccount} from "elysium-lib/interfaces/ICoreAccount.sol";
import {ICoreAccountFactory} from "elysium-lib/interfaces/ICoreAccountFactory.sol";

/// @title DeployCoreAccount (HyperEVM)
/// @notice Deploys the vault's CoreAccount on HyperEVM at the same address as the vault on Elysium. Must be sent
///         by the same deployer EOA with the same VAULT_SALT as script/Deploy.s.sol.
///
///         Mode: Non-Custodial Ops. `owner` (the ops multisig) can only rotate agents and bridge between the
///         vault's own accounts; it cannot trade or send funds elsewhere. Only the Elysium vault has full control.
///
///           forge script script/DeployCoreAccount.s.sol --rpc-url $HYPEREVM_RPC --account ballast-deployer --broadcast
contract DeployCoreAccount is Script {
    function run() external {
        address factory = vm.envAddress("ACCOUNT_FACTORY");
        bytes32 salt = vm.envBytes32("VAULT_SALT");
        ICoreAccount.InitConfig memory cfg = ICoreAccount.InitConfig({
            owner: vm.envAddress("CORE_OPS_OWNER"),
            epoch: uint32(vm.envUint("EPOCH")),
            parentX: vm.envBytes32("SHARD_PARENT_X"),
            parentYOdd: vm.envBool("SHARD_PARENT_Y_ODD"),
            model: uint8(vm.envOr("SHARD_MODEL", uint256(0))),
            ownerActionsEnabled: false
        });
        vm.startBroadcast();
        address account = ICoreAccountFactory(factory).deployCoreAccount(salt, cfg);
        vm.stopBroadcast();
        console2.log("CoreAccount", account);
    }
}
