export const dynamic = "force-dynamic";
export function GET() {
  return Response.json({ ok: true, checkout: Boolean(process.env.ACP_BASE_URL && process.env.ACP_API_KEY) });
}
