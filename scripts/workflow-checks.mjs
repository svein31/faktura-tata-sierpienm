import assert from "node:assert/strict";
import { expect } from "@playwright/test";
export async function checkWorkflows({
  api,
  base,
  context,
  owner,
  other,
  companyId,
  company,
  password,
  page,
  db,
  errors,
}) {
  page.setDefaultTimeout(25000);
  const work = "/api/assistant/workspace?companyId=" + companyId;
  const draft = work + "&slot=draft";
  await api(other, work, null, 403);
  await api(other, draft, null, 403);
  await api(owner, draft, { version: null, data: "plaintext" }, 400);
  const entry = await api(owner, draft, { version: null, data: "v1." + "X".repeat(90) });
  await api(owner, draft, { version: null, data: "v1." + "Y".repeat(90) }, 409);
  await api(owner, draft, { version: entry.version, data: null });
  await api(owner, work, { version: null, data: { rules: [{ type: "not-allowed" }], history: [] } }, 400);
  console.log("PASS access constraints and conflicts");
  const login = async (pass, cookie = "") =>
    fetch(base + "/api/auth/login", {
      method: "POST",
      headers: { Origin: base, "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ email: owner.email, password: pass }),
    });
  assert.equal((await login("intentionally-wrong-51")).status, 401);
  const signed = await login(password);
  assert.equal(signed.status, 200);
  const marker = signed.headers
    .getSetCookie()
    .find((c) => c.startsWith("fp_device="))
    .split(";")[0];
  assert.equal((await login(password, marker)).status, 200);
  const activity = await api(owner, "/api/user/activity");
  assert.deepEqual(activity.log.map((l) => l.action).slice(0, 3), ["access.ok", "access.new", "access.failed"]);
  assert.ok(!JSON.stringify(activity).includes(password));
  console.log("PASS login events");
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Dostosuj widok" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Konfiguracja krok po kroku" }).click();
  await page.getByRole("button", { name: "Dalej", exact: true }).click();
  await expect(page.getByText("2 z 8 · Rodzaj działalności")).toBeVisible();
  await page.getByRole("button", { name: "Pomiń krok" }).click();
  await expect(page.getByText("3 z 8 · Forma opodatkowania")).toBeVisible();
  console.log("PASS wizard");
  await page.goto("/dashboard/assistant");
  await page
    .getByText(/Automatyzacje ·/)
    .first()
    .click();
  await page.getByRole("button", { name: "Testuj regułę" }).click();
  await expect(page.getByText(/Dopasowania · 1/)).toBeVisible();
  await page.getByRole("button", { name: "Włącz regułę" }).click();
  await page.getByText("Treść przypomnienia", { exact: true }).click();
  await expect(page.getByLabel("Szkic przypomnienia")).toHaveValue(/FV\/09\/1/);
  await page.getByRole("button", { name: "Wstrzymaj" }).click();
  await page.getByRole("button", { name: "Wznów" }).click();
  await page.getByRole("button", { name: "Gotowe", exact: true }).click();
  await page.reload();
  await page
    .getByText(/Automatyzacje · 0/)
    .first()
    .click();
  await page.getByRole("button", { name: "Usuń regułę" }).click();
  await expect(page.getByRole("button", { name: "Usuń regułę" })).toHaveCount(0);
  console.log("PASS workflow lifecycle");
  await page.goto("/invoices/new");
  await page.getByRole("button", { name: "Podyktuj fakturę" }).click();
  await page
    .getByLabel("Treść polecenia")
    .fill(
      "Wystaw fakturę dla firmy Studio Kosmos za Projekt strony 3500 zł netto VAT 23%, termin płatności 14 dni, przelewem",
    );
  await page.getByRole("button", { name: "Wypełnij fakturę" }).click();
  await page.waitForFunction(() =>
    [...document.querySelectorAll("input,textarea")].some((x) => x.value === "Projekt strony"),
  );
  await page.getByText("Zapisano lokalnie", { exact: true }).waitFor();
  const local = await page.evaluate(() =>
    Object.entries(localStorage).find(([key]) => key.startsWith("fp:versions:")),
  );
  assert.ok(local && !local[1].includes("Projekt strony"));
  await page.reload();
  await page.getByRole("button", { name: "Przywróć", exact: true }).click();
  await page.waitForFunction(() =>
    [...document.querySelectorAll("input,textarea")].some((x) => x.value === "Projekt strony"),
  );
  await page.getByText("Historia szkicu i synchronizacja", { exact: true }).click();
  await page.getByLabel("Hasło do kopii").fill("Test-only-secret-key");
  await page.getByRole("button", { name: "Sprawdź kopię" }).click();
  await page.getByRole("button", { name: "Synchronizuj szkic" }).click();
  await page.getByText("Zsynchronizowano szkic bez wystawiania dokumentu.").waitFor();
  await context.setOffline(true);
  await page.getByRole("button", { name: "Wyślij po połączeniu" }).click();
  await context.setOffline(false);
  await page.getByText("Zsynchronizowano szkic bez wystawiania dokumentu.").waitFor();
  await page.getByRole("button", { name: "Do kosza", exact: true }).first().click();
  await page.getByRole("button", { name: "Wyjmij z kosza" }).click();
  await page.getByRole("button", { name: "Porównaj", exact: true }).first().click();
  await page.getByRole("button", { name: "Wczytaj tę wersję" }).click();
  assert.equal(await db.invoice.count({ where: { sellerCompanyId: companyId } }), 1);
  console.log("PASS dictation, restore, cloud sync, queue and trash");
  await page.goto("/settings/pdf-templates");
  await page.getByRole("button", { name: "Zielona ramka" }).click();
  await page.getByLabel("Podpis firmy").fill("Studio Aurora");
  await page.getByLabel("Wiadomość do faktury").fill("Dokument {numer} · {firma}");
  await page.getByRole("button", { name: "Zapisz nową wersję" }).click();
  await page
    .getByText(/Zapisano wersję/)
    .first()
    .waitFor();
  const cfg = await api(owner, "/api/pdf-templates?companyId=" + companyId + "&active=1");
  assert.equal(cfg.config.layout, "frame");
  console.log("PASS brand");
  await page.goto("/offline.html");
  await page.locator("[name=nip]").fill(company.nip);
  await page.locator("[name=item]").fill("Usługa offline");
  await page.locator("[name=price]").fill("127");
  await page.locator("[name=key]").fill("Secret-1234567");
  await page.getByRole("button", { name: "Zaszyfruj i zapisz" }).click();
  await page.getByText(/Zapisano lokalnie. Otwórz/).waitFor();
  await page.goto("/invoices/new");
  await page.getByRole("button", { name: "Odrzuć", exact: true }).first().click();
  await page.getByText("Historia szkicu i synchronizacja", { exact: true }).click();
  await page.locator('input[autocomplete="new-password"]').first().fill("Secret-1234567");
  await page.getByRole("button", { name: "Wczytaj szkic offline" }).click();
  await page.waitForFunction(() =>
    [...document.querySelectorAll("input,textarea")].some((x) => x.value === "Usługa offline"),
  );
  assert.deepEqual(errors, []);
  console.log("PASS offline cold start");
}
