import { ApiError, cleanStr } from "@/lib/api";
export type PrintConfig = {
  accentColor: string;
  footerText: string;
  signature?: string;
  message?: string;
  layout: "classic" | "compact" | "band" | "frame";
};
export const DEFAULT_PRINT_CONFIG: PrintConfig = {
  accentColor: "#1e70fa",
  footerText: "Dokument wygenerowany elektronicznie w systemie FakturaProsto.",
  layout: "classic",
};
export function printConfig(body: Record<string, unknown>): PrintConfig {
  const accentColor = cleanStr(body.accentColor, 7, "kolor"),
    footerText = cleanStr(body.footerText, 150, "stopka"),
    layout = body.layout;
  if (
    !/^#[0-9a-fA-F]{6}$/.test(accentColor) ||
    typeof layout !== "string" ||
    !["classic", "compact", "band", "frame"].includes(layout)
  )
    throw new ApiError(400, "Wybierz kolor HEX i układ z listy.");
  const signature = cleanStr(body.signature ?? "", 70, "podpis"),
    message = cleanStr(body.message ?? "", 1200, "wiadomość");
  if (/[\r\n]/.test(signature)) throw new ApiError(400, "Podpis musi zajmować jedną linię.");
  return {
    accentColor,
    footerText,
    ...(signature ? { signature } : {}),
    ...(message ? { message } : {}),
    layout: layout as PrintConfig["layout"],
  };
}
