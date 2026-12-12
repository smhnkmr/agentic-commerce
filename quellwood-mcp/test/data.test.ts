// The scenarios must land on any day: check a whole year of request times.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Clock, callCentreDaily, conversionMonthly, followUpsDue, pipelineSummary, sample } from "../src/lib/data.ts";

const start = Date.UTC(2026, 0, 1, 0, 0);
const times = Array.from({ length: 366 * 4 }, (_, i) => start + i * 6 * 3600_000); // every 6 hours for a year

test("exactly 3 quiet deals quoted in the last 7 days, always Priya, Tom and Mei", () => {
  for (const ms of times) {
    const c = new Clock(ms);
    const { deals } = sample(c);
    const since = c.iso(ms - 7 * 86400_000);
    const quiet = deals.filter((d) => d.quote && d.quote.sent_at >= since && !["settled", "lost"].includes(d.stage)
      && (!d.last_customer_reply_at || d.last_customer_reply_at < d.quote.sent_at)).map((d) => d.id).sort();
    assert.deepEqual(quiet, ["QL-2041", "QL-2047", "QL-2052"], c.iso(ms));
  }
});

test("nothing in the sample is dated in the future, except due and settlement dates", () => {
  for (const ms of times) {
    const c = new Clock(ms);
    const now = c.iso(ms);
    const w = sample(c);
    for (const d of w.deals) {
      for (const x of [d.created_at, d.last_activity_at, d.last_customer_reply_at, d.quote?.sent_at, ...d.notes.map((n) => n.at), ...d.activity.map((a) => a.at)]) {
        if (x) assert.ok(x <= now, `${d.id} ${x} > ${now}`);
      }
    }
    for (const t of w.threads) for (const m of t.messages) assert.ok(m.at <= now, `${t.id}`);
    for (const k of w.calls) assert.ok(k.at <= now, k.id);
  }
});

test("last month's conversion report exists and reports stay small", () => {
  for (const ms of times.filter((_, i) => i % 20 === 0)) {
    const c = new Clock(ms);
    const w = sample(c);
    const conv = conversionMonthly(c);
    assert.ok(!("error" in conv) && conv.lead_to_settlement_pct === 20.4);
    for (const r of [conv, pipelineSummary(c, w), followUpsDue(c, w), callCentreDaily(c, w), ...w.deals, ...w.calls, ...w.threads]) {
      assert.ok(JSON.stringify(r).length < 4000, `too big at ${c.iso(ms)}`);
    }
  }
});
