import type { InvoiceLine } from "@/lib/types";
export type Proposal = {
  id: string;
  companyId: string;
  contractorId: string;
  buyer: string;
  buyerNip: string;
  openedAt?: string;
  lines: Pick<InvoiceLine, "id" | "name" | "quantity" | "unit" | "netPrice" | "vatRate">[];
  createdAt: string;
  term: number;
  net: number;
  vat: number;
  gross: number;
};
export type Connection = {
  id: string;
  provider: string;
  drafts: boolean;
  active: boolean;
  expiresAt: string;
  lastUsed: string | null;
  companies: string[];
  proposals: Proposal[];
};
