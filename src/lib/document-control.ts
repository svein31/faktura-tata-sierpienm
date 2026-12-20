export function isTrainingDocument(doc: { ksef?: unknown }) {
  const k = doc.ksef as { environment?: unknown; environmentRecorded?: boolean } | null;
  // Older DTOs default to "demo" even when the source has no recorded environment.
  return k?.environmentRecorded !== false && (k?.environment === "test" || k?.environment === "demo");
}
export function normalizeKey(value?: string | null) {
  return (value || "").toUpperCase().replace(/[\s-]/g, "");
}
type Identity = { date: string; number: string; party: string; nip?: string | null; reference?: string | null };
export class CostIndex<T extends Identity> {
  private records = new Map<string, T>();
  add(doc: T) {
    const nip = normalizeKey(doc.nip).replace(/^PL(?=\d{10}$)/, ""),
      name = normalizeKey(doc.party),
      ref = normalizeKey(doc.reference),
      num = normalizeKey(doc.number);
    const prefix = JSON.stringify([doc.date.slice(0, 4), num]);
    const byName = prefix + "name/" + name,
      anonymous = prefix + "unknown/" + name;
    const keys = [
      ref && "ref/" + ref,
      num && nip && prefix + "nip/" + nip,
      num && name && (nip ? anonymous : byName),
    ].filter(Boolean);
    const match = keys.map((k) => this.records.get(k)).find(Boolean);
    if (num && name) keys.push(byName);
    if (!nip && num && name) keys.push(anonymous);
    for (const k of keys)
      if (!(nip && k === anonymous) && !this.records.has(k)) this.records.set(k, match || doc);
    return match;
  }
}

export function costOrder(ksef: boolean, accepted: boolean) {
  return (ksef ? 0 : 4) + (accepted ? 0 : 1);
}

export function costApproval(
  decisions: ReadonlyMap<string, { status: string; documentId: string | null; documentType: string | null }>,
) {
  return (
    id: string,
    reviewId: string | null,
    kind: string,
    approved: boolean,
    rejected = false,
  ): "rejected" | "pending" | "accepted" => {
    const decision = reviewId ? decisions.get(reviewId) : undefined;
    if (rejected || decision?.status === "rejected") return "rejected";
    if (
      reviewId &&
      (decision?.status !== "approved" || decision.documentId !== id || decision.documentType !== kind)
    )
      return "pending";
    return approved ? "accepted" : "pending";
  };
}
