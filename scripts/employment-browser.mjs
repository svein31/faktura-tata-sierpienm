import assert from "node:assert/strict";
import { expect } from "@playwright/test";

// Called only by the disposable loopback MongoDB/Next.js harness.
export async function checkEmployment({ page, errors, api, companyId, owner, other, db, password }) {
  const pagePath = "/tax-estimate?month=2026-11";
  const path = "/api/tax-estimate/employment";
  const report = "/api/tax-estimate?companyId=" + companyId + "&month=2026-11";
  const read = report + "&view=book";
  const period = "2026-11",
    job = { from: "2026-11-16", to: "", gross: 6100, basis: 6100 };
  const submit = (who, revision, status = 200, jobs = [job], id = companyId) =>
    api(who, path, { period, companyId: id, history: { jobs, payroll: [] }, revision }, status, "PUT");
  const panel = page.locator("#etat"),
    button = (name) => panel.getByRole("button", { name });
  await page.setViewportSize({ width: 320, height: 820 });
  const dest = pagePath + "&mode=skala&section=etat";
  const context = page.context();
  await context.clearCookies({ name: "auth_session" });
  await page.goto(dest + "&gross=6100");
  const loginUrl = new URL(page.url());
  assert.equal(loginUrl.pathname, "/login");
  assert.equal(loginUrl.searchParams.get("next"), dest);
  assert.ok(!loginUrl.href.includes("6100"));
  await context.addCookies([{ name: "auth_session", value: "expired", url: loginUrl.origin }]);
  await page.goto(dest);
  await expect(page).toHaveURL((url) => url.pathname === "/login" && url.searchParams.get("next") === dest);
  await page.locator("#email").fill(owner.email);
  await page.locator("#password").fill(password);
  await page.locator("form button[type=submit]").click();
  await expect(page.locator("#tax-period")).toHaveValue("2026-11");
  await expect(panel).toBeInViewport();
  await expect(panel).toBeFocused();
  await page.getByRole("button", { name: "Poprzedni miesiąc", exact: true }).click();
  await expect(page.locator("#tax-period")).toHaveValue("2026-10");
  await page.reload();
  await expect(page.locator("#tax-period")).toHaveValue("2026-10");
  await page.getByRole("button", { name: "Następny miesiąc", exact: true }).click();
  await expect(page.locator("#tax-period")).toHaveValue("2026-11");
  await page.getByRole("button", { name: "JDG i umowa o pracę", exact: true }).click();
  await expect(panel).toBeInViewport();
  console.log("PASS signed-out and expired session, login, restored month on reload and direct job shortcut");
  await button("Dodaj etat").click();
  await panel.getByLabel("Od dnia").fill(job.from);
  await panel.getByLabel(/Gwarantowane brutto/).fill("6100,00");
  await button("Podstawa równa brutto").click();
  await button("Dodaj okres").click();
  await panel.getByLabel("Od dnia").last().fill("2026-11-19");
  await panel
    .getByLabel(/Gwarantowane brutto/)
    .last()
    .fill("5000");
  await button("Podstawa równa brutto").last().click();
  await button("Zapisz historię").click();
  await expect(panel.getByRole("alert")).toContainText("nakładać");
  await button("Usuń okres").last().click();
  assert.ok(await panel.evaluate((n) => n.scrollWidth <= n.clientWidth + 1), "mobile panel fits");
  await button("Zapisz historię").click();
  await expect(panel).toContainText("Społeczne z JDG za 15 z 30 dni");
  await expect(panel).toContainText(/2\s?826,00/);
  await page.getByRole("button", { name: "ZUS DRA", exact: true }).click();
  await expect(page.locator("#tax-forms")).toContainText("przygotuj deklarację w ePłatniku");
  await page.reload();
  await expect(panel).toContainText("15 z 30 dni");
  await page.setViewportSize({ width: 1280, height: 940 });
  await button(/Historia etatu/).click();
  await panel.getByLabel("Od dnia").fill("2026-11-01");
  page.once("dialog", (d) => d.accept());
  await button("Zapisz historię").click();
  await expect(panel).toContainText("Brak obowiązkowych społecznych z JDG");
  await page.goto("/tax-estimate?month=2026-10");
  await expect(panel).toContainText("Bez etatu");
  await page.goto("/tax-estimate?month=2026-12");
  await expect(panel).toContainText("31 z 31 dni");
  await page.getByRole("button", { name: "PIT roczny", exact: true }).click();
  await expect(page.locator("#tax-forms")).toContainText("PIT-11");
  console.log("PASS mobile edit, validation, history, full and partial months, DRA and PIT guard");
  await submit(other, 2, 403);
  await submit(owner, 1, 409);
  await submit(owner, 2, 400, [job, job]);
  const saved = await api(owner, read);
  assert.equal(saved.employment.revision, 2);
  assert.equal(saved.employment.history.jobs[0].gross, 6100);
  const estimate = await api(owner, report);
  assert.equal(estimate.social, 0);
  assert.equal(estimate.health, 432.54);
  const own2 = await db.companyProfile.create({
    data: { companyName: "Druga firma", userId: owner.id, nip: "5250001003" },
  });
  const second = await api(owner, read.replace(companyId, own2.id));
  assert.equal(second.employment.history.jobs.length, 0);
  await db.companyMember.create({
    data: {
      companyId,
      userId: other.id,
      role: "accountant",
      canIssueInvoices: false,
      canExport: true,
      canRecordPayments: false,
    },
  });
  const asAccountant = await api(other, read);
  assert.equal(asAccountant.employment.history, undefined);
  assert.ok(!JSON.stringify(asAccountant.employment).includes("6100"));
  assert.equal(asAccountant.employment.covered, 30);
  await submit(other, 2, 403);
  await page.goto(pagePath + "&mode=ryczalt");
  await expect(page.getByText("Uzupełnij dane", { exact: true }).first()).toBeVisible();
  await button(/Historia etatu/).click();
  await panel.getByLabel(/Faktyczna podstawa/).fill("4806");
  await panel.getByLabel(/Przychód JDG za miesiąc/).fill("0");
  page.once("dialog", (d) => d.accept());
  await button("Zapisz historię").click();
  await expect(panel).toContainText("Zwolnienie ze zdrowotnej na ryczałcie");
  assert.equal((await api(owner, report + "&mode=ryczalt")).health, 0);
  await button(/Historia etatu/).click();
  await panel.getByLabel("Od dnia").fill("2026-11-02");
  await expect(panel.getByLabel(/Faktyczna podstawa/)).toHaveValue("");
  await button("Anuluj").click();
  console.log("PASS payroll confirmation, zero health, invalidation on changed dates");
  await submit(owner, 3, 200, []);
  assert.equal((await api(owner, report)).social, 1926.76);
  assert.deepEqual(errors, []);
  console.log("PASS owner-only, isolation, redaction, stale revision, API/UI parity and clearing");
}
