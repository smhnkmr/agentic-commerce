// Browser-facing controls for the demo page. Each action runs the same code the ACP endpoints
// run, and returns the request an agent would have sent plus the ACP response, so the page can
// show the protocol traffic. Test mode only: there is no real money anywhere in this app.
import { cancelSession, captureOrder, completeSession, createSession, expireSimulatedHold, getOrder, getSession, releaseOrder, resetStore, sessionEvents, setLivePrice, updateSession } from "@/lib/checkout";
import { ensureSchema } from "@/lib/db";
import { demoCredential, paymentMode } from "@/lib/payments";

export const dynamic = "force-dynamic";

type Json = Record<string, unknown>;

async function state(sessionId: string) {
  const s = await getSession(sessionId);
  const session = s.body as Json & { order?: { id: string } };
  const order = session?.order?.id ? await getOrder(session.order.id) : null;
  return { session, order, events: await sessionEvents(sessionId) };
}

export async function POST(req: Request) {
  let body: Json;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Send JSON." }, { status: 400 });
  }
  try {
    await ensureSchema();
  } catch {
    return Response.json({ error: "The store database is not reachable." }, { status: 503 });
  }
  const action = String(body.action ?? "");
  const sid = String(body.session_id ?? "");
  const mode = paymentMode();

  switch (action) {
    case "start": {
      const request = { line_items: body.items, currency: "usd", capabilities: {} };
      const r = await createSession(request);
      const id = (r.body as Json).id as string | undefined;
      return Response.json({ mode, call: { method: "POST", path: "/checkout_sessions", body: request }, status: r.status, response: r.body, ...(id ? await state(id) : {}) });
    }
    case "update": {
      const request = (body.body ?? {}) as Json;
      const r = await updateSession(sid, request);
      return Response.json({ mode, call: { method: "POST", path: `/checkout_sessions/${sid}`, body: request }, status: r.status, response: r.body, ...(await state(sid)) });
    }
    case "pay": {
      const s = (await getSession(sid)).body as Json & { totals?: { type: string; amount: number }[] };
      const total = s?.totals?.find((t) => t.type === "total")?.amount ?? 0;
      const card = body.card === "decline" ? "pm_card_visa_chargeDeclined" : "pm_card_visa";
      const { credential, note } = await demoCredential(total, "usd", card);
      const request = { payment_data: { handler_id: credential.type === "spt" ? "stripe_spt" : "stripe_test_pm", instrument: { type: "card", credential } } };
      const r = await completeSession(sid, request);
      return Response.json({ mode, note, call: { method: "POST", path: `/checkout_sessions/${sid}/complete`, body: request }, status: r.status, response: r.body, ...(await state(sid)) });
    }
    case "cancel": {
      const request = { intent_trace: { reason_code: "buyer_canceled" } };
      const r = await cancelSession(sid, request);
      return Response.json({ mode, call: { method: "POST", path: `/checkout_sessions/${sid}/cancel`, body: request }, status: r.status, response: r.body, ...(await state(sid)) });
    }
    case "capture":
    case "capture_partial":
    case "release":
    case "age": {
      const orderId = String(body.order_id ?? "");
      const r =
        action === "capture" ? await captureOrder(orderId)
        : action === "capture_partial" ? await captureOrder(orderId, { dropItemId: String(body.item_id ?? "") })
        : action === "release" ? await releaseOrder(orderId)
        : await expireSimulatedHold(orderId);
      return Response.json({ mode, result: r, ...(sid ? await state(sid) : {}) });
    }
    case "reprice": {
      const price = await setLivePrice(String(body.product_id ?? ""), Number(body.factor ?? 1.1));
      return Response.json({ mode, result: { ok: price != null, message: price != null ? `Live price is now ${(price / 100).toFixed(2)} USD.` : "Unknown product." }, ...(sid ? await state(sid) : {}) });
    }
    case "reset": {
      await resetStore();
      return Response.json({ mode, result: { ok: true, message: "Prices and stock are back to the catalog values." }, ...(sid ? await state(sid) : {}) });
    }
    case "state": {
      return Response.json({ mode, ...(await state(sid)) });
    }
    default:
      return Response.json({ error: `Unknown action ${action}.` }, { status: 400 });
  }
}

export async function GET() {
  return Response.json({ mode: paymentMode() });
}
