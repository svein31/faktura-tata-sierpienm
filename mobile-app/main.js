import { Browser } from "@capacitor/browser";
import { CapacitorBarcodeScanner, CapacitorBarcodeScannerTypeHint } from "@capacitor/barcode-scanner";
import { captureLink } from "./validate.js";
const origin = "https://fakturaprosto.pl";
const msg = document.querySelector("#message");
async function open(url) {
  if (!navigator.onLine) {
    msg.textContent = "Brak internetu. Spróbuj ponownie po połączeniu.";
    return;
  }
  try {
    await Browser.open({ url });
  } catch {
    msg.textContent = "Nie udało się otworzyć aplikacji.";
  }
}
for (const btn of document.querySelectorAll("[data-path]")) btn.onclick = () => open(origin + btn.dataset.path);
const scan = document.querySelector("#scan");
scan.onclick = async () => {
  msg.textContent = "";
  scan.disabled = true;
  try {
    const result = await CapacitorBarcodeScanner.scanBarcode({
      hint: CapacitorBarcodeScannerTypeHint.QR_CODE,
      scanInstructions: "Zeskanuj kod ze skrzynki FakturaProsto",
    });
    const url = captureLink(result.ScanResult);
    if (!url) msg.textContent = "To nie jest kod przesyłania dokumentu z FakturaProsto.";
    else await open(url);
  } catch {
    msg.textContent = "Skanowanie przerwane. Sprawdź dostęp do aparatu.";
  } finally {
    scan.disabled = false;
  }
};
