"use client";

import {Voice} from "@/components/assistant/voice";
import * as React from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ClipboardPaste, Package, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { AnimatedCounter } from "@/components/ui/animated-counter";
import {
  lineGross as savedLineGross,
  lineNet as savedLineNet,
  lineVat as savedLineVat,
  vatRateLabel,
  vatRateBadgeClass,
  formatMoney,
  round2,
  invoiceTotals,
} from "@/lib/format";
import { VAT_RATES } from "@/lib/format";
import type { Currency, InvoiceLine, Product, VatRate } from "@/lib/types";
import { uid } from "@/lib/utils";
import { cn } from "@/lib/utils";
import { normalizeInvoiceLineAmounts, unitGrossFromNet, unitNetFromGross } from "@/lib/invoice-input";
import { parseInvoiceSpreadsheet } from "@/lib/invoice-spreadsheet";

import { Dialog } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/input";

const lineNet = (line: InvoiceLine) => savedLineNet(normalizeInvoiceLineAmounts(line));
const lineVat = (line: InvoiceLine) => savedLineVat(normalizeInvoiceLineAmounts(line));
const lineGross = (line: InvoiceLine) => savedLineGross(normalizeInvoiceLineAmounts(line));

export function newLine(): InvoiceLine {
  return { id: uid("l"), name: "", quantity: 1, unit: "szt.", netPrice: 0, vatRate: "23" };
}

