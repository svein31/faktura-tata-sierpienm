export function indexContractors<T extends { id: string; name: string }>(buyers: T[]) {
  return new Map(buyers.map((b) => [b.id, b]));
}
export function filterOffers<
  T extends { number: string; title: string; contractorId?: string | null; status: string },
>(offers: T[], index: Map<string, { name: string }>, search: string, status: string) {
  const q = search.trim().toLowerCase();
  return offers.filter(
    (o) =>
      (status === "all" || o.status === status) &&
      (!q || [o.number, o.title, index.get(o.contractorId || "")?.name || ""].join(" ").toLowerCase().includes(q)),
  );
}
