import type { ZamaSDKEvent } from "@zama-fhe/sdk";
import type { DecryptLogEntry } from "./flow";

/** Turns the SDK's decrypt:end events into entries the flow attaches to the step that caused them. */
export function decryptListener(sink: DecryptLogEntry[]) {
  return (e: ZamaSDKEvent) => {
    if (e.type !== "decrypt:end") return;
    const result: Record<string, string> = {};
    for (const [k, v] of Object.entries(e.result)) result[k] = String(v);
    sink.push({ handles: e.encryptedValues, result, at: e.timestamp - e.durationMs, durationMs: e.durationMs });
  };
}
