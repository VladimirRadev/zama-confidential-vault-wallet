import { getAddress } from "viem";
import type { AccessGrant, RunLog, RunStep } from "../core/runlog";
import { usePartnerMode } from "./partner-mode";
import { duration, short, sofiaTime, txUrl, addrUrl } from "./format";
import { fmt } from "../core/format-amount";

export function name(run: RunLog, address?: string): string {
  if (!address) return "";
  try {
    return run.labels[getAddress(address)] ?? short(address);
  } catch {
    return address;
  }
}

function Addr({ run, a }: { run: RunLog; a?: string }) {
  if (!a) return null;
  return (
    <a href={addrUrl(run, a)} target="_blank" rel="noreferrer" title={a}>
      {name(run, a)}
    </a>
  );
}

const ACTOR_ROLE: Record<RunStep["actor"]["role"], string> = {
  user: "Sent by the user's own key",
  keeper: "Sent by the keeper (permissionless call)",
  anyone: "Anyone could send it",
  "relayer-kms": "No transaction: an off-chain request",
  none: "No transaction",
};

/** One step in full: the wallet's words, the technical layer, the transaction and the access panel. */
export function StepView({ run, step }: { run: RunLog; step: RunStep }) {
  const partner = usePartnerMode();
  const txs = step.txs ?? (step.tx ? [step.tx] : []);
  return (
    <article className="step-view">
      <header>
        <span className={`phase phase-${step.phase}`}>{step.phase}</span>
        <h2>{step.title}</h2>
        <div className="muted small">
          {step.kind === "wait" ? (
            <>
              {sofiaTime(step.startedAt)} to {sofiaTime(step.endedAt)} Sofia time, <b>{duration(step.waitSeconds ?? 0)}</b> measured
            </>
          ) : (
            <>{sofiaTime(step.endedAt)} Sofia time</>
          )}
        </div>
      </header>

      <section className="user-copy">
        <div className="label">What the wallet tells its user</div>
        <p>{step.userText}</p>
      </section>

      {partner && (
        <section className="partner-copy">
          <div className="label">For the partner session</div>
          <p>{step.partnerText}</p>
          {step.notes?.map((n) => (
            <p key={n} className="note">
              {n}
            </p>
          ))}
        </section>
      )}

      <section className="facts">
        <div>
          <div className="label">Who sent it</div>
          <div>
            {step.actor.address ? <Addr run={run} a={step.actor.address} /> : step.actor.label}
            <div className="muted small">{ACTOR_ROLE[step.actor.role]}</div>
          </div>
        </div>
        {step.contract && (
          <div>
            <div className="label">Contract called</div>
            <div>
              <Addr run={run} a={step.contract.address} />
              <div className="muted small mono">{step.contract.fn.includes(" ") ? step.contract.fn : `${step.contract.fn}()`}</div>
            </div>
          </div>
        )}
        {txs.length > 0 && (
          <div>
            <div className="label">Transaction</div>
            {txs.map((t) => (
              <div key={t.hash}>
                <a className="mono" href={txUrl(run, t.hash)} target="_blank" rel="noreferrer">
                  {short(t.hash, 10)} ↗
                </a>
                <div className="muted small">
                  block {t.block}, gas {Number(t.gasUsed).toLocaleString("en-US")}
                  {t.status !== "success" && <b className="bad"> reverted</b>}
                </div>
              </div>
            ))}
          </div>
        )}
        {step.batches && step.batches.length > 0 && (
          <div>
            <div className="label">Batches</div>
            {step.batches.map((b) => (
              <div key={b.batcher + b.batchId} className="small">
                {name(run, b.batcher)} #{b.batchId}
                {b.state && <span className={`state state-${b.state}`}>{b.state}</span>}
                {b.vaultId === (step.chosenVaultId ?? run.chosenVaultId) && step.kind !== "wait" && <span className="tag">chosen</span>}
                {b.cleartextTotal !== undefined && <span className="muted"> total {fmt(b.cleartextTotal)} (public)</span>}
                {b.exchangeRate && <span className="muted"> rate {(Number(b.exchangeRate) / 1e6).toFixed(6)}</span>}
              </div>
            ))}
          </div>
        )}
      </section>

      <AccessPanel run={run} step={step} />
    </article>
  );
}

