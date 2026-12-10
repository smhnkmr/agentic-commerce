// The checkout and order logic behind the ACP endpoints and the merchant actions.
import { SHIPPING, findProduct, money } from "./catalog";
import { liveProducts, logEvent, releaseStock, reserveStock, sql } from "./db";
import { newId } from "./http";
import { authorize, capture, paymentMode, release } from "./payments";
import { amounts, Message, normalizeItems, priceChanges, quoteFor, readinessProblems, render, SessionData, SessionStatus, statusFor } from "./session";

type Json = Record<string, unknown>;
type Result = { status: number; body: unknown };

interface Row {
  id: string;
  status: SessionStatus;
  data: SessionData;
}

export interface OrderRow {
  id: string;
  session_id: string;
  payment_intent_id: string | null;
  mode: string;
  status: string; // authorized | captured | partially_captured | released | expired | failed
  amount_authorized: number;
  amount_captured: number;
  capture_before: string | null;
  data: { lines: { id: string; quantity: number; unit: number }[]; shipping: number; tax: number; credential?: string; note?: string };
  created_at: string;
  updated_at: string;
}

async function load(id: string): Promise<Row | null> {
  const rows = (await sql()`SELECT id, status, data FROM checkout_sessions WHERE id = ${id}`) as Row[];
  return rows[0] ?? null;
}

async function save(id: string, status: SessionStatus, data: SessionData) {
  await sql()`UPDATE checkout_sessions SET status = ${status}, data = ${JSON.stringify(data)}::jsonb, updated_at = now() WHERE id = ${id}`;
}

export async function getOrder(id: string) {
  const rows = (await sql()`SELECT * FROM orders WHERE id = ${id}`) as OrderRow[];
  return rows[0] ?? null;
}

async function respond(row: Row, http = 200): Promise<Result> {
  const live = await liveProducts();
  const order = row.data.order_id ? await getOrder(row.data.order_id) : null;
  return { status: http, body: render(row.id, row.status, row.data, live, order ? { id: order.id, status: orderStatusForAcp(order.status) } : undefined) };
}

function orderStatusForAcp(s: string) {
  return s === "authorized" ? "confirmed" : s === "captured" || s === "partially_captured" ? "shipped" : s === "released" || s === "expired" ? "canceled" : s;
}

const notFound = (id: string): Result => ({ status: 404, body: { type: "invalid_request", code: "not_found", message: `No checkout session ${id}.` } });

function itemsFrom(body: Json) {
  // The spec's schema says line_items: [Item]; its examples say items: [{id, quantity}]. Accept both.
  return (body.line_items ?? body.items) as unknown;
}

function applyDetails(data: SessionData, body: Json) {
  if (body.buyer && typeof body.buyer === "object") data.buyer = body.buyer as SessionData["buyer"];
  if (body.fulfillment_details && typeof body.fulfillment_details === "object") data.fulfillment_details = body.fulfillment_details as SessionData["fulfillment_details"];
  const sel = body.selected_fulfillment_options as { option_id?: string }[] | undefined;
  if (Array.isArray(sel) && sel[0]?.option_id && SHIPPING.some((s) => s.id === sel[0].option_id)) data.selected_option = sel[0].option_id!;
}

export async function createSession(body: Json): Promise<Result> {
  const { items, problems } = normalizeItems(itemsFrom(body));
  if (!items.length) return { status: 400, body: { type: "invalid_request", code: "invalid", message: problems.map((p) => p.content).join(" "), param: "$.line_items" } };
  if (body.currency && String(body.currency).toLowerCase() !== "usd")
    return { status: 400, body: { type: "invalid_request", code: "unsupported", message: "This store sells in USD only.", param: "$.currency" } };
  const live = await liveProducts();
  const now = new Date();
  const data: SessionData = {
    items,
    quoted: quoteFor(items, live),
    selected_option: SHIPPING[0].id,
    created_at: now.toISOString(),
    expires_at: new Date(now.getTime() + 24 * 3600e3).toISOString(),
    notices: problems.map((p) => ({ ...p, type: "warning" as const })),
    metadata: typeof body.metadata === "object" ? (body.metadata as Record<string, unknown>) : undefined,
  };
  applyDetails(data, body);
  const id = newId("cs");
  const status = statusFor(data, live);
  await sql()`INSERT INTO checkout_sessions (id, status, data) VALUES (${id}, ${status}, ${JSON.stringify(data)}::jsonb)`;
  await logEvent("session.created", { items, total: amounts(data).total }, { session_id: id });
  return respond({ id, status, data }, 201);
}

