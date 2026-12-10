// Builds ACP checkout session objects (spec 2026-04-17) from what we store.
import { CATALOG, SHIPPING, STORE, TAX_RATE, findProduct, money } from "./catalog";
import type { LiveProduct } from "./db";

export const ACP_VERSION = "2026-04-17";

export type SessionStatus =
  | "not_ready_for_payment"
  | "ready_for_payment"
  | "authentication_required"
  | "complete_in_progress"
  | "completed"
  | "canceled"
  | "expired";

export interface Address {
  name: string;
  line_one: string;
  line_two?: string;
  city: string;
  state: string;
  country: string;
  postal_code: string;
}

export interface SessionData {
  items: { id: string; quantity: number }[];
  /** Unit price per product shown to the buyer at the last create or update. */
  quoted: Record<string, number>;
  buyer?: { email: string; first_name?: string; last_name?: string; full_name?: string; phone_number?: string };
  fulfillment_details?: { name?: string; email?: string; phone_number?: string; address?: Address };
  selected_option: string;
  created_at: string;
  expires_at: string;
  order_id?: string;
  /** Messages that belong to the last action (for example a price change found at complete). */
  notices?: Message[];
  metadata?: Record<string, unknown>;
}

export type Message =
  | { type: "info"; content_type: "plain"; content: string; param?: string; severity?: string }
  | { type: "warning"; code?: string; content_type: "plain"; content: string; param?: string; severity?: string; resolution?: string }
  | { type: "error"; code: string; content_type: "plain"; content: string; param?: string; severity?: string; resolution?: string };

export interface Total {
  type: string;
  display_text: string;
  amount: number;
}

