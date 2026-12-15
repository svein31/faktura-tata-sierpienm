import type { Analysis } from "./analysis";
export function cashPlan(data: Pick<Analysis, "forecast" | "overdue">, amounts: string[]) {
  if (
    amounts.length !== 4 ||
    amounts.some((x, i) => !(i === 0 ? /^-?\d{1,10}([.,]\d{1,2})?$/ : /^\d{1,10}([.,]\d{1,2})?$/).test(x.trim()))
  )
    return null;
  const [balance, ...reserve] = amounts.map((x) => Math.round(Number(x.replace(",", ".")) * 100));
  const late = Math.round((data.overdue.find((f) => f.currency === "PLN")?.amount ?? 0) * 100);
  const free = balance - reserve.reduce((a, b) => a + b, 0) - late;
  const periods = data.forecast.find((f) => f.currency === "PLN")?.periods;
  return [30, 60, 90].map((days, i) => {
    const p = periods?.[i],
      cost = Math.round((p?.outgoing ?? 0) * 100),
      revenue = Math.round((p?.incoming ?? 0) * 100);
    if (![free - cost, free - cost + revenue].every(Number.isSafeInteger)) throw new Error("Kwota poza zakresem");
    return {
      days,
      late: late / 100,
      available: (free - cost) / 100,
      projected: (free - cost + revenue) / 100,
      cost: cost / 100,
      revenue: revenue / 100,
    };
  });
}
