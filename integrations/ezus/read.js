// Reads only the text rendered for the payer. No request to any ZUS endpoint.
globalThis.fpRead = function read(text, expected) {
  const clean = (s) =>
    s
      .replace(/[\u00a0\u202f]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  const fail = (message) => {
    throw Error(message);
  };
  const wrong =
    "W eZUS otwórz Składki i salda → Należne składki i wpłaty → Ogółem. Poczekaj na załadowanie tabeli.";
  if (typeof text !== "string" || text.length > 500000) fail(wrong);
  const t = clean(text);
  if (!/Składki i salda/i.test(t) || !/Należne składki i wpłaty/i.test(t) || !/\bOgółem\b/i.test(t)) fail(wrong);
  const ids = [...t.matchAll(/Numer rachunku składkowego\s*:?\s*(?:PL\s*)?((?:\d[ -]*){26})(?!\d)/gi)];
  const nrs = ids[0]?.[1].replace(/\D/g, "") || "";
  if (
    ids.length !== 1 ||
    nrs.slice(2, 13) !== "60000002026" ||
    BigInt(nrs.slice(2) + "2521" + nrs.slice(0, 2)) % 97n !== 1n
  )
    fail("Nie można potwierdzić rachunku składkowego. Wyświetl pełny numer rachunku w eZUS.");
  if (!/^\d{10}$/.test(expected) || !nrs.endsWith(expected))
    fail("NIP płatnika nie zgadza się z firmą w FakturaProsto. Odczyt zatrzymany.");
  function day(s) {
    const parts = s.split(/[.\/-]/);
    if (parts[0]?.length === 2) parts.reverse();
    const value = parts.join("-");
    if (
      !/^20\d\d-\d\d-\d\d$/.test(value) ||
      !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString().slice(0, 10) !== value
    )
      fail("Sprawdź datę w portalu.");
    return value;
  }
  const date = String.raw`(?:20\d{2}[-./]\d{2}[-./]\d{2}|\d{2}[-./]\d{2}[-./]20\d{2})`;
  const cash = String.raw`(?:\d{1,3}(?: \d{3}){1,3}|\d{1,10})[,.]\d{2}(?:\s*(?:zł|PLN))?`;
  function cents(v) {
    const c = Number(v.replace(/\D/g, ""));
    if (!Number.isSafeInteger(c) || c > 999999999999) fail(wrong);
    // Conservative display guard for a small-business preview, never a tax rule.
    if (c >= 100_000_000)
      fail("Wartość co najmniej 1 mln zł. Podgląd wstrzymany. Sprawdź dane bezpośrednio w eZUS.");
    return c;
  }
  const current = t.split(/Saldo bieżące na dzień\s*:?\s*/i);
  if (current.length !== 2) fail(wrong);
  const block = current[1].split(/Należne składki/i)[0];
  const asof = day(block.match(new RegExp("^" + date))?.[0] || "");
  const label = "(?:Do zapłaty|Zadłużenie) bez odsetek *[(]Winien[)] *:?",
    credit = "Nadpłata *[(]Ma[)] *:?";
  const values =
    block.match(new RegExp(label + " *" + credit + " *(" + cash + ") +(" + cash + ")(?= |$)", "i")) ||
    block.match(new RegExp(label + " *(" + cash + ") *" + credit + " *(" + cash + ")(?= |$)", "i"));
  if (!values) fail("Nie rozpoznano obu kwot bieżącego salda. Nie przyjęto zera.");
  const sections = t.split(/Data wpłaty\s+Kwota\s+Sposób płatności/i);
  if (sections.length !== 2) fail(wrong);
  const list = sections[1].split(
    /(?:Strona \d|Wierszy na stronie|Liczba wierszy|Pozycji na stronie|Pokaż po|Polityka prywatności|Centrum Kontaktu|Stopka)/i,
  )[0];
  const entries = [...list.matchAll(new RegExp("(?:^| )(" + date + ")(?= |$)", "g"))];
  const empty = /^(Brak danych|Brak wpłat|Brak danych do wyświetlenia)[.]?$/i.test(list.trim());
  if (
    (!entries.length && !empty) ||
    entries.length > 500 ||
    (entries.length && list.slice(0, entries[0].index).trim())
  )
    fail("Nie rozpoznano wpłat. Sprawdź rok, tabelę i zakładkę Ogółem. Braku danych nie traktujemy jako zera.");
  const rows = entries.map((m, i) => {
    const segment = list.slice(m.index + m[0].length, entries[i + 1]?.index).trim();
    const value = segment.match(new RegExp("^(" + cash + ")(?= |$)", "i"));
    if (!value || new RegExp(cash).test(segment.slice(value[0].length)))
      fail("Nie udało się potwierdzić kwot w każdym wierszu. Sprawdź tabelę w eZUS.");
    return { date: day(m[1]), amount: cents(value[1]) };
  });
  if (rows.reduce((sum, r) => sum + r.amount, 0) >= 100_000_000)
    fail("Suma wpłat na stronie wynosi co najmniej 1 mln zł. Sprawdź ją bezpośrednio w eZUS.");
  return { asof, due: cents(values[1]), credit: cents(values[2]), rows };
};
if (typeof module !== "undefined") module.exports = globalThis.fpRead;
