import type { Address, Hex } from "viem";

/**
 * The structured record of one run. The live app writes it step by step; the demo mode replays
 * the committed copy (public/demo/run.json). Only public data goes in: no key, no signature.
 */
export interface RunLog {
  version: 1;
  partner: string;
  network: { chainId: number; name: string; explorer: string };
  sdk: { core: string; react: string };
  signerMode: "embedded" | "injected" | "node-script";
  account: Address;
  group: { id: string; vaults: { id: string; label: string; depositBatcher: Address; redeemBatcher: Address; cShare: Address }[] };
  /** The vault the user picked. Kept in the user's own storage only (SDK privacy rule); published here because this is our own demo run. */
  chosenVaultId?: string;
  labels: Record<string, string>;
  startedAt: number;
  updatedAt: number;
  steps: RunStep[];
}

export type StepKind =
  | "connect"
  | "mint"
  | "approve"
  | "shield"
  | "permit"
  | "decrypt"
  | "deposit"
  | "wait"
  | "dispatch"
  | "finalize"
  | "cancel"
  | "claim"
  | "recover"
  | "quit"
  | "operator-approval"
  | "redeem"
  | "unshield-request"
  | "unshield-finalize";

export type Phase = "setup" | "deposit" | "withdraw";

export interface TxInfo {
  hash: Hex;
  block: string;
  timestamp: number;
  from: Address;
  to: Address;
  functionName?: string;
  gasUsed: string;
  status: "success" | "reverted";
}

export interface HandleInfo {
  handle: Hex;
  label: string;
  /** The contract whose state or event holds it. */
  contract?: Address;
}

export interface AccessGrant {
  handle: Hex;
  handleLabel: string;
  grantee: Address;
  /** The contract that made the ACL call (msg.sender to the ACL). */
  grantedBy: Address;
  call: "FHE.allow" | "FHE.allowThis" | "FHE.allowTransient" | "FHE.makePubliclyDecryptable";
  persistent: boolean;
  /** acl-event: read from this transaction's ACL `Allowed` / `AllowedForDecryption` events. contract-source: from the verified contract source (transient grants emit no event). */
  source: "acl-event" | "contract-source";
  /** For transient grants from the source: who receives it, which contract grants it, and why. */
  granteeText?: string;
  byText?: string;
  why?: string;
}

export interface DecryptionEvent {
  who: Address | "anyone";
  how: "user-decryption" | "public-decryption";
  what: HandleInfo[];
  /** Cleartext shown only because this is our own run; in the product only the user sees it. */
  result?: Record<string, string>;
  at: number;
  durationMs?: number;
  note?: string;
}

export interface BatchInfo {
  vaultId: string;
  batcher: Address;
  batchId: string;
  direction: "deposit" | "redeem";
  state?: "pending" | "dispatched" | "finalized" | "canceled";
  dispatchableAt?: number;
  exchangeRate?: string;
  cleartextTotal?: string;
}

export interface RunStep {
  id: string;
  kind: StepKind;
  phase: Phase;
  title: string;
  /** Plain-language copy, as the wallet would show it to its own users. */
  userText: string;
  /** The technical layer for the partner session. */
  partnerText: string;
  actor: { address?: Address; role: "user" | "keeper" | "anyone" | "relayer-kms" | "none"; label: string };
  contract?: { address: Address; name: string; fn: string };
  tx?: TxInfo;
  txs?: TxInfo[];
  batches?: BatchInfo[];
  handles?: HandleInfo[];
  grants?: AccessGrant[];
  decryptions?: DecryptionEvent[];
  /** Who can decrypt what after this step, in plain sentences. */
  whoCanDecrypt?: string[];
  startedAt: number;
  endedAt: number;
  /** For joins: the vault that received the amount (the other legs carried encrypted zeros). */
  chosenVaultId?: string;
  /** For "wait" steps: the measured wait in seconds. */
  waitSeconds?: number;
  notes?: string[];
}

export function toJson(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) => (typeof v === "bigint" ? v.toString() : v), 2);
}
