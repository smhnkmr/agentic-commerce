// MCP tools for the Kettle & Pine in-chat shop. Two tools render an interactive view (MCP Apps);
// every tool also returns complete text, so a client that can't render the view still works.
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import type { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import { CATALOG, SHIPPING, STORE, TAX_RATE, findProduct, money, searchCatalog, type Product } from "./catalog";
import { VIEW_HTML } from "@/generated/view-html";

type McpServer = Parameters<Parameters<typeof createMcpHandler>[0]>[0];

export const VIEW_URI = "ui://kettle-pine/shop-view.html";

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const categories = ["grinder", "brewer", "kettle", "scale", "beans", "accessory"] as const;
const lineSchema = z.object({ id: z.string().min(1).max(64), quantity: z.number().int().min(1).max(10) });

const card = (p: Product) => ({
  id: p.id,
  name: p.name,
  category: p.category,
  price: p.price,
  price_display: money(p.price),
  stock: p.stock,
  rating: p.rating,
  summary: p.summary,
  specs: p.specs,
  image: p.image,
});

const stockText = (p: Product) => (p.stock <= 0 ? "out of stock" : p.stock <= 5 ? `only ${p.stock} left` : "in stock");

type Result = { content: { type: "text"; text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean };
const fail = (text: string): Result => ({ content: [{ type: "text", text }], isError: true });

function quote(lines: { id: string; quantity: number }[], shippingId = SHIPPING[0].id) {
  const merged = new Map<string, number>();
  for (const l of lines) merged.set(l.id, Math.min(10, (merged.get(l.id) ?? 0) + l.quantity));
  const unknown = [...merged.keys()].filter((id) => !findProduct(id));
  if (unknown.length) return { error: `Unknown product id: ${unknown.join(", ")}.` };
  const rows = [...merged].map(([id, quantity]) => {
    const p = findProduct(id)!;
    return { id, name: p.name, quantity, unit: p.price, line_total: p.price * quantity, stock: p.stock };
  });
  const problems = rows.filter((r) => r.stock < r.quantity).map((r) => (r.stock <= 0 ? `${r.name} is out of stock.` : `Only ${r.stock} of ${r.name} left.`));
  const ship = SHIPPING.find((s) => s.id === shippingId) ?? SHIPPING[0];
  const subtotal = rows.reduce((s, r) => s + r.line_total, 0);
  const tax = Math.round(subtotal * TAX_RATE);
  return { rows, problems, shipping: ship, subtotal, tax, total: subtotal + ship.amount + tax };
}

function quoteText(q: Exclude<ReturnType<typeof quote>, { error: string }>) {
  return [
    ...q.rows.map((r) => `- ${r.quantity} x ${r.name}: ${money(r.line_total)}`),
    `Subtotal ${money(q.subtotal)}, ${q.shipping.title} ${money(q.shipping.amount)}, tax ${money(q.tax)}`,
    `Total ${money(q.total)}`,
    ...q.problems,
  ].join("\n");
}

export function registerTools(server: McpServer) {
  // The view: one HTML file with its script and styles inlined. It needs no outside network access.
  registerAppResource(
    server,
    "Kettle & Pine shop view",
    VIEW_URI,
    { description: "Interactive product cards, cart and checkout for the Kettle & Pine demo store.", _meta: { ui: { prefersBorder: true } } },
    async () => ({
      contents: [{ uri: VIEW_URI, mimeType: RESOURCE_MIME_TYPE, text: VIEW_HTML, _meta: { ui: { prefersBorder: true, csp: { connectDomains: [], resourceDomains: [] } } } }],
    }),
  );

  registerAppTool(
    server,
    "browse_products",
    {
      title: "Browse products",
      description:
        "Show Kettle & Pine coffee gear as interactive product cards the user can add to a cart. Filters are optional. Clients without UI support get the same list as text.",
      inputSchema: z.object({
        query: z.string().max(100).optional().describe("Keywords, e.g. 'grinder' or 'light roast'"),
        category: z.enum(categories).optional(),
        max_price_usd: z.number().positive().max(100000).optional(),
      }),
      annotations: { title: "Browse products", ...READ_ONLY },
      _meta: { ui: { resourceUri: VIEW_URI } },
    },
    async ({ query, category, max_price_usd }): Promise<Result> => {
      const rows = searchCatalog({ query, category, maxPrice: max_price_usd != null ? Math.round(max_price_usd * 100) : undefined, limit: 12 });
      const heading = rows.length ? `${rows.length} product${rows.length === 1 ? "" : "s"} at ${STORE.name}:` : `No products matched at ${STORE.name}.`;
      const text = [heading, ...rows.map((p) => `- ${p.name} (${p.id}): ${money(p.price)}, rated ${p.rating}, ${stockText(p)}. ${p.summary}`)].join("\n");
      return {
        content: [{ type: "text", text: `${text}\n\nTo buy, call create_checkout with the product ids and quantities.` }],
        structuredContent: { view: "grid", filters: { query: query ?? null, category: category ?? null, max_price_usd: max_price_usd ?? null }, products: rows.map(card) },
      };
    },
  );

  registerAppTool(
    server,
    "show_product",
    {
      title: "Show a product",
      description: "Show one Kettle & Pine product in detail, with its specs and an add-to-cart control.",
      inputSchema: z.object({ id: z.string().min(1).max(64).describe("Product id from browse_products") }),
      annotations: { title: "Show a product", ...READ_ONLY },
      _meta: { ui: { resourceUri: VIEW_URI } },
    },
    async ({ id }): Promise<Result> => {
      const p = findProduct(id);
      if (!p) return fail(`Unknown product id "${id}". Use browse_products to find ids.`);
      const specs = Object.entries(p.specs).map(([k, v]) => `${k}: ${v}`).join("; ");
      return {
        content: [{ type: "text", text: `${p.name} (${p.id}): ${money(p.price)}, rated ${p.rating}, ${stockText(p)}.\n${p.summary}\nSpecs: ${specs}` }],
        structuredContent: { view: "product", product: card(p), related: CATALOG.filter((q) => q.category === p.category && q.id !== p.id).slice(0, 3).map(card) },
      };
    },
  );

  // Only the view calls this (visibility "app"): it prices the cart as the user edits it.
  registerAppTool(
    server,
    "quote_cart",
    {
      title: "Price a cart",
      description: "Price a cart: subtotal, shipping, tax and total. Used by the shop view.",
      inputSchema: z.object({ items: z.array(lineSchema).min(1).max(12), shipping: z.enum(["ship-standard", "ship-express"]).optional() }),
      annotations: { title: "Price a cart", ...READ_ONLY },
      _meta: { ui: { resourceUri: VIEW_URI, visibility: ["app"] } },
    },
    async ({ items, shipping }): Promise<Result> => {
      const q = quote(items, shipping);
      if ("error" in q) return fail(q.error!);
      return { content: [{ type: "text", text: quoteText(q) }], structuredContent: { quote: { ...q, shipping: { id: q.shipping.id, title: q.shipping.title, amount: q.shipping.amount } } } };
    },
  );

  server.registerTool(
    "create_checkout",
    {
      title: "Start checkout",
      description:
        "Start a checkout for a cart at Kettle & Pine. Returns the order total and a secure link where the buyer reviews and pays (the card is authorized now and charged when the order ships). Works from the cart in the view or directly from chat.",
      inputSchema: z.object({ items: z.array(lineSchema).min(1).max(12), shipping: z.enum(["ship-standard", "ship-express"]).optional() }),
      annotations: { title: "Start checkout", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async ({ items, shipping }): Promise<Result> => {
      const q = quote(items, shipping);
      if ("error" in q) return fail(q.error!);
      if (q.problems.length) return fail(`Can't start checkout: ${q.problems.join(" ")}`);
      const base = process.env.ACP_BASE_URL?.replace(/\/$/, "");
      const key = process.env.ACP_API_KEY;
      if (!base || !key)
        return {
          content: [{ type: "text", text: `Checkout service isn't connected on this deployment, so no session was created. Quote:\n${quoteText(q)}` }],
          structuredContent: { checkout: null, quote: { total: q.total, subtotal: q.subtotal, tax: q.tax, shipping: q.shipping.amount } },
        };
      try {
        const body = { line_items: q.rows.map((r) => ({ id: r.id, quantity: r.quantity })), currency: "usd", capabilities: {}, selected_fulfillment_options: [{ type: "shipping", option_id: q.shipping.id, item_ids: [] }] };
        const res = await fetch(`${base}/checkout_sessions`, {
          method: "POST",
          headers: { authorization: `Bearer ${key}`, "api-version": "2026-04-17", "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
          body: JSON.stringify(body),
        });
        const s = (await res.json()) as { id?: string; status?: string; continue_url?: string; totals?: { type: string; amount: number }[]; message?: string };
        if (!res.ok || !s.id) return fail(`The checkout service refused the cart: ${s.message ?? res.status}.`);
        const total = s.totals?.find((t) => t.type === "total")?.amount ?? q.total;
        return {
          content: [{ type: "text", text: `Checkout ${s.id} started. Total ${money(total)}. The buyer finishes here (card authorized now, charged when it ships): ${s.continue_url}\n${quoteText(q)}` }],
          structuredContent: { checkout: { id: s.id, status: s.status, total, continue_url: s.continue_url } },
        };
      } catch {
        return fail("The checkout service didn't answer. Try again in a moment.");
      }
    },
  );
}
