export const config = { schedule: "17 * * * *" };
export default async function handler() {
  const { BANK_STATEMENT_FEEDS: raw, APP_URL, URL: site, CRON_SECRET } = process.env;
  if (!raw || !CRON_SECRET || !(APP_URL || site)) return;
  const origin = new URL(APP_URL || site);
  if (origin.protocol !== "https:" || origin.username || origin.password)
    throw Error("Niepoprawny adres aplikacji");
  const ids = Object.entries(JSON.parse(raw))
    .filter(([id, c]) => /^[a-f0-9]{24}$/i.test(id) && c?.syncOwnerId)
    .map(([id]) => id)
    .sort();
  if (!ids.length) return;
  const first = (Math.floor(Date.now() / 3600000) * 4) % ids.length;
  const results = await Promise.allSettled(
    Array.from({ length: Math.min(4, ids.length) }, async (_, i) => {
      const response = await fetch(new URL("/api/banking/import", origin), {
        method: "POST",
        headers: { authorization: "Bearer " + CRON_SECRET, "x-fp-sync": ids[(first + i) % ids.length] },
        redirect: "error",
        signal: AbortSignal.timeout(24000),
      });
      if (!response.ok && !(response.status === 409 && (await response.json()).code === "IMPORT_DUPLICATE"))
        throw Error("Synchronizacja nieudana");
    }),
  );
  if (results.some((r) => r.status === "rejected")) throw Error("Sprawdź połączenie z bankiem i otwarte okresy.");
}
