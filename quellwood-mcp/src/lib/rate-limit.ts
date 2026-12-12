// Best-effort rate limit per client IP, kept in the memory of one server instance (no store).
// Generous on purpose: agent runs reach the server from shared cloud IPs, so the limit only stops
// a flood, never a normal demo run.

const WINDOW_MS = 60_000;
export const LIMIT_PER_WINDOW = 300;
const MAX_KEYS = 5_000;

const hits = new Map<string, { start: number; count: number }>();

export function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  return (fwd ? fwd.split(",")[0] : req.headers.get("x-real-ip") ?? "unknown").trim() || "unknown";
}

/** True when the request is allowed. */
export function allow(key: string, now = Date.now()): boolean {
  const entry = hits.get(key);
  if (!entry || now - entry.start >= WINDOW_MS) {
    if (hits.size >= MAX_KEYS) {
      for (const [k, v] of hits) if (now - v.start >= WINDOW_MS) hits.delete(k);
      if (hits.size >= MAX_KEYS) hits.clear();
    }
    hits.set(key, { start: now, count: 1 });
    return true;
  }
  entry.count += 1;
  return entry.count <= LIMIT_PER_WINDOW;
}