export async function getSession(id: string): Promise<Result> {
  const row = await load(id);
  if (!row) return notFound(id);
  if (isOpen(row.status) && new Date(row.data.expires_at) < new Date()) {
    row.status = "expired";
    await save(id, row.status, row.data);
  }
  return respond(row);
}

function isOpen(s: SessionStatus) {
  return s === "not_ready_for_payment" || s === "ready_for_payment" || s === "authentication_required";
}

function closedResult(row: Row): Result | null {
  if (isOpen(row.status)) return null;
  return { status: 409, body: { type: "invalid_request", code: "conflict", message: `Checkout session is ${row.status} and can't be changed.` } };
}

export async function updateSession(id: string, body: Json): Promise<Result> {
  const row = await load(id);
  if (!row) return notFound(id);
  const closed = closedResult(row);
  if (closed) return closed;
  const live = await liveProducts();
  const notices: Message[] = [];
  if (itemsFrom(body) !== undefined) {
    const { items, problems } = normalizeItems(itemsFrom(body));
    if (items.length) row.data.items = items;
    notices.push(...problems.map((p) => ({ ...p, type: "warning" as const })));
  }
  applyDetails(row.data, body);
  // A buyer who reviews the cart again sees today's prices.
  const changed = priceChanges(row.data, live);
  for (const c of changed) notices.push({ type: "warning", code: "price_changed", content_type: "plain", content: `${c.name} is now ${money(c.now)} (was ${money(c.was)}).`, resolution: "requires_buyer_review" });
  row.data.quoted = quoteFor(row.data.items, live);
  row.data.notices = notices;
  row.status = statusFor(row.data, live);
  await save(id, row.status, row.data);
  await logEvent("session.updated", { items: row.data.items, total: amounts(row.data).total, price_changes: changed }, { session_id: id });
  return respond(row);
}

export async function cancelSession(id: string, body: Json): Promise<Result> {
  const row = await load(id);
  if (!row) return notFound(id);
  if (row.status === "canceled") return respond(row);
  const closed = closedResult(row);
  if (closed) return closed;
  row.status = "canceled";
  row.data.notices = [{ type: "info", content_type: "plain", content: "Checkout canceled. Nothing was charged." }];
  await save(id, row.status, row.data);
  await logEvent("session.canceled", { reason: (body.intent_trace as Json | undefined)?.reason_code ?? null }, { session_id: id });
  return respond(row);
}

/**
 * Completes checkout: re-checks price and stock against what the buyer saw, reserves stock,
 * authorizes the total (manual capture) and creates the order. Nothing is captured here.
 */
