import { getAddress, type Address } from "viem";
import { SEPOLIA_CHAIN_ID, EXPLORER, USDC_GROUP, VAULT_INFO } from "./addresses";
import { baseLabels } from "./annotate";
import type { RunLog, RunStep } from "./runlog";

export const SDK_VERSIONS = { core: "@zama-fhe/sdk@3.9.2", react: "@zama-fhe/react-sdk@3.9.2" };
export const PARTNER = "Larkspur Wallet (fictional self-custodial wallet)";

export function emptyRun(account: Address, signerMode: RunLog["signerMode"]): RunLog {
  const now = Date.now();
  return {
    version: 1,
    partner: PARTNER,
    network: { chainId: SEPOLIA_CHAIN_ID, name: "Sepolia", explorer: EXPLORER },
    sdk: SDK_VERSIONS,
    signerMode,
    account: getAddress(account),
    group: {
      id: USDC_GROUP.id,
      vaults: USDC_GROUP.vaults.map((v) => {
        const info = VAULT_INFO[v.id];
        return { id: v.id, label: info.label, depositBatcher: info.depositBatcher, redeemBatcher: info.redeemBatcher, cShare: info.cShare };
      }),
    },
    labels: baseLabels(account),
    startedAt: now,
    updatedAt: now,
    steps: [],
  };
}

type Listener = (run: RunLog) => void;

/** Holds the run log, notifies listeners on each change and persists it through `save`. */
export class Recorder {
  #run: RunLog;
  #listeners = new Set<Listener>();
  #save: (run: RunLog) => void;

  constructor(run: RunLog, save: (run: RunLog) => void) {
    this.#run = run;
    this.#save = save;
  }

  get run(): RunLog {
    return this.#run;
  }

  subscribe(listener: Listener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #commit() {
    const steps = [...this.#run.steps].sort((a, b) => a.startedAt - b.startedAt || a.endedAt - b.endedAt);
    this.#run = { ...this.#run, updatedAt: Date.now(), steps };
    this.#save(this.#run);
    for (const l of this.#listeners) l(this.#run);
  }

  add(step: RunStep): RunStep {
    this.#run.steps.push(step);
    this.#commit();
    return step;
  }

  update(id: string, patch: Partial<RunStep>) {
    const i = this.#run.steps.findIndex((s) => s.id === id);
    if (i < 0) return;
    this.#run.steps[i] = { ...this.#run.steps[i]!, ...patch };
    this.#commit();
  }

  setMeta(patch: Partial<Pick<RunLog, "chosenVaultId" | "labels">>) {
    this.#run = { ...this.#run, ...patch };
    this.#commit();
  }

  label(address: Address, label: string) {
    this.#run.labels = { ...this.#run.labels, [getAddress(address)]: label };
    this.#commit();
  }

  hasTx(hash: string): boolean {
    const h = hash.toLowerCase();
    return this.#run.steps.some((s) => s.tx?.hash.toLowerCase() === h || s.txs?.some((t) => t.hash.toLowerCase() === h));
  }

  replace(run: RunLog) {
    this.#run = run;
    this.#commit();
  }
}

let counter = 0;
export function stepId(kind: string): string {
  counter += 1;
  return `${kind}-${Date.now().toString(36)}-${counter}`;
}
