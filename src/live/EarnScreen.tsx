import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useZamaSDK } from "@zama-fhe/react-sdk";
import { useBatch, useOpenBatches, useVaultClient } from "@zama-fhe/react-sdk/vaults";
import { invalidateAfterVaultAction, type BatchRef } from "@zama-fhe/sdk/vaults";
import { formatEther, parseUnits, type Address } from "viem";
import { EXPLORER, SEPOLIA_CHAIN_ID, USDC_GROUP, VAULT_INFO, VAULT_IDS, type VaultId } from "../core/addresses";
import { EarnFlow, ALL_PERMIT_CONTRACTS, type DecryptLogEntry } from "../core/flow";
import { fmt } from "../core/format-amount";
import { Recorder, emptyRun } from "../core/recorder";
import { toJson, type BatchInfo, type RunLog, type RunStep } from "../core/runlog";
import { StepView } from "../ui/StepView";
import { duration, short, sofiaTime } from "../ui/format";
import { usePartnerMode } from "../ui/partner-mode";
import type { Signer } from "./wallet";

const runKey = (a: Address) => `larkspur:run:${a.toLowerCase()}`;

function loadRun(signer: Signer): RunLog {
  const raw = localStorage.getItem(runKey(signer.account));
  if (raw) {
    try {
      return JSON.parse(raw) as RunLog;
    } catch {
      /* start fresh */
    }
  }
  return emptyRun(signer.account, signer.mode);
}

interface Props {
  signer: Signer;
  decryptSink: DecryptLogEntry[];
  onDisconnect: () => void;
  singleThread: boolean;
}

