import { getYearParams, type TaxYearParams } from "./constants";

export const source =
  "https://www.zus.pl/pl/baza-wiedzy/skladki-wskazniki-odsetki/skladki/wysokosc-skladek-na-ubezpieczenia-spoleczne";
export type RateSheet = {
  status: "statutory" | "confirmed" | "archive" | "offline" | "changed";
  source: string;
  checkedAt?: string;
  params: TaxYearParams;
};

// Only consume the published bases when the year, rates and cross-checks match
// the reviewed rules. A new legal year requires separately reviewed PIT rules.
export function readPublicRates(html: string): TaxYearParams | null {
  const clean = html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]*>|&nbsp;|&#160;|&#xa0;/gi, " ")
    .replace(/[\u200b-\u200f]/g, "")
    .replace(/\s+/g, " ");
  const start = clean.search(/Składki za styczeń . grudzień 2026 roku/i);
  if (start < 0) return null;
  const section = clean.slice(start, start + 6500).replace(/(\d) (?=\d)/g, "$1");
  const bases = Array.from(section.matchAll(/Podstawa wymiaru (\d+(?:,\d{2})?) zł/g), (m) =>
    Number(m[1].replace(",", ".")),
  );
  const wage = section.match(/(\d+,\d{2}) zł \(100% przeciętnego miesięcznego wynagrodzenia\)/);
  const known = getYearParams(2026);
  if (
    bases[0] !== known.socialBaseFull ||
    bases[1] !== known.socialBasePreferential ||
    !wage ||
    Number(wage[1].replace(",", ".")) !== known.enterpriseAverageWageQ4 ||
    ![
      "19,52%",
      "8%",
      "1,67%",
      "2,45%",
      "1926,76 zł",
      "456,18 zł",
      "60000 zł",
      "300000 zł",
      "498,35 zł",
      "830,58 zł",
      "1495,04 zł",
      "314,96 zł",
      "432,54 zł",
      "4806 zł",
    ].every((s) => section.includes(s))
  )
    return null;
  return {
    ...known,
    socialBaseFull: bases[0],
    socialBasePreferential: bases[1],
    enterpriseAverageWageQ4: Number(wage[1].replace(",", ".")),
  };
}

let cached: { expires: number; value: Promise<RateSheet> } | undefined;
async function download(): Promise<RateSheet> {
  const params = getYearParams(2026);
  try {
    const response = await fetch(source, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(4500) });
    if (!response.ok || Number(response.headers.get("content-length")) > 3000000) throw new Error();
    const text = await response.text();
    const rates = text.length < 3000000 ? readPublicRates(text) : null;
    return {
      status: rates ? "confirmed" : "changed",
      source,
      checkedAt: new Date().toISOString(),
      params: rates ?? params,
    };
  } catch {
    return { status: "offline", source, params };
  }
}

export function publicRates(year: number): Promise<RateSheet> {
  if (year === 2027) return Promise.resolve({
    status: "statutory", source: "https://www.dziennikustaw.gov.pl/M2026000109801.pdf", params: getYearParams(year),
  });
  if (year !== 2026) return Promise.resolve({ status: "archive", source, params: getYearParams(year) });
  if (!cached || cached.expires <= Date.now()) {
    const entry = { expires: Date.now() + 60000, value: download() };
    cached = entry;
    void entry.value.then((sheet) => {
      if (sheet.status === "confirmed") entry.expires = Date.now() + 86400000;
    });
  }
  return cached.value;
}
