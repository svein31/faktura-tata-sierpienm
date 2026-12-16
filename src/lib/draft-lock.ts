const text = new TextEncoder();
export async function deviceKey(scope: string): Promise<CryptoKey> {
  const candidate = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
    "encrypt",
    "decrypt",
  ]);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("fp-local-keys", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("keys");
    req.onerror = req.onblocked = () => reject(Error("Brak dostępu do magazynu kluczy."));
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction("keys", "readwrite");
      const store = tx.objectStore("keys");
      const old = store.get(scope);
      old.onsuccess = () => {
        if (!old.result) store.add(candidate, scope);
      };
      tx.oncomplete = () => {
        db.close();
        resolve(old.result || candidate);
      };
      tx.onabort = () => {
        db.close();
        reject(Error("Brak klucza."));
      };
    };
  });
}
async function keyFor(secret: string | CryptoKey, salt: Uint8Array<ArrayBuffer>) {
  if (typeof secret !== "string") return secret;
  if (secret.length < 12) throw Error("Użyj osobnego hasła do kopii o długości co najmniej 12 znaków.");
  const source = await crypto.subtle.importKey("raw", text.encode(secret), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" },
    source,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
export async function seal(scope: string, secret: string | CryptoKey, plain: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: text.encode(scope) },
    await keyFor(secret, salt),
    text.encode(plain),
  );
  const bytes = new Uint8Array(28 + cipher.byteLength);
  bytes.set(salt);
  bytes.set(iv, 16);
  bytes.set(new Uint8Array(cipher), 28);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return "v1." + btoa(s);
}
export async function unseal(scope: string, secret: string | CryptoKey, value: string) {
  if (!value.startsWith("v1.")) throw Error("Nieznany format.");
  const bytes = Uint8Array.from(atob(value.slice(3)), (c) => c.charCodeAt(0));
  const decoded = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: bytes.slice(16, 28), additionalData: text.encode(scope) },
    await keyFor(secret, bytes.slice(0, 16)),
    bytes.slice(28),
  );
  return new TextDecoder().decode(decoded);
}
