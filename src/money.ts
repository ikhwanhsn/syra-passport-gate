/** Exact decimal USD string to base units. Never goes through floating point. Rounds up past 6 places. */
export function usdToBaseUnits(usd: string, decimals = 6): bigint {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(usd.trim());
  if (!m) throw new Error(`Invalid USD amount: "${usd}"`);
  const frac = m[2] ?? '';
  const kept = frac.slice(0, decimals).padEnd(decimals, '0');
  const roundUp = /[1-9]/.test(frac.slice(decimals)) ? 1n : 0n;
  return BigInt(m[1] + kept) + roundUp;
}

export function baseUnitsToUsd(units: bigint, decimals = 6): string {
  const s = units.toString().padStart(decimals + 1, '0');
  const frac = s.slice(-decimals).replace(/0+$/, '');
  return frac ? `${s.slice(0, -decimals)}.${frac}` : s.slice(0, -decimals);
}
