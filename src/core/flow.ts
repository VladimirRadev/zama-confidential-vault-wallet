import { getAddress, parseAbi, zeroHash, type Address, type Hex, type PublicClient, type WalletClient } from "viem";
import { NotEntitledError, type ZamaSDK } from "@zama-fhe/sdk";
import type { BatchRef, VaultClient } from "@zama-fhe/sdk/vaults";
import { CUSDC, USDC, USDC_GROUP, VAULT_INFO, VAULT_ROUTER, vaultByBatcher, type VaultId } from "./addresses";
import { annotateTx, labelOf, type Annotation } from "./annotate";
import { COPY, REDEEM_COPY } from "./copy";
import { batchParticipants, findBatchEvents, participantsNote } from "./lifecycle";
import { stepId, type Recorder } from "./recorder";
import { fmt } from "./format-amount";
import type { BatchInfo, DecryptionEvent, HandleInfo, Phase, RunStep, StepKind, TxInfo } from "./runlog";

const MOCK_USDC = parseAbi([
  "function mint(address to, uint256 amount)",
  "function balanceOf(address) view returns (uint256)",
]);
const READS = parseAbi([
  "function confidentialBalanceOf(address account) view returns (bytes32)",
  "function deposits(uint256 batchId, address account) view returns (bytes32)",
]);

export interface FlowDeps {
  sdk: ZamaSDK;
  vaults: VaultClient;
  publicClient: PublicClient;
  walletClient: WalletClient;
  account: Address;
  recorder: Recorder;
  /** Filled by the SDK's `onEvent` listener with `decrypt:end` events. */
  decryptSink: DecryptLogEntry[];
}

/** Decryptions the SDK ran on its own (for example the balance check inside deposit), collected from `onEvent`. */
export interface DecryptLogEntry {
  handles: Hex[];
  result?: Record<string, string>;
  at: number;
  durationMs: number;
}

export const ALL_PERMIT_CONTRACTS: Address[] = [
  CUSDC,
  ...Object.values(VAULT_INFO).flatMap((v) => [v.cShare, v.depositBatcher, v.redeemBatcher]),
];

/**
 * The Earn flows of the wallet. Each method calls the Zama SDK, then records the mined
 * transactions with their ACL grants into the run log. The browser app and the Node scripts share it.
 */
export class EarnFlow {
  readonly d: FlowDeps;

  constructor(deps: FlowDeps) {
    this.d = deps;
  }

  get run() {
    return this.d.recorder.run;
  }

