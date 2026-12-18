export function jpkConfirmation(pack: { year: string; payable: string | null }, live: boolean) {
  if (!live) return "TEST";
  return "WYŚLIJ JPK DO MF " + pack.year + (pack.payable === null ? " EWIDENCJA" : " " + pack.payable + " PLN");
}
