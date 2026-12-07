/**
 * Smoke run: mint mock USDC, shield it, deposit into the vault group, print the batches.
 * Run: node --import tsx scripts/smoke-deposit.ts [amountUsdc] [vaultId]
 */
import { parseAbi, parseUnits } from "viem";
import { writeFileSync } from "node:fs";
import { CUSDC, USDC, USDC_GROUP, type VaultId } from "../src/core/addresses";
import { nodeEnv } from "./node-env";

const amount = parseUnits(process.argv[2] ?? "5", 6);
const vaultId = (process.argv[3] ?? "gauntlet") as VaultId;
const out = process.env.OUT ?? "../runs/smoke.json";
const env = nodeEnv();
const log: Record<string, unknown> = { account: env.account.address, amount: amount.toString(), vaultId };
const save = () => writeFileSync(out, JSON.stringify(log, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));

const t0 = Date.now();
const mint = await env.walletClient.writeContract({
  address: USDC, abi: parseAbi(["function mint(address to, uint256 amount)"]), functionName: "mint",
  args: [env.account.address, amount], chain: env.walletClient.chain, account: env.account,
});
await env.publicClient.waitForTransactionReceipt({ hash: mint });
log.mint = mint; save(); console.log("mint", mint);

const cusdc = env.sdk.createWrappedToken(CUSDC);
const shield = await cusdc.shield(amount, {
  onApprovalSubmitted: (h) => { log.approve = h; console.log("approve", h); },
  onShieldSubmitted: (h) => console.log("shield submitted", h),
});
log.shield = shield.txHash; save(); console.log("shield", shield.txHash, `${(Date.now() - t0) / 1000}s`);

const open = await env.vaults.readOpenBatches(USDC_GROUP, "deposit");
log.openBatches = open; save(); console.log("open batches", open);

const res = await env.vaults.deposit(USDC_GROUP, {
  vaultId, amount,
}, { onJoinSubmitted: (h) => console.log("join submitted", h) });
log.deposit = res; save();
console.log("deposit", res, `${(Date.now() - t0) / 1000}s`);
process.exit(0);
