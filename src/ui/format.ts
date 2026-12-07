import type { RunLog } from "../core/runlog";

export function short(v: string, n = 6): string {
  return v.length > 2 * n + 2 ? `${v.slice(0, n + 2)}…${v.slice(-4)}` : v;
}

export function sofiaTime(ms: number): string {
  return new Date(ms).toLocaleTimeString("en-GB", { timeZone: "Europe/Sofia", hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function sofiaDateTime(ms: number): string {
  return new Date(ms).toLocaleString("en-GB", { timeZone: "Europe/Sofia", dateStyle: "medium", timeStyle: "short" });
}

export function duration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h) return `${h} h ${m} min`;
  if (m) return `${m} min ${r} s`;
  return `${r} s`;
}

export function txUrl(run: RunLog, hash: string): string {
  return `${run.network.explorer}/tx/${hash}`;
}

export function addrUrl(run: RunLog, a: string): string {
  return `${run.network.explorer}/address/${a}`;
}
