/**
 * Node-side wiring for the scripts: reads the Sepolia key from PRIVATE_KEY (a local, gitignored
 * .env) or from the JSON file at WALLET_FILE. The key is never printed or written anywhere.
 */
import { readFileSync, existsSync } from "node:fs";
import { createPublicClient, createWalletClient, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { node } from "@zama-fhe/sdk/node";
import { createZama } from "../src/core/zama";
import { DEFAULT_RPC } from "../src/core/addresses";

function loadDotEnv() {
  if (!existsSync(".env")) return;
  for (const line of readFileSync(".env", "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2]!.replace(/^["']|["']$/g, "");
  }
}

function loadKey(): Hex {
  loadDotEnv();
  if (process.env.PRIVATE_KEY) return process.env.PRIVATE_KEY as Hex;
  const file = process.env.WALLET_FILE;
  if (!file) throw new Error("Set PRIVATE_KEY or WALLET_FILE in .env");
  const parsed = JSON.parse(readFileSync(file, "utf8")) as unknown;
  const entry = (Array.isArray(parsed) ? parsed[0] : parsed) as { private_key?: string; privateKey?: string };
  const key = entry.private_key ?? entry.privateKey;
  if (!key) throw new Error(`no key in ${file}`);
  return (key.startsWith("0x") ? key : `0x${key}`) as Hex;
}

export function nodeEnv() {
  const rpcUrl = process.env.VITE_SEPOLIA_RPC_URL || DEFAULT_RPC;
  const account = privateKeyToAccount(loadKey());
  const publicClient = createPublicClient({ chain: sepolia, transport: http(rpcUrl) });
  const walletClient = createWalletClient({ account, chain: sepolia, transport: http(rpcUrl) });
  const zama = createZama({ publicClient, walletClient, relayer: node(), rpcUrl });
  return { account, publicClient, walletClient, ...zama };
}
