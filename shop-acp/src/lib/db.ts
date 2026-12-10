import { neon } from "@neondatabase/serverless";
import { CATALOG } from "./catalog";

let _sql: ReturnType<typeof neon> | null = null;

export function sql() {
  if (!_sql) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    _sql = neon(url);
  }
  return _sql;
}

let ready: Promise<void> | null = null;

/** Creates the tables on first use and seeds live prices and stock from the catalog. */
export function ensureSchema() {
  if (!ready) {
    ready = (async () => {
      const q = sql();
      await q`CREATE TABLE IF NOT EXISTS live_products (id text PRIMARY KEY, price integer NOT NULL, stock integer NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())`;
      await q`CREATE TABLE IF NOT EXISTS checkout_sessions (id text PRIMARY KEY, status text NOT NULL, data jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`;
      await q`CREATE TABLE IF NOT EXISTS orders (id text PRIMARY KEY, session_id text NOT NULL, payment_intent_id text, mode text NOT NULL, status text NOT NULL, amount_authorized integer NOT NULL, amount_captured integer NOT NULL DEFAULT 0, capture_before timestamptz, data jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`;
      await q`CREATE TABLE IF NOT EXISTS idempotency_keys (key text PRIMARY KEY, request_hash text NOT NULL, status_code integer NOT NULL, response jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now())`;
      await q`CREATE TABLE IF NOT EXISTS events (id bigserial PRIMARY KEY, session_id text, order_id text, kind text NOT NULL, detail jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now())`;
      const ids = CATALOG.map((p) => p.id);
      const prices = CATALOG.map((p) => p.price);
      const stocks = CATALOG.map((p) => p.stock);
      await q`INSERT INTO live_products (id, price, stock)
              SELECT * FROM unnest(${ids}::text[], ${prices}::int[], ${stocks}::int[])
              ON CONFLICT (id) DO NOTHING`;
    })().catch((e) => {
      ready = null;
      throw e;
    });
  }
  return ready;
}

export interface LiveProduct {
  id: string;
  price: number;
  stock: number;
}

export async function liveProducts(): Promise<Map<string, LiveProduct>> {
  await ensureSchema();
  const rows = (await sql()`SELECT id, price, stock FROM live_products`) as LiveProduct[];
  return new Map(rows.map((r) => [r.id, r]));
}

export async function logEvent(kind: string, detail: Record<string, unknown>, ids: { session_id?: string; order_id?: string } = {}) {
  await sql()`INSERT INTO events (session_id, order_id, kind, detail) VALUES (${ids.session_id ?? null}, ${ids.order_id ?? null}, ${kind}, ${JSON.stringify(detail)}::jsonb)`;
}

/**
 * Takes stock for every line, or for none. A single statement decrements only rows that still
 * have enough stock; if fewer rows changed than were asked for, the changed ones are put back.
 */
export async function reserveStock(lines: { id: string; quantity: number }[]): Promise<boolean> {
  const ids = lines.map((l) => l.id);
  const qty = lines.map((l) => l.quantity);
  const changed = (await sql()`
    UPDATE live_products p SET stock = p.stock - r.q, updated_at = now()
    FROM unnest(${ids}::text[], ${qty}::int[]) AS r(id, q)
    WHERE p.id = r.id AND p.stock >= r.q
    RETURNING p.id`) as { id: string }[];
  if (changed.length === lines.length) return true;
  if (changed.length) {
    const back = lines.filter((l) => changed.some((c) => c.id === l.id));
    await releaseStock(back);
  }
  return false;
}

export async function releaseStock(lines: { id: string; quantity: number }[]) {
  if (!lines.length) return;
  const ids = lines.map((l) => l.id);
  const qty = lines.map((l) => l.quantity);
  await sql()`
    UPDATE live_products p SET stock = p.stock + r.q, updated_at = now()
    FROM unnest(${ids}::text[], ${qty}::int[]) AS r(id, q)
    WHERE p.id = r.id`;
}
