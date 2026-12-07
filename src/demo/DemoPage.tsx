import { useEffect, useMemo, useState } from "react";
import type { RunLog, RunStep } from "../core/runlog";
import { StepView, name } from "../ui/StepView";
import { duration, short, sofiaDateTime, sofiaTime, addrUrl } from "../ui/format";
import { usePartnerMode } from "../ui/partner-mode";
import { AccessSummary } from "./AccessSummary";

/**
 * Demo mode: replays our own recorded Sepolia run (public/demo/run.json) step by step.
 * No wallet and no FHE: everything shown comes from the recorded data, and every transaction
 * links to Etherscan.
 */
export function DemoPage() {
  const [run, setRun] = useState<RunLog | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const partner = usePartnerMode();

  useEffect(() => {
    fetch(new URL("demo/run.json", document.baseURI).toString())
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`run.json: HTTP ${r.status}`))))
      .then((data: RunLog) => setRun(data))
      .catch((e: Error) => setError(e.message));
  }, []);

  const steps = run?.steps ?? [];
  const step: RunStep | undefined = steps[index];

  useEffect(() => {
    if (!playing) return;
    if (index >= steps.length - 1) {
      setPlaying(false);
      return;
    }
    const t = setTimeout(() => setIndex((i) => Math.min(i + 1, steps.length - 1)), step?.kind === "wait" ? 4000 : 6000);
    return () => clearTimeout(t);
  }, [playing, index, steps.length, step?.kind]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") setIndex((i) => Math.min(i + 1, steps.length - 1));
      if (e.key === "ArrowLeft") setIndex((i) => Math.max(i - 1, 0));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [steps.length]);

  const summary = useMemo(() => {
    if (!run) return null;
    const txs = run.steps.flatMap((s) => s.txs ?? (s.tx ? [s.tx] : []));
    const byUser = txs.filter((t) => t.from.toLowerCase() === run.account.toLowerCase()).length;
    const first = run.steps[0]?.startedAt ?? run.startedAt;
    const last = run.steps[run.steps.length - 1]?.endedAt ?? run.updatedAt;
    return { txs: txs.length, byUser, byOthers: txs.length - byUser, first, last };
  }, [run]);

  if (error) return <div className="card">Could not load the recorded run: {error}</div>;
  if (!run || !summary) return <div className="card">Loading the recorded run…</div>;
  if (!step) return <div className="card">The recorded run has no steps yet.</div>;

  return (
    <div className="demo">
      <section className="card run-head">
        <div>
          <h1>Our recorded Sepolia run</h1>
          <p className="muted">
            {run.partner}. Replayed from <code>demo/run.json</code>, recorded by the live app with {run.sdk.core}. Signer:{" "}
            {run.signerMode === "embedded" ? "embedded wallet key (testnet)" : run.signerMode}. Account{" "}
            <a href={addrUrl(run, run.account)} target="_blank" rel="noreferrer" className="mono">
              {short(run.account)}
            </a>
            .
          </p>
        </div>
        <div className="stats">
          <div>
            <b>{summary.txs}</b> transactions
            <div className="muted small">
              {summary.byUser} by the user, {summary.byOthers} by the keeper
            </div>
          </div>
          <div>
            <b>{duration((summary.last - summary.first) / 1000)}</b> end to end
            <div className="muted small">
              {sofiaDateTime(summary.first)} to {sofiaTime(summary.last)} Sofia
            </div>
          </div>
        </div>
      </section>

      <div className="demo-body">
        <aside className="timeline card">
          <div className="controls">
            <button className="btn" onClick={() => setIndex((i) => Math.max(i - 1, 0))} disabled={index === 0}>
              ← Previous
            </button>
            <button className="btn primary" onClick={() => setPlaying((p) => !p)}>
              {playing ? "Pause" : "Autoplay"}
            </button>
            <button className="btn" onClick={() => setIndex((i) => Math.min(i + 1, steps.length - 1))} disabled={index >= steps.length - 1}>
              Next →
            </button>
          </div>
          <div className="muted small">
            Step {index + 1} of {steps.length}. Arrow keys work too.
          </div>
          <ol>
            {steps.map((s, i) => (
              <li key={s.id} className={`${i === index ? "active" : ""} kind-${s.kind}`}>
                <button onClick={() => setIndex(i)}>
                  <span className="t">{s.kind === "wait" ? "⏳" : s.tx ? "⛓" : "🔑"}</span>
                  <span className="title">{s.title}</span>
                  <span className="when muted small">
                    {s.kind === "wait" ? duration(s.waitSeconds ?? 0) : sofiaTime(s.endedAt)}
                    {s.actor.role === "keeper" && " · keeper"}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </aside>

        <div className="detail">
          <div className="card phone-wrap">
            <Phone run={run} step={step} />
          </div>
          <div className="card">
            <StepView run={run} step={step} />
          </div>
          <div className="raw">
            <AccessSummary />
          </div>
          {partner && (
            <details className="card raw">
              <summary>Raw recorded step (JSON)</summary>
              <pre>{JSON.stringify(step, null, 2)}</pre>
            </details>
          )}
        </div>
      </div>
    </div>
  );
}

/** What the wallet user saw on their phone at this step. */
function Phone({ run, step }: { run: RunLog; step: RunStep }) {
  const chosen = run.group.vaults.find((v) => v.id === (step.chosenVaultId ?? run.chosenVaultId));
  return (
    <div className="phone" aria-label="Wallet screen">
      <div className="phone-top">
        <span>Larkspur</span>
        <span className="muted small">Earn · USDC</span>
      </div>
      <div className="phone-body">
        <div className={`status status-${statusOf(step)}`}>{statusText(step)}</div>
        <h4>{step.title}</h4>
        <p>{step.userText}</p>
        {chosen && step.phase !== "setup" && <div className="muted small">Vault: {chosen.label}</div>}
        {step.actor.role === "keeper" && <div className="muted small">Done for you by the network, no fee for you.</div>}
        {step.kind === "wait" && <div className="muted small">Waited {duration(step.waitSeconds ?? 0)}</div>}
        {step.decryptions?.some((d) => d.how === "user-decryption") && <div className="muted small">Visible only on your device.</div>}
      </div>
      <div className="phone-foot muted small">{name(run, run.account)}</div>
    </div>
  );
}

function statusOf(step: RunStep): string {
  if (step.kind === "wait") return "waiting";
  if (step.kind === "claim" || step.kind === "unshield-finalize" || step.kind === "decrypt") return "done";
  if (step.kind === "cancel" || step.kind === "recover") return "info";
  return "active";
}

function statusText(step: RunStep): string {
  switch (step.kind) {
    case "deposit":
    case "redeem":
      return "Queued";
    case "wait":
      return "Waiting";
    case "dispatch":
      return "Processing";
    case "finalize":
      return "Ready";
    case "claim":
      return "Received";
    case "decrypt":
      return "Private, shown to you";
    case "cancel":
    case "recover":
      return "Returned";
    default:
      return "Confirmed";
  }
}
