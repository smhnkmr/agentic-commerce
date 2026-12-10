// Keeps orders in step with Stripe when Stripe acts on its own, e.g. an authorization that
// expires and is canceled before we captured it.
import Stripe from "stripe";
import { syncFromStripe } from "@/lib/checkout";
import { ensureSchema } from "@/lib/db";
import { paymentMode, stripe } from "@/lib/payments";

export const dynamic = "force-dynamic";

const HANDLED = new Set(["payment_intent.amount_capturable_updated", "payment_intent.canceled", "payment_intent.succeeded", "payment_intent.payment_failed", "charge.captured", "charge.expired"]);

export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (paymentMode() !== "stripe_test" || !secret) return Response.json({ error: "Stripe webhook not configured." }, { status: 503 });
  const payload = await req.text();
  let event: Stripe.Event;
  try {
    event = stripe().webhooks.constructEvent(payload, req.headers.get("stripe-signature") ?? "", secret);
  } catch {
    return Response.json({ error: "Bad signature." }, { status: 400 });
  }
  if (!HANDLED.has(event.type)) return Response.json({ received: true, ignored: event.type });
  await ensureSchema();
  const obj = event.data.object as { object: string; id: string; payment_intent?: string | { id: string }; amount_received?: number };
  const piId = obj.object === "payment_intent" ? obj.id : typeof obj.payment_intent === "string" ? obj.payment_intent : obj.payment_intent?.id;
  if (piId) await syncFromStripe(piId, event.type, obj.object === "payment_intent" ? obj.amount_received : undefined);
  return Response.json({ received: true });
}
