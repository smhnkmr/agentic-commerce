import { test } from "node:test";
import assert from "node:assert/strict";
import { allow, LIMIT_PER_WINDOW } from "../src/lib/rate-limit.ts";

test("allows up to the limit, then refuses, then resets after a minute", () => {
  const t0 = 1_000_000;
  for (let i = 0; i < LIMIT_PER_WINDOW; i++) assert.equal(allow("ip-a", t0), true);
  assert.equal(allow("ip-a", t0 + 10), false);
  assert.equal(allow("ip-b", t0 + 10), true);
  assert.equal(allow("ip-a", t0 + 60_000), true);
});
