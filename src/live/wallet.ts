import { createPublicClient, createWalletClient, custom, getAddress, http, type Address, type EIP1193Provider, type Hex, type PublicClient, type WalletClient } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { DEFAULT_RPC } from "../core/addresses";

export const RPC_URL = import.meta.env.VITE_SEPOLIA_RPC_URL || DEFAULT_RPC;
const KEY_SLOT = "larkspur:embedded-key";

export interface Signer {
  mode: "embedded" | "injected";
  account: Address;
  publicClient: PublicClient;
  walletClient: WalletClient;
}

export function publicClient(): PublicClient {
  return createPublicClient({ chain: sepolia, transport: http(RPC_URL) });
}

// ---------------- embedded wallet (testnet only) ----------------

/**
 * The embedded wallet keeps its key in this browser's localStorage. That is acceptable for a
 * testnet demo only: a production self-custodial wallet keeps it in the platform keystore or an
 * encrypted vault, and signs with the same viem account interface.
 */
export function storedEmbeddedKey(): Hex | null {
  const k = localStorage.getItem(KEY_SLOT);
  return k && /^0x[0-9a-fA-F]{64}$/.test(k) ? (k as Hex) : null;
}

export function createEmbeddedKey(): Hex {
  const k = generatePrivateKey();
  localStorage.setItem(KEY_SLOT, k);
  return k;
}

export function importEmbeddedKey(raw: string): Hex {
  const k = (raw.trim().startsWith("0x") ? raw.trim() : `0x${raw.trim()}`) as Hex;
  if (!/^0x[0-9a-fA-F]{64}$/.test(k)) throw new Error("A private key is 32 bytes of hex.");
  privateKeyToAccount(k);
  localStorage.setItem(KEY_SLOT, k);
  return k;
}

export function forgetEmbeddedKey() {
  localStorage.removeItem(KEY_SLOT);
}

export function embeddedSigner(key: Hex): Signer {
  const account = privateKeyToAccount(key);
  return {
    mode: "embedded",
    account: account.address,
    publicClient: publicClient(),
    walletClient: createWalletClient({ account, chain: sepolia, transport: http(RPC_URL) }),
  };
}

// ---------------- injected wallet (EIP-1193) ----------------

declare global {
  interface Window {
    ethereum?: EIP1193Provider;
  }
}

export function hasInjected(): boolean {
  return typeof window !== "undefined" && !!window.ethereum;
}

export async function injectedSigner(): Promise<Signer> {
  const ethereum = window.ethereum;
  if (!ethereum) throw new Error("No browser wallet found.");
  const accounts = (await ethereum.request({ method: "eth_requestAccounts" })) as string[];
  if (!accounts[0]) throw new Error("The wallet returned no account.");
  const chainHex = `0x${sepolia.id.toString(16)}`;
  const current = (await ethereum.request({ method: "eth_chainId" })) as string;
  if (current.toLowerCase() !== chainHex) {
    try {
      await ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: chainHex }] });
    } catch {
      throw new Error("Please switch your wallet to Sepolia.");
    }
  }
  // ViemSigner needs the account on the WalletClient; checksum it, the relayer validates addresses.
  const account = getAddress(accounts[0]);
  return {
    mode: "injected",
    account,
    publicClient: publicClient(),
    walletClient: createWalletClient({ account, chain: sepolia, transport: custom(ethereum) }),
  };
}
