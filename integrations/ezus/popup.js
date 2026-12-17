const go = document.querySelector("#go"),
  stop = document.querySelector("#stop"),
  note = document.querySelector("#note"),
  title = document.querySelector("#title");
const message = (type) => chrome.runtime.sendMessage({ type });
stop.onclick = async () => {
  await message("stop");
  window.close();
};
async function init() {
  const [tab] = await chrome.tabs.query({ currentWindow: true, active: true });
  const url = new URL(tab?.url || "about:blank");
  const app =
    url.origin === "https://fakturaprosto.pl" &&
    url.searchParams.get("ezus") === "podglad" &&
    /^\/tax-estimate\/?$/.test(url.pathname);
  const zus = url.origin === "https://www.zus.pl" && /^\/(?:ezus|portal)(?:\/|$)/i.test(url.pathname);
  const session = await message("status");
  stop.hidden = !session;
  if (!app && (!zus || !session)) {
    note.textContent = session
      ? "Przejdź do portalu eZUS i wybierz Składki i salda → Należne składki i wpłaty → Ogółem."
      : "Otwórz fakturaprosto.pl → PIT, ZUS i CIT → Saldo eZUS · tylko odczyt. Na tej karcie kliknij ikonę dodatku.";
    return;
  }
  title.textContent = app ? "1. Wybierz kartę firmy" : "2. Zezwól na odczyt";
  note.textContent = app
    ? "Sprawdź NIP firmy. Kliknij poniżej, a następnie „Przejdź do eZUS”. Po zalogowaniu otwórz Ogółem i ponownie kliknij ikonę dodatku."
    : "Przez maksymalnie 10 minut dodatek odczyta widoczne saldo i wpłaty z zakładki Ogółem dla NIP " +
      session.nip +
      " i pokaże je w wybranej karcie FakturaProsto.";
  go.hidden = false;
  go.textContent = app ? "Połącz tę kartę na 10 minut" : "Zezwalam na odczyt z tej karty";
  go.onclick = async () => {
    go.disabled = true;
    try {
      const [r] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: app ? ["receiver.js"] : ["read.js", "source.js"],
      });
      if (!r?.result) throw Error();
      note.textContent = r.result.note;
      stop.hidden = !r.result.active;
      go.hidden = r.result.ok;
      go.disabled = false;
    } catch {
      go.disabled = false;
      note.textContent = "Nie udało się połączyć. Sprawdź obie karty i ponów próbę.";
    }
  };
}
init().catch(() => {
  note.textContent = "Otwórz ponownie dodatek na karcie FakturaProsto.";
});
