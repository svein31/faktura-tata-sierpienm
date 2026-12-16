import { normalizeNip, isValidNipFormat } from "../validation";
export const categories = [
  "biuro",
  "sprzęt",
  "paliwo",
  "oprogramowanie",
  "marketing",
  "usługi",
  "podatki",
  "inne",
];
export function supplier(name: string, nip: string) {
  const key = normalizeNip(nip.trim().toUpperCase().replace(/^PL/, ""));
  if (key) return isValidNipFormat(key) && !/^([0-9])\1+$/.test(key) ? "nip:" + key : "";
  const normalized = name.trim().toLowerCase().normalize("NFC").replace(/\s+/gu, " ");
  return normalized.length >= 3 && normalized.length <= 160 ? "name:" + normalized : "";
}
