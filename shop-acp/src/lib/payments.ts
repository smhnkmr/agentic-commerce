// Authorize-then-capture on Stripe (test mode), or a clearly labelled simulation when no
// Stripe test key is set. The simulation follows the same states as Stripe so the flow can be
// shown end to end, but it never claims a real authorization happened.
import Stripe from "stripe";

export const SPT_API_VERSION = "2026-09-30.preview";

export type PaymentMode = "stripe_test" | "simulated";

export function paymentMode(): PaymentMode {
  const key = process.env.STRIPE_SECRET_KEY ?? "";
  if (key.startsWith("sk_live_") || key.startsWith("rk_live_")) throw new Error("Refusing to run this demo with a live Stripe key. Use a test key (sk_test_...).");
  return key.startsWith("sk_test_") || key.startsWith("rk_test_") ? "stripe_test" : "simulated";
}

let _stripe: Stripe | null = null;
export function stripe() {
  if (paymentMode() !== "stripe_test") throw new Error("Stripe test key not set");
  if (!_stripe) _stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, { appInfo: { name: "kettle-pine-acp-demo" } });
  return _stripe;
}

// Stripe prefixes some messages with "[req_...] "; buyers don't need the request id.
const clean = (m?: string) => m?.replace(/^\[req_[^\]]+\]\s*/, "");

export interface AuthResult {
  ok: boolean;
  paymentIntentId?: string;
  status?: string; // Stripe PaymentIntent status
  amountAuthorized?: number;
  captureBefore?: string | null;
  credential?: "spt" | "test_payment_method" | "simulated";
  declineCode?: string;
  message?: string;
}

/** Places a hold for `amount` cents. Never captures. */
export async function authorize(opts: {
  amount: number;
  currency: string;
  credential: { type: string; token: string };
  orderId: string;
  sessionId: string;
}): Promise<AuthResult> {
  const mode = paymentMode();
  const { type, token } = opts.credential;

  if (mode === "simulated") {
    if (token.includes("decline")) return { ok: false, credential: "simulated", declineCode: "card_declined", message: "The simulated card was declined." };
    return {
      ok: true,
      paymentIntentId: `pi_sim_${opts.orderId.slice(4)}`,
      status: "requires_capture",
      amountAuthorized: opts.amount,
      captureBefore: new Date(Date.now() + 7 * 864e5).toISOString(),
      credential: "simulated",
    };
  }

  const s = stripe();
  const common = {
    amount: opts.amount,
    currency: opts.currency,
    capture_method: "manual" as const,
    confirm: true,
    description: `Kettle & Pine demo order ${opts.orderId}`,
    metadata: { order_id: opts.orderId, checkout_session_id: opts.sessionId },
    expand: ["latest_charge"],
  };
  try {
    let pi: Stripe.PaymentIntent;
    let credential: AuthResult["credential"];
    if (type === "spt" || token.startsWith("spt_")) {
      // Shared payment token from the agent (Stripe agentic commerce preview).
      pi = (await s.paymentIntents.create(
        { ...common, payment_method_data: { shared_payment_granted_token: token } } as unknown as Stripe.PaymentIntentCreateParams,
        { apiVersion: SPT_API_VERSION, idempotencyKey: `auth_${opts.orderId}` },
      )) as Stripe.PaymentIntent;
      credential = "spt";
    } else if (token.startsWith("pm_")) {
      pi = await s.paymentIntents.create(
        { ...common, payment_method: token, automatic_payment_methods: { enabled: true, allow_redirects: "never" } },
        { idempotencyKey: `auth_${opts.orderId}` },
      );
      credential = "test_payment_method";
    } else {
      return { ok: false, message: "Unsupported credential. Send a Stripe shared payment token (spt_...) or, for this demo, a test PaymentMethod id (pm_card_visa)." };
    }
    const charge = typeof pi.latest_charge === "object" ? pi.latest_charge : null;
    const captureBefore = charge?.payment_method_details?.card?.capture_before;
    if (pi.status === "requires_capture")
      return { ok: true, paymentIntentId: pi.id, status: pi.status, amountAuthorized: pi.amount_capturable, captureBefore: captureBefore ? new Date(captureBefore * 1000).toISOString() : null, credential };
    if (pi.status === "requires_action")
      return { ok: false, paymentIntentId: pi.id, status: pi.status, credential, declineCode: "requires_3ds", message: "The card needs 3-D Secure authentication." };
    return { ok: false, paymentIntentId: pi.id, status: pi.status, credential, message: `Unexpected PaymentIntent status ${pi.status}.` };
  } catch (e) {
    const err = e as Stripe.errors.StripeError;
    return { ok: false, declineCode: err.decline_code ?? err.code, message: clean(err.message) };
  }
}