export function LineItemsEditor({
  lines,
  onChange,
  currency,
  products,
  disabled,
  correction = false,
  errors = {},
}: {
  lines: InvoiceLine[];
  onChange: (lines: InvoiceLine[]) => void;
  currency: Currency;
  products: Product[];
  disabled?: boolean;
  correction?: boolean;
  errors?: Record<string,string>;
}) {
  const [pasteModalOpen, setPasteModalOpen] = React.useState(false);
  const [pastedText, setPastedText] = React.useState("");
  const [editingPrice, setEditingPrice] = React.useState<{ id: string; field: "net" | "gross"; raw: string } | null>(null);
  const pasted = React.useMemo(() => {
    try { return { lines: parseInvoiceSpreadsheet(pastedText, correction), error: "" }; }
    catch (error) { return { lines: [] as InvoiceLine[], error: error instanceof Error ? error.message : "Sprawdź arkusz." }; }
  }, [pastedText, correction]);
  const pasteCanAppend = pasted.lines.length > 0 && pasted.lines.length + lines.filter(line => line.name.trim()).length <= 200;
  const freshPastedLines = () => pasted.lines.map(line => ({ ...line, id: uid("l") }));
  const update = (id: string, patch: Partial<InvoiceLine>) =>
    onChange(lines.map((l) => (l.id === id ? { ...l, ...patch } : l)));

  const handleNetInput = (item: InvoiceLine, raw: string) => {
    setEditingPrice({ id: item.id, field: "net", raw });
    const parsed = raw.trim() === "" ? 0 : Number(raw.replace(",", "."));
    if (Number.isFinite(parsed)) update(item.id, { netPrice: round2(parsed) });
  };

  const handleGrossInput = (item: InvoiceLine, raw: string) => {
    setEditingPrice({ id: item.id, field: "gross", raw });
    const parsed = raw.trim() === "" ? 0 : Number(raw.replace(",", "."));
    if (Number.isFinite(parsed)) update(item.id, { netPrice: unitNetFromGross(parsed, item.vatRate) });
  };

  const handleVatChange = (item: InvoiceLine, nextRate: VatRate) => {
    setEditingPrice(curr => (curr?.id === item.id ? null : curr));
    update(item.id, { vatRate: nextRate });
  };

  const clearEditingFor = (id: string) =>
    setEditingPrice(curr => (curr?.id === id ? null : curr));

  const applyProduct = (id: string, productId: string) => {
    const p = products.find((x) => x.id === productId);
    if (!p) return;
    clearEditingFor(id);
    onChange(
      lines.map((l) =>
        l.id === id
          ? { ...l, name: p.name, unit: p.unit, netPrice: p.netPrice, vatRate: p.vatRate }
          : l
      )
    );
  };

  const totals = invoiceTotals({ lines: lines.map(normalizeInvoiceLineAmounts) });

  // VAT grouped summary — only include rates that have lines
  const vatGroups = Object.entries(totals.vatByRate)
    .filter(([, vat]) => lines.some((l) => l.vatRate === (Object.entries(totals.vatByRate).find(([r, v]) => v === vat)?.[0] ?? "")))
    .sort(([a], [b]) => {
      const order: Record<string, number> = { "23": 0, "8": 1, "5": 2, "0": 3, zw: 4, np: 5, oo: 6 };
      return (order[a] ?? 9) - (order[b] ?? 9);
    });
  void vatGroups;

  // Actually compute per-rate net totals
  const netByRate: Partial<Record<VatRate, number>> = {};
  for (const line of lines) {
    netByRate[line.vatRate] = round2((netByRate[line.vatRate] ?? 0) + lineNet(line));
  }

  return (
    <div className="space-y-4 invoice-line-editor">
      <div className="space-y-3 invoice-line-cards" data-mobile-line-editor>
        {lines.map((item, index) => {
          const displayedNet = editingPrice?.id === item.id && editingPrice.field === "net"
            ? editingPrice.raw
            : item.netPrice;
          const displayedGross = editingPrice?.id === item.id && editingPrice.field === "gross"
            ? editingPrice.raw
            : unitGrossFromNet(item.netPrice, item.vatRate);
          return (
            <div key={item.id} className="min-w-0 space-y-3 rounded-xl border bg-card p-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">Pozycja {index + 1}</h3>
                <Button type="button" size="icon" variant="ghost" aria-label={"Usuń pozycję " + (index + 1)} disabled={disabled} onClick={() => onChange(lines.filter(other => other.id !== item.id))}><Trash2 className="h-4 w-4" /></Button>
              </div>
              <label className="block space-y-1 text-xs font-medium">Nazwa towaru / usługi
                <Textarea aria-label={"Nazwa pozycji " + (index + 1)} data-invoice-field={`lines.${index}.name`} aria-invalid={Boolean(errors[`lines.${index}.name`])} aria-describedby={errors[`lines.${index}.name`] ? `invoice-line-mobile-${index}-name-error` : undefined} value={item.name} disabled={disabled} onChange={event => update(item.id, {name:event.target.value})} rows={2} />{errors[`lines.${index}.name`] && <span id={`invoice-line-mobile-${index}-name-error`} className="block text-xs text-destructive">{errors[`lines.${index}.name`]}</span>}
              </label>
              {products.length > 0 && <Select aria-label={"Produkt z katalogu dla pozycji " + (index + 1)} value="" disabled={disabled} onChange={event => event.target.value && applyProduct(item.id, event.target.value)}><option value="">Wstaw z katalogu…</option>{products.map(product => <option key={product.id} value={product.id}>{product.name}</option>)}</Select>}
              <div className="grid grid-cols-2 gap-3">
                <label className="min-w-0 space-y-1 text-xs font-medium">Ilość<Input aria-label={"Ilość pozycji " + (index + 1)} data-invoice-field={`lines.${index}.quantity`} aria-invalid={Boolean(errors[`lines.${index}.quantity`])} aria-describedby={errors[`lines.${index}.quantity`] ? `invoice-line-mobile-${index}-quantity-error` : undefined} type="number" inputMode="decimal" min={correction ? undefined : 0} step="any" value={item.quantity} disabled={disabled} onChange={event => update(item.id, {quantity:Number(event.target.value) || 0})} />{errors[`lines.${index}.quantity`] && <span id={`invoice-line-mobile-${index}-quantity-error`} className="block text-xs text-destructive">{errors[`lines.${index}.quantity`]}</span>}</label>
                <label className="min-w-0 space-y-1 text-xs font-medium">Jednostka<Input aria-label={"Jednostka pozycji " + (index + 1)} value={item.unit} disabled={disabled} onChange={event => update(item.id, {unit:event.target.value})} /></label>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="min-w-0 space-y-1 text-xs font-medium">Cena netto<Input aria-label={"Cena netto pozycji " + (index + 1)} data-invoice-field={`lines.${index}.netPrice`} aria-invalid={Boolean(errors[`lines.${index}.netPrice`])} aria-describedby={errors[`lines.${index}.netPrice`] ? `invoice-line-mobile-${index}-netPrice-error` : undefined} type="number" inputMode="decimal" min="0" step="0.01" value={displayedNet} disabled={disabled} onChange={event => handleNetInput(item, event.target.value)} onBlur={() => clearEditingFor(item.id)} />{errors[`lines.${index}.netPrice`] && <span id={`invoice-line-mobile-${index}-netPrice-error`} className="block text-xs text-destructive">{errors[`lines.${index}.netPrice`]}</span>}</label>
                <label className="min-w-0 space-y-1 text-xs font-medium">Cena brutto<Input aria-label={"Cena brutto pozycji " + (index + 1)} data-invoice-field={`lines.${index}.grossPrice`} type="number" inputMode="decimal" min="0" step="0.01" value={displayedGross} disabled={disabled} onChange={event => handleGrossInput(item, event.target.value)} onBlur={() => clearEditingFor(item.id)} /></label>
                <label className="min-w-0 space-y-1 text-xs font-medium">Stawka VAT<Select aria-label={"VAT pozycji " + (index + 1)} value={item.vatRate} disabled={disabled} onChange={event => handleVatChange(item, event.target.value as VatRate)}>{VAT_RATES.map(rate => <option key={rate} value={rate}>{vatRateLabel(rate)}</option>)}</Select></label>
              </div>
              <dl className="grid grid-cols-1 gap-1 break-words border-t pt-3 text-xs">
                <div className="flex flex-wrap justify-between gap-1"><dt>Netto</dt><dd>{formatMoney(lineNet(item),currency)}</dd></div>
                <div className="flex flex-wrap justify-between gap-1"><dt>VAT</dt><dd>{formatMoney(lineVat(item),currency)}</dd></div>
                <div className="flex flex-wrap justify-between gap-1 font-semibold"><dt>Brutto</dt><dd>{formatMoney(lineGross(item),currency)}</dd></div>
              </dl>
            </div>
          );
        })}
      </div>

      {/* ── Tabela pozycji ── */}
      <div className="invoice-line-table overflow-x-auto rounded-xl border border-border/60 bg-card shadow-sm">
        <table className="w-full min-w-[1040px] table-fixed text-[13px]">
          <colgroup>
            <col className="w-9" />
            <col />
            <col className="w-20" />
            <col className="w-20" />
            <col className="w-28" />
            <col className="w-28" />
            <col className="w-20" />
            <col className="w-28" />
            <col className="w-24" />
            <col className="w-28" />
            <col className="w-9" />
          </colgroup>
          <thead>
            <tr className="border-b border-border/60 bg-muted/30 text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              <th className="px-3 py-2.5 w-9">#</th>
              <th className="px-2 py-2.5">Produkt / usługa</th>
              <th className="px-2 py-2.5 text-right">Ilość</th>
              <th className="px-2 py-2.5 w-16">J.m.</th>
              <th className="px-2 py-2.5 text-right">Cena netto</th>
              <th className="px-2 py-2.5 text-right">Cena brutto</th>
              <th className="px-2 py-2.5 w-20 text-center">VAT</th>
              <th className="px-2 py-2.5 w-28 text-right">Wart. netto</th>
              <th className="px-2 py-2.5 w-24 text-right">Kwota VAT</th>
              <th className="px-2 py-2.5 w-28 text-right">Brutto</th>
              <th className="px-2 py-2.5 w-9" />
            </tr>
          </thead>
          <tbody>
            {lines.length === 0 && (
              <tr>
                <td colSpan={11} className="px-4 py-10 text-center">
                  <div className="flex flex-col items-center gap-2 text-muted-foreground">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-muted/50">
                      <Package className="h-5 w-5 opacity-50" />
                    </div>
                    <p className="text-[12.5px]">Brak pozycji — dodaj pierwszą pozycję faktury.</p>
                  </div>
                </td>
              </tr>
            )}
            <AnimatePresence initial={false}>
              {lines.map((line, i) => {
                const net = lineNet(line);
                const vat = lineVat(line);
                const gross = lineGross(line);
                const displayedNet = editingPrice?.id === line.id && editingPrice.field === "net"
                  ? editingPrice.raw
                  : line.netPrice;
                const displayedGross = editingPrice?.id === line.id && editingPrice.field === "gross"
                  ? editingPrice.raw
                  : unitGrossFromNet(line.netPrice, line.vatRate);
                return (
                  <motion.tr
                    key={line.id}
                    layout="position"
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.15 } }}
                    transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                    className="border-b border-border/40 last:border-0 hover:bg-muted/20 transition-colors"
                  >
                    {/* # */}
                    <td className="px-3 py-2 text-center text-[11px] text-muted-foreground font-medium">
                      {i + 1}
                    </td>

                    {/* Nazwa */}
                    <td className="px-2 py-1.5">
                      <div className="flex flex-col gap-1">
                        <Input data-invoice-field={`lines.${i}.name`} aria-invalid={Boolean(errors[`lines.${i}.name`])} aria-describedby={errors[`lines.${i}.name`] ? `invoice-line-table-${i}-name-error` : undefined}
                          value={line.name}
                          onChange={(e) => update(line.id, { name: e.target.value })}
                          placeholder="Nazwa towaru / usługi"
                          disabled={disabled}
                          className="h-8 text-[12.5px]"
                        />{errors[`lines.${i}.name`] && <span id={`invoice-line-table-${i}-name-error`} className="block text-xs text-destructive">{errors[`lines.${i}.name`]}</span>}
                        {products.length > 0 && (
                          <div className="relative">
                            <Select
                              value=""
                              onChange={(e) => e.target.value && applyProduct(line.id, e.target.value)}
                              disabled={disabled}
                              className="h-6 w-full cursor-pointer rounded-md border border-dashed border-border/70 bg-transparent pl-2 pr-6 text-[11px] text-muted-foreground hover:border-primary/50 hover:text-foreground focus:outline-none appearance-none"
                              aria-label="Wstaw z katalogu"
                            >
                              <option value="">↳ wstaw z katalogu…</option>
                              {products.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name} — {formatMoney(p.netPrice, currency)} / {p.unit}
                                </option>
                              ))}
                            </Select>
                          </div>
                        )}
                      </div>
                    </td>

                    {/* Ilość */}
                    <td className="px-2 py-1.5">
                      <Input data-invoice-field={`lines.${i}.quantity`} aria-invalid={Boolean(errors[`lines.${i}.quantity`])} aria-describedby={errors[`lines.${i}.quantity`] ? `invoice-line-table-${i}-quantity-error` : undefined}
                        aria-label="Ilość pozycji"
                        type="number"
                        min={correction ? undefined : 0}
                        step="any"
                        value={line.quantity}
                        onChange={(e) => update(line.id, { quantity: Number(e.target.value) || 0 })}
                        disabled={disabled}
                        className="h-8 w-full text-right text-[13px] tabular-nums"
                      />{errors[`lines.${i}.quantity`] && <span id={`invoice-line-table-${i}-quantity-error`} className="block text-xs text-destructive">{errors[`lines.${i}.quantity`]}</span>}
                    </td>

                    {/* J.m. */}
                    <td className="px-2 py-1.5">
                      <Input
                        value={line.unit}
                        onChange={(e) => update(line.id, { unit: e.target.value })}
                        disabled={disabled}
                        className="h-8 text-[12.5px]"
                      />
                    </td>

                    {/* Cena netto */}
                    <td className="px-2 py-1.5">
                      <Input data-invoice-field={`lines.${i}.netPrice`} aria-invalid={Boolean(errors[`lines.${i}.netPrice`])} aria-describedby={errors[`lines.${i}.netPrice`] ? `invoice-line-table-${i}-netPrice-error` : undefined}
                        aria-label={"Cena netto pozycji " + (i + 1)}
                        type="number"
                        min={0}
                        step="0.01"
                        value={displayedNet}
                        onChange={(e) => handleNetInput(line, e.target.value)}
                        onBlur={() => clearEditingFor(line.id)}
                        disabled={disabled}
                        className="h-8 text-right text-[12.5px] tabular-nums"
                      />{errors[`lines.${i}.netPrice`] && <span id={`invoice-line-table-${i}-netPrice-error`} className="block text-xs text-destructive">{errors[`lines.${i}.netPrice`]}</span>}
                    </td>

                    {/* Cena brutto */}
                    <td className="px-2 py-1.5">
                      <Input data-invoice-field={`lines.${i}.grossPrice`}
                        aria-label={"Cena brutto pozycji " + (i + 1)}
                        type="number"
                        min={0}
                        step="0.01"
                        value={displayedGross}
                        onChange={(e) => handleGrossInput(line, e.target.value)}
                        onBlur={() => clearEditingFor(line.id)}
                        disabled={disabled}
                        className="h-8 text-right text-[12.5px] tabular-nums"
                      />
                    </td>

                    {/* Stawka VAT */}
                    <td className="px-2 py-1.5">
                      <div className="flex flex-col items-center gap-1">
                        <Select
                          value={line.vatRate}
                          onChange={(e) => handleVatChange(line, e.target.value as VatRate)}
                          disabled={disabled}
                          className="h-8 text-center text-[12px]"
                        >
                          {VAT_RATES.map((r) => (
                            <option key={r} value={r}>
                              {vatRateLabel(r)}
                            </option>
                          ))}
                        </Select>
                        <span
                          className={cn(
                            "inline-flex items-center rounded-full px-1.5 py-0.5 text-[9.5px] font-semibold ring-1 ring-inset",
                            vatRateBadgeClass(line.vatRate)
                          )}
                        >
                          {vatRateLabel(line.vatRate)}
                        </span>
                      </div>
                    </td>

                    {/* Wartość netto */}
                    <td className="px-2 py-1.5 text-right tabular-nums text-[12.5px] font-medium text-foreground">
                      {formatMoney(net, currency)}
                    </td>

                    {/* Kwota VAT */}
                    <td className="px-2 py-1.5 text-right tabular-nums text-[12px] text-muted-foreground">
                      {vat !== 0 ? formatMoney(vat, currency) : (
                        <span className="text-[11px] font-medium text-muted-foreground">—</span>
                      )}
                    </td>

                    {/* Brutto */}
                    <td className="px-2 py-1.5 text-right tabular-nums text-[13px] font-bold text-foreground">
                      {formatMoney(gross, currency)}
                    </td>

                    {/* Usuń */}
                    <td className="px-2 py-1.5 text-center">
                      <button
                        onClick={() => onChange(lines.filter((x) => x.id !== line.id))}
                        disabled={disabled}
                        className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-40"
                        aria-label="Usuń pozycję"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </motion.tr>
                );
              })}
            </AnimatePresence>
          </tbody>
        </table>
      </div>

      {/* ── Przycisk dodania + wklejania z arkusza + podsumowanie ogólne ── */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => onChange([...lines, newLine()])}
            disabled={disabled}
            className="rounded-xl gap-1.5"
          >
            <Plus className="h-3.5 w-3.5" /> Dodaj pozycję
          </Button>
          {!correction && currency==="PLN" && <Voice disabled={disabled} add={item=>{
            const blank=lines.length===1&&!lines[0].name&&!lines[0].netPrice&&lines[0].quantity===1&&lines[0].settlementNet==null&&lines[0].settlementVat==null
            onChange([...(blank?[]:lines),{...newLine(),...item}])
          }}/>}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setPasteModalOpen(true)}
            disabled={disabled}
            className="rounded-xl gap-1.5 text-xs text-muted-foreground hover:text-foreground"
            title="Wklej wiele pozycji skopiowanych z arkusza Excel / Google Sheets"
          >
            <ClipboardPaste aria-hidden="true" className="h-4 w-4" /> Wklej z arkusza / CSV
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-[13px]">
          <span className="text-muted-foreground">
            Netto:{" "}
            <AnimatedCounter
              value={totals.net}
              format={(val) => formatMoney(val, currency)}
              className="font-semibold tabular-nums text-foreground"
            />
          </span>
          <span className="text-muted-foreground">
            VAT:{" "}
            <AnimatedCounter
              value={totals.vat}
              format={(val) => formatMoney(val, currency)}
              className="font-semibold tabular-nums text-foreground"
            />
          </span>
          <span className="text-muted-foreground">
            Brutto:{" "}
            <AnimatedCounter
              value={totals.gross}
              format={(val) => formatMoney(val, currency)}
              className="text-[14px] font-bold tabular-nums text-foreground"
            />
          </span>
        </div>
      </div>

      {/* ── Tabela podsumowania VAT (wg stawek) ── */}
      {lines.length > 0 && (
        <div className="rounded-xl border border-border/60 bg-muted/20 overflow-x-auto" role="region" aria-label="Podsumowanie VAT według stawek" tabIndex={0}>
          <div className="px-4 py-2 border-b border-border/40 bg-muted/30">
            <p className="text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">
              Podsumowanie VAT wg stawek
            </p>
          </div>
          <table className="w-full min-w-[500px] text-[12.5px]">
            <thead>
              <tr className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground border-b border-border/30">
                <th className="px-4 py-2 text-left">Stawka VAT</th>
                <th className="px-4 py-2 text-right">Wartość netto</th>
                <th className="px-4 py-2 text-right">Kwota VAT</th>
                <th className="px-4 py-2 text-right">Wartość brutto</th>
              </tr>
            </thead>
            <tbody>
              {(Object.entries(netByRate) as [VatRate, number][]).map(([rate, net]) => {
                const vatAmount = totals.vatByRate[rate] ?? 0;
                const gross = round2(net + vatAmount);
                return (
                  <tr key={rate} className="border-b border-border/20 last:border-0">
                    <td className="px-4 py-2">
                      <span
                        className={cn(
                          "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset",
                          vatRateBadgeClass(rate)
                        )}
                      >
                        {vatRateLabel(rate)}
                      </span>
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums text-foreground">{formatMoney(net, currency)}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-muted-foreground">
                      {vatAmount !== 0 ? formatMoney(vatAmount, currency) : "—"}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums font-semibold text-foreground">{formatMoney(gross, currency)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-border/60 bg-muted/30 font-bold">
                <td className="px-4 py-2.5 text-[11.5px] font-bold text-foreground">RAZEM</td>
                <td className="px-4 py-2.5 text-right tabular-nums text-foreground">
                  <AnimatedCounter value={totals.net} format={(val) => formatMoney(val, currency)} />
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums text-foreground">
                  <AnimatedCounter value={totals.vat} format={(val) => formatMoney(val, currency)} />
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums text-[14px] text-primary">
                  <AnimatedCounter value={totals.gross} format={(val) => formatMoney(val, currency)} />
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {/* ── Modal wklejania z arkusza / CSV ── */}
      <Dialog
        open={pasteModalOpen}
        onClose={() => {
          setPasteModalOpen(false);
          setPastedText("");
        }}
        title="Wklej pozycje z arkusza (Excel / Google Sheets / CSV)"
        description="Zaznacz i skopiuj wiersze w swoim arkuszu kalkulacyjnym (np. Ctrl+C), a następnie wklej je poniżej."
        size="lg"
        footer={
          <div className="flex items-center justify-between w-full gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setPasteModalOpen(false);
                setPastedText("");
              }}
            >
              Anuluj
            </Button>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={!pasteCanAppend}
                onClick={() => {
                  const parsed = freshPastedLines();
                  if (parsed.length > 0) {
                    onChange([...lines.filter((l) => l.name.trim()), ...parsed]);
                    setPasteModalOpen(false);
                    setPastedText("");
                  }
                }}
              >
                Dodaj na końcu ({pasted.lines.length})
              </Button>
              <Button
                size="sm"
                disabled={!pasted.lines.length}
                onClick={() => {
                  const parsed = freshPastedLines();
                  if (parsed.length > 0) {
                    onChange(parsed);
                    setPasteModalOpen(false);
                    setPastedText("");
                  }
                }}
              >
                Zastąp wszystkie pozycje ({pasted.lines.length})
              </Button>
            </div>
          </div>
        }
      >
        <div className="space-y-3 py-2">
          {pasted.error && <p role="alert" className="text-sm text-destructive">{pasted.error}</p>}
          {!pasted.error && pasted.lines.length > 0 && !pasteCanAppend && <p role="alert" className="text-sm text-destructive">Dodanie tych wierszy przekroczy 200 pozycji. Możesz zastąpić pozycje.</p>}
          <div className="rounded-lg bg-muted/40 p-3 text-[12px] text-muted-foreground space-y-1">
            <p className="font-semibold text-foreground">Obsługiwany układ kolumn w wierszu:</p>
            <ul className="list-disc list-inside space-y-0.5">
              <li><b>Nazwa</b> &nbsp;|&nbsp; <b>Ilość</b> &nbsp;|&nbsp; <b>Cena netto</b></li>
              <li><b>Nazwa</b> &nbsp;|&nbsp; <b>Ilość</b> &nbsp;|&nbsp; <b>J.m.</b> (np. szt., godz.) &nbsp;|&nbsp; <b>Cena netto</b> &nbsp;|&nbsp; <b>VAT</b> (np. 23%, zw)</li>
            </ul>
            <p className="text-[11px] pt-1">Możesz wklejać bezpośrednio ze schowka (Ctrl+V) – nagłówki kolumn zostaną automatycznie pominięte.</p>
          </div>

          <Textarea
            value={pastedText}
            onChange={(e) => setPastedText(e.target.value)}
            placeholder="Wklej tutaj wiersze (Ctrl+V)..."
            rows={8}
            className="font-mono text-xs"
          />

          {pastedText.trim() && (
            <div className="text-xs text-muted-foreground">
              Rozpoznano pozycji do zaimportowania:{" "}
              <b className="text-foreground">{pasted.lines.length}</b>
            </div>
          )}
        </div>
      </Dialog>
    </div>
  );
}
