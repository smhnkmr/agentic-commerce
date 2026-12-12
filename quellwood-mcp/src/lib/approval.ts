// The write-tool guardrail. A person approves an item in the showroom; the runner then signs a token for it:
//   token = "<item_id>.<exp_unix>.<sig>",  sig = base64url(HMAC-SHA256(COS_APPROVAL_SECRET, "<item_id>.<exp_unix>"))
// The key is the secret string as-is (UTF-8). This server refuses every write without a valid, unexpired token,
// and refuses all writes when the secret is not configured.
import { createHmac, timingSafeEqual } from "node:crypto";

export const REFUSED = "Refused: this action needs a person's approval. Ask the approver first.";

export type Verdict =
  | { ok: true; itemId: string; exp: number }
  | { ok: false; reason: "no_secret" | "malformed" | "bad_signature" | "expired" };

const sign = (payload: string, secret: string) => createHmac("sha256", secret).update(payload).digest("base64url");

/** Used by the showroom runner (and the tests). exp is unix seconds. */
export function signApprovalToken(itemId: string, exp: number, secret: string): string {
  return `${itemId}.${exp}.${sign(`${itemId}.${exp}`, secret)}`;
}

export function verifyApprovalToken(
  token: unknown,
  secret: string | undefined,
  nowSec: number = Math.floor(Date.now() / 1000),
): Verdict {
  if (!secret) return { ok: false, reason: "no_secret" };
  if (typeof token !== "string" || token.length < 5 || token.length > 512) return { ok: false, reason: "malformed" };
  // item_id may itself contain dots, so split from the right.
  const last = token.lastIndexOf(".");
  const prev = last > 0 ? token.lastIndexOf(".", last - 1) : -1;
  if (prev <= 0) return { ok: false, reason: "malformed" };
  const itemId = token.slice(0, prev);
  const expStr = token.slice(prev + 1, last);
  const sig = token.slice(last + 1);
  if (!/^\d{1,12}$/.test(expStr) || !sig) return { ok: false, reason: "malformed" };

  const expected = Buffer.from(sign(`${itemId}.${expStr}`, secret), "utf8");
  const given = Buffer.from(sig, "utf8");
  // Length is public (always 43 chars for SHA-256 base64url); the content compare is constant-time.
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return { ok: false, reason: "bad_signature" };

  const exp = Number(expStr);
  if (exp <= nowSec) return { ok: false, reason: "expired" };
  return { ok: true, itemId, exp };
}
