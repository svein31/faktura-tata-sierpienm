// Offline DOM test. Real app markup, example eZUS layout. Stub only the extension runtime.
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import vm from "node:vm";
export async function checkEzus({ page, errors }) {
  await page.goto("/tax-estimate?month=2026-05&mode=skala");
  await page.getByRole("button", { name: "ZUS DRA", exact: true }).click();
  const heading = page.getByRole("heading", { name: /ZUS DRA · KEDU/ });
  await expect(heading).toBeVisible();
  const markup = await heading.evaluate((h) => h.closest("section").outerHTML);
  const ctx = await page.context().browser().newContext();
  const read = (n) => readFile("integrations/ezus/" + n + ".js", "utf8");
  const nrs = "600000020260015260301706";
  const num = String(98n - (BigInt(nrs + "252100") % 97n)).padStart(2, "0") + nrs;
  const sample = `<main><h1>Składki i salda</h1><p>Numer rachunku składkowego: ${num}</p><div>Należne składki i wpłaty</div><div>Ogółem</div>
 <h2>Saldo bieżące na dzień: 17.12.2026</h2>
 <div>Do zapłaty bez odsetek (Winien)</div><div>Nadpłata (Ma)</div><div>50,35 zł</div><div>0,00 zł</div>
 <h2>Należne składki</h2><h2>Wpłaty</h2>
 <table><tr><th>Data wpłaty</th><th>Kwota</th><th>Sposób płatności</th></tr>
 <tr><td>12.11.2026</td><td id="payment">55,11 PLN</td><td>Inne</td></tr></table></main>`;
  const app = "https://fakturaprosto.pl/tax-estimate",
    portal = "https://www.zus.pl/portal/payer";
  const network = [];
  await ctx.route("**/*", (route) => {
    const url = route.request().url();
    if (![app, portal].includes(url)) {
      network.push(url);
      return route.abort();
    }
    return route.fulfill({ contentType: "text/html; charset=utf-8", body: url === app ? markup : sample });
  });
  try {
    const tabs = [await ctx.newPage(), await ctx.newPage()];
    let store = {},
      handle;
    vm.runInNewContext(await read("worker"), {
      URL,
      chrome: {
        runtime: {
          getURL: (n) => "chrome-extension://local/" + n,
          onMessage: { addListener: (f) => (handle = f) },
        },
        storage: {
          session: {
            get: async () => structuredClone(store),
            set: async (o) => {
              store = structuredClone(o);
            },
            remove: async () => {
              store = {};
            },
          },
        },
        tabs: {
          onRemoved: { addListener() {} },
          sendMessage: (tab, m) =>
            tabs[tab].evaluate((m) => {
              let response = null;
              for (const listener of window.listeners) listener(m, {}, (r) => (response = r));
              return response;
            }, m),
        },
      },
    });
    for (const [i, t] of tabs.entries()) {
      t.on("pageerror", (e) => errors.push(e.message));
      const url = [app, portal][i];
      await t.goto(url);
      await t.exposeFunction(
        "toWorker",
        (m) =>
          new Promise((resolve) =>
            handle(
              m,
              { origin: new URL(url).origin, url, tab: { id: i }, frameId: 0, documentId: "doc" + i },
              resolve,
            ),
          ),
      );
      await t.evaluate(() => {
        window.listeners = new Set();
        window.chrome ??= {};
        Object.defineProperty(window.chrome, "runtime", {
          value: {
            sendMessage: window.toWorker,
            onMessage: { addListener: (f) => listeners.add(f), removeListener: (f) => listeners.delete(f) },
          },
        });
        const attach = Element.prototype.attachShadow;
        Element.prototype.attachShadow = function (o) {
          window.testRoot = attach.call(this, o);
          return window.testRoot;
        };
      });
    }
    const [a, z] = tabs;
    const output = () => a.evaluate(() => (testRoot.host.isConnected ? testRoot.textContent : ""));
    assert.ok((await a.evaluate(await read("receiver"))).ok);
    await z.evaluate(await read("read"));
    const status = await z.evaluate(await read("source"));
    assert.ok(status.ok, status.note);
    assert.match(await output(), /50,35/);
    assert.match(await output(), /55,11/);
    await z.locator("#payment").evaluate((e) => (e.textContent = "111,33 zł"));
    await expect.poll(output, { timeout: 8500 }).toContain("111,33");
    assert.doesNotMatch(await output(), /55,11/);
    await a.evaluate(() => testRoot.querySelector("button").click());
    await expect.poll(output).toBe("");
    await expect.poll(() => z.evaluate(() => window.listeners.size)).toBe(0);
    assert.ok((await a.evaluate(await read("receiver"))).ok);
    await a.evaluate(
      () =>
        (document.querySelector("h3").nextElementSibling.textContent = "Inna firma · NIP 5250001003 · 2026-05"),
    );
    await expect.poll(output).toBe("");
    assert.deepEqual(network, []);
    assert.deepEqual(errors, []);
    console.log(
      "PASS isolated app, visible eZUS fixture, refresh, disconnect, company switch, no external traffic",
    );
  } finally {
    await ctx.close();
  }
}
