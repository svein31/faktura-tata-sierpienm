import { prisma } from "@/lib/db";
import type { McpConnection } from "@prisma/client";
import { ApiError } from "@/lib/api";
import { objectId } from "@/lib/company-scope";
import { invoiceTotals } from "@/lib/format";
import type { InvoiceLine } from "@/lib/types";
import { recordAuditLog } from "@/lib/audit";
import { warsawDate } from "@/lib/scheduling";
import { rateLimitSubject } from "@/lib/rate-limit";
import { catalog } from "./catalog";
import { check, fields, pageOffset, phrase, report, type Args } from "./report";
import { newId, owner, live } from "./access";
import type { Proposal } from "./model";

function clean(value: unknown, limit: number) {
  check(
    typeof value === "string" &&
      value.trim() &&
      value.length <= limit &&
      !/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(value),
  );
  return value.trim();
}
export function lineItems(lines: unknown): InvoiceLine[] {
  check(Array.isArray(lines) && lines.length >= 1 && lines.length <= 20, "Podaj od 1 do 20 pozycji.");
  return lines.map((row, i) => {
    check(row && typeof row === "object" && !Array.isArray(row));
    fields(row, ["name", "quantity", "netPrice", "unit", "vatRate"]);
    const { quantity, netPrice, vatRate } = row;
    check(
      typeof quantity === "number" &&
        quantity > 0 &&
        quantity <= 100000 &&
        Number(quantity.toFixed(3)) === quantity,
      "Podaj dodatnią ilość z dokładnością do trzech miejsc.",
    );
    check(
      typeof netPrice === "number" &&
        netPrice > 0 &&
        netPrice <= 1000000 &&
        Number(netPrice.toFixed(2)) === netPrice,
      "Podaj cenę netto w złotych z dokładnością do groszy.",
    );
    check(["0", "5", "8", "23"].includes(vatRate), "Wybierz stawkę VAT 0, 5, 8 lub 23%.");
    return { id: "mcp-" + i, name: clean(row.name, 160), quantity, netPrice, vatRate, unit: clean(row.unit, 12) };
  });
}
async function draft(g: McpConnection, companyId: string, a: Args) {
  if (!g.drafts)
    throw new ApiError(403, "Połączenie ma tylko odczyt. Wymagana nowa zgoda właściciela na szkice.");
  const { contractorId, paymentTermDays: term } = a;
  check(objectId(contractorId) && typeof term === "number" && Number.isInteger(term) && term >= 0 && term <= 180);
  const lines = lineItems(a.lines);
  const { net, vat, gross } = invoiceTotals({ lines });
  check(
    gross > 0 && gross < 100000000 && lines.every((l) => l.quantity * l.netPrice >= 0.005),
    "Sprawdź kwotę. Szkic przekracza zakres lub pozycja jest zbyt mała.",
  );
  const proposal = await prisma.$transaction(async (tx) => {
    const current = await tx.mcpConnection.findUnique({ where: { id: g.id } });
    if (
      !current ||
      current.accessHash !== g.accessHash ||
      !current.accessUntil ||
      current.accessUntil <= new Date() ||
      !current.drafts ||
      !current.companies.includes(companyId) ||
      !(await live(current, tx))
    )
      throw new ApiError(403, "Odnów połączenie.");
    await owner(tx, g.userId, companyId, true);
    const buyer = await tx.contractor.findFirst({
      where: { id: contractorId, companyId },
      select: { name: true, nip: true },
    });
    check(buyer, "Nie znaleziono kontrahenta w tej firmie.");
    const proposals = current.proposals as Proposal[];
    const previous = proposals.find(
      (p) =>
        p.companyId === companyId &&
        p.contractorId === contractorId &&
        p.term === term &&
        p.buyerNip === buyer.nip &&
        p.buyer === buyer.name &&
        JSON.stringify(p.lines) === JSON.stringify(lines),
    );
    if (previous) return previous;
    check(proposals.length < 20, "W ustawieniach integracji usuń zbędne szkice. Limit to 20 na połączenie.");
    const p: Proposal = {
      id: newId(),
      companyId,
      contractorId,
      buyer: buyer.name,
      buyerNip: buyer.nip,
      lines,
      net,
      vat,
      gross,
      term,
      createdAt: new Date().toISOString(),
    };
    await tx.mcpConnection.update({
      where: { id: g.id },
      data: { revision: { increment: 1 }, proposals: [p, ...proposals] },
    });
    await recordAuditLog({
      client: tx,
      companyId,
      userId: g.userId,
      entityType: "company",
      entityId: g.id,
      action: "mcp.draft",
      details: { provider: g.provider, proposal: p.id },
    });
    return p;
  });
  return {
    status: "proposal_only",
    companyId,
    customer: proposal.buyer,
    proposalId: proposal.id,
    previouslyOpened: !!proposal.openedAt,
    currency: "PLN",
    net,
    vat,
    gross,
    paymentTermDays: term,
    review: g.resource.slice(0, -4) + "/settings/integrations#ai",
    note: "Szkic do sprawdzenia. Wybierz właściwą firmę i otwórz szkic w kreatorze. Nie wystawiono faktury. Nic nie wysłano.",
  };
}
export async function execute(g: McpConnection, name: string, a: Args) {
  const tool = catalog.find((t) => t.name === name);
  check(tool, "Nieznane narzędzie.");
  fields(a, Object.keys(tool.inputSchema.properties), tool.inputSchema.required);
  const ids =
    name === "list_companies" ? g.companies : name === "get_sales_summary" ? a.companyIds : [a.companyId];
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > 10 ||
    new Set(ids).size !== ids.length ||
    !ids.every((id) => objectId(id) && g.companies.includes(id))
  )
    throw new ApiError(403, "Wybierz firmę z list_companies.");
  if (!(await rateLimitSubject(g.userId, { windowMs: 60000, max: 60 }, "mcp:tools")).allowed)
    throw new ApiError(429, "Limit 60 wywołań na minutę.");
  for (const id of ids) await owner(prisma, g.userId, id);
  let data;
  if (name === "list_companies") {
    const companies = await prisma.companyProfile.findMany({
      where: { id: { in: ids }, userId: g.userId },
      select: { id: true, companyName: true, nip: true },
      orderBy: { companyName: "asc" },
    });
    data = { today: warsawDate(), companies, allowDrafts: g.drafts };
  } else if (name === "search_contractors") {
    const q = phrase(a.query),
      offset = pageOffset(a.offset);
    const literal = q.replace(/[.*+?^\x24{}()|[\]\\]/g, "\\$&");
    const hits = await prisma.contractor.findMany({
      where: {
        companyId: ids[0],
        OR: [{ name: { contains: literal, mode: "insensitive" } }, { nip: { contains: literal } }],
      },
      select: { id: true, name: true, nip: true },
      orderBy: { id: "asc" },
      skip: offset,
      take: 26,
    });
    data = { companyId: ids[0], items: hits.slice(0, 25), nextOffset: hits.length > 25 ? offset + 25 : null };
  } else if (name === "create_invoice_draft") data = await draft(g, ids[0], a);
  else data = await report(name, a, ids);
  const result = await prisma.mcpConnection.updateMany({
    where: { id: g.id, accessHash: g.accessHash, accessUntil: { gt: new Date() }, expiresAt: { gt: new Date() } },
    data: { lastUsed: new Date() },
  });
  if (result.count !== 1 || !(await live(g))) throw new ApiError(403, "Odnów połączenie.");
  return data;
}
