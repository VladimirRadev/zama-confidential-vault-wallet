/**
 * Builds or extends a run log from the chain: adopts a join by hash, then records every lifecycle
 * transaction of its batches (dispatch, settle or cancel, claim, recover) with their ACL grants.
 * Chain reads only; it never signs. Useful to test the recorder and to rebuild a log.
 * Run: node --import tsx scripts/follow-run.ts <run.json> [<joinHash> <deposit|redeem> <vaultId>]
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createPublicClient, createWalletClient, http, type Address, type Hex } from "viem";
import { sepolia } from "viem/chains";
import { node } from "@zama-fhe/sdk/node";
import { DEFAULT_RPC, type VaultId } from "../src/core/addresses";
import { createZama } from "../src/core/zama";
import { EarnFlow } from "../src/core/flow";
import { Recorder, emptyRun } from "../src/core/recorder";
import { toJson, type RunLog } from "../src/core/runlog";

const [file, hash, direction, vaultId] = process.argv.slice(2) as [string, Hex?, ("deposit" | "redeem")?, VaultId?];
const account = (process.env.ACCOUNT ?? "0x0Ce41686BdC551F930BA1DDeB4637B1368849116") as Address;
const rpcUrl = process.env.VITE_SEPOLIA_RPC_URL || DEFAULT_RPC;
const publicClient = createPublicClient({ chain: sepolia, transport: http(rpcUrl) });
const walletClient = createWalletClient({ account, chain: sepolia, transport: http(rpcUrl) });
const { sdk, vaults } = createZama({ publicClient, walletClient, relayer: node(), rpcUrl });
const run: RunLog = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : emptyRun(account, "node-script");
const recorder = new Recorder(run, (r) => writeFileSync(file, toJson(r)));
const flow = new EarnFlow({ sdk, vaults, publicClient, walletClient, account, recorder, decryptSink: [] });
if (hash && direction && vaultId) await flow.adoptJoin(hash, direction, vaultId);
const added = await flow.sync();
console.log(`added ${added} lifecycle steps; ${recorder.run.steps.length} steps in ${file}`);
for (const s of recorder.run.steps) console.log(`  ${new Date(s.endedAt).toISOString()} ${s.kind.padEnd(10)} ${s.actor.label.padEnd(36)} ${s.tx?.hash ?? ""} ${s.waitSeconds ? s.waitSeconds + "s" : ""} ${s.title}`);
process.exit(0);
