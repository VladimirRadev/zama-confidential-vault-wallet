/**
 * Re-reads every recorded transaction of a run and rebuilds its persistent grants and handle names
 * from the chain (ACL events plus state at that block), with every batch of the run known. Keeps
 * all other recorded fields. Lifecycle steps are focused on their batcher.
 * Run: node --import tsx scripts/reannotate.ts public/demo/run.json
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createPublicClient, http, type Address } from "viem";
import { sepolia } from "viem/chains";
import { DEFAULT_RPC } from "../src/core/addresses";
import { annotateTx } from "../src/core/annotate";
import { batchParticipants, participantsNote } from "../src/core/lifecycle";
import { toJson, type BatchInfo, type RunLog } from "../src/core/runlog";

const file = process.argv[2]!;
const run = JSON.parse(readFileSync(file, "utf8")) as RunLog;
const publicClient = createPublicClient({ chain: sepolia, transport: http(process.env.VITE_SEPOLIA_RPC_URL || DEFAULT_RPC) });
const batches: BatchInfo[] = run.steps
  .flatMap((s) => s.batches ?? [])
  .filter((b, i, all) => all.findIndex((x) => x.batcher === b.batcher && x.batchId === b.batchId) === i);
const lifecycle = new Set(["dispatch", "finalize", "cancel", "claim", "recover"]);
for (const s of run.steps) {
  if (!s.tx) continue;
  const focus = lifecycle.has(s.kind) && s.actor.role === "keeper" ? (s.batches?.[0]?.batcher as Address) : undefined;
  const a = await annotateTx({ publicClient, user: run.account, labels: run.labels, batches }, s.tx.hash, focus);
  s.grants = [...a.grants, ...(s.grants ?? []).filter((g) => !g.persistent)];
  s.handles = a.handles;
  if ((s.kind === "finalize" || s.kind === "cancel") && s.batches?.[0]) {
    const b = s.batches[0];
    const join = run.steps.find((j) => (j.kind === "deposit" || j.kind === "redeem") && j.batches?.some((x) => x.batcher === b.batcher && x.batchId === b.batchId));
    const from = BigInt(join?.tx?.block ?? s.tx.block) - 600n;
    const note = participantsNote(await batchParticipants(publicClient, b.batcher as Address, BigInt(b.batchId), from), run.account);
    s.notes = [...(s.notes ?? []).filter((n) => !n.startsWith("Participants in this batch")), note];
  }
  console.log(`${s.kind.padEnd(18)} ${a.grants.length} grants, ${a.handles.length} handles`);
}
writeFileSync(file, toJson(run));
