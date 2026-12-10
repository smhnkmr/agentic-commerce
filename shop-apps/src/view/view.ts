// The in-chat view. It runs inside the host's sandboxed iframe and talks to the host over the
// MCP Apps bridge (postMessage JSON-RPC): it receives tool results, calls server tools, opens
// links through the host and keeps the model informed about the cart.
import { App } from "@modelcontextprotocol/ext-apps";

type Card = { id: string; name: string; category: string; price: number; price_display: string; stock: number; rating: number; summary: string; specs: Record<string, string>; image: string };
type Quote = { rows: { id: string; name: string; quantity: number; line_total: number }[]; problems: string[]; subtotal: number; tax: number; total: number; shipping: { id: string; title: string; amount: number } };
type Checkout = { id: string; status: string; total: number; continue_url: string } | null;

const app = new App({ name: "Kettle & Pine shop", version: "1.0.0" }, {}, { autoResize: true });

const state = {
  view: "loading" as "loading" | "grid" | "product",
  products: [] as Card[],
  product: null as Card | null,
  related: [] as Card[],
  known: new Map<string, Card>(),
  cart: new Map<string, number>(),
  shipping: "ship-standard",
  quote: null as Quote | null,
  checkout: undefined as Checkout | undefined,
  busy: false,
  error: "",
  filtersLabel: "",
};

