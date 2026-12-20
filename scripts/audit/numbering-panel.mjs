// A regular new invoice starts with its company controls folded. Validation,
// recovery or editing may already have exposed them.
export async function revealNumbering(page) {
  const panel = page.locator("details").filter({has: page.locator("#invoice-numberMode")}).last();
  await panel.waitFor({state:"visible"});
  if (!await panel.evaluate(el => el.open)) await panel.locator("summary").first().click();
  await page.locator("#invoice-numberMode").waitFor({state:"visible"});
}
