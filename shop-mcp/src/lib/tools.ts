import { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import { SHIPPING, TAX_RATE, findProduct, money, searchCatalog, type Product } from "./catalog";

type McpServer = Parameters<Parameters<typeof createMcpHandler>[0]>[0];

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

const idSchema = z.string().min(1).max(64);
const lineSchema = z.object({
  id: idSchema.describe("Product id, e.g. grinder-burr-48"),
  quantity: z.number().int().min(1).max(10).describe("Units, 1 to 10"),
});
const itemsSchema = z.array(lineSchema).min(1).max(10);

const stockStatus = (p: Product) => (p.stock <= 0 ? "out_of_stock" : p.stock <= 5 ? "low_stock" : "in_stock");
const stockText = (p: Product) =>
  p.stock <= 0 ? "out of stock" : p.stock <= 5 ? `low stock (${p.stock} left)` : `in stock (${p.stock})`;

const productOut = z.object({
  id: z.string(), name: z.string(), category: z.string(), price_usd: z.number(),
  price_display: z.string(), stock: z.number(), stock_status: z.string(), rating: z.number(),
});
const toOut = (p: Product) => ({
  id: p.id, name: p.name, category: p.category, price_usd: p.price / 100, price_display: money(p.price),
  stock: p.stock, stock_status: stockStatus(p), rating: p.rating,
});

type Result = { content: { type: "text"; text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean };
const ok = (text: string, structured: Record<string, unknown>): Result => ({
  content: [{ type: "text", text }], structuredContent: structured,
});
const fail = (text: string): Result => ({ content: [{ type: "text", text }], isError: true });

/** Merge duplicate ids and validate against the catalog. Returns lines or an error message. */
function resolveLines(items: { id: string; quantity: number }[]) {
  const merged = new Map<string, number>();
  for (const it of items) merged.set(it.id, (merged.get(it.id) ?? 0) + it.quantity);
  const unknown = [...merged.keys()].filter((id) => !findProduct(id));
  if (unknown.length) {
    return { error: `Unknown product id${unknown.length > 1 ? "s" : ""}: ${unknown.join(", ")}. Use search_products to find valid ids.` };
  }
  const lines = [...merged].map(([id, quantity]) => ({ product: findProduct(id)!, quantity }));
  return { lines };
}

export function registerTools(server: McpServer) {
  server.registerTool("search_products", {
    title: "Search products",
    description: "Search the Kettle & Pine catalog. All filters are optional. Results are sorted by rating.",
    inputSchema: z.object({
      query: z.string().max(100).optional().describe("Keywords, e.g. 'grinder' or 'light roast'"),
      category: z.enum(["grinder", "brewer", "kettle", "scale", "beans", "accessory"]).optional(),
      max_price_usd: z.number().positive().max(100000).optional().describe("Maximum price in US dollars"),
      in_stock_only: z.boolean().optional(),
      limit: z.number().int().min(1).max(20).optional().describe("Max results, default 10"),
    }),
    outputSchema: z.object({ count: z.number(), products: z.array(productOut) }),
    annotations: { title: "Search products", ...READ_ONLY },
  }, async (a) => {
    const rows = searchCatalog({
      query: a.query, category: a.category, maxPrice: a.max_price_usd != null ? Math.round(a.max_price_usd * 100) : undefined,
      inStockOnly: a.in_stock_only, limit: a.limit,
    });
    const text = rows.length
      ? rows.map((p) => `${p.image} ${p.name} (${p.id}): ${money(p.price)}, ${stockText(p)}, rated ${p.rating}`).join("\n")
      : "No products matched those filters.";
    return ok(text, { count: rows.length, products: rows.map(toOut) });
  });

  server.registerTool("get_product", {
    title: "Get product details",
    description: "Full details for one product, including specs.",
    inputSchema: z.object({ id: idSchema }),
    outputSchema: z.object({ product: productOut.extend({ summary: z.string(), specs: z.record(z.string(), z.string()), image: z.string() }) }),
    annotations: { title: "Get product details", ...READ_ONLY },
  }, async ({ id }) => {
    const p = findProduct(id);
    if (!p) return fail(`Unknown product id: ${id}. Use search_products to find valid ids.`);
    const specs = Object.entries(p.specs).map(([k, v]) => `  ${k}: ${v}`).join("\n");
    const text = `${p.image} ${p.name} (${p.id})\n${p.summary}\nPrice: ${money(p.price)}\nStock: ${stockText(p)}\nRating: ${p.rating}/5\nSpecs:\n${specs}`;
    return ok(text, { product: { ...toOut(p), summary: p.summary, specs: p.specs, image: p.image } });
  });

  server.registerTool("compare_products", {
    title: "Compare products",
    description: "Compare 2 to 4 products side by side. Returns a markdown table and a short best-for line per product, based only on catalog data.",
    inputSchema: z.object({ ids: z.array(idSchema).min(2).max(4) }),
    outputSchema: z.object({
      products: z.array(productOut.extend({ specs: z.record(z.string(), z.string()), best_for: z.array(z.string()) })),
      table_markdown: z.string(),
    }),
    annotations: { title: "Compare products", ...READ_ONLY },
  }, async ({ ids }) => {
    const unique = [...new Set(ids)];
    if (unique.length < 2) return fail("Provide at least 2 different product ids to compare.");
    const unknown = unique.filter((id) => !findProduct(id));
    if (unknown.length) return fail(`Unknown product id${unknown.length > 1 ? "s" : ""}: ${unknown.join(", ")}. Use search_products to find valid ids.`);
    const ps = unique.map((id) => findProduct(id)!);
    const minPrice = Math.min(...ps.map((p) => p.price));
    const maxRating = Math.max(...ps.map((p) => p.rating));
    const best = ps.map((p) => {
      const tags: string[] = [];
      if (p.price === minPrice) tags.push("lowest price");
      if (p.rating === maxRating) tags.push("highest rated");
      if (p.stock > 5) tags.push("well stocked");
      else if (p.stock > 0) tags.push("in stock (limited)");
      else tags.push("currently unavailable");
      return tags;
    });
    const specKeys = [...new Set(ps.flatMap((p) => Object.keys(p.specs)))];
    const row = (label: string, f: (p: Product) => string) => `| ${label} | ${ps.map(f).join(" | ")} |`;
    const table = [
      `| | ${ps.map((p) => p.name).join(" | ")} |`,
      `|---|${ps.map(() => "---").join("|")}|`,
      row("Price", (p) => money(p.price)),
      row("Rating", (p) => `${p.rating}/5`),
      row("Stock", stockText),
      ...specKeys.map((k) => row(k, (p) => p.specs[k] ?? "-")),
    ].join("\n");
    const bestLines = ps.map((p, i) => `${p.name}: ${best[i].join(", ")}`).join("\n");
    return ok(`${table}\n\nBest for:\n${bestLines}`, {
      products: ps.map((p, i) => ({ ...toOut(p), specs: p.specs, best_for: best[i] })),
      table_markdown: table,
    });
  });

  server.registerTool("check_availability", {
    title: "Check availability",
    description: "Check stock for a list of items. Returns in_stock, short or out_of_stock per line, plus a subtotal for the lines that can be filled in full.",
    inputSchema: z.object({ items: itemsSchema }),
    outputSchema: z.object({
      lines: z.array(z.object({ id: z.string(), name: z.string(), quantity: z.number(), available: z.number(), status: z.enum(["in_stock", "short", "out_of_stock"]), line_total_usd: z.number() })),
      all_available: z.boolean(),
      subtotal_usd: z.number(),
    }),
    annotations: { title: "Check availability", ...READ_ONLY },
  }, async ({ items }) => {
    const r = resolveLines(items);
    if (r.error) return fail(r.error);
    let subtotal = 0;
    const lines = r.lines!.map(({ product: p, quantity }) => {
      const status = p.stock <= 0 ? "out_of_stock" : p.stock < quantity ? "short" : "in_stock";
      const total = status === "in_stock" ? p.price * quantity : 0;
      subtotal += total;
      return { id: p.id, name: p.name, quantity, available: p.stock, status, line_total_usd: total / 100 } as const;
    });
    const text = lines.map((l) => `${l.name} x${l.quantity}: ${l.status === "in_stock" ? "in stock" : l.status === "short" ? `short, only ${l.available} available` : "out of stock"}`).join("\n")
      + `\nSubtotal (available lines): ${money(subtotal)}`;
    return ok(text, { lines, all_available: lines.every((l) => l.status === "in_stock"), subtotal_usd: subtotal / 100 });
  });

  server.registerTool("start_checkout", {
    title: "Start checkout",
    description: "Start a checkout for the given items. When the checkout service is connected this creates a real session and returns the continue_url where the buyer pays; otherwise it returns a local price quote only and no session is created. The buyer always pays on the continue_url page, never in chat.",
    inputSchema: z.object({
      items: itemsSchema,
      shipping: z.enum(["ship-standard", "ship-express"]).optional().describe("Defaults to ship-standard"),
    }),
    outputSchema: z.object({
      connected: z.boolean(),
      session_id: z.string().nullable(),
      status: z.string(),
      continue_url: z.string().nullable(),
      totals: z.record(z.string(), z.unknown()),
    }),
    annotations: { title: "Start checkout", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  }, async ({ items, shipping }) => {
    const r = resolveLines(items);
    if (r.error) return fail(r.error);
    const problems: string[] = [];
    for (const { product: p, quantity } of r.lines!) {
      if (p.stock <= 0) problems.push(`${p.name} (${p.id}) is out of stock`);
      else if (p.stock < quantity) problems.push(`${p.name} (${p.id}): only ${p.stock} available, ${quantity} requested`);
    }
    if (problems.length) return fail(`Cannot start checkout: ${problems.join("; ")}.`);
    const lines = r.lines!.map((l) => ({ id: l.product.id, quantity: l.quantity }));

    const ship = SHIPPING.find((s) => s.id === (shipping ?? "ship-standard"))!;
    const subtotal = r.lines!.reduce((s, l) => s + l.product.price * l.quantity, 0);
    const tax = Math.round(subtotal * TAX_RATE);
    const total = subtotal + ship.amount + tax;
    const base = process.env.ACP_BASE_URL?.replace(/\/+$/, "");
    const key = process.env.ACP_API_KEY;
    let failure = "";
    if (base && key) {
      try {
        const res = await fetch(`${base}/checkout_sessions`, {
          method: "POST",
          headers: { Authorization: `Bearer ${key}`, "API-Version": "2026-04-17", "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
          body: JSON.stringify({ line_items: lines, currency: "usd", capabilities: {}, selected_fulfillment_options: [{ type: "shipping", option_id: ship.id, item_ids: [] }] }),
          signal: AbortSignal.timeout(15000),
        });
        const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
        if (res.ok && body && typeof body.id === "string") {
          // ACP returns totals as a list of {type, amount} in cents; turn it into the same shape as the local quote.
          const list = Array.isArray(body.totals) ? (body.totals as { type: string; amount: number }[]) : [];
          const pick = (t: string) => list.find((x) => x.type === t)?.amount;
          const totals = { subtotal: (pick("subtotal") ?? subtotal) / 100, shipping: (pick("fulfillment") ?? ship.amount) / 100, tax: (pick("tax") ?? tax) / 100, total: (pick("total") ?? total) / 100, currency: "usd", shipping_option: ship.id };
          const url = typeof body.continue_url === "string" ? body.continue_url : null;
          const status = typeof body.status === "string" ? body.status : "created";
          const text = `Checkout session ${body.id} created (status: ${status}). Total ${money(totals.total * 100)}: subtotal ${money(totals.subtotal * 100)}, shipping ${money(totals.shipping * 100)}, tax ${money(totals.tax * 100)}.\n${url ? `The buyer adds their details and pays here (card authorized now, charged when it ships): ${url}` : "No continue_url was returned."}`;
          return ok(text, { connected: true, session_id: body.id, status, continue_url: url, totals });
        }
        failure = `the checkout service answered ${res.status}`;
      } catch {
        failure = "the checkout service could not be reached";
      }
    }

    const why = failure ? `${failure}` : "ACP_BASE_URL and ACP_API_KEY are not set";
    const text = `The checkout service isn't connected (${why}), so no session was created and nothing can be paid for yet. Local quote only:\n`
      + `Subtotal: ${money(subtotal)}\n${ship.title}: ${money(ship.amount)}\nTax (${TAX_RATE * 100}%): ${money(tax)}\nTotal: ${money(total)}`;
    return ok(text, {
      connected: false, session_id: null, status: "quote_only", continue_url: null,
      totals: { subtotal: subtotal / 100, shipping: ship.amount / 100, tax: tax / 100, total: total / 100, currency: "usd", shipping_option: ship.id },
    });
  });
}