export async function completeSession(id: string, body: Json): Promise<Result> {
  const row = await load(id);
  if (!row) return notFound(id);
  if (row.status === "completed") return respond(row);
  const closed = closedResult(row);
  if (closed) return closed;

  const pd = body.payment_data as { handler_id?: string; instrument?: { type?: string; credential?: { type?: string; token?: string } } } | undefined;
  const cred = pd?.instrument?.credential;
  if (!cred?.token || !cred.type)
    return { status: 400, body: { type: "invalid_request", code: "missing", message: "payment_data.instrument.credential {type, token} is required.", param: "$.payment_data.instrument.credential" } };
  if (body.buyer && typeof body.buyer === "object") row.data.buyer = body.buyer as SessionData["buyer"];

  const live = await liveProducts();

  // 1. Price moved since the buyer agreed: don't charge, show the new total for review.
  const changed = priceChanges(row.data, live);
  if (changed.length) {
    row.data.quoted = quoteFor(row.data.items, live);
    row.data.notices = changed.map((c) => ({ type: "error" as const, code: "conflict", content_type: "plain" as const, content: `${c.name} changed from ${money(c.was)} to ${money(c.now)} before payment. Review the new total of ${money(amounts(row.data).total)} and confirm again.`, resolution: "requires_buyer_review" }));
    row.status = statusFor(row.data, live);
    await save(id, row.status, row.data);
    await logEvent("complete.blocked_price_changed", { changes: changed }, { session_id: id });
    return respond(row);
  }

  // 2. Anything else missing (address, email, stock).
  const problems = readinessProblems(row.data, live);
  if (problems.length) {
    row.data.notices = [];
    row.status = "not_ready_for_payment";
    await save(id, row.status, row.data);
    await logEvent("complete.blocked_not_ready", { problems: problems.map((p) => p.content) }, { session_id: id });
    return respond(row);
  }

  // 3. Reserve stock atomically, so two buyers can't both get the last unit.
  if (!(await reserveStock(row.data.items))) {
    const now = await liveProducts();
    row.data.notices = [{ type: "error", code: "out_of_stock", content_type: "plain", content: "An item sold out while you were paying. Nothing was charged; review the cart.", resolution: "requires_buyer_review" }];
    row.status = statusFor(row.data, now);
    await save(id, row.status, row.data);
    await logEvent("complete.blocked_sold_out", {}, { session_id: id });
    return respond(row);
  }

  // 4. Authorize only.
  const a = amounts(row.data);
  const orderId = newId("ord");
  const auth = await authorize({ amount: a.total, currency: "usd", credential: { type: cred.type, token: cred.token }, orderId, sessionId: id });
  if (!auth.ok) {
    await releaseStock(row.data.items);
    const needs3ds = auth.declineCode === "requires_3ds";
    row.data.notices = [{ type: "error", code: needs3ds ? "requires_3ds" : "payment_declined", content_type: "plain", content: auth.message ?? "The payment was declined.", resolution: "requires_buyer_input" }];
    row.status = needs3ds ? "authentication_required" : "ready_for_payment";
    await save(id, row.status, row.data);
    await logEvent("payment.authorization_failed", { code: auth.declineCode, message: auth.message }, { session_id: id });
    return respond(row);
  }

  const lines = row.data.items.map((it) => ({ id: it.id, quantity: it.quantity, unit: row.data.quoted[it.id] }));
  await sql()`INSERT INTO orders (id, session_id, payment_intent_id, mode, status, amount_authorized, capture_before, data)
    VALUES (${orderId}, ${id}, ${auth.paymentIntentId}, ${paymentMode()}, 'authorized', ${auth.amountAuthorized}, ${auth.captureBefore ?? null},
            ${JSON.stringify({ lines, shipping: a.shipping, tax: a.tax, credential: auth.credential })}::jsonb)`;
  row.data.order_id = orderId;
  row.data.notices = [{ type: "info", content_type: "plain", content: `${money(a.total)} is on hold on the card. It is captured when the order ships.` }];
  row.status = "completed";
  await save(id, row.status, row.data);
  await logEvent("payment.authorized", { payment_intent: auth.paymentIntentId, amount: auth.amountAuthorized, capture_before: auth.captureBefore, credential: auth.credential, mode: paymentMode() }, { session_id: id, order_id: orderId });
  return respond(row, 200);
}

// ---------------- Merchant side: what happens between authorization and capture ----------------

function orderTotal(o: OrderRow, lines = o.data.lines) {
  const sub = lines.reduce((s, l) => s + l.unit * l.quantity, 0);
  return sub + o.data.shipping + Math.round(sub * 0.08);
}

export async function captureOrder(orderId: string, opts: { dropItemId?: string } = {}): Promise<{ ok: boolean; message: string; order?: OrderRow }> {
  const o = await getOrder(orderId);
  if (!o) return { ok: false, message: "No such order." };
  if (o.status !== "authorized") return { ok: false, message: `Order is ${o.status}; only an authorized order can be captured.` };

  // Capture window: refuse once the hold has lapsed, and release the stock.
  const expired = o.capture_before ? new Date(o.capture_before) < new Date() : false;
  let amount = o.amount_authorized;
  let dropped: { id: string; quantity: number } | undefined;
  if (opts.dropItemId) {
    const keep = o.data.lines.filter((l) => l.id !== opts.dropItemId);
    if (keep.length === o.data.lines.length) return { ok: false, message: "That item isn't in the order." };
    if (!keep.length) return releaseOrder(orderId, "Nothing left to ship");
    dropped = o.data.lines.find((l) => l.id === opts.dropItemId);
    amount = orderTotal(o, keep);
  }
  const r = await capture(o.payment_intent_id!, o.amount_authorized, amount, expired && o.mode === "simulated");
  if (!r.ok) {
    if (r.code === "charge_expired_for_capture" || r.status === "canceled") {
      await sql()`UPDATE orders SET status = 'expired', updated_at = now() WHERE id = ${orderId}`;
      await releaseStock(o.data.lines);
      await logEvent("capture.failed_expired", { message: r.message }, { order_id: orderId, session_id: o.session_id });
      return { ok: false, message: r.message ?? "The authorization expired.", order: (await getOrder(orderId))! };
    }
    await logEvent("capture.failed", { code: r.code, message: r.message }, { order_id: orderId, session_id: o.session_id });
    return { ok: false, message: r.message ?? "Capture failed." };
  }
  const status = dropped ? "partially_captured" : "captured";
  await sql()`UPDATE orders SET status = ${status}, amount_captured = ${r.captured}, updated_at = now(),
              data = data || ${JSON.stringify(dropped ? { note: `${findProduct(dropped.id)?.name} couldn't ship; its share of the hold was released.` } : {})}::jsonb WHERE id = ${orderId}`;
  if (dropped) await releaseStock([dropped]);
  await logEvent(dropped ? "payment.partially_captured" : "payment.captured", { captured: r.captured, released: r.released, dropped: dropped?.id ?? null }, { order_id: orderId, session_id: o.session_id });
  return { ok: true, message: dropped ? `Captured ${money(r.captured!)}; ${money(r.released!)} released back to the card.` : `Captured ${money(r.captured!)}.`, order: (await getOrder(orderId))! };
}

