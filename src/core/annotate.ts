import {
  decodeEventLog,
  decodeFunctionData,
  getAddress,
  parseAbi,
  zeroHash,
  type Abi,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { CUSDC, USDC, VAULT_INFO, VAULT_ROUTER } from "./addresses";
import type { AccessGrant, BatchInfo, HandleInfo, TxInfo } from "./runlog";

/** FHEVM ACL contract on Sepolia (`aclContractAddress` in the SDK's sepolia preset). */
export const ACL_ADDRESS: Address = "0xf0Ffdc93b7E186bC2f8CB3dAA75D86d1930A433D";

const EVENTS = parseAbi([
  "event Allowed(address indexed caller, address indexed account, bytes32 handle)",
  "event AllowedForDecryption(address indexed caller, bytes32[] handlesList)",
  "event Joined(uint256 indexed batchId, address indexed account, bytes32 amount)",
  "event Claimed(uint256 indexed batchId, address indexed account, bytes32 amount)",
  "event Quit(uint256 indexed batchId, address indexed account, bytes32 amount)",
  "event BatchDispatched(uint256 indexed batchId)",
  "event BatchFinalized(uint256 indexed batchId, uint64 exchangeRate)",
  "event BatchCanceled(uint256 indexed batchId)",
  "event ConfidentialTransfer(address indexed from, address indexed to, bytes32 indexed amount)",
  "event OperatorSet(address indexed holder, address indexed operator, uint48 until)",
  "event Wrap(address indexed to, uint256 roundedAmount, bytes32 encryptedWrappedAmount)",
  "event UnwrapRequested(address indexed receiver, bytes32 indexed unwrapRequestId, bytes32 amount)",
  "event UnwrapFinalized(address indexed receiver, bytes32 indexed unwrapRequestId, bytes32 encryptedAmount, uint64 cleartextAmount)",
]);

/** Functions the run calls, to name each transaction's entry point. */
const CALLS = parseAbi([
  "function mint(address to, uint256 amount)",
  "function approve(address spender, uint256 amount)",
  "function wrap(address to, uint256 amount)",
  "function confidentialTransferAndCall(address to, bytes32 amount, bytes inputProof, bytes data)",
  "function join((address batcher, address token, bytes32 amount)[] legs, bytes inputProof)",
  "function setOperator(address operator, uint48 until)",
  "function dispatchBatch()",
  "function dispatchBatchCallback(uint256 batchId, uint64 unwrapAmountCleartext, bytes decryptionProof)",
  "function claim(uint256 batchId, address account)",
  "function quit(uint256 batchId)",
  "function recover(uint256 batchId, address account)",
  "function unwrap(address from, address to, bytes32 encryptedAmount, bytes inputProof)",
  "function finalizeUnwrap(bytes32 unwrapRequestId, uint64 unwrapAmountCleartext, bytes decryptionProof)",
  "function aggregate3((address target, bool allowFailure, bytes callData)[] calls)",
]);

/** Multicall3: the keepers batch their dispatch, callback and claim calls for many batchers through it. */
export const MULTICALL3: Address = "0xcA11bde05977b3631167028862bE2a173976CA11";

const READS = parseAbi([
  "function confidentialBalanceOf(address account) view returns (bytes32)",
  "function deposits(uint256 batchId, address account) view returns (bytes32)",
  "function totalDeposits(uint256 batchId) view returns (bytes32)",
  "function confidentialTotalSupply() view returns (bytes32)",
]);

/** Human names for every address the run touches. */
export function baseLabels(user: Address): Record<string, string> {
  const l: Record<string, string> = {
    [getAddress(USDC)]: "USDC (public ERC-20, Sepolia mock)",
    [getAddress(CUSDC)]: "cUSDC (confidential USDC wrapper)",
    [getAddress(VAULT_ROUTER)]: "Vault router",
    [getAddress(ACL_ADDRESS)]: "FHEVM ACL contract",
    [getAddress(MULTICALL3)]: "Multicall3 (batches the keeper's calls)",
    [getAddress(user)]: "You (wallet user)",
  };
  for (const v of Object.values(VAULT_INFO)) {
    l[getAddress(v.depositBatcher)] = `${v.label} deposit batcher`;
    l[getAddress(v.redeemBatcher)] = `${v.label} redeem batcher`;
    l[getAddress(v.cShare)] = `c${v.label} shares (confidential vault share token)`;
    l[getAddress(v.erc4626)] = `${v.label} ERC-4626 vault`;
  }
  return l;
}

export function labelOf(labels: Record<string, string>, a: string): string {
  try {
    return labels[getAddress(a)] ?? `${a.slice(0, 6)}…${a.slice(-4)}`;
  } catch {
    return a;
  }
}

export interface AnnotateContext {
  publicClient: PublicClient;
  user: Address;
  labels: Record<string, string>;
  /** Batches known so far, to read and label their position and total handles. */
  batches: BatchInfo[];
}

export interface Annotation {
  tx: TxInfo;
  /** When the transaction is a Multicall3 batch: the inner calls to the focused contract. */
  inner?: { target: Address; functionName: string; args: readonly unknown[] }[];
  /** Number of inner calls in the Multicall3 batch (all targets). */
  innerCount?: number;
  grants: AccessGrant[];
  handles: HandleInfo[];
  publicDecryptions: HandleInfo[];
  joined: { batcher: Address; batchId: bigint; account: Address; amount: Hex }[];
  dispatchCleartext?: { batchId: bigint; cleartext: bigint };
  unwrapFinalized?: { cleartext: bigint; handle: Hex };
  /** Every UnwrapFinalized in the receipt: token, receiver and cleartext (the keeper's callback finalizes the batch's unwrap). */
  unwrapsFinalized: { token: Address; receiver: Address; cleartext: bigint; handle: Hex }[];
  unwrapRequested?: { handle: Hex; receiver: Address };
  wrapped?: { to: Address; amount: bigint; handle: Hex };
}

/**
 * Reads one mined transaction and returns every persistent ACL grant it made (from the ACL
 * contract's own events), with each handle named by what it holds. Handles are named by matching
 * them against this transaction's events and against the balance, position and batch-total
 * handles read at the transaction's block.
 */
export async function annotateTx(ctx: AnnotateContext, hash: Hex, focus?: Address): Promise<Annotation> {
  const { publicClient, user, labels } = ctx;
  const [receipt, tx] = await Promise.all([
    publicClient.getTransactionReceipt({ hash }),
    publicClient.getTransaction({ hash }),
  ]);
  const block = await publicClient.getBlock({ blockNumber: receipt.blockNumber });
  let functionName: string | undefined;
  let innerCount: number | undefined;
  const inner: NonNullable<Annotation["inner"]> = [];
  let dispatchCleartext: Annotation["dispatchCleartext"];
  try {
    const decoded = decodeFunctionData({ abi: CALLS as Abi, data: tx.input });
    functionName = decoded.functionName;
    if (decoded.functionName === "dispatchBatchCallback") {
      const [batchId, cleartext] = decoded.args as [bigint, bigint, Hex];
      dispatchCleartext = { batchId, cleartext };
    }
    if (decoded.functionName === "aggregate3") {
      const calls = (decoded.args as [{ target: Address; allowFailure: boolean; callData: Hex }[]])[0];
      innerCount = calls.length;
      for (const c of calls) {
        if (focus && getAddress(c.target) !== getAddress(focus)) continue;
        try {
          const d = decodeFunctionData({ abi: CALLS as Abi, data: c.callData });
          inner.push({ target: getAddress(c.target), functionName: d.functionName, args: d.args ?? [] });
          if (d.functionName === "dispatchBatchCallback") {
            const [batchId, cleartext] = d.args as [bigint, bigint, Hex];
            dispatchCleartext = { batchId, cleartext };
          }
        } catch {
          inner.push({ target: getAddress(c.target), functionName: c.callData.slice(0, 10), args: [] });
        }
      }
    }
  } catch {
    functionName = undefined;
  }

  const names = new Map<string, HandleInfo>();
  const name = (handle: Hex, label: string, contract?: Address) => {
    if (handle === zeroHash) return;
    const known = names.get(handle);
    if (!known) names.set(handle, { handle, label, contract });
    else if (!known.label.includes(label)) known.label = `${known.label}; the same handle is also ${label}`;
  };

  const allowed: { caller: Address; account: Address; handle: Hex }[] = [];
  const publicHandles: Hex[] = [];
  const publicBy = new Map<Hex, Address>();
  const joined: Annotation["joined"] = [];
  let unwrapFinalized: Annotation["unwrapFinalized"];
  const unwrapsFinalized: Annotation["unwrapsFinalized"] = [];
  let unwrapRequested: Annotation["unwrapRequested"];
  let wrapped: Annotation["wrapped"];

  for (const log of receipt.logs) {
    let ev: { eventName: string; args: Record<string, unknown> };
    try {
      ev = decodeEventLog({ abi: EVENTS, data: log.data, topics: log.topics }) as typeof ev;
    } catch {
      continue;
    }
    const emitter = getAddress(log.address);
    const a = ev.args;
    switch (ev.eventName) {
      case "Allowed":
        if (emitter === getAddress(ACL_ADDRESS))
          allowed.push({ caller: getAddress(a.caller as string), account: getAddress(a.account as string), handle: a.handle as Hex });
        break;
      case "AllowedForDecryption":
        if (emitter === getAddress(ACL_ADDRESS))
          for (const h of a.handlesList as Hex[]) {
            publicHandles.push(h);
            publicBy.set(h, getAddress(a.caller as string));
          }
        break;
      case "Joined": {
        const batchId = a.batchId as bigint;
        joined.push({ batcher: emitter, batchId, account: getAddress(a.account as string), amount: a.amount as Hex });
        name(a.amount as Hex, `amount credited to ${labelOf(labels, a.account as string)} in ${labelOf(labels, emitter)} batch #${batchId} (Joined event)`, emitter);
        break;
      }
      case "Claimed":
        name(a.amount as Hex, `shares or assets paid by the claim of batch #${a.batchId as bigint} (Claimed event)`, emitter);
        break;
      case "Quit":
        name(a.amount as Hex, `amount refunded from batch #${a.batchId as bigint} (Quit event)`, emitter);
        break;
      case "ConfidentialTransfer": {
        const from = a.from as Address;
        const to = a.to as Address;
        const tokenName = labelOf(labels, emitter).split(" (")[0];
        const what =
          from === "0x0000000000000000000000000000000000000000"
            ? `${tokenName} minted to ${labelOf(labels, to)}`
            : to === "0x0000000000000000000000000000000000000000"
              ? `${tokenName} burned from ${labelOf(labels, from)}`
              : `${tokenName} moved from ${labelOf(labels, from)} to ${labelOf(labels, to)}`;
        name(a.amount as Hex, `amount ${what}`, emitter);
        break;
      }
      case "Wrap":
        wrapped = { to: getAddress(a.to as string), amount: a.roundedAmount as bigint, handle: a.encryptedWrappedAmount as Hex };
        name(a.encryptedWrappedAmount as Hex, `amount minted by the shield (public amount ${a.roundedAmount as bigint})`, emitter);
        break;
      case "UnwrapRequested":
        unwrapRequested = { handle: a.amount as Hex, receiver: getAddress(a.receiver as string) };
        name(a.amount as Hex, `amount burned for unwrap, to be paid in public to ${labelOf(labels, a.receiver as string)}`, emitter);
        break;
      case "UnwrapFinalized":
        unwrapFinalized = { cleartext: a.cleartextAmount as bigint, handle: a.encryptedAmount as Hex };
        unwrapsFinalized.push({ token: emitter, receiver: getAddress(a.receiver as string), cleartext: a.cleartextAmount as bigint, handle: a.encryptedAmount as Hex });
        break;
    }
  }

  // Name balance, position and batch-total handles by reading them at this block.
  const blockNumber = receipt.blockNumber;
  const read = async (address: Address, functionName: "confidentialBalanceOf" | "deposits" | "totalDeposits" | "confidentialTotalSupply", args: readonly unknown[]) => {
    try {
      return (await publicClient.readContract({ address, abi: READS, functionName, args: args as never, blockNumber })) as Hex;
    } catch {
      return undefined;
    }
  };
  const tokens: Address[] = [CUSDC, ...Object.values(VAULT_INFO).map((v) => v.cShare)];
  const holders: Address[] = [user, VAULT_ROUTER, ...Object.values(VAULT_INFO).flatMap((v) => [v.depositBatcher, v.redeemBatcher])];
  const reads: Promise<void>[] = [];
  for (const token of tokens)
    for (const holder of holders)
      reads.push(
        read(token, "confidentialBalanceOf", [holder]).then((h) => {
          if (h) name(h, `${labelOf(labels, holder)}: ${labelOf(labels, token).split(" (")[0]} balance after this transaction`, token);
        }),
      );
  for (const token of tokens)
    reads.push(
      read(token, "confidentialTotalSupply", []).then((h) => {
        if (h) name(h, `${labelOf(labels, token).split(" (")[0]} total supply after this transaction`, token);
      }),
    );
  for (const b of ctx.batches) {
    reads.push(
      read(b.batcher, "deposits", [BigInt(b.batchId), user]).then((h) => {
        if (h) name(h, `your position in ${labelOf(labels, b.batcher)} batch #${b.batchId}`, b.batcher);
      }),
      read(b.batcher, "totalDeposits", [BigInt(b.batchId)]).then((h) => {
        if (h) name(h, `total of ${labelOf(labels, b.batcher)} batch #${b.batchId}`, b.batcher);
      }),
    );
  }
  await Promise.all(reads);

  // Fallback names from the grant pattern itself.
  const byHandle = new Map<Hex, Set<Address>>();
  for (const g of allowed) {
    if (!byHandle.has(g.handle)) byHandle.set(g.handle, new Set());
    byHandle.get(g.handle)!.add(g.account);
  }
  for (const [handle, accounts] of byHandle) {
    if (names.has(handle)) continue;
    const list = [...accounts];
    const token = tokens.find((t) => accounts.has(getAddress(t)));
    const others = list.filter((x) => !token || x !== getAddress(token));
    if (token && others.length === 1) name(handle, `intermediate ${labelOf(labels, token).split(" (")[0]} balance of ${labelOf(labels, others[0]!)} inside this transaction`, token);
    else name(handle, "intermediate value inside this transaction", list[0]);
  }

  // In a keeper's Multicall3 batch most grants belong to other vaults: keep only the handles that
  // the focused batcher or the user is allowed on (with every grant on those handles).
  let relevant: Set<Hex> | undefined;
  if (focus && innerCount !== undefined) {
    // Keep a handle when it is granted to the user, or when our batcher touches it and no other
    // unknown account (another depositor served in the same batch) is granted on it.
    const known = new Set(Object.keys(labels).map((a) => getAddress(a)));
    const toUser = new Set(allowed.filter((g) => g.account === getAddress(user)).map((g) => g.handle));
    const toStranger = new Set(allowed.filter((g) => !known.has(g.account)).map((g) => g.handle));
    const touched = new Set(allowed.filter((g) => g.account === getAddress(focus) || g.caller === getAddress(focus)).map((g) => g.handle));
    relevant = new Set([...toUser, ...[...touched].filter((h) => !toStranger.has(h))]);
  }
  const isRelevant = (h: Hex) => !relevant || relevant.has(h);
  const grants: AccessGrant[] = allowed.filter((g) => isRelevant(g.handle)).map((g) => ({
    handle: g.handle,
    handleLabel: names.get(g.handle)?.label ?? "value",
    grantee: g.account,
    grantedBy: g.caller,
    call: g.caller === g.account ? "FHE.allowThis" : "FHE.allow",
    persistent: true,
    source: "acl-event",
  }));
  const publicDecryptions = publicHandles.filter(isRelevant).map((h) => names.get(h) ?? { handle: h, label: "value made publicly decryptable" });
  for (const h of publicHandles.filter(isRelevant))
    grants.push({
      handle: h,
      handleLabel: names.get(h)?.label ?? "value made publicly decryptable",
      grantee: "0x0000000000000000000000000000000000000000",
      grantedBy: publicBy.get(h)!,
      call: "FHE.makePubliclyDecryptable",
      persistent: true,
      source: "acl-event",
    });

  return {
    tx: {
      hash,
      block: receipt.blockNumber.toString(),
      timestamp: Number(block.timestamp),
      from: getAddress(receipt.from),
      to: getAddress(receipt.to ?? "0x0000000000000000000000000000000000000000"),
      functionName,
      gasUsed: receipt.gasUsed.toString(),
      status: receipt.status,
    },
    grants,
    handles: [...names.values()].filter((h) => isRelevant(h.handle) && (byHandle.has(h.handle) || publicHandles.includes(h.handle) || joined.some((j) => j.amount === h.handle))),
    inner: inner.length ? inner : undefined,
    innerCount,
    publicDecryptions,
    joined,
    dispatchCleartext,
    unwrapFinalized,
    unwrapsFinalized,
    unwrapRequested,
    wrapped,
  };
}
