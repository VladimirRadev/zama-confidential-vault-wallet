/**
 * Prints the transactions and waits of a recorded run as a Markdown table (used in the README).
 * Run: node --import tsx scripts/run-table.ts public/demo/run.json
 */
import { readFileSync } from "node:fs";
import type { RunLog } from "../src/core/runlog";

const run = JSON.parse(readFileSync(process.argv[2]!, "utf8")) as RunLog;
const sofia = (ms: number) => new Date(ms).toLocaleTimeString("en-GB", { timeZone: "Europe/Sofia" });
const dur = (s: number) => (s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`);
console.log("| # | Time (Sofia) | Step | Sent by | Transaction |");
console.log("| --- | --- | --- | --- | --- |");
let i = 0;
for (const s of run.steps) {
  i++;
  if (s.kind === "wait") {
    console.log(`| ${i} | ${sofia(s.startedAt)} to ${sofia(s.endedAt)} | ${s.title} | (wait: ${dur(s.waitSeconds ?? 0)}) | |`);
    continue;
  }
  const who = !s.tx ? (s.kind === "permit" ? "user (EIP-712 signature, no transaction)" : "no transaction") : s.actor.role === "user" ? "user" : s.actor.role === "keeper" ? `keeper \`${s.actor.address?.slice(0, 10)}…\`` : "no transaction";
  const tx = s.tx ? `[\`${s.tx.hash}\`](https://sepolia.etherscan.io/tx/${s.tx.hash})` : "";
  console.log(`| ${i} | ${sofia(s.endedAt)} | ${s.title} | ${who} | ${tx} |`);
}
