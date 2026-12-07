/**
 * Polls one batch every 60 s (chain reads only, no relayer) and prints each lifecycle change.
 * Run: node --import tsx scripts/watch-batch.ts <batcher> <batchId> <account> <fromBlock>
 */
import { createPublicClient, http, type Address } from "viem";
import { sepolia } from "viem/chains";
import { DEFAULT_RPC } from "../src/core/addresses";
import { findBatchEvents } from "../src/core/lifecycle";

const [batcher, id, account, from] = process.argv.slice(2) as [Address, string, Address, string];
const client = createPublicClient({ chain: sepolia, transport: http(process.env.VITE_SEPOLIA_RPC_URL || DEFAULT_RPC) });
let last = "";
const sofia = (s: number) => new Date(s * 1000).toLocaleString("en-GB", { timeZone: "Europe/Sofia" });
for (;;) {
  try {
    const ev = await findBatchEvents(client, batcher, BigInt(id), BigInt(from), account);
    const line = JSON.stringify(ev, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
    if (line !== last) {
      last = line;
      console.log(`[${sofia(Date.now() / 1000)} Sofia] ${batcher} #${id}:`);
      if (ev.dispatched) console.log(`  dispatched ${sofia(ev.dispatched.timestamp)} by ${ev.dispatched.from} ${ev.dispatched.hash}`);
      if (ev.finalized) console.log(`  finalized ${sofia(ev.finalized.timestamp)} by ${ev.finalized.from} rate ${ev.finalized.exchangeRate} ${ev.finalized.hash}`);
      if (ev.canceled) console.log(`  canceled ${sofia(ev.canceled.timestamp)} by ${ev.canceled.from} ${ev.canceled.hash}`);
      for (const c of ev.claims) console.log(`  claimed ${sofia(c.timestamp)} by ${c.from} ${c.hash}`);
      for (const q of ev.quits) console.log(`  quit/recover ${sofia(q.timestamp)} by ${q.from} ${q.hash}`);
      const settled = (ev.finalized && ev.claims.length) || (ev.canceled && ev.quits.length);
      if (settled) process.exit(0);
    }
  } catch (e) {
    console.log("read error", (e as Error).message.slice(0, 120));
  }
  await new Promise((r) => setTimeout(r, 60_000));
}