/** "Who can see what": every ACL grant of the step, the decryptions, and the plain-language summary. */
export function AccessPanel({ run, step }: { run: RunLog; step: RunStep }) {
  const partner = usePartnerMode();
  const grants = step.grants ?? [];
  const persistent = grants.filter((g) => g.persistent && g.call !== "FHE.makePubliclyDecryptable");
  const publicGrants = grants.filter((g) => g.call === "FHE.makePubliclyDecryptable");
  const transient = grants.filter((g) => !g.persistent);
  const user = getAddress(run.account);
  const toUser = persistent.filter((g) => getAddress(g.grantee) === user);
  const toContracts = persistent.filter((g) => getAddress(g.grantee) !== user);
  const byHandle = groupByHandle(toContracts);

  return (
    <section className="access">
      <h3>Who can see what</h3>
      {step.whoCanDecrypt && (
        <ul className="who">
          {step.whoCanDecrypt.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}

      {step.decryptions?.map((d, i) => (
        <div key={i} className="decrypt-box">
          <div className="label">{d.how === "user-decryption" ? "User decryption (EIP-712 permit, relayer, KMS)" : "Public decryption (relayer, KMS)"}</div>
          <div className="small">
            By {d.who === "anyone" ? "anyone (the keeper fetched it)" : name(run, d.who)}, {sofiaTime(d.at)} Sofia
            {d.durationMs ? `, took ${(d.durationMs / 1000).toFixed(1)} s` : ""}
          </div>
          <table className="tbl">
            <tbody>
              {d.what.map((h, j) => (
                <tr key={h.handle + j}>
                  <td>{h.label}</td>
                  {partner && <td className="mono small">{h.handle.length > 4 ? short(h.handle, 8) : ""}</td>}
                  <td className="num">{d.result ? fmtResult(d.result[h.handle] ?? Object.values(d.result)[j]) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {d.note && <div className="muted small">{d.note}</div>}
        </div>
      ))}

      {toUser.length > 0 && (
        <div className="grant-group">
          <div className="label">Granted to you (persistent, you can decrypt these)</div>
          <GrantTable run={run} grants={toUser} partner={partner} />
        </div>
      )}
      {publicGrants.length > 0 && (
        <div className="grant-group">
          <div className="label">Made publicly decryptable (anyone can ask the KMS for the cleartext)</div>
          <GrantTable run={run} grants={publicGrants} partner={partner} />
        </div>
      )}
      {partner && toContracts.length > 0 && (
        <div className="grant-group">
          <div className="label">Granted to contracts (persistent, lets them compute on the value later; contracts do not decrypt)</div>
          <table className="tbl small">
            <thead>
              <tr>
                <th>Value</th>
                <th>Allowed contracts</th>
                <th>Call</th>
              </tr>
            </thead>
            <tbody>
              {byHandle.map(([handle, gs]) => (
                <tr key={handle}>
                  <td>
                    {gs[0]!.handleLabel}
                    <div className="mono muted">{short(handle, 8)}</div>
                  </td>
                  <td>{[...new Set(gs.map((g) => name(run, g.grantee)))].join(", ")}</td>
                  <td className="mono">{[...new Set(gs.map((g) => `${g.call} by ${name(run, g.grantedBy).split(" (")[0]}`))].join("; ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {partner && transient.length > 0 && (
        <div className="grant-group">
          <div className="label">Transient grants (this transaction only; from the verified contract source, they emit no event)</div>
          <table className="tbl small">
            <tbody>
              {transient.map((g, i) => (
                <tr key={i}>
                  <td>{g.handleLabel}</td>
                  <td>
                    to {g.granteeText}, by {g.byText}
                  </td>
                  <td className="muted">{g.why}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {partner && persistent.length > 0 && (
        <p className="muted small">
          Persistent grants above are read from this transaction's <code>Allowed</code> and <code>AllowedForDecryption</code> events
          on the FHEVM ACL contract ({persistent.length + publicGrants.length} events).
        </p>
      )}
    </section>
  );
}

function GrantTable({ run, grants, partner }: { run: RunLog; grants: AccessGrant[]; partner: boolean }) {
  return (
    <table className="tbl small">
      <tbody>
        {grants.map((g, i) => (
          <tr key={g.handle + i}>
            <td>{g.handleLabel}</td>
            {partner && <td className="mono">{short(g.handle, 8)}</td>}
            {partner && <td className="mono">{g.call} by {name(run, g.grantedBy).split(" (")[0]}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function groupByHandle(gs: AccessGrant[]): [string, AccessGrant[]][] {
  const m = new Map<string, AccessGrant[]>();
  for (const g of gs) m.set(g.handle, [...(m.get(g.handle) ?? []), g]);
  return [...m.entries()];
}

function fmtResult(v: string | undefined): string {
  if (v === undefined) return "";
  if (/^\d+$/.test(v)) return fmt(v);
  return v;
}
