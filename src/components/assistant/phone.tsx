"use client";
import { useEffect, useState, useRef } from "react";
import { QRCodeSVG } from "qrcode.react";
import { QrCode } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
type Code = { id: string; token: string; expires: number };
async function request(companyId: string, action: string, id?: string) {
  const res = await fetch("/api/documents/pair", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ companyId, action, id }),
    keepalive: action === "cancel",
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Błąd połączenia.");
  return data;
}
export function Phone({
  companyId,
  receive,
}: {
  companyId: string;
  receive: (id: string, duplicate: boolean) => void;
}) {
  const [active, setActive] = useState(false),
    [code, setCode] = useState<Code>(),
    [error, setError] = useState("");
  const callback = useRef(receive);
  callback.current = receive;
  useEffect(() => {
    if (!active) return;
    let closed = false,
      timer: ReturnType<typeof setTimeout>,
      id = "";
    const cancel = () => {
      if (id) void request(companyId, "cancel", id).catch(() => {});
    };
    async function start() {
      try {
        const value: Code = await request(companyId, "create");
        id = value.id;
        if (closed) {
          cancel();
          return;
        }
        setCode(value);
        async function check() {
          if (closed) return;
          try {
            const result = await request(companyId, "poll", id);
            if (closed) return;
            if (result.documentId) {
              setActive(false);
              callback.current(result.documentId, result.duplicate);
              return;
            }
            if (Date.now() > value.expires) {
              setError("Kod wygasł. Zamknij okno i utwórz nowy.");
              return;
            }
            timer = setTimeout(check, 2400);
          } catch {
            if (!closed) setError("Utracono połączenie. Sprawdź skrzynkę i utwórz nowy kod.");
          }
        }
        timer = setTimeout(check, 2400);
      } catch (e) {
        if (!closed) setError(e instanceof Error ? e.message : "Nie udało się utworzyć kodu.");
      }
    }
    void start();
    return () => {
      closed = true;
      clearTimeout(timer);
      cancel();
    };
  }, [active, companyId]);
  return (
    <>
      <Button
        variant="outline"
        onClick={() => {
          setCode(undefined);
          setError("");
          setActive(true);
        }}
      >
        <QrCode size={16} /> Skanuj telefonem
      </Button>
      <Dialog
        open={active}
        onClose={() => setActive(false)}
        title="Skanuj telefonem"
        description="Otwórz aparat telefonu i zeskanuj kod. Masz 3 minuty na wysłanie jednego zdjęcia. Nie udostępniaj kodu innym osobom."
      >
        {error ? (
          <p role="alert">{error}</p>
        ) : code ? (
          <div className="space-y-4 pb-3 text-center">
            <QRCodeSVG
              className="mx-auto max-w-full"
              value={location.origin + "/capture#" + code.token}
              size={224}
              marginSize={4}
            />
            <p className="text-sm text-muted-foreground">Czekam na zdjęcie. Zostaw to okno otwarte.</p>
          </div>
        ) : (
          <p>Tworzę kod…</p>
        )}
      </Dialog>
    </>
  );
}
