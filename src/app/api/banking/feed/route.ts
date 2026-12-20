// Legacy clients should fall back to the file picker, even with old provider secrets installed.
export async function GET() {
  return Response.json({available:false},{headers:{"Cache-Control":"no-store"}});
}
