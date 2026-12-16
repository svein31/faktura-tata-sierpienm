export function line(name, qty, price, vat, unit) {
  const text = name.trim();
  if (
    !text ||
    text.length > 140 ||
    /[\r\n]/.test(text) ||
    /\bbrutto\b/i.test(text) ||
    !/^\d{1,4}([.,]\d{1,3})?$/.test(qty) ||
    !/^\d{1,6}([.,]\d{1,2})?$/.test(price) ||
    !["23", "8", "5", "0"].includes(vat) ||
    !["h", "szt."].includes(unit)
  )
    return;
  const count = Math.round(Number(qty.replace(",", ".")) * 1000);
  const cents = Math.round(Number(price.replace(",", ".")) * 100);
  const net = Math.floor((count * cents + 500) / 1000);
  if (net <= 0) return;
  const tax = Math.floor((net * Number(vat) + 50) / 100);
  return {
    text: text + " " + qty + " " + unit + " po " + price + " zł netto VAT " + vat + "%",
    net,
    tax,
    gross: net + tax,
  };
}
