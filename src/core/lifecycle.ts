import { parseAbi, parseAbiItem, type Address, type Hex, type PublicClient } from "viem";

export const BATCHER_EVENTS = parseAbi([
  "event BatchDispatched(uint256 indexed batchId)",
  "event BatchFinalized(uint256 indexed batchId, uint64 exchangeRate)",
  "event BatchCanceled(uint256 indexed batchId)",
  "event Joined(uint256 indexed batchId, address indexed account, bytes32 amount)",
  "event Claimed(uint256 indexed batchId, address indexed account, bytes32 amount)",
  "event Quit(uint256 indexed batchId, address indexed account, bytes32 amount)",
]);

export interface ChainTx {
  hash: Hex;
  block: bigint;
  from: Address;
  timestamp: number;
}

export interface BatchEvents {
  dispatched?: ChainTx;
  finalized?: ChainTx & { exchangeRate: bigint };
  canceled?: ChainTx;
  claims: (ChainTx & { account: Address; amountHandle: Hex })[];
  quits: (ChainTx & { account: Address; amountHandle: Hex })[];
}

const txCache = new Map<string, ChainTx>();

export async function chainTx(client: PublicClient, hash: Hex, block: bigint): Promise<ChainTx> {
  const cached = txCache.get(hash);
  if (cached) return cached;
  const [tx, b] = await Promise.all([client.getTransaction({ hash }), client.getBlock({ blockNumber: block })]);
  const out = { hash, block, from: tx.from, timestamp: Number(b.timestamp) };
  txCache.set(hash, out);
  return out;
}

/**
 * Finds the public lifecycle transactions of one batch from the batcher's events: who dispatched it,
 * who settled or canceled it, and the claims and quits for `account`.
 */
export async function findBatchEvents(
  client: PublicClient,
  batcher: Address,
  batchId: bigint,
  fromBlock: bigint,
  account?: Address,
): Promise<BatchEvents> {
  const common = { address: batcher, fromBlock, toBlock: "latest" as const };
  const [dispatched, finalized, canceled, claimed, quit] = await Promise.all([
    client.getLogs({ ...common, event: parseAbiItem("event BatchDispatched(uint256 indexed batchId)"), args: { batchId } }),
    client.getLogs({ ...common, event: parseAbiItem("event BatchFinalized(uint256 indexed batchId, uint64 exchangeRate)"), args: { batchId } }),
    client.getLogs({ ...common, event: parseAbiItem("event BatchCanceled(uint256 indexed batchId)"), args: { batchId } }),
    client.getLogs({ ...common, event: parseAbiItem("event Claimed(uint256 indexed batchId, address indexed account, bytes32 amount)"), args: { batchId, account } }),
    client.getLogs({ ...common, event: parseAbiItem("event Quit(uint256 indexed batchId, address indexed account, bytes32 amount)"), args: { batchId, account } }),
  ]);
  const one = async (logs: { transactionHash: Hex; blockNumber: bigint }[]) =>
    logs[0] ? chainTx(client, logs[0].transactionHash, logs[0].blockNumber) : undefined;
  const fin = finalized[0];
  return {
    dispatched: await one(dispatched),
    finalized: fin ? { ...(await chainTx(client, fin.transactionHash, fin.blockNumber)), exchangeRate: fin.args.exchangeRate! } : undefined,
    canceled: await one(canceled),
    claims: await Promise.all(claimed.map(async (l) => ({ ...(await chainTx(client, l.transactionHash, l.blockNumber)), account: l.args.account!, amountHandle: l.args.amount! }))),
    quits: await Promise.all(quit.map(async (l) => ({ ...(await chainTx(client, l.transactionHash, l.blockNumber)), account: l.args.account!, amountHandle: l.args.amount! }))),
  };
}

/** Every account that joined a batch (from its public Joined events). */
export async function batchParticipants(client: PublicClient, batcher: Address, batchId: bigint, fromBlock: bigint): Promise<Address[]> {
  const logs = await client.getLogs({
    address: batcher,
    event: parseAbiItem("event Joined(uint256 indexed batchId, address indexed account, bytes32 amount)"),
    args: { batchId },
    fromBlock,
    toBlock: "latest",
  });
  return [...new Set(logs.map((l) => l.args.account!))];
}

export function participantsNote(participants: Address[], you: Address): string {
  const others = participants.filter((p) => p.toLowerCase() !== you.toLowerCase());
  return others.length === 0
    ? "Participants in this batch (public Joined events): only you. The decrypted total is therefore your own leg."
    : `Participants in this batch (public Joined events): you and ${others.length} other address${others.length > 1 ? "es" : ""} (${others.map((o) => `${o.slice(0, 6)}…${o.slice(-4)}`).join(", ")}). The total is public; how it splits between participants is not.`;
}
