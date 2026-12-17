(async () => {
  const error = { active: false, note: "Wybierz firmę, otwórz „Saldo eZUS · tylko odczyt” i sprawdź NIP firmy." };
  function selected() {
    if (
      location.origin !== "https://fakturaprosto.pl" ||
      !/^\/tax-estimate\/?$/.test(location.pathname) ||
      new URLSearchParams(location.search).get("ezus") !== "podglad"
    )
      return;
    const headings = [...document.querySelectorAll("h2[data-ezus-payer]")].filter(
      (h) => h.getClientRects().length,
    );
    if (headings.length !== 1) return;
    const h = headings[0],
      txt = h.nextElementSibling?.innerText || "",
      nip = h.dataset.ezusPayer;
    if (!txt.startsWith("NIP " + nip + " ·")) return;
    if (
      !nip ||
      !/^\d{10}$/.test(nip) ||
      /^0+$/.test(nip) ||
      [6, 5, 7, 2, 3, 4, 5, 6, 7].reduce((n, w, i) => n + w * Number(nip[i]), 0) % 11 !== Number(nip[9])
    )
      return;
    return { h, txt, nip };
  }
  const target = selected();
  if (!target) return error;
  const id = crypto.randomUUID();
  const notify = (type) => chrome.runtime.sendMessage({ type, id }).catch(() => null);
  const p = await notify("start");
  if (!p) return error;
  const host = document.createElement("div");
  const root = host.attachShadow({ mode: "closed" });
  const make = (tag, text, parent = root) => {
    const el = document.createElement(tag);
    el.textContent = text;
    parent.append(el);
    return el;
  };
  make(
    "style",
    `:host{display:block;color-scheme:light dark}aside{font:14px/1.5 system-ui;border:1px solid #4898a4;border-radius:12px;padding:16px;background:#128d930c;color:inherit}header{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}strong{font-size:16px}button{background:transparent;border:1px solid #77919b;border-radius:7px;color:inherit;padding:6px 12px;cursor:pointer}dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(168px,1fr));gap:8px}dt,small{opacity:.9}dd{font-size:21px;font-weight:650;margin:0}table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}th,td{text-align:left;padding:5px;border-bottom:1px solid #81919f55}th:last-child,td:last-child{text-align:right}summary{cursor:pointer;font-weight:600}small{display:block;margin-top:12px}`,
  );
  const box = make("aside", ""),
    header = make("header", "", box);
  make("strong", "eZUS · odczyt lokalny", header);
  const disconnect = make("button", "Rozłącz", header);
  disconnect.type = "button";
  const info = make("div", "", box);
  info.setAttribute("aria-live", "polite");
  const limit = new Date(p.until).toLocaleTimeString("pl-PL");
  make(
    "p",
    "Do " +
      limit +
      " otwórz w eZUS „Składki i salda” → „Należne składki i wpłaty” → „Ogółem”. Kliknij ikonę dodatku i zezwól na odczyt.",
    info,
  );
  target.h.parentElement.after(host);
  const money = (cents) => (cents / 100).toLocaleString("pl-PL", { style: "currency", currency: "PLN" });
  function render({ data, warning }) {
    const wasOpen = info.querySelector("details")?.open;
    info.replaceChildren();
    if (!data) {
      make("p", warning, info);
      return;
    }
    make(
      "p",
      "Saldo na " + data.asof + " · NIP " + target.nip + " · odczyt o " + new Date().toLocaleTimeString("pl-PL"),
      info,
    );
    const dl = make("dl", "", info);
    for (const [label, v] of [
      ["Zadłużenie bez odsetek", data.due],
      ["Nadpłata", data.credit],
    ]) {
      const div = make("div", "", dl);
      make("dt", label, div);
      make("dd", money(v), div);
    }
    const details = make("details", "", info);
    details.open = wasOpen ?? true;
    make(
      "summary",
      "Widoczne wpłaty (" + data.rows.length + ") · " + money(data.rows.reduce((a, b) => a + b.amount, 0)),
      details,
    );
    const table = make("table", "", details),
      head = make("tr", "", table);
    make("th", "Data wpłaty", head);
    make("th", "Kwota", head);
    for (const r of data.rows) {
      const tr = make("tr", "", table);
      make("td", r.date, tr);
      make("td", money(r.amount), tr);
    }
    make(
      "small",
      "Podgląd tylko bieżącej strony tabeli. Zmiana strony zastępuje listę. Kwoty nie są księgowane. Ten widok nie umożliwia płatności ani złożenia DRA. Rozłączenie o " +
        limit +
        ".",
      info,
    );
  }
  function valid() {
    const a = selected();
    return (
      host.isConnected && a?.h === target.h && a.nip === target.nip && a.txt === target.txt && Date.now() < p.until
    );
  }
  function close() {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", check);
    observer.disconnect();
    host.remove();
    chrome.runtime.onMessage.removeListener(listener);
  }
  function stop() {
    close();
    notify("end");
  }
  function listener(m, s, reply) {
    if (m.id !== id) return;
    if (m.type === "stop" || !valid()) {
      close();
      reply(null);
      return;
    }
    if (m.type === "check") reply(target.nip);
    if (m.type === "show") {
      render(m.body);
      reply(true);
    }
  }
  const check = () => {
    if (!valid()) stop();
  };
  const timer = setInterval(check, 1000);
  document.addEventListener("visibilitychange", check);
  const observer = new MutationObserver(check);
  observer.observe(target.h.parentElement, { subtree: true, characterData: true, childList: true });
  disconnect.onclick = stop;
  window.addEventListener("pagehide", stop, { once: true });
  chrome.runtime.onMessage.addListener(listener);
  return {
    active: true,
    ok: true,
    note:
      "Karta połączona do " +
      limit +
      ". Kliknij „Przejdź do eZUS”, zaloguj się i otwórz „Należne składki i wpłaty” → „Ogółem”. Następnie kliknij ikonę dodatku.",
  };
})();
