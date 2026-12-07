/**
 * Re-applies the current wording of src/core/copy.ts to a recorded run (texts and transient grants),
 * keeping every recorded fact (transactions, grants from ACL events, decryptions, times) unchanged.
 * Run: node --import tsx scripts/refresh-copy.ts public/demo/run.json
 */
import { readFileSync, writeFileSync } from "node:fs";
import { COPY, REDEEM_COPY } from "../src/core/copy";
import { toJson, type RunLog } from "../src/core/runlog";

const file = process.argv[2]!;
const run = JSON.parse(readFileSync(file, "utf8")) as RunLog;
for (const s of run.steps) {
  if (s.kind === "wait") continue;
  const redeemLeg = s.batches?.length === 1 && s.batches[0]!.direction === "redeem" && ["dispatch", "finalize", "claim", "cancel", "recover"].includes(s.kind);
  const c = { ...COPY[s.kind], ...(redeemLeg ? REDEEM_COPY[s.kind] : {}) };
  const tag = s.title.match(/ \(([^)]*(chosen vault|decoy leg)[^)]*)\)$/)?.[0] ?? "";
  s.title = c.title + tag;
  s.userText = c.userText;
  s.partnerText = c.partnerText;
  if (s.kind !== "decrypt" || !s.whoCanDecrypt) s.whoCanDecrypt = c.whoCanDecrypt;
  s.grants = [
    ...(s.grants ?? []).filter((g) => g.persistent),
    ...(COPY[s.kind].transient ?? []).map((t) => ({
      handle: "0x" as const,
      handleLabel: t.handle,
      grantee: "0x0000000000000000000000000000000000000000" as const,
      grantedBy: "0x0000000000000000000000000000000000000000" as const,
      call: "FHE.allowTransient" as const,
      persistent: false,
      source: "contract-source" as const,
      granteeText: t.grantee,
      byText: t.by,
      why: t.why,
    })),
  ];
}
writeFileSync(file, toJson(run));
console.log(`refreshed ${run.steps.length} steps in ${file}`);