export function EarnScreen({ signer, decryptSink, onDisconnect, singleThread }: Props) {
  const sdk = useZamaSDK();
  const vaults = useVaultClient();
  const queryClient = useQueryClient();
  const partner = usePartnerMode();

  const recorder = useMemo(() => new Recorder(loadRun(signer), (r) => localStorage.setItem(runKey(signer.account), toJson(r))), [signer]);
  const run = useSyncExternalStore(
    (cb) => recorder.subscribe(cb),
    () => recorder.run,
  );
  const flow = useMemo(
    () => new EarnFlow({ sdk, vaults, publicClient: signer.publicClient, walletClient: signer.walletClient, account: signer.account, recorder, decryptSink }),
    [sdk, vaults, signer, recorder, decryptSink],
  );

  useEffect(() => {
    flow.recordConnect(signer.mode);
  }, [flow, signer.mode]);

  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [eth, setEth] = useState<bigint | null>(null);
  const [usdc, setUsdc] = useState<bigint | null>(null);
  const [privateValues, setPrivateValues] = useState<{ label: string; value: string; contract?: string }[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const refreshPublic = useCallback(async () => {
    const [e, u] = await Promise.all([signer.publicClient.getBalance({ address: signer.account }), flow.publicUsdcBalance()]);
    setEth(e);
    setUsdc(u);
  }, [signer, flow]);

  useEffect(() => {
    void refreshPublic();
  }, [refreshPublic]);

  const act = useCallback(
    async (label: string, fn: () => Promise<unknown>) => {
      setBusy(label);
      setError(null);
      try {
        await fn();
        invalidateAfterVaultAction(queryClient);
        await refreshPublic();
      } catch (e) {
        console.error(e);
        setError(`${label} failed: ${(e as Error).message}`);
      } finally {
        setBusy(null);
      }
    },
    [queryClient, refreshPublic],
  );

  // Follow every leg of every join: chain reads every 60 s, no relayer traffic.
  const syncing = useRef(false);
  useEffect(() => {
    const tick = async () => {
      if (syncing.current || flow.joins().length === 0) return;
      syncing.current = true;
      try {
        const added = await flow.sync();
        if (added) invalidateAfterVaultAction(queryClient);
      } catch (e) {
        console.warn("sync", e);
      } finally {
        syncing.current = false;
      }
    };
    void tick();
    const t = setInterval(tick, 60_000);
    return () => clearInterval(t);
  }, [flow, queryClient]);

  const showPrivate = () =>
    act("Showing private amounts", async () => {
      if (!(await sdk.permits.hasPermit(ALL_PERMIT_CONTRACTS))) await flow.grantPermit();
      const lastPhase = run.steps.some((s) => s.kind === "redeem") ? "withdraw" : "deposit";
      const { handles, values } = await flow.decryptAll(lastPhase);
      setPrivateValues(handles.map((h) => ({ label: h.label, value: values[h.handle] ?? "?", contract: h.contract })));
    });

  const joins = run.steps.filter((s) => (s.kind === "deposit" || s.kind === "redeem") && s.batches?.length);
  const singleThreadNote = singleThread ? "FHE runs on one thread here (no cross-origin isolation), so encryption takes a few seconds longer." : null;

  return (
    <div className="earn">
      <section className="card account">
        <div>
          <div className="label">{signer.mode === "embedded" ? "Embedded wallet (testnet key on this device)" : "Browser wallet"}</div>
          <a className="mono" href={`${EXPLORER}/address/${signer.account}`} target="_blank" rel="noreferrer">
            {signer.account}
          </a>
          <div className="muted small">
            Sepolia ({SEPOLIA_CHAIN_ID}) · {eth === null ? "…" : `${Number(formatEther(eth)).toFixed(4)} ETH for gas`}
            {singleThreadNote && ` · ${singleThreadNote}`}
          </div>
        </div>
        <div className="row">
          <button
            className="btn"
            onClick={() => {
              const blob = new Blob([toJson(recorder.run)], { type: "application/json" });
              const a = document.createElement("a");
              a.href = URL.createObjectURL(blob);
              a.download = `larkspur-run-${new Date().toISOString().slice(0, 16)}.json`;
              a.click();
            }}
          >
            Export run JSON
          </button>
          <button
            className="btn"
            onClick={() => {
              if (confirm("Start a new run log? Your funds are not affected.")) recorder.replace(emptyRun(signer.account, signer.mode));
            }}
          >
            New run log
          </button>
          <button className="btn" onClick={onDisconnect}>
            Switch wallet
          </button>
        </div>
      </section>

      {(busy || error) && (
        <div className={`banner ${error ? "error" : ""}`} role="status" id="status">
          {error ?? `${busy}…`}
        </div>
      )}

      <div className="grid2">
        <section className="card">
          <h2>Your balances</h2>
          <table className="tbl">
            <tbody>
              <tr>
                <td>USDC (public)</td>
                <td className="num" id="usdc-public">
                  {usdc === null ? "…" : fmt(usdc)}
                </td>
              </tr>
              {privateValues === null ? (
                <tr>
                  <td>Private balance and vault positions</td>
                  <td className="num">
                    <span className="hidden-value">•••••</span>
                  </td>
                </tr>
              ) : (
                privateValues.map((p) => (
                  <tr key={p.label}>
                    <td>{p.label}</td>
                    <td className="num">{fmt(p.value)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          <button className="btn" id="btn-show-private" disabled={!!busy} onClick={showPrivate}>
            Show my private amounts
          </button>
          <p className="muted small">
            Private amounts are encrypted on-chain. Showing them asks you to sign a message once (no fee); after that only this device
            can show them to you.
          </p>
          <TestFunds flow={flow} act={act} busy={busy} usdc={usdc} />
        </section>

        <DepositCard flow={flow} act={act} busy={busy} />
      </div>

      {joins.length > 0 && (
        <section className="card">
          <h2>Your activity</h2>
          {joins.map((j) => (
            <JoinRow key={j.id} join={j} run={run} flow={flow} act={act} busy={busy} account={signer.account} />
          ))}
          <button className="btn" disabled={!!busy} onClick={() => act("Checking the batches", () => flow.sync())}>
            Refresh now
          </button>
        </section>
      )}

      <WithdrawCard flow={flow} act={act} busy={busy} privateValues={privateValues} />

      <section className="card">
        <h2>Run log {partner ? "(recorded for the demo replay)" : ""}</h2>
        <p className="muted small">
          Every step of this run, with its transaction, who sent it, and the ACL grants read from the transaction. The demo mode replays
          the same format.
        </p>
        <ol className="runlog">
          {run.steps.map((s) => (
            <li key={s.id}>
              <button className="linkish" onClick={() => setSelected(selected === s.id ? null : s.id)}>
                {sofiaTime(s.endedAt)} · {s.title}
                {s.kind === "wait" && ` · ${duration(s.waitSeconds ?? 0)}`}
                {s.tx && <span className="mono muted"> {short(s.tx.hash)}</span>}
              </button>
              {selected === s.id && <StepView run={run} step={s} />}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

type Act = (label: string, fn: () => Promise<unknown>) => Promise<void>;

function TestFunds({ flow, act, busy, usdc }: { flow: EarnFlow; act: Act; busy: string | null; usdc: bigint | null }) {
  const [amount, setAmount] = useState("10");
  return (
    <div className="sub">
      <h3>Add dollars to your private balance</h3>
      <div className="row">
        <button className="btn" id="btn-mint" disabled={!!busy} onClick={() => act("Getting test USDC", () => flow.mint(parseUnits("25", 6)))}>
          Get 25 test USDC
        </button>
        <input id="shield-amount" value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" aria-label="Amount to make private" />
        <button
          className="btn primary"
          id="btn-shield"
          disabled={!!busy || !amount || (usdc !== null && parseUnits(amount || "0", 6) > usdc)}
          onClick={() => act("Moving dollars into your private balance", () => flow.shield(parseUnits(amount, 6)))}
        >
          Make private
        </button>
      </div>
      <p className="muted small">
        Making dollars private is a visible transfer. Doing it well before you deposit, and keeping a private balance, hides the size of
        later deposits better.
      </p>
    </div>
  );
}

function DepositCard({ flow, act, busy }: { flow: EarnFlow; act: Act; busy: string | null }) {
  const { data: open } = useOpenBatches(USDC_GROUP, "deposit");
  const [vaultId, setVaultId] = useState<VaultId>("bitwise");
  const [amount, setAmount] = useState("5");
  const [phase, setPhase] = useState<string | null>(null);
  return (
    <section className="card">
      <h2>Earn on USDC</h2>
      <div className="vaults">
        {VAULT_IDS.map((id) => {
          const o = open?.find((b) => b.vaultId === id);
          const info = VAULT_INFO[id];
          return (
            <label key={id} className={`vault ${vaultId === id ? "chosen" : ""} ${o?.paused || (open && !o) ? "disabled" : ""}`}>
              <input type="radio" name="vault" value={id} checked={vaultId === id} onChange={() => setVaultId(id)} disabled={o?.paused || (open && !o)} />
              <b>{info.label}</b>
              <span className="muted small">{info.deployment}</span>
              <span className="small">
                {o === undefined
                  ? open
                    ? "Takes no deposits now"
                    : "…"
                  : o.paused
                    ? "Paused: takes no deposits now"
                    : `Next group leaves at ${sofiaTime(Number(o.dispatchableAt) * 1000)} Sofia at the earliest`}
              </span>
            </label>
          );
        })}
      </div>
      <div className="row">
        <input id="deposit-amount" value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" aria-label="Amount to deposit" />
        <span>USDC from your private balance</span>
      </div>
      <button
        className="btn primary"
        id="btn-deposit"
        disabled={!!busy || !amount}
        onClick={() =>
          act("Depositing", async () => {
            setPhase("Encrypting and preparing (checks your private balance first)");
            await flow.deposit(vaultId, parseUnits(amount, 6), () => setPhase("Waiting for the transaction"));
            setPhase("Queued. Your deposit waits for this hour's group.");
          })
        }
      >
        Deposit privately
      </button>
      {phase && <p className="small" id="deposit-phase">{phase}</p>}
      <p className="muted small">
        Your deposit joins a group that is sent to the vault about once an hour on this test network (once a day on mainnet). The amount
        and the vault you pick stay private: every deposit from Larkspur touches both vaults. Until the group leaves, you can cancel.
      </p>
    </section>
  );
}

function JoinRow({ join, run, flow, act, busy, account }: { join: RunStep; run: RunLog; flow: EarnFlow; act: Act; busy: string | null; account: Address }) {
  const chosen = join.batches!.find((b) => b.vaultId === join.chosenVaultId) ?? join.batches![0]!;
  const ref: BatchRef = { chainId: SEPOLIA_CHAIN_ID, batcher: chosen.batcher, batchId: BigInt(chosen.batchId) };
  const { data: batch } = useBatch(ref, { account });
  const info = VAULT_INFO[chosen.vaultId as VaultId];
  const claimed = run.steps.some((s) => s.kind === "claim" && s.batches?.some((b) => b.batcher === chosen.batcher && b.batchId === chosen.batchId));
  const verb = join.kind === "deposit" ? "Deposit" : "Withdrawal";

  let label = "Loading…";
  if (batch) {
    switch (batch.state) {
      case "pending":
        label = `Queued. The group leaves at ${sofiaTime(Number(batch.dispatchableAt) * 1000)} Sofia at the earliest.`;
        break;
      case "dispatched":
        label = "Processing: the group's total is being converted.";
        break;
      case "finalized":
        label = claimed ? "Done: delivered to your private balance." : "Ready: waiting for the free delivery (or claim now).";
        break;
      case "canceled":
        label = "Did not go through: your amount is returned.";
        break;
      default:
        label = (batch satisfies never) as string;
    }
  }
  return (
    <div className="join">
      <div>
        <b>
          {verb} {join.kind === "deposit" ? "into" : "from"} {info.label}
        </b>{" "}
        <span className="muted small">
          {sofiaTime(join.endedAt)} · batch #{chosen.batchId} · <span className={`state state-${batch?.state}`}>{batch?.state ?? "…"}</span>
        </span>
        <div className="small join-status">{label}</div>
      </div>
      <div className="row">
        {batch?.state === "finalized" && batch.actions.includes("claim") && !claimed && (
          <button className="btn" disabled={!!busy} onClick={() => act("Claiming", () => flow.claim(chosen as BatchInfo))}>
            Claim now
          </button>
        )}
        {batch?.state === "pending" && batch.actions.includes("quit") && (
          <button className="btn" disabled={!!busy} onClick={() => act("Canceling (every leg)", () => flow.quitAll(join))}>
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}

function WithdrawCard({ flow, act, busy, privateValues }: { flow: EarnFlow; act: Act; busy: string | null; privateValues: { label: string; value: string; contract?: string }[] | null }) {
  const [vaultId, setVaultId] = useState<VaultId>("bitwise");
  const [shares, setShares] = useState("");
  const [usdcOut, setUsdcOut] = useState("");
  const shareBal = privateValues?.find((p) => p.contract?.toLowerCase() === VAULT_INFO[vaultId].cShare.toLowerCase());
  const cusdc = privateValues?.find((p) => p.label === "your cUSDC balance");
  return (
    <section className="card">
      <h2>Withdraw</h2>
      <div className="grid2">
        <div>
          <h3>1. From the vault to your private balance</h3>
          <div className="row">
            <select value={vaultId} onChange={(e) => setVaultId(e.target.value as VaultId)} aria-label="Vault">
              {VAULT_IDS.map((id) => (
                <option key={id} value={id}>
                  {VAULT_INFO[id].label}
                </option>
              ))}
            </select>
            <input id="redeem-shares" placeholder="shares" value={shares} onChange={(e) => setShares(e.target.value)} inputMode="decimal" />
            {shareBal && (
              <button className="btn link" onClick={() => setShares(fmt(shareBal.value))}>
                all ({fmt(shareBal.value)})
              </button>
            )}
          </div>
          <button
            className="btn primary"
            id="btn-redeem"
            disabled={!!busy || !shares}
            onClick={() => act("Withdrawing from the vault", () => flow.redeem(vaultId, parseUnits(shares, 6)))}
          >
            Withdraw privately
          </button>
          <p className="muted small">
            The first withdrawal asks for up to {USDC_GROUP.vaults.length} one-time permissions (one per vault, valid a year), then the
            withdrawal. The amount is in vault shares. Dollars arrive in your private balance after the group is processed.
          </p>
        </div>
        <div>
          <h3>2. From your private balance to public USDC</h3>
          <div className="row">
            <input id="unshield-amount" placeholder="USDC" value={usdcOut} onChange={(e) => setUsdcOut(e.target.value)} inputMode="decimal" />
            {cusdc && (
              <button className="btn link" onClick={() => setUsdcOut(fmt(cusdc.value))}>
                all ({fmt(cusdc.value)})
              </button>
            )}
          </div>
          <button
            className="btn"
            id="btn-unshield"
            disabled={!!busy || !usdcOut}
            onClick={() => act("Moving dollars to your public balance", () => flow.unshield(parseUnits(usdcOut, 6)))}
          >
            Move to public balance
          </button>
          <p className="muted small">This move is visible, like any normal transfer. It takes two steps; the second follows on its own within a minute.</p>
        </div>
      </div>
    </section>
  );
}
