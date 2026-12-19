export const config = { schedule: "* * * * *" };
export default async function () {
  const secret = process.env.CRON_SECRET;
  const origin = process.env.APP_URL || process.env.URL;
  if (!secret || !origin || process.env.KSEF_PAUSE_RECEIPTS === "true") return;
  const url = new URL("/api/ksef/receipts/process", origin);
  if (url.protocol !== "https:" || url.username || url.password) throw Error("Invalid origin");
  const res = await fetch(url, {
    method: "POST",
    redirect: "error",
    headers: { Authorization: "Bearer " + secret },
    signal: AbortSignal.timeout(52000),
  });
  if (!res.ok) throw Error("KSeF receipts: " + res.status);
  const { failed } = await res.json();
  if (failed) console.warn("KSeF receipt retries scheduled", failed);
}
