const companyId = {
  type: "string",
  pattern: "^[a-f0-9]{24}$",
  description: "Identyfikator z list_companies. Gdy wybór firmy jest niejasny, zapytaj użytkownika.",
};
const query = { type: "string", minLength: 1, maxLength: 100, description: "Fragment nazwy, NIP lub numeru." };
const period = {
  from: { type: "string", format: "date", description: "Data wystawienia od (YYYY-MM-DD)." },
  to: { type: "string", format: "date", description: "Data wystawienia do włącznie. Maks. 366 dni." },
};
const offset = { type: "integer", minimum: 0, maximum: 5000 };
const text = { type: "string", minLength: 1, maxLength: 160 };
const line = {
  type: "object",
  additionalProperties: false,
  required: ["name", "quantity", "unit", "netPrice", "vatRate"],
  properties: {
    name: text,
    quantity: {
      type: "number",
      exclusiveMinimum: 0,
      maximum: 100000,
      description: "Dodatnia liczba do 3 miejsc dziesiętnych.",
    },
    unit: { type: "string", minLength: 1, maxLength: 12 },
    netPrice: {
      type: "number",
      exclusiveMinimum: 0,
      maximum: 1000000,
      description: "Cena jednostkowa netto w PLN, do dwóch miejsc dziesiętnych.",
    },
    vatRate: {
      type: "string",
      enum: ["23", "8", "5", "0"],
      description: "Stawka wskazana przez użytkownika. Nie zgaduj.",
    },
  },
};
function tool(
  name: string,
  title: string,
  description: string,
  properties: Record<string, unknown>,
  required: string[],
  write = false,
) {
  const securitySchemes = [{ type: "oauth2", scopes: ["invoices"] }];
  return {
    name,
    title,
    description,
    inputSchema: { type: "object", additionalProperties: false, properties, required },
    annotations: {
      title,
      readOnlyHint: !write,
      destructiveHint: false,
      openWorldHint: false,
      idempotentHint: !write,
    },
    securitySchemes,
    _meta: { securitySchemes },
  };
}
export const catalog = [
  tool(
    "list_companies",
    "Dostępne firmy",
    "Zwraca tylko firmy wskazane przy autoryzacji oraz datę w Warszawie.",
    {},
    [],
  ),
  tool(
    "search_contractors",
    "Znajdź kontrahenta",
    "Szukaj w kartotece wybranej firmy po nazwie lub NIP. Przy niejednoznacznym wyniku poproś o wybór.",
    { companyId, query, offset },
    ["companyId", "query"],
  ),
  tool(
    "list_invoices",
    "Znajdź faktury",
    "Wyszukaj faktury sprzedaży lub zatwierdzone zakupy (również OCR). Bez zakresu cały dostępny okres. Do 25 wyników na stronę. unpaid obejmuje również zaległe i częściowo opłacone.",
    {
      companyId,
      ...period,
      query,
      offset,
      kind: { type: "string", enum: ["sale", "purchase"] },
      payment: { type: "string", enum: ["all", "unpaid", "overdue", "paid"] },
    },
    ["companyId"],
  ),
  tool(
    "get_sales_summary",
    "Podsumowanie sprzedaży",
    "Wartość wystawionych faktur, zaległości i częściowe wpłaty według dat wystawienia. Rozdziela waluty. Jeśli użytkownik wybrał kilka firm podaj ich identyfikatory.",
    { companyIds: { type: "array", items: companyId, minItems: 1, maxItems: 10, uniqueItems: true }, ...period },
    ["companyIds", "from", "to"],
  ),
  tool(
    "get_expense_summary",
    "Podsumowanie kosztów",
    "Zatwierdzone zakupy z faktur i wydatków według daty wystawienia. Pomija kopie. To zestawienie dokumentów, bez obliczania podatku.",
    { companyId, ...period },
    ["companyId", "from", "to"],
  ),
  tool(
    "get_cashflow",
    "Terminy wpływów i wydatków",
    "Zaległe należności i zobowiązania oraz przewidywane wpływy i wydatki na podstawie terminów płatności. Bez połączenia z bankiem i bez salda.",
    { companyId, days: { type: "integer", minimum: 1, maximum: 90 } },
    ["companyId", "days"],
  ),
  tool(
    "create_invoice_draft",
    "Przygotuj szkic faktury",
    "Tylko po wyraźnej prośbie o szkic. Wymaga konkretnego klienta z search_contractors i stawek VAT od użytkownika. Tworzy propozycję sprzedaży w PLN do sprawdzenia w FakturaProsto. Nigdy nie wystawia faktury, nie wysyła jej, nie rezerwuje numeru.",
    {
      companyId,
      contractorId: { ...companyId, description: "ID kontrahenta tej firmy." },
      lines: { type: "array", items: line, minItems: 1, maxItems: 20 },
      paymentTermDays: { type: "integer", minimum: 0, maximum: 180 },
    },
    ["companyId", "contractorId", "lines", "paymentTermDays"],
    true,
  ),
];