  #batches(): BatchInfo[] {
    return this.run.steps.flatMap((s) => s.batches ?? []).filter((b, i, all) => all.findIndex((x) => x.batcher === b.batcher && x.batchId === b.batchId) === i);
  }

  #annotations = new Map<string, Promise<Annotation>>();

  async #annotate(hash: Hex, focus?: Address, extraBatches: BatchInfo[] = []): Promise<Annotation> {
    const key = `${hash}:${focus ?? ""}`;
    if (!this.#annotations.has(key))
      this.#annotations.set(
        key,
        annotateTx({ publicClient: this.d.publicClient, user: this.d.account, labels: this.run.labels, batches: [...this.#batches(), ...extraBatches] }, hash, focus),
      );
    return this.#annotations.get(key)!;
  }

  #step(kind: StepKind, phase: Phase, fields: Partial<RunStep> & Pick<RunStep, "actor">): RunStep {
    const c = COPY[kind];
    const now = Date.now();
    return {
      id: stepId(kind),
      kind,
      phase,
      title: c.title,
      userText: c.userText,
      partnerText: c.partnerText,
      whoCanDecrypt: c.whoCanDecrypt,
      startedAt: now,
      endedAt: now,
      ...fields,
      grants: [...(fields.grants ?? []), ...this.#transient(kind)],
    };
  }

  #transient(kind: StepKind) {
    return (COPY[kind].transient ?? []).map((t) => ({
      handle: "0x" as Hex,
      handleLabel: t.handle,
      grantee: "0x0000000000000000000000000000000000000000" as Address,
      grantedBy: "0x0000000000000000000000000000000000000000" as Address,
      call: "FHE.allowTransient" as const,
      persistent: false,
      source: "contract-source" as const,
      granteeText: t.grantee,
      byText: t.by,
      why: t.why,
    }));
  }

  #you(): RunStep["actor"] {
    return { address: this.d.account, role: "user", label: "You (wallet user)" };
  }

  async #recordTx(kind: StepKind, phase: Phase, hash: Hex, extra: Partial<RunStep> = {}, startedAt?: number, focus?: Address) {
    // The join's own batches are not in the log yet: pass them so its position handles get named.
    const a = await this.#annotate(hash, focus, extra.batches ?? []);
    const viaMulticall = a.innerCount !== undefined && focus;
    const contract = viaMulticall
      ? {
          address: focus,
          name: labelOf(this.run.labels, focus),
          fn: `${[...new Set(a.inner?.map((c) => c.functionName))].join(", ") || "?"}, one of ${a.innerCount} calls batched in Multicall3.aggregate3`,
        }
      : { address: a.tx.to, name: labelOf(this.run.labels, a.tx.to), fn: a.tx.functionName ?? "?" };
    return this.d.recorder.add(
      this.#step(kind, phase, {
        actor: extra.actor ?? this.#you(),
        contract,
        tx: a.tx,
        handles: a.handles,
        grants: a.grants,
        startedAt: startedAt ?? a.tx.timestamp * 1000,
        endedAt: a.tx.timestamp * 1000,
        ...extra,
      }),
    );
  }

  // ---------------- setup ----------------

  /** Opens a run log with the signer setup, so the replay starts by saying who holds the key. */
  recordConnect(mode: "embedded" | "injected" | "node-script") {
    if (this.run.steps.length > 0) return;
    this.d.recorder.add(
      this.#step("connect", "setup", {
        actor: this.#you(),
        notes: [
          mode === "embedded"
            ? "Signer: embedded wallet. The key is held by the wallet on this device (testnet: browser storage) and signs through a viem LocalAccount."
            : mode === "injected"
              ? "Signer: browser wallet over EIP-1193 (viem custom transport)."
              : "Signer: Node script with a local key.",
          "SDK: @zama-fhe/sdk 3.9.2 with the sepolia preset (relayer https://relayer.testnet.zama.org, no API key on testnet).",
        ],
      }),
    );
  }

  async publicUsdcBalance(): Promise<bigint> {
    return this.d.publicClient.readContract({ address: USDC, abi: MOCK_USDC, functionName: "balanceOf", args: [this.d.account] });
  }

  async mint(amount: bigint) {
    const t0 = Date.now();
    const hash = await this.d.walletClient.writeContract({
      address: USDC,
      abi: MOCK_USDC,
      functionName: "mint",
      args: [this.d.account, amount],
      account: this.d.walletClient.account!,
      chain: this.d.walletClient.chain,
    });
    await this.d.publicClient.waitForTransactionReceipt({ hash });
    return this.#recordTx("mint", "setup", hash, { notes: [`Minted ${fmt(amount)} test USDC.`] }, t0);
  }

  async shield(amount: bigint) {
    const t0 = Date.now();
    let approveHash: Hex | undefined;
    const token = this.d.sdk.createWrappedToken(CUSDC);
    const res = await token.shield(amount, { onApprovalSubmitted: (h) => (approveHash = h) });
    if (approveHash) await this.#recordTx("approve", "setup", approveHash, {}, t0);
    return this.#recordTx("shield", "setup", res.txHash, { notes: [`Shielded ${fmt(amount)} USDC into cUSDC. The amount is public.`] }, t0);
  }

  // ---------------- decryption ----------------

  async grantPermit(contracts: Address[] = ALL_PERMIT_CONTRACTS) {
    const t0 = Date.now();
    await this.d.sdk.permits.grantPermit(contracts);
    return this.d.recorder.add(
      this.#step("permit", "setup", {
        actor: this.#you(),
        startedAt: t0,
        endedAt: Date.now(),
        notes: [
          `EIP-712 permit signed by you for ${contracts.length} contracts: ${contracts.map((c) => labelOf(this.run.labels, c)).join(", ")}.`,
          "Default validity in SDK 3.9.2: 30 days (permitTTL). The signature and the transport private key stay in this device's storage and are not part of this log.",
        ],
      }),
    );
  }

  /** Handles of every value the user can decrypt now: balances and the positions of every leg. */
  async #ownHandles(): Promise<HandleInfo[]> {
    const c = this.d.publicClient;
    const out: HandleInfo[] = [];
    const balance = async (token: Address, label: string) => {
      const h = (await c.readContract({ address: token, abi: READS, functionName: "confidentialBalanceOf", args: [this.d.account] })) as Hex;
      if (h !== zeroHash) out.push({ handle: h, label, contract: token });
    };
    await balance(CUSDC, "your cUSDC balance");
    for (const v of Object.values(VAULT_INFO)) await balance(v.cShare, `your c${v.label} share balance`);
    for (const b of this.#batches()) {
      const h = (await c.readContract({ address: b.batcher, abi: READS, functionName: "deposits", args: [BigInt(b.batchId), this.d.account] })) as Hex;
      if (h !== zeroHash) out.push({ handle: h, label: `your position in ${labelOf(this.run.labels, b.batcher)} batch #${b.batchId}`, contract: b.batcher });
    }
    return out;
  }

  /**
   * Decrypts every balance and every leg's position in one request, as the SDK privacy rules ask
   * ("decrypt every leg together").
   */
  async decryptAll(phase: Phase = "deposit") {
    const t0 = Date.now();
    const handles = await this.#ownHandles();
    const inputs = handles.map((h) => ({ encryptedValue: h.handle, contractAddress: h.contract! }));
    // A grant made in the last few seconds may not have reached the KMS yet (the ACL is copied from
    // the chain to the gateway). The SDK reports that as NotEntitledError, so retry for a minute.
    let values: Awaited<ReturnType<typeof this.d.sdk.decryption.decryptValues>> | undefined;
    for (let attempt = 0; ; attempt++) {
      try {
        values = await this.d.sdk.decryption.decryptValues(inputs);
        break;
      } catch (e) {
        if (!(e instanceof NotEntitledError) || attempt >= 6) throw e;
        await new Promise((r) => setTimeout(r, 10_000));
      }
    }
    const result: Record<string, string> = {};
    for (const h of handles) result[h.handle] = String(values[h.handle]);
    const ev: DecryptionEvent = { who: this.d.account, how: "user-decryption", what: handles, result, at: Date.now(), durationMs: Date.now() - t0 };
    this.d.recorder.add(
      this.#step("decrypt", phase, {
        actor: { role: "relayer-kms", label: "You, through the relayer and the KMS (no transaction)" },
        handles,
        decryptions: [ev],
        startedAt: t0,
        endedAt: Date.now(),
        whoCanDecrypt: [
          "These values were allowed to you by FHE.allow in the transactions above, and to the contract named in the request. That pair is what the KMS checks.",
          "Shown in clear here only because this is our own recorded run.",
        ],
      }),
    );
    return { handles, values: result };
  }

  #takeSdkDecrypts(since: number): DecryptionEvent[] {
    const sink = this.d.decryptSink;
    const taken = sink.filter((d) => d.at >= since);
    sink.splice(0, sink.length, ...sink.filter((d) => d.at < since));
    return taken.map((d) => ({
      who: this.d.account,
      how: "user-decryption" as const,
      what: d.handles.map((h) => ({ handle: h, label: "your cUSDC balance (balance check before sending)", contract: CUSDC })),
      result: d.result,
      at: d.at,
      durationMs: d.durationMs,
      note: "The SDK decrypts the balance before a join, because a confidential transfer above the balance moves zero instead of reverting.",
    }));
  }

  // ---------------- joins ----------------

  async deposit(vaultId: VaultId, amount: bigint, onSubmitted?: (h: Hex) => void) {
    const t0 = Date.now();
    const out = await this.d.vaults.deposit(USDC_GROUP, { vaultId, amount }, { onJoinSubmitted: onSubmitted });
    this.d.recorder.setMeta({ chosenVaultId: vaultId });
    const open = await this.d.vaults.readOpenBatches(USDC_GROUP, "deposit").catch(() => []);
    const batches: BatchInfo[] = out.batches.map((b) => ({
      vaultId: b.vaultId,
      batcher: getAddress(b.batcher),
      batchId: b.batchId.toString(),
      direction: "deposit",
      state: "pending",
      dispatchableAt: Number(open.find((o) => o.vaultId === b.vaultId && o.batchId === b.batchId)?.dispatchableAt ?? 0n) || undefined,
    }));
    const hash = out.txHashes[out.txHashes.length - 1]!;
    const decryptions = this.#takeSdkDecrypts(t0);
    return this.#recordTx("deposit", "deposit", hash, {
      batches,
      chosenVaultId: vaultId,
      decryptions,
      notes: [
        decryptions.length
          ? "Balance check: the SDK decrypted your cUSDC balance before sending (a transfer above the balance would move zero instead of reverting)."
          : "Balance check: the SDK checked your cUSDC balance through its decrypt cache (the balance handle had not changed since it was last decrypted), so no relayer request was needed.",
        `Chosen vault: ${VAULT_INFO[vaultId].label}. Amount: ${fmt(amount)} cUSDC. Decoy leg: ${batches.filter((b) => b.vaultId !== vaultId).map((b) => VAULT_INFO[b.vaultId as VaultId].label).join(", ")} (encrypted zero).`,
        "The SDK returned one batch per leg. The wallet stores all of them (needed to read, claim or cancel) in the user's own storage only.",
      ],
    }, t0);
  }

  async redeem(vaultId: VaultId, shares: bigint) {
    const t0 = Date.now();
    const out = await this.d.vaults.redeem(USDC_GROUP, { vaultId, amount: shares });
    const batches: BatchInfo[] = out.batches.map((b) => ({
      vaultId: b.vaultId,
      batcher: getAddress(b.batcher),
      batchId: b.batchId.toString(),
      direction: "redeem",
      state: "pending",
    }));
    const hashes = out.txHashes;
    for (const h of hashes.slice(0, -1)) await this.#recordTx("operator-approval", "withdraw", h, {}, t0);
    return this.#recordTx("redeem", "withdraw", hashes[hashes.length - 1]!, {
      batches,
      chosenVaultId: vaultId,
      decryptions: this.#takeSdkDecrypts(t0),
      notes: [`Chosen vault: ${VAULT_INFO[vaultId].label}. Shares: ${fmt(shares)}. Decoy leg: encrypted zero.`],
    }, t0);
  }

  /**
   * Records a join that was sent earlier (for example after a page reload, or by a script) from its
   * transaction hash: the batches come from the Joined events in its receipt.
   */
  async adoptJoin(hash: Hex, direction: "deposit" | "redeem", chosenVaultId: VaultId) {
    if (this.d.recorder.hasTx(hash)) return;
    const a = await this.#annotate(hash);
    const batches: BatchInfo[] = a.joined
      .filter((j) => getAddress(j.account) === getAddress(this.d.account))
      .map((j) => ({ vaultId: vaultByBatcher(j.batcher)!.id, batcher: j.batcher, batchId: j.batchId.toString(), direction, state: "pending" as const }));
    return this.#recordTx(direction, direction === "deposit" ? "deposit" : "withdraw", hash, { batches, chosenVaultId });
  }

  // ---------------- batch lifecycle ----------------

  /** Joins recorded so far, with their legs. */
  joins(): RunStep[] {
    return this.run.steps.filter((s) => (s.kind === "deposit" || s.kind === "redeem") && s.batches?.length);
  }

  /**
   * Follows every leg of every join: finds the dispatch, settle or cancel, claim and recover
   * transactions on chain (whoever sent them) and records the ones not yet in the log, with the
   * measured waits between them. Chain reads only.
   */
  async sync(): Promise<number> {
    let added = 0;
    for (const join of this.joins()) {
      const phase = join.phase;
      const fromBlock = BigInt(join.tx!.block);
      for (const leg of join.batches!) {
        const info = VAULT_INFO[leg.vaultId as VaultId];
        const isChosen = leg.vaultId === join.chosenVaultId;
        const tag = isChosen ? "your chosen vault" : "decoy leg, encrypted zero";
        const ev = await findBatchEvents(this.d.publicClient, leg.batcher, BigInt(leg.batchId), fromBlock, this.d.account);
        const keeperActor = (from: Address): RunStep["actor"] =>
          getAddress(from) === getAddress(this.d.account) ? this.#you() : { address: from, role: "keeper", label: "Keeper (protocol operator service)" };
        const record = async (kind: StepKind, hash: Hex, from: Address, ts: number, extra: Partial<RunStep> = {}) => {
          if (this.d.recorder.hasTx(hash)) {
            // One keeper transaction can serve several batches: list this leg on the existing step too.
            const existing = this.run.steps.find((s) => s.tx?.hash.toLowerCase() === hash.toLowerCase());
            if (existing && !existing.batches?.some((b) => b.batcher === leg.batcher && b.batchId === leg.batchId))
              this.d.recorder.update(existing.id, { batches: [...(existing.batches ?? []), { ...leg, ...extra.batches?.[0] }] });
            return;
          }
          if (getAddress(from) !== getAddress(this.d.account)) this.d.recorder.label(from, "Keeper (protocol operator service)");
          const prev = this.#lastEventTime(join, leg);
          if (isChosen && prev) this.#addWait(join, leg, kind, prev, ts * 1000);
          await this.#recordTx(
            kind,
            phase,
            hash,
            {
              actor: keeperActor(from),
              ...(leg.direction === "redeem" ? REDEEM_COPY[kind] : {}),
              title: `${(leg.direction === "redeem" ? REDEEM_COPY[kind]?.title : undefined) ?? COPY[kind].title} (${info.label}, ${tag})`,
              batches: [{ ...leg, ...extra.batches?.[0] }],
              ...extra,
            },
            undefined,
            leg.batcher,
          );
          added++;
        };
        if (ev.dispatched) await record("dispatch", ev.dispatched.hash, ev.dispatched.from, ev.dispatched.timestamp, { batches: [{ ...leg, state: "dispatched" }] });
        if (ev.finalized) {
          const a = await this.#annotate(ev.finalized.hash, leg.batcher);
          const total = a.dispatchCleartext?.cleartext ?? a.unwrapsFinalized.find((u) => getAddress(u.receiver) === getAddress(leg.batcher))?.cleartext;
          await record("finalize", ev.finalized.hash, ev.finalized.from, ev.finalized.timestamp, {
            batches: [{ ...leg, state: "finalized", exchangeRate: ev.finalized.exchangeRate.toString(), cleartextTotal: total?.toString() }],
            decryptions: [{ who: "anyone", how: "public-decryption", what: [{ handle: "0x", label: `total of ${info.label} ${leg.direction} batch #${leg.batchId}` }], result: { total: total?.toString() ?? "?" }, at: ev.finalized.timestamp * 1000, note: "Fetched by the keeper from the relayer (public decryption with KMS signatures) and passed in the calldata of dispatchBatchCallback." }],
            notes: [
              `Batch total (public): ${total === undefined ? "?" : fmt(total)}. Exchange rate: ${(Number(ev.finalized.exchangeRate) / 1e6).toFixed(6)} output units per input unit.`,
              participantsNote(await batchParticipants(this.d.publicClient, leg.batcher, BigInt(leg.batchId), fromBlock - 600n), this.d.account),
            ],
          });
        }
        if (ev.canceled) {
          const a = await this.#annotate(ev.canceled.hash, leg.batcher);
          const total = a.dispatchCleartext?.cleartext ?? a.unwrapsFinalized.find((u) => getAddress(u.receiver) === getAddress(leg.batcher))?.cleartext;
          await record("cancel", ev.canceled.hash, ev.canceled.from, ev.canceled.timestamp, {
            batches: [{ ...leg, state: "canceled", cleartextTotal: total?.toString() }],
            decryptions: [{ who: "anyone", how: "public-decryption", what: [{ handle: "0x", label: `total of ${info.label} ${leg.direction} batch #${leg.batchId}` }], result: { total: total?.toString() ?? "?" }, at: ev.canceled.timestamp * 1000, note: "Fetched by the keeper from the relayer and passed in the calldata of dispatchBatchCallback. A total of 0 cancels the batch." }],
            notes: [participantsNote(await batchParticipants(this.d.publicClient, leg.batcher, BigInt(leg.batchId), fromBlock - 600n), this.d.account)],
          });
        }
        for (const c of ev.claims) await record("claim", c.hash, c.from, c.timestamp, { batches: [{ ...leg, state: "finalized" }] });
        for (const q of ev.quits) {
          const kind: StepKind = getAddress(q.from) === getAddress(this.d.account) ? "quit" : "recover";
          await record(kind, q.hash, q.from, q.timestamp, { batches: [{ ...leg, state: ev.canceled ? "canceled" : "pending" }] });
        }
      }
    }
    return added;
  }

  #lastEventTime(join: RunStep, leg: BatchInfo): number | undefined {
    const related = this.run.steps.filter(
      (s) => s.id === join.id || (s.batches?.some((b) => b.batcher === leg.batcher && b.batchId === leg.batchId) && s.tx && s.kind !== "deposit" && s.kind !== "redeem"),
    );
    const times = related.map((s) => s.endedAt);
    return times.length ? Math.max(...times) : undefined;
  }

  #addWait(join: RunStep, leg: BatchInfo, next: StepKind, from: number, to: number) {
    const what: Partial<Record<StepKind, [string, string, string]>> = {
      dispatch: [
        "Waiting for the batch to close",
        join.phase === "withdraw"
          ? "Your withdrawal waited in this hour's group. You could cancel at any time during this wait."
          : "Your deposit waited in this hour's group. You could cancel at any time during this wait.",
        `The batch was pending from the join until the keeper dispatched it. Sepolia batchers pin a minimum batch age of 58 minutes per batch; batch #${leg.batchId} opened when the previous one was dispatched, so a join waits between a few seconds and 58 minutes plus the keeper's delay.`,
      ],
      finalize: [
        "Waiting for the total to be decrypted and settled",
        "The group's total was being decrypted and sent to the vault.",
        "Between dispatch and settlement the KMS produces the public decryption of the batch total, then the keeper submits it with its proof. Nobody can quit or claim in this state.",
      ],
      cancel: ["Waiting for the total to be decrypted", "The group's total was being decrypted.", "Public decryption of the batch total, then the keeper's callback."],
      claim: ["Waiting for delivery", "Your share was ready; the wallet waited for the free delivery.", "Finalized batches are claimable by anyone for the account. The keeper delivers claims shortly after settlement; the wallet offers 'claim now' as a fallback."],
      recover: ["Waiting for the refund", "The empty part was being returned.", "The keeper recovers positions of canceled batches."],
    };
    const w = what[next];
    if (!w) return;
    this.d.recorder.add({
      id: stepId("wait"),
      kind: "wait",
      phase: join.phase,
      title: w[0],
      userText: w[1],
      partnerText: w[2],
      actor: { role: "none", label: "Nobody: time passes" },
      batches: [leg],
      startedAt: from,
      endedAt: to,
      waitSeconds: Math.round((to - from) / 1000),
    });
  }

  async readLeg(leg: BatchInfo) {
    const ref: BatchRef = { chainId: 11155111, batcher: leg.batcher, batchId: BigInt(leg.batchId) };
    return this.d.vaults.readBatch(ref, this.d.account);
  }

  /** Fallback when the keeper is late: claim a finalized batch ourselves. */
  async claim(leg: BatchInfo) {
    const t0 = Date.now();
    const ref: BatchRef = { chainId: 11155111, batcher: leg.batcher, batchId: BigInt(leg.batchId) };
    const res = await this.d.vaults.claim(ref, this.d.account);
    const join = this.joins().find((j) => j.batches?.some((b) => b.batcher === leg.batcher && b.batchId === leg.batchId));
    return this.#recordTx("claim", join?.phase ?? "deposit", res.txHash, { batches: [{ ...leg, state: "finalized" }] }, t0);
  }

  /** Cancel a join: quit every leg, as the privacy rules ask. */
  async quitAll(join: RunStep) {
    for (const leg of join.batches ?? []) {
      const t0 = Date.now();
      const ref: BatchRef = { chainId: 11155111, batcher: leg.batcher, batchId: BigInt(leg.batchId) };
      const res = await this.d.vaults.quit(ref);
      await this.#recordTx("quit", join.phase, res.txHash, { batches: [leg] }, t0);
    }
  }

  // ---------------- unshield ----------------

  async unshield(amount: bigint) {
    const t0 = Date.now();
    let unwrapHash: Hex | undefined;
    const token = this.d.sdk.createWrappedToken(CUSDC);
    const res = await token.unshield(amount, { onUnwrapSubmitted: (h) => (unwrapHash = h) });
    if (unwrapHash) await this.#recordTx("unshield-request", "withdraw", unwrapHash, { decryptions: this.#takeSdkDecrypts(t0) }, t0);
    const fin = await this.#annotate(res.txHash);
    return this.#recordTx("unshield-finalize", "withdraw", res.txHash, {
      decryptions: [{ who: "anyone", how: "public-decryption", what: fin.publicDecryptions.length ? fin.publicDecryptions : [{ handle: fin.unwrapFinalized?.handle ?? "0x", label: "unshield amount" }], result: { amount: fin.unwrapFinalized?.cleartext.toString() ?? "?" }, at: fin.tx.timestamp * 1000, note: "The SDK fetched the public decryption of the burned amount from the relayer, then finalized." }],
      notes: [`Unshielded ${fmt(fin.unwrapFinalized?.cleartext ?? amount)} USDC back to the public balance.`],
    });
  }
}

export { VAULT_ROUTER, vaultByBatcher };
export type { TxInfo };
export { fmt };
