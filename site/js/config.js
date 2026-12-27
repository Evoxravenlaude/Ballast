// Set these before hosting the site for users. When PINNED_VAULT is set, the vault page ignores ?vault, ?rpc and
// ?network, so a shared link cannot point visitors at another contract or a fake data source.
export const PINNED_VAULT = "";
export const PINNED_NETWORK = "testnet";
export const NETWORKS = {
  testnet: { id: 99801, name: "Elysium Testnet", rpc: "https://testnet-rpc.elysium.kinetiq.xyz" },
  mainnet: { id: 99901, name: "Elysium", rpc: "https://rpc.elysium.kinetiq.xyz" },
};
