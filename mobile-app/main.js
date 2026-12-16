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
import { line } from "./quote.js";
const form = document.querySelector("#estimate"),
  list = document.querySelector("#list");
const note = document.querySelector("#note");
const items = [];
const currency = (cents) => (cents / 100).toLocaleString("pl-PL", { style: "currency", currency: "PLN" });
function render() {
  list.replaceChildren();
  let gross = 0,
    net = 0;
  for (const [index, row] of items.entries()) {
    gross += row.gross;
    net += row.net;
    const item = document.createElement("article");
    const source = document.createElement("p");
    source.textContent = row.text;
    const amount = document.createElement("strong");
    amount.textContent = currency(row.gross);
    const copy = document.createElement("button");
    copy.textContent = "Kopiuj pozycję";
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(row.text);
        note.textContent = "Wklej tekst w polu „Podyktuj” w formularzu faktury.";
      } catch {
        const range = document.createRange();
        range.selectNodeContents(source);
        const selection = getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        note.textContent = "Skopiuj zaznaczoną pozycję ręcznie.";
      }
    };
    const remove = document.createElement("button");
    remove.textContent = "Usuń";
    remove.onclick = () => {
      items.splice(index, 1);
      note.textContent = "Usunięto pozycję.";
      render();
    };
    item.append(source, amount, copy, remove);
    list.append(item);
  }
  document.querySelector("#summary").textContent = items.length
    ? "Brutto " + currency(gross) + " · Netto " + currency(net) + " · VAT " + currency(gross - net)
    : "";
}
form.onsubmit = (e) => {
  e.preventDefault();
  const values = new FormData(form);
  const row = line(...["name", "qty", "price", "vat", "unit"].map((k) => String(values.get(k))));
  if (!row || items.length >= 50) {
    note.textContent = "Sprawdź nazwę, ilość i cenę. Maksymalnie 50 pozycji.";
    return;
  }
  items.push(row);
  form.reset();
  note.textContent = "Dodano pozycję.";
  render();
};
const online = () => {
  document.querySelector("#network").textContent = navigator.onLine ? "Online" : "Offline · wycena działa";
};
online();
window.addEventListener("online", online);
window.addEventListener("offline", online);
