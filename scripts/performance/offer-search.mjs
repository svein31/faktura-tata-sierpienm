/** Synthetic in-memory search comparison. Does not connect to a real application or database. */
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
const require = createRequire(import.meta.url);
require("../register-ts.cjs");
const { indexContractors, filterOffers } = require("../../src/lib/offer-index.ts");
const buyers = Array.from({ length: 5000 }, (_, i) => ({ id: String(i), name: "Test " + i }));
const rows = buyers.map((b) => ({ contractorId: b.id, number: "Of/" + b.id, title: "Usługa", status: "sent" }));
const q = "test 49";
const old = () =>
  rows.filter((o) =>
    [o.number, o.title, buyers.find((c) => c.id === o.contractorId)?.name || ""]
      .join(" ")
      .toLowerCase()
      .includes(q),
  );
const next = () => filterOffers(rows, indexContractors(buyers), q, "all");
assert.deepEqual(old(), next());
function median(fn) {
  return Array.from({ length: 7 }, () => {
    const t = performance.now();
    fn();
    return performance.now() - t;
  })
    .sort((a, b) => a - b)[3]
    .toFixed(2);
}
console.log(
  "5000 offers and contractors, same result, median ms, original",
  median(old),
  "indexed including setup",
  median(next),
);
