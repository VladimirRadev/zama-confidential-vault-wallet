/**
 * Prints the persistent ACL grants of one transaction, with each handle named.
 * Run: node --import tsx scripts/annotate-tx.ts <txHash> <user> [batcher:batchId ...]
 */
import { createPublicClient, http, getAddress, type Address, type Hex } from "viem";
import { sepolia } from "viem/chains";
import { DEFAULT_RPC } from "../src/core/addresses";
import { annotateTx, baseLabels, labelOf } from "../src/core/annotate";

const [hash, user, ...legs] = process.argv.slice(2) as [Hex, Address, ...string[]];
const publicClient = createPublicClient({ chain: sepolia, transport: http(process.env.VITE_SEPOLIA_RPC_URL || DEFAULT_RPC) });
const labels = baseLabels(getAddress(user));
const batches = legs.map((l) => { const [batcher, batchId] = l.split(":"); return { vaultId: "?", batcher: getAddress(batcher!), batchId: batchId!, direction: "deposit" as const }; });
const a = await annotateTx({ publicClient, user: getAddress(user), labels, batches }, hash);
console.log(`${a.tx.functionName} from ${labelOf(labels, a.tx.from)} to ${labelOf(labels, a.tx.to)} block ${a.tx.block}`);
for (const g of a.grants) console.log(`  ${g.call.padEnd(28)} ${labelOf(labels, g.grantedBy).padEnd(36)} -> ${labelOf(labels, g.grantee).padEnd(36)} ${g.handle.slice(0, 10)} ${g.handleLabel}`);
if (a.dispatchCleartext) console.log("cleartext", a.dispatchCleartext);
