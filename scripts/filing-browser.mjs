import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { expect } from "@playwright/test";
export async function checkFilings({ page, errors, api, companyId, owner, other }) {
  const sheet = "/api/tax-estimate/income?year=2026&kind=PKPIR&companyId=" + companyId;
  const receipt = "/api/ksef/receipts";
  for (const path of [sheet, receipt+"?companyId="+companyId, "/api/assistant/customers?companyId="+companyId])
    await api(other, path, null, 403);
  const draft = {work:{rows:[],assets:[],start:"0",end:"0"},revision:0};
  await api(other, sheet, draft, 403, "PUT");
  assert.equal((await api(owner, sheet)).revision, 0);
  assert.equal((await api(owner, sheet, draft, 200, "PUT")).revision, 1);
  await api(owner, sheet, draft, 409, "PUT");
  assert.deepEqual((await api(owner, sheet)).work, draft.work);
  assert.equal((await api(owner, sheet.replace("PKPIR","EWP"))).revision, 0);
  assert.equal((await api(owner, receipt+"?companyId="+companyId)).interval, 0);
  await api(owner, receipt, {companyId,action:"schedule",interval:2,confirm:false}, 400);
  await api(owner, receipt, {companyId,action:"schedule",interval:0});
  await api(owner, receipt+"/process", {}, 401);
  const gateway = "/api/assistant/filings?companyId=" + companyId;
  const denied = await api(other, gateway, null, 403);
  assert.ok(!("setup" in denied) && !JSON.stringify(denied).includes(owner.id));
  await api(owner, gateway, { action: "send", live: true }, 403);
  const requests = [];
  page.on("request", (r) => requests.push([r.url(), r.postData()].join(" ")));
  const choose = (name) => page.getByRole("button", { name, exact: true });
  await page.goto("/tax-estimate?month=2026-05&mode=skala");
  await choose("ZUS DRA").click();
  const form = page.locator('form:has([name="pesel"])');
  await expect(form).toBeVisible({ timeout: 18000 });
  const submit = choose("Pobierz ZUS DRA XML");
  await expect(submit).toBeDisabled();
  for (const [name, v] of Object.entries({
    first: "Jan",
    last: "Testowy",
    birth: "1990-01-01",
    shortName: "LOKALNY TEST",
    regon: "123456785",
    title: "051000",
    pesel: "90010100000",
  }))
    await form.locator('[name="' + name + '"]').fill(v);
  const approval = form.locator('[name="confirm"]');
  await approval.check();
  await submit.click();
  await expect(form.getByRole("alert")).toContainText("PESEL");
  await expect(submit).toBeDisabled();
  await form.locator('[name="pesel"]').fill("90010100009");
  await approval.check();
  await page.setViewportSize({ width: 320, height: 780 });
  assert.ok(
    await form.evaluate((f) => f.scrollWidth <= f.clientWidth + 1 && f.getBoundingClientRect().right <= 320),
  );
  const [download] = await Promise.all([page.waitForEvent("download"), submit.click()]);
  assert.equal(download.suggestedFilename(), "ZUS-DRA-2026-05.xml");
  const xml = await readFile(await download.path(), "utf8");
  assert.match(xml, /<p3>90010100009<\/p3>/);
  assert.match(xml, /<p2>2026-05<\/p2>/);
  await expect(form.locator('[name="pesel"]')).toHaveValue("");
  assert.ok(!requests.some((r) => r.includes("9001010000") || r.includes("LOKALNY")));
  assert.ok(!(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]).includes("90010100009"))));
  await choose("PIT roczny").click();
  await expect(page.getByText(/Wybierz grudzień 2026/).first()).toBeVisible();
  await expect(form).toHaveCount(0);
  await page.getByText("Podpisane dokumenty i potwierdzenia MF").click();
  await choose("Otwórz bramkę MF").click();
  await expect(page.getByText(/Bramka dla tej firmy jest wyłączona/)).toBeVisible();
  await page.getByText("Konfiguracja dla właściciela firmy", { exact: true }).click();
  const setup = page.getByLabel("Konfiguracja bramki MF");
  await expect(setup).toBeVisible();
  assert.deepEqual(JSON.parse(await setup.innerText()), {
    [companyId]: { ownerId: owner.id, mode: "live", submit: false, jpkSubmit: false },
  });
  assert.ok(await setup.evaluate((el) => el.getBoundingClientRect().right <= 320));
  await expect(page.getByLabel("Podpisana deklaracja")).toHaveCount(0);
  await page.getByRole("link", { name: "JPK VAT", exact: true }).click();
  await expect(page).toHaveURL(/\/jpk\?month=2026-05/);
  await expect(choose("Rozlicz VAT")).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 940 });
  await page.clock.setFixedTime(new Date("2026-12-31T22:59:59Z"));
  await page.goto("/tax-estimate?month=2026-12&mode=skala");
  await choose("PIT roczny").click();
  await expect(page.getByText(/Uzgodnij ewidencję z prognozą i odśwież dane/)).toBeVisible();
  await expect(page.locator('[name="office"]')).toHaveCount(0);
  const { createRequire } = await import("node:module");
  const require = createRequire(import.meta.url);
  require("./register-ts.cjs");
  const { suggestions } = require("../src/lib/tax/income");
  const book = await api(owner, "/api/tax-estimate?month=2026-12&mode=skala&view=income&companyId=" + companyId);
  const rows = suggestions(book, "PKPIR").map(row => ({...row, accepted:true}));
  assert.equal(rows.length,2);
  assert.equal((await api(owner, sheet, {revision:1,work:{...draft.work,rows}}, 200, "PUT")).revision,2);
  await page.reload();
  await choose("PIT roczny").click();
  await expect(page.getByText(/Eksport XML będzie dostępny/)).toBeVisible();
  await expect(page.locator('[name="office"]')).toHaveCount(0);
  await page.clock.setFixedTime(new Date("2027-01-02T09:00:00Z"));
  await page.reload();
  await choose("PIT roczny").click();
  const pit = page.locator('form:has([name="office"])');
  await expect(pit).toBeVisible();
  for (const [k, v] of Object.entries({
    first: "Jan",
    last: "Testowy",
    birth: "1990-01-01",
    office: "0202",
    province: "MAZOWIECKIE",
    county: "Warszawa",
    municipality: "Warszawa",
    city: "Warszawa",
    postal: "00-001",
    house: "14",
  })) {
    await pit.locator('[name="' + k + '"]').fill(v);
  }
  for (const name of ["due", "paid"])
    for (let i = 0; i < 12; i++) await pit.locator('[name="' + name + i + '"]').fill("0");
  const consent = pit.locator('[name="confirm"]');
  await consent.check();
  const annual = choose("Pobierz PIT-36 XML");
  // A concurrent edit after the initial review must block export.
  await page.route(
    "**/api/tax-estimate?*",
    async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      await route.fulfill({ response, json: { ...json, scans: 3 } });
    },
    { times: 1 },
  );
  await annual.click();
  await expect(pit.getByRole("alert")).toContainText("zmieniły się");
  await expect(annual).toBeDisabled();
  await consent.check();
  const [file] = await Promise.all([page.waitForEvent("download"), annual.click()]);
  assert.equal(file.suggestedFilename(), "PIT-36-2026.xml");
  const report = await readFile(await file.path(), "utf8");
  assert.match(report, /<Zalacznik_PIT_B /);
  assert.match(report, /<P_87>1000.00<\/P_87>/);
  await expect(pit.locator('[name="last"]')).toHaveValue("");
  console.log(
    "PASS annual cut-off in Warsaw, stale data rejection, PIT-36 with PIT/B using actual isolated ledger",
  );
  await page.setViewportSize({ width: 320, height: 780 });
  await page.goto("/tax-estimate?month=2027-02&mode=skala");
  await expect(page.getByText("Prognozowana suma za 2027-02")).toBeVisible();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await page.getByText("Ile zostanie na koncie?").click();
  await page.getByLabel("Saldo konta (zł)").fill("2567,89");
  await expect(page.getByText(/^Zostanie /)).toBeVisible();
  await page.getByLabel("Inne wydatki do zapłaty (zł)").fill("300");
  await expect(page.getByText(/^Zabraknie /)).toBeVisible();
  assert.ok(!requests.some(r => r.includes("2567,89")));
  assert.ok(!(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]).includes("2567,89"))));
  page.once("dialog", dialog => dialog.dismiss());
  await choose("Poprzedni miesiąc").click();
  await expect(page.locator("#tax-period")).toHaveValue("2027-02");
  page.once("dialog", dialog => dialog.accept());
  await choose("Poprzedni miesiąc").click();
  await expect(page.getByText(/Uzupełnij dochód za grudzień/)).toBeVisible();
  await choose("Przejdź do deklaracji").click();
  await choose("ZUS DRA").click();
  await expect(page.getByText(/Eksport XML ZUS DRA za ten rok/)).toBeVisible();
  await choose("Poprzedni miesiąc").click();
  await expect(page.locator("#tax-period")).toHaveValue("2026-12");
  await page.goto("/tax-estimate?month=2027-02&mode=ryczalt");
  await expect(page.getByText("Brak podstawy GUS")).toBeVisible();
  await expect(page.getByText("Ile zostanie na koncie?")).toHaveCount(0);
  console.log("PASS tax year transition, unsaved edits, local preview, missing GUS and XML guards");
  assert.deepEqual(errors, []);
  console.log(
    "PASS DRA download, invalid PESEL, no personal fields in requests/storage, small screen, PIT, disabled MF and JPK",
  );
}
