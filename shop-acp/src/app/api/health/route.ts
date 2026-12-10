import { paymentMode } from "@/lib/payments";
export const dynamic = "force-dynamic";
export function GET() {
  return Response.json({ ok: true, payments: paymentMode() });
}
