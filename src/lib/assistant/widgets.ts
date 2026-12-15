export const widgets = ["Skróty", "Przychody", "Asystent", "Do załatwienia", "Ostatnie dokumenty", "KSeF"];
export type Panels = { order: string[]; off: string[]; wide: string[] };
export function normalizePanels(value?: Panels): Panels {
  const valid = (list?: string[]) =>
    Array.isArray(list) ? Array.from(new Set(list.filter((name) => widgets.includes(name)))) : [];
  const order = valid(value?.order);
  return {
    order: [...order, ...widgets.filter((name) => !order.includes(name))],
    off: valid(value?.off).filter((name) => name !== "Do załatwienia"),
    wide: valid(value?.wide ?? ["Skróty"]),
  };
}
export function movePanel(order: string[], name: string, index: number) {
  if (!order.includes(name) || index < 0 || index >= order.length) return order;
  const next = order.filter((x) => x !== name);
  next.splice(index, 0, name);
  return next;
}
