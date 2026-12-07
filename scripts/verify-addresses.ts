/**
 * Checks every address in src/core/addresses.ts against the chain:
 * each batcher's fromToken/toToken/vault, the ERC-4626 asset, the wrappers' underlying.
 * Run: pnpm tsx scripts/verify-addresses.ts
 */
import { createPublicClient, http, parseAbi, getAddress } from "viem";
import { sepolia } from "viem/chains";
import { CUSDC, USDC, VAULT_INFO, VAULT_ROUTER, DEFAULT_RPC } from "../src/core/addresses";
import { sepolia as zamaSepolia } from "@zama-fhe/sdk/chains";

const client = createPublicClient({ chain: sepolia, transport: http(process.env.VITE_SEPOLIA_RPC_URL || DEFAULT_RPC) });
const BATCHER = parseAbi([
  "function fromToken() view returns (address)",
  "function toToken() view returns (address)",
  "function vault() view returns (address)",
  "function paused() view returns (bool)",
  "function currentBatchId() view returns (uint256)",
]);
const VAULT = parseAbi(["function asset() view returns (address)", "function name() view returns (string)"]);
const WRAPPER = parseAbi(["function underlying() view returns (address)", "function symbol() view returns (string)", "function decimals() view returns (uint8)"]);

let failures = 0;
function check(label: string, actual: string, expected: string) {
  const ok = getAddress(actual) === getAddress(expected);
  if (!ok) failures++;
  console.log(`${ok ? "OK  " : "FAIL"} ${label}: ${actual}${ok ? "" : ` (expected ${expected})`}`);
}

check("SDK sepolia preset vaultRouterAddress", zamaSepolia.vaultRouterAddress!, VAULT_ROUTER);
check("cUSDC.underlying()", await client.readContract({ address: CUSDC, abi: WRAPPER, functionName: "underlying" }), USDC);
console.log("cUSDC symbol/decimals:", await client.readContract({ address: CUSDC, abi: WRAPPER, functionName: "symbol" }), await client.readContract({ address: CUSDC, abi: WRAPPER, functionName: "decimals" }));
for (const v of Object.values(VAULT_INFO)) {
  const r = (address: `0x${string}`, functionName: "fromToken" | "toToken" | "vault") => client.readContract({ address, abi: BATCHER, functionName });
  check(`${v.id} deposit.fromToken`, await r(v.depositBatcher, "fromToken"), CUSDC);
  check(`${v.id} deposit.toToken`, await r(v.depositBatcher, "toToken"), v.cShare);
  check(`${v.id} deposit.vault`, await r(v.depositBatcher, "vault"), v.erc4626);
  check(`${v.id} redeem.fromToken`, await r(v.redeemBatcher, "fromToken"), v.cShare);
  check(`${v.id} redeem.toToken`, await r(v.redeemBatcher, "toToken"), CUSDC);
  check(`${v.id} redeem.vault`, await r(v.redeemBatcher, "vault"), v.erc4626);
  check(`${v.id} vault.asset`, await client.readContract({ address: v.erc4626, abi: VAULT, functionName: "asset" }), USDC);
  check(`${v.id} cShare.underlying`, await client.readContract({ address: v.cShare, abi: WRAPPER, functionName: "underlying" }), v.erc4626);
  console.log(`   ${v.id} vault name: ${await client.readContract({ address: v.erc4626, abi: VAULT, functionName: "name" })}`);
}
if (failures) { console.error(`${failures} check(s) failed`); process.exit(1); }
console.log("all addresses verified on chain");
