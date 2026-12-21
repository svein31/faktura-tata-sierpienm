import { employmentSnapshot,validateHistory,type History } from "@/lib/tax/employment";
import { costApproval } from "@/lib/document-control";
import {register} from "@/lib/tax/cross-check";
import {validWork} from "@/lib/tax/income";
import { prisma } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { ApiError, handleApiError, json } from "@/lib/api";
import { catalogWhere, objectId } from "@/lib/company-scope";
import { requireCompanyAccess } from "@/lib/permissions";
import { isAccountingInvoice } from "@/lib/accountant-summary";
import { type DocumentInput, makeLedger, nbpLookup } from "@/lib/tax/ledger";
import { defaults, rates, statement, type Book, type Scenario } from "@/lib/tax/statement";
import { publicRates } from "@/lib/tax/zus-public";
import { round2 } from "@/lib/tax/money";
import { warsawDate } from "@/lib/scheduling";
import { EARLIEST_PARAMS_YEAR, LATEST_PARAMS_YEAR, getYearParams, isForecastPeriod } from "@/lib/tax/constants";

export const runtime = "nodejs";

export async function GET(req: Request) {
  try {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, "Nieautoryzowany.");
    const q = new URL(req.url).searchParams,
      companyId = q.get("companyId"),
      period = q.get("month") || warsawDate().slice(0, 7);
    if (!objectId(companyId) || !isForecastPeriod(period))
      throw new ApiError(400, `Wybierz firmę i okres ${EARLIEST_PARAMS_YEAR}–${LATEST_PARAMS_YEAR}.`);
    const access = await requireCompanyAccess(user.id, companyId, "canExport");
    if (!access.ok) throw new ApiError(access.status, access.error);
    const company = access.membership.company;
    const mode = q.get("mode") || "skala";
    if (!["skala", "liniowy", "ryczalt", "cit"].includes(mode)) throw new ApiError(400, "Wybierz formę opodatkowania.");
    const value = (key: string, fallback = 0) => {
      const v = q.get(key),
        n = v === null || v === "" ? fallback : Number(v);
      if (!Number.isFinite(n) || n < 0 || n > 1e10) throw new ApiError(400, "Nieprawidłowa kwota: " + key);
      return round2(n);
    };
    const year = Number(period.slice(0, 4)),
      month = Number(period.slice(5, 7));
    const scheme = q.get("zus") || "full";
    if (
      !["full", "preferential", "ulga_na_start", "maly_zus_plus", "none"].includes(scheme) ||
      !rates.includes(value("ryczaltRate", 8.5)) ||
      ![9, 19].includes(value("citRate", 19))
    )
      throw new ApiError(400, "Sprawdź stawkę i wariant składek.");
    const dates = { gte: year + "-01-01", lt: period + "-32" };
    const amounts = {
      id: true,
      number: true,
      issueDate: true,
      currency: true,
      totalNet: true,
      totalVat: true,
      totalGross: true,
      vatRegisterPeriod: true,
      costReviewId: true,
    } as const;
    const [records, costs, scans] = await Promise.all([
      prisma.invoice.findMany({
        where: { sellerCompanyId: companyId, OR: [{ issueDate: dates }, { type: "sale", saleDate: dates }] },
        take: 5001,
        select: {
          ...amounts,
          type: true,
          saleDate: true,
          status: true,
          documentStatus: true,
          issuedAt: true,
          isProforma: true,
          approvalStatus: true,
          contractorId: true,
          nip: true,
          ksefNumber: true,
          ksef: true,
          documentKind: true,
          isCorrection: true,
          totalVatPln: true,
          exchangeRate: true,
        },
      }),
      prisma.expense.findMany({
        where: { companyId, issueDate: dates },
        take: 5001,
        select: {
          ...amounts,
          contractorName: true,
          contractorNip: true,
          nip: true,
          workflowStatus: true,
          scanId: true,
          ksefRefNumber: true,
          isKsefSource: true,
          isFixedAsset: true,
          isImport: true,
          vatDeductible: true,
          vatDeductiblePercent: true,
        },
      }),
      prisma.expenseScan.count({ where: { companyId, status: { notIn: ["converted", "rejected"] } } }),
    ]);
    if (records.length > 5000 || costs.length > 5000)
      throw new ApiError(413, "Przekroczono limit prognozy 5000 dokumentów w rejestrze.");
    const posted = records.filter(
      (i) =>
        isAccountingInvoice(i) &&
        (i.type === "sale" || i.type === "purchase") &&
        i.status !== "draft" &&
        i.documentStatus !== "ready",
    );
    const registry = q.get("view") === "income";
    const contactIds = [
      ...new Set(
        posted
          .filter((i) => registry || i.type === "purchase")
          .map((i) => i.contractorId)
          .filter(objectId),
      ),
    ];
    const reviewIds = [...new Set([...posted, ...costs].map((i) => i.costReviewId).filter(objectId))];
    const [contacts, decisions] = await Promise.all([
      contactIds.length
        ? prisma.contractor.findMany({
            where: { ...catalogWhere(company.userId, [companyId]), id: { in: contactIds } },
            select: { id: true, nip: true, name: true, address: registry },
          })
        : [],
      reviewIds.length
        ? prisma.costReview.findMany({
            where: { companyId, id: { in: reviewIds } },
            select: { id: true, status: true, documentId: true, documentType:true },
          })
        : [],
    ]);
    const suppliers = new Map(contacts.map((c) => [c.id, c]));
    const decisionsById = new Map(decisions.map((d) => [d.id, d]));
    const approval = costApproval(decisionsById);
    const input: DocumentInput[] = [];
    for (const i of posted) {
      const sale = i.type === "sale",
        contact = suppliers.get(i.contractorId),
        currency = i.currency.trim().toUpperCase();
      const date = sale && !i.isCorrection && i.saleDate && i.saleDate < i.issueDate ? i.saleDate : i.issueDate;
      if (date < dates.gte || date >= dates.lt) continue;
      const meta = i.ksef as { number?: unknown } | null;
      const reference = i.ksefNumber || (typeof meta?.number === "string" ? meta.number : null);
      const addr = contact?.address as {street?:string;postal?:string;city?:string}|null;
      input.push({
        ...(registry ? {registry:{
          address: [addr?.street,addr?.postal,addr?.city].filter(Boolean).join(" "),
          reference: reference || "", nip: contact?.nip || (!sale ? i.nip || "" : ""),
        }} : {}),
        id: i.id,
        sale,
        date,
        currency,
        reference,
        source: reference ? "KSeF" : "Faktura",
        number: i.number,
        href: i.costReviewId ? "/cost-reviews" : "/invoices/" + i.id,
        nip: i.nip || contact?.nip,
        supplier: contact?.name || i.nip || "",
        status: sale
          ? "accepted"
          : approval(i.id, i.costReviewId,"invoice", i.approvalStatus === "approved", i.approvalStatus === "rejected"),
        amount: i.totalNet ?? 0,
        gross: i.totalGross ?? 0,
        vat: currency === "PLN" ? (i.totalVat ?? 0) : i.exchangeRate ? (i.totalVatPln ?? 0) : 0,
        vatMonth: i.vatRegisterPeriod || i.issueDate.slice(0, 7),
        review: i.isCorrection
          ? "Korekta — potwierdź kwotę ze znakiem i okres"
          : i.documentKind === "advance" || i.documentKind === "final"
            ? "Zaliczka lub rozliczenie końcowe"
            : !sale && currency !== "PLN" && i.totalVat
              ? "Zweryfikuj zagraniczny VAT"
              : undefined,
      });
    }
    for (const e of costs) {
      const currency = e.currency.trim().toUpperCase();
      const share = e.vatDeductible === false ? 0 : Math.min(100, Math.max(0, e.vatDeductiblePercent ?? 100));
      input.push({
        ...(registry ? {registry:{address:"",reference:e.ksefRefNumber||"",nip:e.contractorNip||e.nip||""}}:{}),
        id: e.id,
        sale: false,
        date: e.issueDate,
        currency,
        reference: e.ksefRefNumber,
        source: e.scanId ? "OCR" : e.isKsefSource || e.ksefRefNumber ? "KSeF" : "Wydatek",
        number: e.number,
        href: e.costReviewId ? "/cost-reviews" : "/expenses",
        nip: e.contractorNip || e.nip,
        supplier: e.contractorName,
        status: approval(e.id, e.costReviewId,"expense", ["verified", "sent_to_accountant"].includes(e.workflowStatus)),
        amount: e.totalNet,
        gross: e.totalGross,
        vat: currency === "PLN" ? round2((e.totalVat * share) / 100) : 0,
        vatMonth: e.vatRegisterPeriod || e.issueDate.slice(0, 7),
        review: e.isFixedAsset
          ? "Środek trwały — podaj właściwy koszt"
          : e.isImport || (currency !== "PLN" && e.totalVat)
            ? "Sprawdź import i zagraniczny VAT"
            : share !== 100
              ? "Sprawdź koszt z nieodliczonym VAT"
              : undefined,
      });
    }
    const [entries, sheet] = await Promise.all([
      makeLedger(input,q.get("view")==="pulse"?async()=>null:nbpLookup()),
      mode === "cit" ? { status: "archive" as const, source: "", params: getYearParams(year) } : publicRates(year),
    ]);
    const book: Book = { period, company: company.companyName, nip: company.nip, entries, sheet, scans };
    if(q.get("view")==="pulse"){
      const monthRows=entries.filter(d=>d.date.startsWith(period)&&d.currency==="PLN"&&d.status!=="rejected");
      const source=monthRows.filter(d=>d.status==="accepted"&&d.pln!==null);
      const sum=(sale:boolean)=>source.filter(d=>d.sale===sale).reduce((a,d)=>a+Math.round(d.pln!*100),0);
      return json({period,sales:sum(true),costs:sum(false),excluded:monthRows.length-source.length,scans,review:source.filter(d=>d.review).length});
    }
    if(!registry&&mode!=="cit"){
      const doc=await prisma.employmentHistory.findUnique({where:{companyId:company.id}});
      const history=doc?.payload??{jobs:[],payroll:[]};
      if(doc&&(doc.ownerId!==company.userId||doc.payload===null||validateHistory(history)))
        throw new ApiError(409,"Sprawdź historię zatrudnienia właściciela.");
      const owner=company.userId===user.id&&access.membership.role==="owner";
      book.employment=employmentSnapshot(history as History,period,doc?.revision??0,owner);
    }
    if(!registry&&mode!=="cit"&&q.get("view")==="book"){
      const rows=await prisma.incomeWorksheet.findMany({where:{companyId,id:{in:["PKPIR","EWP"].map(k=>[companyId,year,k].join(":"))}},select:{id:true,revision:true,payload:true}});
      book.registers={};
      for(const row of rows){
        if(!validWork(row.payload))throw new ApiError(409,"Sprawdź zapis ewidencji rocznej.");
        const kind=row.id.endsWith(":EWP")?"EWP":"PKPIR";
        book.registers[kind]=register(row.payload,kind,period,row.revision);
      }
    }
    if (registry || q.get("view") === "book") return json(book);
    const s: Scenario = {
      ...defaults(),
      mode: mode as Scenario["mode"],
      scheme: scheme as Scenario["scheme"],
      customBase: value("customBase"),
      resumedSickness:q.get("resumedSickness")==="yes"?true:q.get("resumedSickness")==="no"?false:undefined,
      combinedFund:q.get("combinedFund")==="yes"?true:q.get("combinedFund")==="no"?false:undefined,
      cit: value("citRate", 19),
      rate: value("ryczaltRate", 8.5),
      loss: value("loss"),
      advances: value("paid"),
      previous: q.get("previousIncome") ? value("previousIncome") : null,
    };
    s.paid[month - 1] = { social: value("socialPaid"), health: value("healthPaid"), fund: value("fundPaid") };
    const estimate = statement(book, s);
    if (estimate.total === null) throw new ApiError(422, estimate.issues[0]);
    return json({
      period,
      revenueNet: estimate.revenueNet,
      costsNet: estimate.costsNet,
      revenueYtd: estimate.revenueYtd,
      costsYtd: estimate.costsYtd,
      incomeTax: estimate.incomeTax,
      social: estimate.social,
      health: estimate.health,
      total: estimate.total,
      vatBalance: estimate.vatBalance,
      warnings: [...estimate.issues, ...estimate.warnings, "Prognoza miesięczna. Sprawdź wpłaty i okresy rozliczeń."],
      steps: estimate.steps,
    });
  } catch (e) {
    return handleApiError(e);
  }
}
