import { readAis, type Ais } from "./ais";
import { parseStatement } from "./statement-parser";
import { ApiError } from "../api";

export function bankFeed(id: string, config: string | undefined) {
  if (!config || !/^[a-f0-9]{24}$/i.test(id)) return;
  try {
    const item = JSON.parse(config)[id];
    if (item?.provider === "gocardless") {
      const days = item.days ?? 7;
      if (
        typeof item.accountId !== "string" ||
        !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(item.accountId) ||
        typeof item.refresh !== "string" ||
        item.refresh.length < 20 ||
        !Number.isInteger(days) ||
        days < 1 ||
        days > 31
      )
        return;
      return {
        provider: "gocardless",
        accountId: String(item.accountId),
        refresh: String(item.refresh),
        days: Number(days),
      } as Ais;
    }
    if (typeof item?.token !== "string" || !item.token.trim() || typeof item.url !== "string") return;
    const url = new URL(item.url);
    if (url.protocol !== "https:" || url.username || url.password || url.hash) return;
    return { url, token: item.token };
  } catch {
    return;
  }
}
export async function readBankFeed(feed: NonNullable<ReturnType<typeof bankFeed>>, accounts: string[]) {
  if ("provider" in feed) {
    const content = await readAis(feed, accounts);
    parseStatement(content, "camt053");
    return content;
  }
  const response = await fetch(feed.url, {
    headers: { Authorization: "Bearer " + feed.token, Accept: "application/xml" },
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
  });
  const reader = response.body?.getReader();
  if (!reader || !response.ok) throw new ApiError(502, "Źródło bankowe nie zwróciło wyciągu.");
  let size = 0;
  const chunks: Uint8Array[] = [];
  while (true) {
    const next = await reader.read();
    if (next.done) break;
    size += next.value.byteLength;
    if (size > 2000000) {
      await reader.cancel();
      throw new ApiError(413, "Wyciąg przekracza 2 MB.");
    }
    chunks.push(next.value);
  }
  const xml = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
  const normalize = (s: string) => s.replace(/\s/g, "").toUpperCase().replace(/^PL/, "");
  const allowed = new Set(accounts.map(normalize).filter(Boolean));
  if (!xml.trimStart().startsWith("<") || /<!DOCTYPE/i.test(xml))
    throw new ApiError(502, "Nieprawidłowy wyciąg XML.");
  const parsed = parseStatement(xml, "camt053");
  if (
    parsed.format !== "camt053" ||
    parsed.transactions.some((t) => !t.accountIban || !allowed.has(normalize(t.accountIban)))
  )
    throw new ApiError(409, "Nie potwierdzono rachunku wybranej firmy.");
  return xml;
}
