import { ApiError } from "../api";
export async function boundedText(r: Response | Request, max = 2000000) {
  const reader = r.body?.getReader();
  if (!reader) throw new ApiError(502, "Pusta odpowiedź.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const next = await reader.read();
    if (next.done) break;
    size += next.value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new ApiError(413, "Przekroczono limit rozmiaru danych.");
    }
    chunks.push(next.value);
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
}
