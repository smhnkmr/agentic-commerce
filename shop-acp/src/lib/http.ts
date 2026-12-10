import { createHash, timingSafeEqual } from "node:crypto";
import { ensureSchema, sql } from "./db";
import { ACP_VERSION } from "./session";

type Json = Record<string, unknown>;

export function acpError(status: number, type: "invalid_request" | "processing_error" | "service_unavailable", code: string, message: string, param?: string) {
  return { status, body: { type, code, message, ...(param ? { param } : {}) } };
}

function bearerOk(req: Request) {
  const want = process.env.ACP_API_KEY ?? "";
  const got = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!want || !got) return false;
  const a = Buffer.from(want);
  const b = Buffer.from(got);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Wraps an ACP endpoint: checks the bearer key and API-Version, enforces Idempotency-Key on POST,
 * replays a stored response for a repeated key and refuses the same key with a different body.
 */
export async function acpEndpoint(req: Request, route: string, handler: (body: Json) => Promise<{ status: number; body: unknown }>) {
  const requestId = req.headers.get("request-id") ?? undefined;
  const echo = (h: Record<string, string>) => ({ ...h, ...(requestId ? { "Request-Id": requestId } : {}), "API-Version": ACP_VERSION });
  const send = (status: number, body: unknown, extra: Record<string, string> = {}) => Response.json(body, { status, headers: echo(extra) });

  if (!bearerOk(req)) return send(401, acpError(401, "invalid_request", "unauthorized", "Send Authorization: Bearer <key>.").body);
  const version = req.headers.get("api-version");
  if (!version) return send(400, acpError(400, "invalid_request", "missing_api_version", "Send the API-Version header.").body);

  try {
    await ensureSchema();
  } catch {
    return send(503, acpError(503, "service_unavailable", "database_unavailable", "The store database is not reachable. Try again shortly.").body);
  }

  if (req.method === "GET") {
    const r = await handler({});
    return send(r.status, r.body);
  }

  const key = req.headers.get("idempotency-key");
  if (!key) return send(400, acpError(400, "invalid_request", "idempotency_key_required", "POST requests need an Idempotency-Key header.").body);
  if (key.length > 255) return send(400, acpError(400, "invalid_request", "invalid_idempotency_key", "Idempotency-Key is longer than 255 characters.").body);

  const text = await req.text();
  let body: Json = {};
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      return send(400, acpError(400, "invalid_request", "invalid_json", "The request body is not valid JSON.").body);
    }
  }
  const hash = createHash("sha256").update(`${route}\n${text}`).digest("hex");
  const storeKey = `${route}:${key}`;
  const prior = (await sql()`SELECT request_hash, status_code, response FROM idempotency_keys WHERE key = ${storeKey}`) as { request_hash: string; status_code: number; response: unknown }[];
  if (prior.length) {
    if (prior[0].request_hash !== hash)
      return send(422, acpError(422, "invalid_request", "idempotency_conflict", "This Idempotency-Key was already used with a different request body.").body);
    return send(prior[0].status_code, prior[0].response, { "Idempotency-Key": key, "Idempotent-Replayed": "true" });
  }

  const r = await handler(body);
  if (r.status < 500)
    await sql()`INSERT INTO idempotency_keys (key, request_hash, status_code, response) VALUES (${storeKey}, ${hash}, ${r.status}, ${JSON.stringify(r.body)}::jsonb) ON CONFLICT (key) DO NOTHING`;
  return send(r.status, r.body, { "Idempotency-Key": key });
}

export function newId(prefix: string) {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
}
