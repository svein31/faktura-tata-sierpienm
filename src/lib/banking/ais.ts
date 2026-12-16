import { ApiError } from "../api";
import { boundedText } from "../assistant/provider-http";
import { addCalendarDays, warsawDate } from "../scheduling";
import { isIsoCalendarDate } from "../nbp";
import { createHash } from "node:crypto";
export type Ais = { provider: "gocardless"; accountId: string; refresh: string; days: number };
const normalize = (s: string) => s.replace(/\s/g, "").toUpperCase().replace(/^PL/, "");
const safe = (v: unknown) => (typeof v === "string" ? v.replace(/[<>\u0000-\u001f&]/g, " ").slice(0, 320) : "");
export function bookedStatement(iban: string, body: unknown) {
  const txs = (body as { transactions?: { booked?: unknown[] } })?.transactions?.booked;
  if (!/^[A-Z]{2}[0-9A-Z]{13,32}$/.test(iban) || !Array.isArray(txs) || txs.length > 1000)
    throw new ApiError(502, "Brak poprawnej listy. Zmniejsz zakres wyciągu.");
  if (!txs.length) throw new ApiError(409, "Brak zaksięgowanych operacji.");
  const seen = new Set<string>();
  const entries = txs.map((raw) => {
    const row = raw as Record<string, unknown>,
      m = row?.transactionAmount as Record<string, unknown>,
      amt = m?.amount,
      c = m?.currency,
      d = row?.bookingDate;
    const id = row?.transactionId || row?.internalTransactionId;
    if (
      typeof id !== "string" ||
      !id.trim() ||
      id === "NOTPROVIDED" ||
      seen.has(id) ||
      typeof d !== "string" ||
      !isIsoCalendarDate(d) ||
      typeof amt !== "string" ||
      !/^-?\d{1,11}(\.\d{1,2})?$/.test(amt) ||
      !Number(amt) ||
      typeof c !== "string" ||
      !/^[A-Z]{3}$/.test(c)
    )
      throw new ApiError(502, "Operacja nie ma jednoznacznego ID, daty lub kwoty. Użyj wyciągu z banku.");
    seen.add(id);
    const ref =
      "GC" +
      createHash("sha256")
        .update(iban + "|" + id)
        .digest("hex")
        .slice(0, 40);
    const incoming = !amt.startsWith("-"),
      party = incoming ? "Dbtr" : "Cdtr",
      key = incoming ? "debtor" : "creditor";
    const account = (row[key + "Account"] as { iban?: string })?.iban;
    const title = safe(
      row.remittanceInformationUnstructured ||
        (Array.isArray(row.remittanceInformationUnstructuredArray)
          ? row.remittanceInformationUnstructuredArray.join(" ")
          : row.additionalInformation),
    );
    return (
      '<Ntry><Amt Ccy="' +
      c +
      '">' +
      amt.replace("-", "") +
      "</Amt><CdtDbtInd>" +
      (incoming ? "CRDT" : "DBIT") +
      "</CdtDbtInd><Sts>BOOK</Sts><BookgDt><Dt>" +
      d +
      "</Dt></BookgDt><AcctSvcrRef>" +
      ref +
      "</AcctSvcrRef><NtryDtls><TxDtls><RltdPties><" +
      party +
      "><Nm>" +
      safe(row[key + "Name"]) +
      "</Nm></" +
      party +
      "><" +
      party +
      "Acct><Id><IBAN>" +
      safe(account) +
      "</IBAN></Id></" +
      party +
      "Acct></RltdPties><RmtInf><Ustrd>" +
      title +
      "</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>"
    );
  });
  return (
    "<Document><BkToCstmrStmt><Stmt><Acct><Id><IBAN>" +
    iban +
    "</IBAN></Id></Acct>" +
    entries.join("") +
    "</Stmt></BkToCstmrStmt></Document>"
  );
}
export async function readAis(feed: Ais, accounts: string[], transport = fetch) {
  const api = "https://bankaccountdata.gocardless.com/api/v2/",
    signal = AbortSignal.timeout(14500);
  const request = async (path: string, token?: string) => {
    const r = await transport(api + path, {
      redirect: "error",
      cache: "no-store",
      signal,
      ...(token
        ? { headers: { Authorization: "Bearer " + token } }
        : {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ refresh: feed.refresh }),
          }),
    });
    if (!r.ok)
      throw new ApiError(
        502,
        r.status === 429
          ? "Limit odczytów banku. Spróbuj później."
          : "Sprawdź połączenie z bankiem i ważność zgody.",
      );
    return JSON.parse(await boundedText(r, 4000000));
  };
  const token = (await request("token/refresh/")).access;
  if (typeof token !== "string" || !token.trim()) throw new ApiError(502, "Brak autoryzacji banku.");
  const path = "accounts/" + feed.accountId + "/",
    details = await request(path, token);
  const iban = String(details.iban || "")
    .replace(/\s/g, "")
    .toUpperCase();
  if (
    details.id !== feed.accountId ||
    details.status !== "READY" ||
    !iban ||
    !accounts.some((a) => normalize(a) === normalize(iban))
  )
    throw new ApiError(409, "Sprawdź zgodę i numer rachunku firmy.");
  const today = warsawDate();
  const data = await request(
    path + "transactions/?date_from=" + addCalendarDays(today, 1 - feed.days) + "&date_to=" + today,
    token,
  );
  return bookedStatement(iban, data);
}