export interface CaptureResult {
  ok: boolean;
  captured?: number;
  released?: number;
  status?: string;
  message?: string;
  code?: string;
}

/** Captures `amount` (or everything held). Stripe releases whatever is not captured. */
export async function capture(paymentIntentId: string, held: number, amount?: number, simulatedExpired = false): Promise<CaptureResult> {
  const toCapture = amount ?? held;
  if (toCapture > held) return { ok: false, code: "amount_too_large", message: `Can't capture ${toCapture}: only ${held} is authorized. Capture what is held, or cancel and ask the buyer to confirm the new total.` };
  if (paymentMode() === "simulated" || paymentIntentId.startsWith("pi_sim_")) {
    if (simulatedExpired) return { ok: false, code: "charge_expired_for_capture", status: "canceled", message: "The authorization expired before capture, so the funds were released (simulated)." };
    return { ok: true, captured: toCapture, released: held - toCapture, status: "succeeded" };
  }
  try {
    const pi = await stripe().paymentIntents.capture(paymentIntentId, { amount_to_capture: toCapture }, { idempotencyKey: `cap_${paymentIntentId}_${toCapture}` });
    return { ok: true, captured: pi.amount_received, released: held - pi.amount_received, status: pi.status };
  } catch (e) {
    const err = e as Stripe.errors.StripeError;
    return { ok: false, code: err.code, message: clean(err.message) };
  }
}

/** Cancels the PaymentIntent, which releases the whole hold. */
export async function release(paymentIntentId: string): Promise<CaptureResult> {
  if (paymentMode() === "simulated" || paymentIntentId.startsWith("pi_sim_")) return { ok: true, status: "canceled", captured: 0 };
  try {
    const pi = await stripe().paymentIntents.cancel(paymentIntentId, { cancellation_reason: "requested_by_customer" });
    return { ok: true, status: pi.status, captured: 0 };
  } catch (e) {
    const err = e as Stripe.errors.StripeError;
    return { ok: false, code: err.code, message: clean(err.message) };
  }
}

/**
 * Demo helper: makes the credential an agent would send. With a Stripe test key it asks Stripe's
 * test helper for a shared payment token; if the account has no access to that preview it falls
 * back to the pm_card_visa test PaymentMethod and says so.
 */
export async function demoCredential(amount: number, currency: string, card = "pm_card_visa"): Promise<{ credential: { type: string; token: string }; note: string }> {
  if (paymentMode() === "simulated")
    return { credential: { type: "spt", token: card.includes("Decline") ? "spt_sim_decline" : "spt_sim_ok" }, note: "Simulated mode: no Stripe key is set, so no real token was made." };
  try {
    const res = await stripe().rawRequest(
      "POST",
      "/v1/test_helpers/shared_payment/granted_tokens",
      {
        payment_method: card,
        "usage_limits[currency]": currency,
        "usage_limits[max_amount]": amount,
        "usage_limits[expires_at]": Math.floor(Date.now() / 1000) + 3600,
      } as Record<string, unknown>,
      { apiVersion: SPT_API_VERSION },
    );
    const id = (res as unknown as { id?: string }).id;
    if (id) return { credential: { type: "spt", token: id }, note: "Stripe test helper issued a shared payment token, as an agent would." };
  } catch (e) {
    return { credential: { type: "card", token: card }, note: `Shared payment tokens aren't enabled on this Stripe account (${(e as Error).message}). Used the ${card} test PaymentMethod instead.` };
  }
  return { credential: { type: "card", token: card }, note: `Used the ${card} test PaymentMethod.` };
}
