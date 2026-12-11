"use client";

import { useCallback, useEffect, useState } from "react";
import { CATALOG, money } from "@/lib/catalog";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

interface LogEntry {
  label: string;
  status?: number;
  call?: Json;
  response?: Json;
}

const SAMPLE = {
  buyer: { email: "buyer@example.com", first_name: "Sam", last_name: "Rivera" },
  fulfillment_details: {
    name: "Sam Rivera",
    email: "buyer@example.com",
    address: { name: "Sam Rivera", line_one: "12 Harbor Street", city: "Portland", state: "OR", country: "US", postal_code: "97201" },
  },
};

const STARTER: Record<string, number> = { "grinder-burr-48": 1, "beans-ethiopia": 2 };

export default function Walkthrough({ initialSessionId }: { initialSessionId?: string }) {
  const [cart, setCart] = useState<Record<string, number>>(STARTER);
  const [session, setSession] = useState<Json | null>(null);
  const [order, setOrder] = useState<Json | null>(null);
  const [events, setEvents] = useState<Json[]>([]);
  const [mode, setMode] = useState<string>("");
  const [log, setLog] = useState<LogEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; kind?: "err" | "hold" } | null>(null);

  const call = useCallback(async (payload: Json, label: string) => {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch("/api/demo", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
      const data = await res.json();
      if (!res.ok) {
        setNote({ text: data.error ?? "Something went wrong.", kind: "err" });
        return;
      }
      if (data.mode) setMode(data.mode);
      if (data.session) setSession(data.session);
      if ("order" in data) setOrder(data.order);
      if (data.events) setEvents(data.events);
      if (data.call) setLog((l) => [{ label, status: data.status, call: data.call, response: data.response }, ...l]);
      if (data.note) setNote({ text: data.note, kind: "hold" });
      if (data.result) setNote({ text: data.result.message, kind: data.result.ok ? undefined : "err" });
    } catch {
      setNote({ text: "The demo server didn't answer. Try again.", kind: "err" });
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (initialSessionId) call({ action: "state", session_id: initialSessionId }, "Load session");
    else fetch("/api/health").then((r) => r.json()).then((d) => setMode(d.payments)).catch(() => {});
  }, [initialSessionId, call]);

  const sid = session?.id as string | undefined;
  const status = session?.status as string | undefined;
  const total = (session?.totals as Json[] | undefined)?.find((t) => t.type === "total")?.amount ?? 0;
  const open = status === "ready_for_payment" || status === "not_ready_for_payment" || status === "authentication_required";
  const hasDetails = Boolean(session?.fulfillment_details?.address);
  const blockedByPrice = (session?.messages as Json[] | undefined)?.some((m) => m.code === "conflict");
  const cartLines = Object.entries(cart).filter(([, q]) => q > 0);

  const stepState = (n: number) => {
    const at = !sid ? 1 : open ? (hasDetails ? 3 : 2) : status === "completed" ? 4 : 5;
    return n < at ? "done" : n === at ? "now" : "";
  };

  return (
    <div className="grid">
      <div>
        <section className={`panel step ${stepState(1)}`}>
          <h2>
            <span className="n">1</span>
            The agent builds a cart
          </h2>
          <div className="pad">
            <p className="sub">It sends the chosen items to <code>POST /checkout_sessions</code>. The store prices them and says what's missing.</p>
            {!sid && (
              <>
                <div className="items">
                  {CATALOG.map((p) => (
                    <label key={p.id} className={`item ${p.stock <= 0 ? "out" : ""}`}>
                      <input type="checkbox" checked={(cart[p.id] ?? 0) > 0} disabled={p.stock <= 0} onChange={(e) => setCart((c) => ({ ...c, [p.id]: e.target.checked ? 1 : 0 }))} />
                      <span>
                        {p.image} {p.name}
                      </span>
                      <span className="price">{p.stock <= 0 ? "Out of stock" : money(p.price)}</span>
                      <input type="number" min={1} max={10} aria-label={`Quantity of ${p.name}`} value={cart[p.id] || 1} disabled={!cart[p.id]} onChange={(e) => setCart((c) => ({ ...c, [p.id]: Math.max(1, Math.min(10, Number(e.target.value) || 1)) }))} />
                    </label>
                  ))}
                </div>
                <button disabled={busy || !cartLines.length} onClick={() => call({ action: "start", items: cartLines.map(([id, quantity]) => ({ id, quantity })) }, "Create checkout session")}>
                  Create checkout session
                </button>
              </>
            )}
            {sid && <SessionSummary session={session!} />}
          </div>
        </section>

        <section className={`panel step ${stepState(2)}`}>
          <h2>
            <span className="n">2</span>
            The buyer confirms who and where
          </h2>
          <div className="pad">
            <p className="sub">The agent fills in the email and shipping address with <code>POST /checkout_sessions/{"{id}"}</code>.</p>
            <button disabled={busy || !sid || !open || hasDetails} onClick={() => call({ action: "update", session_id: sid, body: SAMPLE }, "Add buyer and address")}>
              Add sample buyer and address
            </button>
          </div>
        </section>

        <section className={`panel step ${stepState(3)}`}>
          <h2>
            <span className="n">3</span>
            The agent pays: authorize only
          </h2>
          <div className="pad">
            <p className="sub">
              It sends a payment token to <code>…/complete</code>. The store checks price and stock again, reserves the stock and places a hold for the total. Nothing is charged yet.
            </p>
            <div className="row">
              <button disabled={busy || status !== "ready_for_payment"} onClick={() => call({ action: "pay", session_id: sid }, "Complete with a test card")}>
                Pay {total ? money(total) : ""} with a test card
              </button>
              <button className="ghost" disabled={busy || status !== "ready_for_payment"} onClick={() => call({ action: "pay", session_id: sid, card: "decline" }, "Complete with a declining card")}>
                Try a card that declines
              </button>
            </div>
            <p className="sub" style={{ marginTop: 12 }}>What if the price changes before payment?</p>
            <div className="row">
              <button className="ghost" disabled={busy || !open} onClick={() => call({ action: "reprice", session_id: sid, product_id: session?.line_items?.[0]?.item?.id, factor: 1.15 }, "Raise a price")}>
                Raise the first item's price 15%
              </button>
              {blockedByPrice && (
                <button disabled={busy} onClick={() => call({ action: "update", session_id: sid, body: {} }, "Buyer reviews the new total")}>
                  Buyer accepts the new total
                </button>
              )}
              {open && (
                <button className="warn" disabled={busy} onClick={() => call({ action: "cancel", session_id: sid }, "Cancel checkout")}>
                  Cancel checkout
                </button>
              )}
            </div>
          </div>
        </section>

        <section className={`panel step ${stepState(4)}`}>
          <h2>
            <span className="n">4</span>
            The store ships, then captures
          </h2>
          <div className="pad">
            <p className="sub">Capture happens on the merchant side, inside the card's hold window (about 7 days). Uncaptured money goes back to the card.</p>
            <div className="row">
              <button disabled={busy || order?.status !== "authorized"} onClick={() => call({ action: "capture", order_id: order?.id, session_id: sid }, "Capture")}>
                Ship and capture everything
              </button>
              {(order?.data?.lines?.length ?? 0) > 1 && (
                <button className="ghost" disabled={busy || order?.status !== "authorized"} onClick={() => call({ action: "capture_partial", order_id: order?.id, item_id: order?.data?.lines?.[0]?.id, session_id: sid }, "Partial capture")}>
                  First item can't ship: capture the rest
                </button>
              )}
              <button className="warn" disabled={busy || order?.status !== "authorized"} onClick={() => call({ action: "release", order_id: order?.id, session_id: sid }, "Release")}>
                Cancel and release the hold
              </button>
              {order?.mode === "simulated" && (
                <button className="ghost" disabled={busy || order?.status !== "authorized"} onClick={() => call({ action: "age", order_id: order?.id, session_id: sid }, "Age the hold")}>
                  Let the hold expire
                </button>
              )}
            </div>
          </div>
        </section>

        <div className="row">
          {sid && !initialSessionId && (
            <button className="ghost" onClick={() => { setSession(null); setOrder(null); setEvents([]); setLog([]); setNote(null); }}>
              Start over
            </button>
          )}
          <button className="ghost" disabled={busy} onClick={() => call({ action: "reset", session_id: sid }, "Reset store")}>
            Reset prices and stock
          </button>
        </div>
      </div>

      <div>
        <section className="panel" aria-live="polite">
          <h2>Money on the card</h2>
          <div className="pad">
          <MoneyBar session={session} order={order} />
          {note && <p className={`note ${note.kind ?? ""}`}>{note.text}</p>}
          {mode === "simulated" && (
            <p className="note hold">No Stripe test key is set on this deployment, so payments are simulated: the states match Stripe's, but no PaymentIntent is created.</p>
          )}
          </div>
        </section>
        {events.length > 0 && (
          <section className="panel">
            <h2>Store log</h2>
            <div className="pad">
            <ul className="events">
              {events.map((e, i) => (
                <li key={i}>
                  <time>{new Date(e.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</time>
                  <span className="mono">{e.kind}</span>
                </li>
              ))}
            </ul>
            </div>
          </section>
        )}
        {log.length > 0 && (
          <section className="panel">
            <h2>Protocol traffic</h2>
            <div className="pad">
            <p className="sub">The ACP requests an agent sends, and this store's responses. Newest first.</p>
            <div className="log">
              {log.map((l, i) => (
                <details key={log.length - i} open={i === 0}>
                  <summary>
                    <span>{l.label}</span>
                    <span className="st">
                      {l.call?.method} {l.call?.path}, status {l.status}
                    </span>
                  </summary>
                  <pre>{JSON.stringify({ request: l.call?.body, response: l.response }, null, 2)}</pre>
                </details>
              ))}
            </div>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

function SessionSummary({ session }: { session: Json }) {
  const messages = (session.messages as Json[]).filter((m) => m.type !== "info" || session.status !== "ready_for_payment");
  return (
    <>
      <dl className="kv">
        <dt>Session</dt>
        <dd className="mono">{session.id}</dd>
        <dt>Status</dt>
        <dd className="mono">{session.status}</dd>
      </dl>
      <table className="totals">
        <tbody>
          {(session.line_items as Json[]).map((li) => (
            <tr key={li.id}>
              <td>
                {li.quantity} × {li.name}
              </td>
              <td>{money(li.unit_amount * li.quantity)}</td>
            </tr>
          ))}
          {(session.totals as Json[])
            .filter((t) => t.type !== "items_base_amount")
            .map((t) => (
              <tr key={t.type}>
                <td>{t.display_text}</td>
                <td>{money(t.amount)}</td>
              </tr>
            ))}
        </tbody>
      </table>
      {messages.length > 0 && (
        <ul className="msgs">
          {messages.map((m, i) => (
            <li key={i} className={m.type}>
              {m.content}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function MoneyBar({ session, order }: { session: Json | null; order: Json | null }) {
  const total = (session?.totals as Json[] | undefined)?.find((t) => t.type === "total")?.amount ?? 0;
  if (!order) {
    return (
      <>
        <div className="bar" role="img" aria-label="No hold yet" />
        <p className="sub" style={{ marginTop: 8 }}>
          {session ? `Nothing is held yet. The total is ${money(total)}.` : "Start a checkout to see the hold, capture and release here."}
        </p>
      </>
    );
  }
  const held = order.amount_authorized as number;
  const captured = order.amount_captured as number;
  const st = order.status as string;
  const released = st === "released" || st === "expired" ? held : st === "partially_captured" ? held - captured : 0;
  const stillHeld = st === "authorized" ? held : 0;
  const pct = (n: number) => `${(n / held) * 100}%`;
  return (
    <>
      <div className="bar money" role="img" aria-label={`Held ${money(stillHeld)}, captured ${money(captured)}, released ${money(released)}`}>
        {captured > 0 && <div className="cap" style={{ flexBasis: pct(captured) }}>Captured {money(captured)}</div>}
        {stillHeld > 0 && <div className="held" style={{ flexBasis: pct(stillHeld) }}>On hold {money(stillHeld)}</div>}
        {released > 0 && <div className="rel" style={{ flexBasis: pct(released) }}>Released {money(released)}</div>}
      </div>
      <div className="legend">
        <span><i style={{ background: "var(--hold)" }} />on hold, not charged</span>
        <span><i style={{ background: "var(--ok)" }} />captured</span>
        <span><i style={{ background: "var(--release)" }} />released to the card</span>
      </div>
      <dl className="kv">
        <dt>Order</dt>
        <dd className="mono">{order.id}</dd>
        <dt>Payment</dt>
        <dd className="mono">{order.payment_intent_id}</dd>
        <dt>Status</dt>
        <dd className="mono">{st}</dd>
        {order.capture_before && (
          <>
            <dt>Capture before</dt>
            <dd>{new Date(order.capture_before).toLocaleString()}</dd>
          </>
        )}
        {order.data?.credential && (
          <>
            <dt>Credential</dt>
            <dd>{order.data.credential === "spt" ? "Stripe shared payment token" : order.data.credential === "test_payment_method" ? "Test PaymentMethod" : "Simulated"}</dd>
          </>
        )}
        {order.data?.note && (
          <>
            <dt>Note</dt>
            <dd>{order.data.note}</dd>
          </>
        )}
      </dl>
    </>
  );
}
