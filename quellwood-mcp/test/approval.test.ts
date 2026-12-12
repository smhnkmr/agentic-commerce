// Run: npm test   (node --experimental-strip-types --test test/)
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { signApprovalToken, verifyApprovalToken } from "../src/lib/approval.ts";

const SECRET = "test-secret-not-the-real-one";
const now = Math.floor(Date.now() / 1000);
const exp = now + 2 * 60 * 60;

test("valid token is accepted and carries the item id", () => {
  const t = signApprovalToken("a1", exp, SECRET);
  assert.deepEqual(verifyApprovalToken(t, SECRET), { ok: true, itemId: "a1", exp });
});

test("matches the spec formula independently computed", () => {
  const sig = createHmac("sha256", SECRET).update(`a2.${exp}`).digest("base64url");
  assert.equal(verifyApprovalToken(`a2.${exp}.${sig}`, SECRET).ok, true);
  assert.equal(signApprovalToken("a2", exp, SECRET), `a2.${exp}.${sig}`);
});

test("item id containing dots still verifies", () => {
  assert.equal(verifyApprovalToken(signApprovalToken("run.7.a3", exp, SECRET), SECRET).ok, true);
});

test("tampered signature is refused", () => {
  const t = signApprovalToken("a1", exp, SECRET);
  const flipped = t.slice(0, -1) + (t.endsWith("A") ? "B" : "A");
  assert.deepEqual(verifyApprovalToken(flipped, SECRET), { ok: false, reason: "bad_signature" });
});

test("tampered item id or expiry is refused", () => {
  const [, e, sig] = signApprovalToken("a1", exp, SECRET).split(".");
  assert.equal(verifyApprovalToken(`a9.${e}.${sig}`, SECRET).ok, false);
  assert.equal(verifyApprovalToken(`a1.${exp + 3600}.${sig}`, SECRET).ok, false);
});

test("token signed with another secret is refused", () => {
  assert.deepEqual(verifyApprovalToken(signApprovalToken("a1", exp, "other"), SECRET), { ok: false, reason: "bad_signature" });
});

test("expired token is refused", () => {
  const t = signApprovalToken("a1", now - 1, SECRET);
  assert.deepEqual(verifyApprovalToken(t, SECRET), { ok: false, reason: "expired" });
  // exactly at exp is already expired
  assert.equal(verifyApprovalToken(signApprovalToken("a1", now, SECRET), SECRET, now).ok, false);
});

test("missing secret refuses everything", () => {
  const t = signApprovalToken("a1", exp, SECRET);
  assert.deepEqual(verifyApprovalToken(t, undefined), { ok: false, reason: "no_secret" });
  assert.deepEqual(verifyApprovalToken(t, ""), { ok: false, reason: "no_secret" });
});

test("malformed tokens are refused", () => {
  for (const bad of [undefined, null, 42, "", "abc", "a1.notanumber.sig", ".123.sig", "a1.123.", "a1..sig", "x".repeat(600)]) {
    assert.equal(verifyApprovalToken(bad, SECRET).ok, false, String(bad));
  }
});
