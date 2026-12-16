export const styles = [
  { name: "Klasyczny", layout: "classic", accentColor: "#1e70fa" },
  { name: "Kompaktowy", layout: "compact", accentColor: "#334155" },
  { name: "Granatowy pasek", layout: "band", accentColor: "#1e3a8a" },
  { name: "Zielona ramka", layout: "frame", accentColor: "#047857" },
] as const;
export function personalMessage(
  template: string,
  signature: string,
  values: { numer: string; firma: string; termin: string },
) {
  const body = template.replace(/\{(numer|firma|termin)\}/g, (_, key: keyof typeof values) => values[key]);
  return [body.trim(), signature.trim()].filter(Boolean).join("\n\n");
}
