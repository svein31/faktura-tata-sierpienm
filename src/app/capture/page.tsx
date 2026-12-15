"use client";
import { useEffect, useRef, useState } from "react";
import { Camera, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
async function fit(f: File) {
  const max = 3 * 1024 * 1024;
  if (f.size <= max) return f;
  if (f.size > 24000000) throw new Error("Zdjęcie jest za duże. Wybierz mniejszy plik.");
  const image = await createImageBitmap(f);
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 2400 / Math.max(image.width, image.height));
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Użyj zdjęcia JPG do 3 MB.");
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  const jpg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
  if (!jpg || jpg.size > max) throw new Error("Wybierz zdjęcie do 3 MB.");
  return new File([jpg], "zdjecie.jpg", { type: "image/jpeg" });
}
export default function Capture() {
  const token = useRef("");
  const [file, setFile] = useState<File>(),
    [busy, setBusy] = useState(false),
    [done, setDone] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    if (location.hash) {
      token.current = location.hash.slice(1);
      history.replaceState(null, "", location.pathname);
    }
    if (!token.current) setError("Zeskanuj aktualny kod QR z komputera.");
  }, []);
  async function send() {
    if (!file || busy) return;
    setBusy(true);
    setError("");
    try {
      const form = new FormData();
      form.set("file", await fit(file));
      const res = await fetch("/api/documents", {
        method: "POST",
        body: form,
        headers: { "x-capture-code": token.current },
        credentials: "omit",
        referrerPolicy: "no-referrer",
      });
      if (!res.ok) throw new Error("Nie potwierdzono odbioru. Sprawdź skrzynkę na komputerze i wygeneruj nowy kod.");
      setFile(undefined);
      setDone(true);
      token.current = "";
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sprawdź połączenie.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="mx-auto max-w-md space-y-5 px-5 py-12">
      <p className="font-semibold text-primary">FakturaProsto</p>
      {done ? (
        <>
          <CheckCircle2 size={32} className="text-finance-income" />
          <h1 className="text-xl font-semibold">Zdjęcie przekazane</h1>
          <p>Wróć do skrzynki na komputerze i sprawdź dokument.</p>
        </>
      ) : (
        <>
          <Camera size={28} />
          <h1 className="text-2xl font-semibold">Dodaj zdjęcie dokumentu</h1>
          <p className="text-sm text-muted-foreground">
            Wyślij tylko do skrzynki otwartej przez Ciebie na komputerze. Duże zdjęcia zostaną pomniejszone przed
            wysłaniem.
          </p>
          <input
            aria-label="Zdjęcie dokumentu"
            type="file"
            capture="environment"
            accept="image/jpeg,image/png"
            disabled={busy}
            onChange={(e) => setFile(e.target.files?.[0])}
            className="w-full rounded-xl border p-4 text-sm"
          />
          <Button className="w-full" disabled={busy || !file || !token.current} onClick={send}>
            {busy ? "Wysyłanie…" : "Prześlij do skrzynki"}
          </Button>
          {error && <p role="alert">{error}</p>}
        </>
      )}
    </main>
  );
}