export function baseUrl() {
  const fromEnv = process.env.PUBLIC_BASE_URL;
  if (fromEnv) return fromEnv.replace(/\/$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return "http://localhost:3103";
}

const tax = (cents: number) => Math.round(cents * TAX_RATE);

/** Merges duplicate ids and keeps known products only; returns problems for the rest. */
export function normalizeItems(raw: unknown): { items: { id: string; quantity: number }[]; problems: Message[] } {
  const problems: Message[] = [];
  const merged = new Map<string, number>();
  if (!Array.isArray(raw) || raw.length === 0) {
    problems.push({ type: "error", code: "missing", content_type: "plain", content: "Add at least one item.", param: "$.line_items", resolution: "requires_buyer_input" });
    return { items: [], problems };
  }
  raw.forEach((r, i) => {
    const id = typeof r?.id === "string" ? r.id : "";
    const qRaw = r?.quantity ?? 1;
    const quantity = Number.isInteger(qRaw) ? qRaw : NaN;
    if (!findProduct(id)) {
      problems.push({ type: "error", code: "not_found", content_type: "plain", content: `Unknown item id "${id}".`, param: `$.line_items[${i}].id`, resolution: "requires_buyer_input" });
      return;
    }
    if (!(quantity >= 1 && quantity <= 10)) {
      problems.push({ type: "error", code: "quantity_exceeded", content_type: "plain", content: `Quantity for ${id} must be between 1 and 10.`, param: `$.line_items[${i}].quantity`, resolution: "requires_buyer_input" });
      return;
    }
    merged.set(id, (merged.get(id) ?? 0) + quantity);
  });
  const items = [...merged].map(([id, quantity]) => ({ id, quantity: Math.min(quantity, 10) }));
  return { items, problems };
}

export function quoteFor(items: { id: string }[], live: Map<string, LiveProduct>) {
  const quoted: Record<string, number> = {};
  for (const it of items) quoted[it.id] = live.get(it.id)?.price ?? findProduct(it.id)!.price;
  return quoted;
}

/** What the buyer pays, at the quoted prices. */
export function amounts(data: SessionData) {
  const subtotal = data.items.reduce((s, it) => s + data.quoted[it.id] * it.quantity, 0);
  const ship = SHIPPING.find((s) => s.id === data.selected_option) ?? SHIPPING[0];
  const taxAmount = tax(subtotal);
  return { subtotal, shipping: ship.amount, tax: taxAmount, total: subtotal + ship.amount + taxAmount };
}

/** Problems that stop payment right now, worked out from live stock. */
export function readinessProblems(data: SessionData, live: Map<string, LiveProduct>): Message[] {
  const out: Message[] = [];
  data.items.forEach((it, i) => {
    const stock = live.get(it.id)?.stock ?? 0;
    const name = findProduct(it.id)!.name;
    if (stock <= 0)
      out.push({ type: "error", code: "out_of_stock", content_type: "plain", content: `${name} is out of stock. Remove it to continue.`, param: `$.line_items[${i}]`, resolution: "requires_buyer_review" });
    else if (stock < it.quantity)
      out.push({ type: "error", code: "low_stock", content_type: "plain", content: `Only ${stock} of ${name} left. Lower the quantity to continue.`, param: `$.line_items[${i}].quantity`, resolution: "requires_buyer_review" });
  });
  if (!data.fulfillment_details?.address)
    out.push({ type: "error", code: "missing", content_type: "plain", content: "Add a shipping address.", param: "$.fulfillment_details.address", resolution: "requires_buyer_input" });
  if (!data.buyer?.email && !data.fulfillment_details?.email)
    out.push({ type: "error", code: "missing", content_type: "plain", content: "Add the buyer's email for the receipt.", param: "$.buyer.email", resolution: "requires_buyer_input" });
  return out;
}

/** Prices that moved since the buyer saw them. */
export function priceChanges(data: SessionData, live: Map<string, LiveProduct>) {
  return data.items
    .map((it) => ({ id: it.id, name: findProduct(it.id)!.name, was: data.quoted[it.id], now: live.get(it.id)?.price ?? data.quoted[it.id] }))
    .filter((c) => c.was !== c.now);
}

export function paymentHandlers() {
  return [
    {
      id: "stripe_spt",
      name: "stripe_shared_payment_token",
      display_name: "Card via Stripe shared payment token",
      version: ACP_VERSION,
      spec: "https://docs.stripe.com/agentic-commerce/concepts/shared-payment-tokens",
      requires_delegate_payment: true,
      requires_pci_compliance: false,
      psp: "stripe",
      config_schema: "",
      instrument_schemas: [],
      config: { capture: "manual", note: "Funds are authorized at checkout and captured when the order ships." },
    },
    {
      id: "stripe_test_pm",
      name: "stripe_test_payment_method",
      display_name: "Stripe test card (demo only)",
      version: ACP_VERSION,
      spec: "https://docs.stripe.com/testing",
      requires_delegate_payment: false,
      requires_pci_compliance: false,
      psp: "stripe",
      config_schema: "",
      instrument_schemas: [],
      config: { accepts: "pm_card_* test PaymentMethod ids" },
    },
  ];
}

export function render(id: string, status: SessionStatus, data: SessionData, live: Map<string, LiveProduct>, order?: { id: string; status: string }) {
  const currency = STORE.currency;
  const lineItems = data.items.map((it) => {
    const p = findProduct(it.id)!;
    const unit = data.quoted[it.id];
    const base = unit * it.quantity;
    const t = tax(base);
    const stock = live.get(it.id)?.stock ?? 0;
    return {
      id: `li_${it.id}`,
      item: { id: it.id, name: p.name, unit_amount: unit },
      quantity: it.quantity,
      name: p.name,
      description: p.summary,
      unit_amount: unit,
      product_id: p.id,
      category: p.category,
      availability_status: stock <= 0 ? "out_of_stock" : stock < 5 ? "low_stock" : "in_stock",
      available_quantity: Math.max(stock, 0),
      max_quantity_per_order: 10,
      totals: [
        { type: "items_base_amount", display_text: "Item price", amount: base },
        { type: "subtotal", display_text: "Subtotal", amount: base },
        { type: "tax", display_text: "Tax", amount: t },
        { type: "total", display_text: "Total", amount: base + t },
      ],
    };
  });
  const a = amounts(data);
  const totals: Total[] = [
    { type: "items_base_amount", display_text: "Items", amount: a.subtotal },
    { type: "subtotal", display_text: "Subtotal", amount: a.subtotal },
    { type: "fulfillment", display_text: "Shipping", amount: a.shipping },
    { type: "tax", display_text: `Tax (${Math.round(TAX_RATE * 100)}%)`, amount: a.tax },
    { type: "total", display_text: "Total", amount: a.total },
  ];
  const open = status !== "completed" && status !== "canceled" && status !== "expired";
  const messages: Message[] = [...(data.notices ?? [])];
  if (open) messages.push(...readinessProblems(data, live));
  if (open)
    messages.push({
      type: "info",
      content_type: "plain",
      content: `Card payments are authorized now and captured when the order ships. Total ${money(a.total)}.`,
    });
  const base = baseUrl();
  return {
    id,
    protocol: { version: ACP_VERSION },
    status,
    currency,
    locale: "en-US",
    buyer: data.buyer,
    line_items: lineItems,
    fulfillment_details: data.fulfillment_details,
    fulfillment_options: SHIPPING.map((s) => ({
      type: "shipping",
      id: s.id,
      title: s.title,
      description: s.subtitle,
      carrier: "Demo Post",
      totals: [
        { type: "fulfillment", display_text: s.title, amount: s.amount },
        { type: "total", display_text: "Total", amount: s.amount },
      ],
    })),
    selected_fulfillment_options: [{ type: "shipping", option_id: data.selected_option, item_ids: lineItems.map((l) => l.id) }],
    totals,
    messages,
    links: [
      { type: "terms_of_use", title: "Terms", url: `${base}/policies#terms` },
      { type: "return_policy", title: "Returns", url: `${base}/policies#returns` },
      { type: "privacy_policy", title: "Privacy", url: `${base}/policies#privacy` },
    ],
    capabilities: { payment: { handlers: paymentHandlers() } },
    created_at: data.created_at,
    expires_at: data.expires_at,
    continue_url: `${base}/checkout/${id}`,
    metadata: { store: STORE.name, demo: true },
    ...(order ? { order: { type: "order", id: order.id, checkout_session_id: id, permalink_url: `${base}/orders/${order.id}`, status: order.status } } : {}),
  };
}

export function statusFor(data: SessionData, live: Map<string, LiveProduct>): SessionStatus {
  return readinessProblems(data, live).length ? "not_ready_for_payment" : "ready_for_payment";
}

export function catalogIds() {
  return CATALOG.map((p) => p.id);
}
