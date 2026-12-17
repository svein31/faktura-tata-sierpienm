(async () => {
  const retry = { note: "Najpierw połącz kartę „Saldo eZUS · tylko odczyt” w FakturaProsto.", active: false };
  if (location.origin !== "https://www.zus.pl" || !/^\/(ezus|portal)(\/|$)/i.test(location.pathname)) return retry;
  function pageReady() {
    return (
      ![...document.querySelectorAll('input[type="password"]')].some((el) => el.getClientRects().length) &&
      [...document.querySelectorAll("h1,h2,h3,[role=heading],label,strong,p,span,div")].some(
        (e) =>
          e.childElementCount === 0 &&
          e.getClientRects().length &&
          /^(Składki i salda|Numer rachunku składkowego|Saldo bieżące na dzień)/i.test(e.textContent.trim()),
      )
    );
  }
  if (!pageReady())
    return { active: true, note: "Zaloguj się i otwórz Składki i salda → Należne składki i wpłaty → Ogółem." };
  const id = crypto.randomUUID();
  const send = (type, body) => chrome.runtime.sendMessage({ type, id, body });
  const p = await send("attach");
  if (!p) return retry;
  let timer,
    last = "",
    closed = false;
  function close() {
    closed = true;
    clearTimeout(timer);
    chrome.runtime.onMessage.removeListener(listener);
  }
  function listener(m, s, reply) {
    if (m.type === "stop" && m.id === id) {
      close();
      reply(true);
    }
  }
  chrome.runtime.onMessage.addListener(listener);
  window.addEventListener(
    "pagehide",
    () => {
      if (!closed) send("end").catch(() => {});
      close();
    },
    { once: true },
  );
  async function sync() {
    if (closed) return retry;
    if (Date.now() >= p.until || !pageReady() || !/^\/(ezus|portal)(\/|$)/i.test(location.pathname)) {
      close();
      await send("end");
      return retry;
    }
    let body;
    try {
      const area =
        [...document.querySelectorAll("main,[role=main],body")]
          .reverse()
          .find((e) => e.matches("main,[role=main]") && e.innerText.includes("Numer rachunku składkowego")) ||
        document.body;
      body = { data: globalThis.fpRead(area.innerText, p.nip) };
    } catch (e) {
      body = { warning: e.message };
    }
    const signature = JSON.stringify(body);
    if (last !== signature) {
      if (!(await send("update", body))) {
        close();
        return retry;
      }
      last = signature;
    }
    if (!closed) timer = setTimeout(() => sync().catch(close), 3000);
    return {
      active: true,
      ok: !!body.data,
      note:
        body.warning ||
        "Odczyt działa. Wróć do FakturaProsto. Przy zmianie strony tabeli podgląd zostanie zastąpiony.",
    };
  }
  return sync();
})();
