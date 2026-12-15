const utf8 = new TextEncoder();
const encode = (value: Uint8Array) => btoa(String.fromCharCode(...value));
const decode = (s: string) => Uint8Array.from(atob(s), (x) => x.charCodeAt(0));
async function derive(password: string, salt: Uint8Array<ArrayBuffer>) {
  if (password.length < 12) throw Error();
  const secret = await crypto.subtle.importKey("raw", utf8.encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", iterations: 600000, salt },
    secret,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
function validate(list: unknown): string[] {
  if (
    !Array.isArray(list) ||
    list.length > 20 ||
    list.some((t) => typeof t !== "string" || !/^[A-Za-z0-9_-]{32,128}$/.test(t))
  )
    throw Error();
  return list;
}
export async function openList(password: string, raw: string | null) {
  if (raw && raw.length > 5000) throw Error();
  const salt = raw ? decode(JSON.parse(raw).salt) : crypto.getRandomValues(new Uint8Array(16));
  const key = await derive(password, salt);
  let links: string[] = [];
  if (raw) {
    const { iv, box } = JSON.parse(raw);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: decode(iv) }, key, decode(box));
    links = validate(JSON.parse(new TextDecoder().decode(plain)));
  }
  return {
    links,
    async seal(next: string[]) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const cipher = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        key,
        utf8.encode(JSON.stringify(validate(next))),
      );
      return JSON.stringify({ iv: encode(iv), salt: encode(salt), box: encode(new Uint8Array(cipher)) });
    },
  };
}
