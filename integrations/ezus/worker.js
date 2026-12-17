const key = "pair";
const pair = async () => (await chrome.storage.session.get(key))[key];
const send = (d, type, body) =>
  chrome.tabs.sendMessage(d.tab, { type, id: d.id, body }, { documentId: d.doc }).catch(() => null);
async function clear(p) {
  if (!p) return;
  await chrome.storage.session.remove(key);
  await Promise.all([send(p, "stop"), p.reader && send(p.reader, "stop")]);
}
function allowed(u, app) {
  const url = new URL(u);
  return app
    ? url.origin === "https://fakturaprosto.pl" &&
        url.searchParams.get("ezus") === "podglad" &&
        /^\/tax-estimate\/?$/.test(url.pathname)
    : url.origin === "https://www.zus.pl" && /^\/(?:ezus|portal)(?:\/|$)/i.test(url.pathname);
}
async function handle(m, s) {
  let p = await pair();
  if (p && Date.now() >= p.until) {
    await clear(p);
    p = null;
  }
  if (s.url === chrome.runtime.getURL("popup.html")) {
    if (m.type === "stop") await clear(p);
    if (m.type === "status" && p) {
      const nip = await send(p, "check");
      if (nip) return { nip, until: p.until, reading: !!p.reader };
      await clear(p);
    }
    return null;
  }
  if (!s.tab || s.frameId !== 0 || !s.documentId || s.origin !== new URL(s.url).origin) return null;
  const app = allowed(s.url, true);
  if (!app && !allowed(s.url, false)) return null;
  const here = { tab: s.tab.id, doc: s.documentId, id: m.id };
  const matches = (d) => d?.tab === here.tab && d.doc === here.doc && d.id === m.id;
  if (app && m.type === "start") {
    await clear(p);
    const until = Date.now() + 600000;
    await chrome.storage.session.set({ pair: { ...here, until } });
    return { until };
  }
  if (!p) return null;
  if (m.type === "end" && matches(app ? p : p.reader)) {
    await clear(p);
    return null;
  }
  if (app) return null;
  if (m.type === "attach") {
    const nip = await send(p, "check");
    if (!nip) {
      await clear(p);
      return null;
    }
    if (p.reader && !matches(p.reader)) await send(p.reader, "stop");
    await chrome.storage.session.set({ pair: { ...p, reader: here } });
    return { nip, until: p.until };
  }
  if (m.type === "update" && matches(p.reader)) {
    if (!(await send(p, "show", m.body))) {
      await clear(p);
      return null;
    }
    return true;
  }
  return null;
}
// Serialize tab lifecycle events and consent changes to avoid reusing a stale pair.
let queue = Promise.resolve();
chrome.runtime.onMessage.addListener((m, s, reply) => {
  queue = queue.then(() => handle(m, s)).then(reply, () => reply(null));
  return true;
});
chrome.tabs.onRemoved.addListener((tab) => {
  queue = queue
    .then(async () => {
      const p = await pair();
      if (p && (p.tab === tab || p.reader?.tab === tab)) await clear(p);
    })
    .catch(() => {});
});
