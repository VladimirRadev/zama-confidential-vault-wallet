/** Formats a base-unit amount (6 decimals by default) without floating point. */
export function fmt(v: bigint | string | number, decimals = 6): string {
  const n = BigInt(v);
  const neg = n < 0n;
  const abs = neg ? -n : n;
  const base = 10n ** BigInt(decimals);
  const whole = abs / base;
  const frac = (abs % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${whole}${frac ? "." + frac : ""}`;
}
