import { defineVault, defineVaultGroup } from "@zama-fhe/sdk/vaults";
import type { Address } from "viem";

/**
 * Sepolia staging deployment of the Confidential Vault protocol.
 * Source: https://docs.zama.org/protocol/confidential-vault/reference/addresses
 * Every address below was also checked on chain (see scripts/verify-addresses.ts).
 */
export const SEPOLIA_CHAIN_ID = 11155111;

/** Mock USDC with a public `mint` (6 decimals). */
export const USDC: Address = "0x9b5Cd13b8eFbB58Dc25A05CF411D8056058aDFfF";
/** Confidential USDC (cUSDC), the ERC-7984 wrapper of the mock USDC, shared by every USDC vault. */
export const CUSDC: Address = "0x7c5BF43B851c1dff1a4feE8dB225b87f2C223639";
/** One router per chain. The SDK's `sepolia` preset carries the same address. */
export const VAULT_ROUTER: Address = "0xD5BBFF95F3401aeC3B111664F6b72EdAe73814e8";

export interface VaultInfo {
  id: "bitwise" | "gauntlet";
  /** Name shown to the wallet's users. */
  label: string;
  /** Docs name of the deployment. */
  deployment: string;
  depositBatcher: Address;
  redeemBatcher: Address;
  /** Confidential share token (wraps the ERC-4626 share). */
  cShare: Address;
  erc4626: Address;
}

export const VAULT_INFO: Record<VaultInfo["id"], VaultInfo> = {
  bitwise: {
    id: "bitwise",
    label: "RWA Lending",
    deployment: "bitwise-usdc-rwa-lending",
    depositBatcher: "0x64D3E697543C03AA37639d671A46F521C3b0e6Fe",
    redeemBatcher: "0x6475e7D437eC86C0dB95F97b603998F712682c92",
    cShare: "0xc8971a7ff76A16bB052F118d982985aF23325965",
    erc4626: "0x5461A9daA6392F8f99AC4825EE1254De00d36Ff0",
  },
  gauntlet: {
    id: "gauntlet",
    label: "Frontier",
    deployment: "gauntlet-usdc-frontier",
    depositBatcher: "0x6e4e16009438B869D73991b415C2de103d7F1a66",
    redeemBatcher: "0xDA5bF86A820cC74BFFadA78Fe8009932ced50F5d",
    cShare: "0x44F5446cCE7A49553Ba1A0d115c9Bc5E69F21781",
    erc4626: "0xAbca19eaBB28E7Af4D4497916e3212E705Bbed59",
  },
};

export const BITWISE = defineVault({
  id: "bitwise",
  chainId: SEPOLIA_CHAIN_ID,
  batchers: {
    deposit: VAULT_INFO.bitwise.depositBatcher,
    redeem: VAULT_INFO.bitwise.redeemBatcher,
  },
});

export const GAUNTLET = defineVault({
  id: "gauntlet",
  chainId: SEPOLIA_CHAIN_ID,
  batchers: {
    deposit: VAULT_INFO.gauntlet.depositBatcher,
    redeem: VAULT_INFO.gauntlet.redeemBatcher,
  },
});

/**
 * The wallet's stablecoin group. Leg order is fixed forever: only append, never remove or reorder
 * (SDK privacy rule "Only grow a group").
 */
export const USDC_GROUP = defineVaultGroup({ id: "harbor-usdc", vaults: [BITWISE, GAUNTLET] });

export type VaultId = VaultInfo["id"];
export const VAULT_IDS: VaultId[] = ["bitwise", "gauntlet"];

export function vaultByBatcher(batcher: string): VaultInfo | undefined {
  const b = batcher.toLowerCase();
  return Object.values(VAULT_INFO).find(
    (v) => v.depositBatcher.toLowerCase() === b || v.redeemBatcher.toLowerCase() === b,
  );
}

export const USDC_DECIMALS = 6;
export const EXPLORER = "https://sepolia.etherscan.io";
export const DEFAULT_RPC = "https://ethereum-sepolia-rpc.publicnode.com";