export async function releaseOrder(orderId: string, reason = "Canceled by the store"): Promise<{ ok: boolean; message: string; order?: OrderRow }> {
  const o = await getOrder(orderId);
  if (!o) return { ok: false, message: "No such order." };
  if (o.status !== "authorized") return { ok: false, message: `Order is ${o.status}; only an authorized order can be released.` };
  const r = await release(o.payment_intent_id!);
  if (!r.ok) return { ok: false, message: r.message ?? "Release failed." };
  await sql()`UPDATE orders SET status = 'released', updated_at = now(), data = data || ${JSON.stringify({ note: reason })}::jsonb WHERE id = ${orderId}`;
  await releaseStock(o.data.lines);
  await logEvent("payment.released", { reason, amount: o.amount_authorized }, { order_id: orderId, session_id: o.session_id });
  return { ok: true, message: `Released the ${money(o.amount_authorized)} hold. Nothing was charged.`, order: (await getOrder(orderId))! };
}

/** Simulated orders only: moves the capture deadline into the past to show what expiry does. */
export async function expireSimulatedHold(orderId: string) {
  const o = await getOrder(orderId);
  if (!o) return { ok: false, message: "No such order." };
  if (o.mode !== "simulated") return { ok: false, message: "A real Stripe test authorization can't be aged on demand; Stripe cancels it after about 7 days." };
  await sql()`UPDATE orders SET capture_before = now() - interval '1 minute', updated_at = now() WHERE id = ${orderId}`;
  await logEvent("demo.hold_aged", {}, { order_id: orderId, session_id: o.session_id });
  return { ok: true, message: "The hold's capture deadline is now in the past. Try to capture it." };
}

/** Called by the Stripe webhook: keeps orders in step with what Stripe did on its own. */
export async function syncFromStripe(paymentIntentId: string, event: string, amountReceived?: number) {
  const rows = (await sql()`SELECT * FROM orders WHERE payment_intent_id = ${paymentIntentId}`) as OrderRow[];
  const o = rows[0];
  if (!o) return;
  if (event === "payment_intent.canceled" && o.status === "authorized") {
    await sql()`UPDATE orders SET status = 'expired', updated_at = now() WHERE id = ${o.id}`;
    await releaseStock(o.data.lines);
  }
  if (event === "payment_intent.succeeded" && o.status === "authorized" && amountReceived != null)
    await sql()`UPDATE orders SET status = 'captured', amount_captured = ${amountReceived}, updated_at = now() WHERE id = ${o.id}`;
  await logEvent(`stripe.${event}`, { payment_intent: paymentIntentId }, { order_id: o.id, session_id: o.session_id });
}

export async function sessionEvents(sessionId: string) {
  return (await sql()`SELECT kind, detail, created_at, order_id FROM events WHERE session_id = ${sessionId} ORDER BY id`) as { kind: string; detail: Json; created_at: string; order_id: string | null }[];
}

/** Demo control: changes a product's live price so the next completion has to stop and ask. */
export async function setLivePrice(productId: string, factor: number) {
  const p = findProduct(productId);
  if (!p) return null;
  const price = Math.round(p.price * factor);
  await sql()`UPDATE live_products SET price = ${price}, updated_at = now() WHERE id = ${productId}`;
  return price;
}

/** Demo control: puts every price and stock level back to the catalog values. */
export async function resetStore() {
  const { CATALOG } = await import("./catalog");
  const ids = CATALOG.map((p) => p.id);
  const prices = CATALOG.map((p) => p.price);
  const stocks = CATALOG.map((p) => p.stock);
  await sql()`UPDATE live_products l SET price = r.price, stock = r.stock, updated_at = now()
              FROM unnest(${ids}::text[], ${prices}::int[], ${stocks}::int[]) AS r(id, price, stock) WHERE l.id = r.id`;
}
