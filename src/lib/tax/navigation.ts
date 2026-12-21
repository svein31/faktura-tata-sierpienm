import { isForecastPeriod } from "./constants";

// Rebuild just the allowed navigation state. Never copy a destination, personal
// identifiers, employment amounts or arbitrary query strings into the sign-in URL.
export function taxDestination(params: URLSearchParams) {
  const one = (key: string) => (params.getAll(key).length === 1 ? params.get(key) : null);
  if (one("ezus") === "podglad") return "/tax-estimate?ezus=podglad";
  const safe = new URLSearchParams();
  const month = one("month");
  const mode = one("mode");
  if (month && isForecastPeriod(month)) safe.set("month", month);
  if (mode && ["skala", "liniowy", "ryczalt", "cit"].includes(mode)) safe.set("mode", mode);
  if (mode !== "cit" && one("section") === "etat") safe.set("section", "etat");
  return "/tax-estimate" + (safe.size ? "?" + safe.toString() : "");
}
