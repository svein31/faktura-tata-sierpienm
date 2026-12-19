// Inputs stay in the local preview. Only one currency and whole grosze.
function grosze(raw: string, signed: boolean) {
  const match = /^(-?)([0-9]{1,10})(?:[,.]([0-9]{1,2}))?$/.exec(raw.trim());
  if (!match || (match[1] && !signed)) return null;
  return (match[1] ? -1 : 1) * (Number(match[2]) * 100 + Number((match[3] ?? "").padEnd(2, "0")));
}

export function remainingCash(balance: string, obligations: string, forecast: number) {
  const funds = grosze(balance, true);
  const other = grosze(obligations.trim() || "0", false);
  const reserve = Math.round(forecast * 100);
  if (funds === null || other === null || forecast < 0 || !Number.isSafeInteger(reserve)) return null;
  const left = funds - other - reserve;
  return Number.isSafeInteger(left) ? left / 100 : null;
}
