import { ZamaSDK, memoryStorage, type GenericStorage, type RelayerConfig, type ZamaConfig, type ZamaSDKEventListener } from "@zama-fhe/sdk";
import { sepolia as zamaSepolia } from "@zama-fhe/sdk/chains";
import { createConfig } from "@zama-fhe/sdk/viem";
import { createVaultClient, type VaultClient } from "@zama-fhe/sdk/vaults";
import type { PublicClient, WalletClient } from "viem";
import { SEPOLIA_CHAIN_ID } from "./addresses";

export interface ZamaSetup {
  publicClient: PublicClient;
  walletClient: WalletClient;
  /** `web()` in the browser, `node()` in Node. */
  relayer: RelayerConfig;
  rpcUrl: string;
  /** Overrides the preset's relayer (default https://relayer.testnet.zama.org), for example a same-origin proxy. */
  relayerUrl?: string;
  storage?: GenericStorage;
  permitStorage?: GenericStorage;
  onEvent?: ZamaSDKEventListener;
  /** Force single-threaded WASM (static hosts without COOP/COEP headers). */
  singleThread?: boolean;
}

export interface Zama {
  sdk: ZamaSDK;
  vaults: VaultClient;
}

/**
 * Builds the SDK config. The `sepolia` preset carries every FHE system contract and the vault
 * router; only the RPC is overridden. The same function serves the browser app (passed to
 * ZamaProvider) and the Node scripts; only the relayer transport and the storage differ.
 */
export function createZamaConfig(setup: ZamaSetup): ZamaConfig {
  if (setup.publicClient.chain?.id !== SEPOLIA_CHAIN_ID) throw new Error("expected a Sepolia public client");
  const chain = { ...zamaSepolia, network: setup.rpcUrl, ...(setup.relayerUrl ? { relayerUrl: setup.relayerUrl } : {}) } as const;
  return createConfig({
    chains: [chain],
    relayers: { [chain.id]: setup.relayer },
    publicClient: setup.publicClient,
    walletClient: setup.walletClient,
    storage: setup.storage ?? memoryStorage,
    permitStorage: setup.permitStorage,
    onEvent: setup.onEvent,
    runtime: setup.singleThread ? { singleThread: true } : undefined,
  });
}

export function createZama(setup: ZamaSetup): Zama {
  const sdk = new ZamaSDK(createZamaConfig(setup));
  return { sdk, vaults: createVaultClient(sdk) };
}