const $ = (sel: string) => document.querySelector(sel) as HTMLElement;
const money = (c: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(c / 100);
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const stockLabel = (p: Card) => (p.stock <= 0 ? `<span class="stock out">Out of stock</span>` : p.stock <= 5 ? `<span class="stock low">${p.stock} left</span>` : `<span class="stock">In stock</span>`);

function applyTheme() {
  const ctx = app.getHostContext();
  document.documentElement.dataset.theme = ctx?.theme === "dark" ? "dark" : "light";
}

app.onhostcontextchanged = () => applyTheme();

app.ontoolinput = () => {
  if (state.view === "loading") render();
};

app.ontoolresult = (result) => {
  const sc = (result.structuredContent ?? {}) as Record<string, unknown>;
  if (result.isError) {
    state.error = textOf(result) || "The store couldn't do that.";
  } else if (sc.view === "grid") {
    state.view = "grid";
    state.products = sc.products as Card[];
    const f = sc.filters as { query: string | null; category: string | null; max_price_usd: number | null };
    state.filtersLabel = [f.query && `"${f.query}"`, f.category, f.max_price_usd != null && `under $${f.max_price_usd}`].filter(Boolean).join(", ");
  } else if (sc.view === "product") {
    state.view = "product";
    state.product = sc.product as Card;
    state.related = (sc.related as Card[]) ?? [];
  }
  for (const p of [...state.products, ...state.related, ...(state.product ? [state.product] : [])]) state.known.set(p.id, p);
  render();
};

function textOf(r: { content?: { type: string; text?: string }[] }) {
  return (r.content ?? []).filter((c) => c.type === "text").map((c) => c.text).join("\n");
}

async function requote() {
  state.checkout = undefined;
  if (!state.cart.size) {
    state.quote = null;
    render();
    void tellModel();
    return;
  }
  state.busy = true;
  render();
  try {
    const r = await app.callServerTool({ name: "quote_cart", arguments: { items: cartItems(), shipping: state.shipping } });
    state.quote = r.isError ? null : ((r.structuredContent as { quote: Quote }).quote);
    state.error = r.isError ? textOf(r) : "";
  } catch {
    state.error = "Couldn't price the cart. Try again.";
  }
  state.busy = false;
  render();
  void tellModel();
}

const cartItems = () => [...state.cart].map(([id, quantity]) => ({ id, quantity }));

/** Keeps the model's picture of the cart current without posting a chat message. */
async function tellModel() {
  if (!app.getHostCapabilities()?.updateModelContext) return;
  const lines = cartItems().map((i) => `${i.quantity} x ${state.known.get(i.id)?.name ?? i.id} (${i.id})`);
  try {
    await app.updateModelContext({
      content: [{ type: "text", text: lines.length ? `The user's Kettle & Pine cart: ${lines.join(", ")}.${state.quote ? ` Total ${money(state.quote.total)}.` : ""}` : "The user's Kettle & Pine cart is empty." }],
      structuredContent: { cart: cartItems(), total: state.quote?.total ?? null },
    });
  } catch {
    /* host may not support it */
  }
}

function add(id: string) {
  state.cart.set(id, Math.min(10, (state.cart.get(id) ?? 0) + 1));
  void requote();
}

function setQty(id: string, q: number) {
  if (q <= 0) state.cart.delete(id);
  else state.cart.set(id, Math.min(10, q));
  void requote();
}

async function checkout() {
  state.busy = true;
  state.error = "";
  render();
  try {
    const r = await app.callServerTool({ name: "create_checkout", arguments: { items: cartItems(), shipping: state.shipping } });
    if (r.isError) state.error = textOf(r);
    else {
      state.checkout = (r.structuredContent as { checkout: Checkout }).checkout;
      if (state.checkout && app.getHostCapabilities()?.message) {
        // Lets the conversation continue from here ("anything else?"), as the user would.
        await app.sendMessage({ role: "user", content: [{ type: "text", text: `I started checkout ${state.checkout.id} for ${money(state.checkout.total)}.` }] }).catch(() => {});
      }
    }
  } catch {
    state.error = "Checkout didn't start. Try again.";
  }
  state.busy = false;
  render();
}

async function openCheckout() {
  if (!state.checkout?.continue_url) return;
  const r = await app.openLink({ url: state.checkout.continue_url }).catch(() => ({ isError: true }));
  if (r?.isError) state.error = `Your chat app blocked the link. Open it yourself: ${state.checkout.continue_url}`;
  render();
}

function productCard(p: Card) {
  return `<article class="card">
    <button class="pic" data-show="${p.id}" aria-label="Details for ${esc(p.name)}">${p.image}</button>
    <div class="body">
      <h3><button class="link" data-show="${p.id}">${esc(p.name)}</button></h3>
      <p class="sum">${esc(p.summary)}</p>
      <div class="meta"><span class="price">${p.price_display}</span><span class="rating" aria-label="Rated ${p.rating} of 5">★ ${p.rating.toFixed(1)}</span>${stockLabel(p)}</div>
    </div>
    <button class="add" data-add="${p.id}" ${p.stock <= 0 ? "disabled" : ""}>${state.cart.has(p.id) ? `In cart (${state.cart.get(p.id)})` : "Add to cart"}</button>
  </article>`;
}

function render() {
  const root = $("#root");
  let main = "";
  if (state.view === "loading") main = `<p class="muted">Loading the store…</p>`;
  if (state.view === "grid")
    main = `<header class="head"><h2>Kettle &amp; Pine</h2><span class="muted">${state.products.length} result${state.products.length === 1 ? "" : "s"}${state.filtersLabel ? ` for ${esc(state.filtersLabel)}` : ""}</span></header>
      ${state.products.length ? `<div class="grid">${state.products.map(productCard).join("")}</div>` : `<p class="muted">Nothing matched. Ask for something else, like "beans" or "kettles".</p>`}`;
  if (state.view === "product" && state.product) {
    const p = state.product;
    main = `<header class="head"><button class="link back" data-back>← All products</button></header>
      <section class="detail">
        <div class="bigpic" aria-hidden="true">${p.image}</div>
        <div>
          <h2>${esc(p.name)}</h2>
          <p>${esc(p.summary)}</p>
          <div class="meta"><span class="price">${p.price_display}</span><span class="rating">★ ${p.rating.toFixed(1)}</span>${stockLabel(p)}</div>
          <dl class="specs">${Object.entries(p.specs).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>
          <button class="add primary" data-add="${p.id}" ${p.stock <= 0 ? "disabled" : ""}>${state.cart.has(p.id) ? `Add another (${state.cart.get(p.id)} in cart)` : "Add to cart"}</button>
        </div>
      </section>
      ${state.related.length ? `<h3 class="sub">Also in ${esc(p.category)}s</h3><div class="grid">${state.related.map(productCard).join("")}</div>` : ""}`;
  }

  const q = state.quote;
  const cart = state.cart.size
    ? `<aside class="cart" aria-label="Cart">
        <h3>Your cart</h3>
        <ul>${cartItems().map(({ id, quantity }) => {
          const p = state.known.get(id);
          return `<li><span>${p?.image ?? ""} ${esc(p?.name ?? id)}</span>
            <span class="qty"><button data-qty="${id}" data-d="-1" aria-label="One fewer">−</button><span>${quantity}</span><button data-qty="${id}" data-d="1" aria-label="One more">+</button></span>
            <span class="num">${p ? money(p.price * quantity) : ""}</span></li>`;
        }).join("")}</ul>
        <label class="ship">Shipping
          <select data-ship><option value="ship-standard" ${state.shipping === "ship-standard" ? "selected" : ""}>Standard, 3-5 days ($6.00)</option><option value="ship-express" ${state.shipping === "ship-express" ? "selected" : ""}>Express, 1-2 days ($15.00)</option></select>
        </label>
        ${q ? `<dl class="totals"><dt>Subtotal</dt><dd>${money(q.subtotal)}</dd><dt>Shipping</dt><dd>${money(q.shipping.amount)}</dd><dt>Tax</dt><dd>${money(q.tax)}</dd><dt class="t">Total</dt><dd class="t">${money(q.total)}</dd></dl>` : ""}
        ${q?.problems.length ? `<p class="err">${q.problems.map(esc).join(" ")}</p>` : ""}
        ${state.checkout
          ? `<div class="done"><p><strong>Checkout started.</strong> ${money(state.checkout.total)} will be held on the card and charged when it ships.</p><button class="primary" data-open>Review and pay</button></div>`
          : state.checkout === null
            ? `<p class="muted">The checkout service isn't connected on this server, so this is a quote only.</p>`
            : `<button class="primary" data-checkout ${state.busy || !q || q.problems.length ? "disabled" : ""}>${state.busy ? "Working…" : "Check out"}</button>`}
      </aside>`
    : "";

  root.innerHTML = `${main}${cart}${state.error ? `<p class="err" role="alert">${esc(state.error)}</p>` : ""}`;
  reportSize();
}

// autoResize covers most changes; this also reports the height right after each render, once
// layout has settled, so the host never clips the first paint.
let connected = false;
function reportSize() {
  if (!connected) return;
  requestAnimationFrame(() => {
    void app.sendSizeChanged({ height: Math.ceil(document.documentElement.getBoundingClientRect().height) }).catch(() => {});
  });
}

document.addEventListener("click", (e) => {
  const t = (e.target as HTMLElement).closest("button") as HTMLButtonElement | null;
  if (!t || t.disabled) return;
  if (t.dataset.add) add(t.dataset.add);
  else if (t.dataset.qty) setQty(t.dataset.qty, (state.cart.get(t.dataset.qty) ?? 0) + Number(t.dataset.d));
  else if (t.dataset.show) void showProduct(t.dataset.show);
  else if ("back" in t.dataset) void browseAll();
  else if ("checkout" in t.dataset) void checkout();
  else if ("open" in t.dataset) void openCheckout();
});

document.addEventListener("change", (e) => {
  const s = e.target as HTMLSelectElement;
  if ("ship" in s.dataset) {
    state.shipping = s.value;
    void requote();
  }
});

async function showProduct(id: string) {
  const r = await app.callServerTool({ name: "show_product", arguments: { id } }).catch(() => null);
  if (r) app.ontoolresult?.(r as never);
}

async function browseAll() {
  const r = await app.callServerTool({ name: "browse_products", arguments: {} }).catch(() => null);
  if (r) app.ontoolresult?.(r as never);
}

render();
app.connect().then(() => {
  connected = true;
  applyTheme();
  render();
});
