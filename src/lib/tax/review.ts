import { round2 } from "./money";
export function unusualAmounts(
  sales: number,
  tax: number,
  social: number,
  health: number,
  vat: number,
  paid: number,
) {
  const issues: string[] = [];
  const amounts = [sales, tax, social, health, vat, paid];
  if (amounts.some((n) => !Number.isFinite(n) || Math.abs(n) >= 100000000))
    issues.push(
      "Kwota co najmniej 100 mln zł lub poza zakresem. Sprawdź jednostkę, przecinek i walutę. Rozliczenie wymaga osobnej weryfikacji.",
    );
  if (sales >= 0 && tax > Math.max(1000, sales))
    issues.push("Podatek przekracza przychód od początku roku. Sprawdź kwoty i okres.");
  if (paid > Math.max(10000, sales) && sales >= 0)
    issues.push("Suma wpłat przekracza przychód. Sprawdź, czy wpłaty nie zostały zdublowane.");
  return issues;
}
export function compareDra(expected: number[], values: string[]) {
  if (values.every((v) => !v.trim())) return null;
  if (values.length !== expected.length || values.some((v) => !/^\d{1,9}([,.]\d{1,2})?$/.test(v.trim())))
    return "Wypełnij wszystkie trzy kwoty w złotych, także zera.";
  const diffs = expected.map((n, i) => round2(Number(values[i].replace(",", ".")) - n));
  return (
    diffs
      .map((n, i) =>
        n
          ? ["Społeczne", "FP i FS", "Zdrowotna"][i] +
            " " +
            (n > 0 ? "+" : "") +
            n.toFixed(2).replace(".", ",") +
            " zł"
          : "",
      )
      .filter(Boolean)
      .join(" · ") || ""
  );
}
