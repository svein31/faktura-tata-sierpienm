export const config = { schedule: "17 * * * *" };
export default async function handler() {
  const { BANK_STATEMENT_FEEDS: raw, APP_URL, URL: site, CRON_SECRET } = process.env;
  if (!raw || !CRON_SECRET || !(APP_URL || site)) return;
  const origin = new URL(APP_URL || site);
  if (origin.protocol !== "https:" || origin.username || origin.password)
    throw Error("Niepoprawny adres aplikacji");
  const feeds = Object.entries(JSON.parse(raw)).filter(([id, c]) => /^[a-f0-9]{24}$/i.test(id) && c?.syncOwnerId);
  const hour = Math.floor(Date.now() / 3600000);
  const batch = (bank, slot, limit) => {
    const ids = feeds
      .filter(([, c]) => (c.provider === "gocardless") === bank)
      .map(([id]) => id)
      .sort();
    return Array.from({ length: Math.min(limit, ids.length) }, (_, i) => ids[(slot * limit + i) % ids.length]);
  };
  const bank = hour % 8 === 0 ? batch(true, hour / 8, 4) : [];
  const ids = [...bank, ...batch(false, hour - Math.floor(hour / 8), 4 - bank.length)];
  if (!ids.length) return;
  const results = await Promise.allSettled(
    ids.map(async (id) => {
      const response = await fetch(new URL("/api/banking/import", origin), {
        method: "POST",
        headers: { authorization: "Bearer " + CRON_SECRET, "x-fp-sync": id },
        redirect: "error",
        signal: AbortSignal.timeout(24000),
      });
      if (!response.ok && !(response.status === 409 && (await response.json()).code === "IMPORT_DUPLICATE"))
        throw Error("Synchronizacja nieudana");
    }),
  );
  if (results.some((r) => r.status === "rejected")) throw Error("Sprawdź połączenie z bankiem i otwarte okresy.");
}
