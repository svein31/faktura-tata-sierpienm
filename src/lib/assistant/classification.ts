type Entry = { contractorName: string; totalGross: number; currency: string; nip?: string | null };
function tokens(s: string) {
  return new Set(
    s
      .normalize("NFKC")
      .toLowerCase()
      .split(/[^\p{L}\d]+/u)
      .filter((w) => w.length > 1 && !["sa", "sp", "zoo", "oo"].includes(w)),
  );
}
// Weighted nearest neighbours. Require an unambiguous vote from previous reviewed expenses.
export function classify(input: Entry, examples: (Entry & { category: string })[]) {
  const source = tokens(input.contractorName);
  const nip = (s?: string | null) => (s || "").replace(/[^\d]/g, "");
  const candidates = examples
    .map((row) => {
      const match = nip(input.nip).length === 10 && nip(input.nip) === nip(row.nip);
      const names = tokens(row.contractorName);
      const intersection = [...source].filter((word) => names.has(word)).length;
      const similarity = intersection / Math.max(1, new Set([...source, ...names]).size);
      const amount =
        row.currency === input.currency && input.totalGross > 0 && row.totalGross > 0
          ? Math.min(input.totalGross, row.totalGross) / Math.max(row.totalGross, input.totalGross)
          : 0;
      return {
        category: row.category,
        score: input.nip && row.nip && !match ? 0 : (match ? 1 : similarity) * 0.8 + amount * 0.2,
      };
    })
    .filter((r) => r.score >= 0.78 && r.category)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
  if (candidates.length < 3) return null;
  const votes = new Map<string, number>();
  for (const row of candidates) votes.set(row.category, (votes.get(row.category) || 0) + row.score);
  const [category, weight] = [...votes].sort((a, b) => b[1] - a[1])[0];
  if (weight / candidates.reduce((n, r) => n + r.score, 0) < 0.8) return null;
  return { category, count: candidates.filter((r) => r.category === category).length, total: candidates.length };
}
