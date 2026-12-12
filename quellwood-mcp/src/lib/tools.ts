import { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import { REFUSED, verifyApprovalToken } from "./approval";
import {
  CHANNELS, Clock, DOCS, PRODUCTS, STAFF, STAGES, callCentreDaily, conversionMonthly, followUpsDue, pipelineSummary, sample,
  type Deal, type Stage, type Thread,
} from "./data";

type McpServer = Parameters<Parameters<typeof createMcpHandler>[0]>[0];

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
const SAMPLE_NOTE = "Sample system: nothing real was sent or changed.";

type Result = { content: { type: "text"; text: string }[]; isError?: boolean };
const json = (data: unknown): Result => ({ content: [{ type: "text", text: JSON.stringify(data) }] });
const fail = (text: string): Result => ({ content: [{ type: "text", text }], isError: true });

const stageEnum = z.enum(STAGES as [Stage, ...Stage[]]);
const productEnum = z.enum(PRODUCTS as [Deal["product"], ...Deal["product"][]]);
const docIds = Object.keys(DOCS) as [string, ...string[]];
const tokenField = z.string().max(1000).optional()
  .describe("Required. The approval_token the approver returned for this exact item. Without a valid one the call is refused.");

const dealRow = (d: Deal) => ({
  id: d.id, customer: d.customer, product: d.product, amount: d.amount, stage: d.stage, owner: d.owner,
  quote: d.quote ? { lender: d.quote.lender, rate: d.quote.rate, comparison_rate: d.quote.comparison_rate, sent_at: d.quote.sent_at } : null,
  last_customer_reply_at: d.last_customer_reply_at, next_step: d.next_step, next_step_due: d.next_step_due,
});

const awaiting = (t: Thread) => (t.direction_of_last === "inbound" ? "us" : t.direction_of_last === "outbound" ? "customer" : "none");
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

/** Check the approval token; returns the refusal result or null when the write may proceed. */
function refuse(token: string | undefined, tool: string): Result | null {
  const v = verifyApprovalToken(token, process.env.COS_APPROVAL_SECRET);
  if (v.ok) return null;
  console.warn(`[quellwood-mcp] ${tool} refused: ${v.reason}`); // never log the token or the secret
  return fail(REFUSED);
}
const itemOf = (token: string | undefined) => token!.slice(0, token!.lastIndexOf(".", token!.lastIndexOf(".") - 1));
const done = (token: string | undefined, text: string, extra: Record<string, unknown> = {}) =>
  json({ ok: true, done: text, approval_item: itemOf(token), ...extra, note: SAMPLE_NOTE });

export function registerTools(server: McpServer) {
  // ------------------------------------------------------------------ CRM
  server.registerTool("crm_search_deals", {
    title: "Search CRM deals",
    description:
      "Search Quellwood Lending's CRM deals (sample data). All filters optional and combined with AND. " +
      "To find leads that went quiet after a quote, use quoted_within_days (e.g. 7) with no_reply_since_quote=true. " +
      "Returns id, customer, product, amount (AUD), stage, owner, quote {lender, rate, comparison_rate, sent_at}, last_customer_reply_at, next_step. " +
      "Use crm_get_deal for notes and activity.",
    inputSchema: z.object({
      stage: stageEnum.optional(),
      product: productEnum.optional(),
      quoted_within_days: z.number().int().min(1).max(90).optional().describe("Only deals whose quote was sent in the last N days"),
      no_reply_since_quote: z.boolean().optional().describe("true = only deals where the customer has not replied since the quote was sent"),
      stuck_days: z.number().int().min(1).max(90).optional().describe("Only open deals with no activity for at least N days"),
      owner: z.string().max(60).optional().describe("Broker name, e.g. 'Josh Pereira'"),
      limit: z.number().int().min(1).max(12).optional().describe("Max results, default 10"),
    }),
    annotations: { title: "Search CRM deals", ...READ_ONLY },
  }, async (a) => {
    const { c, deals } = sample();
    let rows = deals;
    if (a.stage) rows = rows.filter((d) => d.stage === a.stage);
    if (a.product) rows = rows.filter((d) => d.product === a.product);
    if (a.owner) rows = rows.filter((d) => d.owner.toLowerCase().includes(a.owner!.toLowerCase()));
    if (a.quoted_within_days) {
      const since = c.iso(c.nowMs - a.quoted_within_days * 86400_000);
      rows = rows.filter((d) => d.quote && d.quote.sent_at >= since);
    }
    if (a.no_reply_since_quote) {
      rows = rows.filter((d) => d.quote && !["settled", "lost"].includes(d.stage) && (!d.last_customer_reply_at || d.last_customer_reply_at < d.quote.sent_at));
    }
    if (a.stuck_days) {
      const since = c.iso(c.nowMs - a.stuck_days * 86400_000);
      rows = rows.filter((d) => !["settled", "lost"].includes(d.stage) && d.last_activity_at < since);
    }
    rows = [...rows].sort((x, y) => (y.quote?.sent_at ?? y.last_activity_at).localeCompare(x.quote?.sent_at ?? x.last_activity_at));
    const limit = a.limit ?? 10;
    return json({ as_of: c.iso(c.nowMs), total: rows.length, shown: Math.min(limit, rows.length), deals: rows.slice(0, limit).map(dealRow) });
  });

  server.registerTool("crm_get_deal", {
    title: "Get CRM deal",
    description: "Full detail for one CRM deal: contact email, consent, quote (lender, rate, comparison rate, term, repayment, validity), notes and activity history.",
    inputSchema: z.object({ deal_id: z.string().min(1).max(20).describe("e.g. QL-2047") }),
    annotations: { title: "Get CRM deal", ...READ_ONLY },
  }, async ({ deal_id }) => {
    const d = sample().deals.find((x) => x.id.toLowerCase() === deal_id.trim().toLowerCase());
    if (!d) return fail(`Unknown deal id: ${deal_id}. Use crm_search_deals to find deal ids.`);
    return json(d);
  });

  // ------------------------------------------------------------------ Inbox
  server.registerTool("inbox_list_threads", {
    title: "List inbox threads",
    description:
      "List email threads in the shared inbox (sample data), newest first. awaiting = 'us' means the customer wrote last and we have not replied; " +
      "'customer' means we sent last. unanswered_only=true returns only threads awaiting our reply (e.g. complaints, new enquiries).",
    inputSchema: z.object({
      unanswered_only: z.boolean().optional(),
      days: z.number().int().min(1).max(90).optional().describe("Only threads with a message in the last N days, default 30"),
      query: z.string().max(80).optional().describe("Text to match in subject, customer, sender or body, e.g. 'complaint' or 'Tom'"),
    }),
    annotations: { title: "List inbox threads", ...READ_ONLY },
  }, async (a) => {
    const { c, threads } = sample();
    const since = c.iso(c.nowMs - (a.days ?? 30) * 86400_000);
    const q = a.query?.trim().toLowerCase();
    const rows = threads
      .filter((t) => t.messages.at(-1)!.at >= since)
      .filter((t) => !a.unanswered_only || awaiting(t) === "us")
      .filter((t) => !q || [t.subject, t.customer ?? "", ...t.messages.flatMap((m) => [m.from, m.body])].join(" ").toLowerCase().includes(q))
      .sort((x, y) => y.messages.at(-1)!.at.localeCompare(x.messages.at(-1)!.at))
      .map((t) => {
        const last = t.messages.at(-1)!;
        return { thread_id: t.id, subject: t.subject, customer: t.customer, deal_id: t.deal_id, awaiting: awaiting(t), messages: t.messages.length, last_from: last.from, last_at: last.at, snippet: clip(last.body, 110) };
      });
    return json({ total: rows.length, threads: rows });
  });

  server.registerTool("inbox_get_thread", {
    title: "Get inbox thread",
    description: "All messages in one email thread (from, to, time, body).",
    inputSchema: z.object({ thread_id: z.string().min(1).max(20).describe("e.g. TH-5101") }),
    annotations: { title: "Get inbox thread", ...READ_ONLY },
  }, async ({ thread_id }) => {
    const t = sample().threads.find((x) => x.id.toLowerCase() === thread_id.trim().toLowerCase());
    if (!t) return fail(`Unknown thread id: ${thread_id}. Use inbox_list_threads to find thread ids.`);
    return json({ thread_id: t.id, subject: t.subject, customer: t.customer, deal_id: t.deal_id, awaiting: awaiting(t), messages: t.messages });
  });

  // ------------------------------------------------------------------ Calls
  server.registerTool("calls_search", {
    title: "Search recorded calls",
    description: "Search the telephony system's recorded calls (sample data), newest first. Returns id, customer, staff member, time, duration, a one-line summary and flags (e.g. complaint, rate_lock_statement). Use calls_get_transcript for the words spoken.",
    inputSchema: z.object({
      customer: z.string().max(60).optional().describe("Customer name or part of it, e.g. 'Carla'"),
      days: z.number().int().min(1).max(90).optional().describe("Only calls in the last N days, default 30"),
    }),
    annotations: { title: "Search recorded calls", ...READ_ONLY },
  }, async (a) => {
    const { c, calls } = sample();
    const since = c.iso(c.nowMs - (a.days ?? 30) * 86400_000);
    const q = a.customer?.trim().toLowerCase();
    const rows = calls
      .filter((x) => x.at >= since && (!q || x.customer.toLowerCase().includes(q)))
      .sort((x, y) => y.at.localeCompare(x.at))
      .map(({ transcript: _t, ...rest }) => rest);
    return json({ total: rows.length, calls: rows });
  });

  server.registerTool("calls_get_transcript", {
    title: "Get call transcript",
    description: "The transcript of one recorded call, line by line with timestamps and speakers.",
    inputSchema: z.object({ call_id: z.string().min(1).max(20).describe("e.g. CALL-3107") }),
    annotations: { title: "Get call transcript", ...READ_ONLY },
  }, async ({ call_id }) => {
    const x = sample().calls.find((k) => k.id.toLowerCase() === call_id.trim().toLowerCase());
    if (!x) return fail(`Unknown call id: ${call_id}. Use calls_search to find call ids.`);
    return json(x);
  });

  // ------------------------------------------------------------------ Docs
  server.registerTool("docs_list", {
    title: "List internal docs",
    description: "List Quellwood's internal policy and reference documents (id, title, one-line summary). Read one with docs_read.",
    inputSchema: z.object({}),
    annotations: { title: "List internal docs", ...READ_ONLY },
  }, async () => json({ docs: Object.entries(DOCS).map(([id, d]) => ({ doc: id, title: d.title, summary: d.summary })) }));

  server.registerTool("docs_read", {
    title: "Read internal doc",
    description:
      "Read one internal document in full. credit-advertising-policy: numbered rules for any rate or claim in customer messages. " +
      "complaints-handling: steps and deadlines for complaints. follow-up-playbook: how to follow up a quiet quote. " +
      "privacy-and-consent: what may go in an email or channel. team-directory: staff, roles and chat channels.",
    inputSchema: z.object({ doc: z.enum(docIds) }),
    annotations: { title: "Read internal doc", ...READ_ONLY },
  }, async ({ doc }) => {
    const d = DOCS[doc];
    return json({ doc, title: d.title, text: d.body });
  });

  // ------------------------------------------------------------------ Reports
  server.registerTool("reports_get", {
    title: "Get report",
    description:
      "Get a management report (sample data). conversion_monthly: lead-to-settlement funnel for a month (default last month; month='YYYY-MM' for up to 3 months back) with by-product and by-source detail. " +
      "pipeline_summary: open deals by stage and owner, quotes awaiting reply, stuck deals, settlements booked. " +
      "follow_ups_due: overdue, due today and upcoming next steps, plus emails awaiting our reply. " +
      "call_centre_daily: yesterday's (previous business day) call-centre numbers and complaints logged.",
    inputSchema: z.object({
      report: z.enum(["conversion_monthly", "pipeline_summary", "follow_ups_due", "call_centre_daily"]),
      month: z.string().regex(/^\d{4}-\d{2}$/).optional().describe("Only for conversion_monthly, e.g. 2026-11"),
    }),
    annotations: { title: "Get report", ...READ_ONLY },
  }, async ({ report, month }) => {
    const c = new Clock();
    if (report === "conversion_monthly") {
      const r = conversionMonthly(c, month);
      return "error" in r ? fail(r.error as string) : json(r);
    }
    const w = sample(c);
    if (report === "pipeline_summary") return json(pipelineSummary(c, w));
    if (report === "follow_ups_due") return json(followUpsDue(c, w));
    return json(callCentreDaily(c, w));
  });

  // ------------------------------------------------------------------ Writes (approval token required)
  const writeNote = " Only call this after a person approved the item; pass the approval_token the approver returned for it. Without a valid token the server refuses.";

  server.registerTool("outbox_send_email", {
    title: "Send email",
    description: "Send an approved email to a customer from the Quellwood outbox. Use the approved text verbatim." + writeNote,
    inputSchema: z.object({
      approval_token: tokenField,
      to: z.string().min(3).max(200).describe("Recipient email address"),
      subject: z.string().min(1).max(200),
      body: z.string().min(1).max(5000),
      deal_id: z.string().max(20).optional().describe("CRM deal this email belongs to, if any"),
    }),
    annotations: { title: "Send email", ...WRITE },
  }, async (a) => {
    const r = refuse(a.approval_token, "outbox_send_email"); if (r) return r;
    if (a.deal_id && !sample().deals.some((d) => d.id === a.deal_id)) return fail(`Unknown deal id: ${a.deal_id}.`);
    return done(a.approval_token, `Email to ${a.to} sent: "${clip(a.subject, 80)}"${a.deal_id ? ` (logged on ${a.deal_id})` : ""}.`);
  });

  server.registerTool("crm_update_deal", {
    title: "Update CRM deal",
    description: "Change an approved field on a CRM deal: stage, next_step and/or owner." + writeNote,
    inputSchema: z.object({
      approval_token: tokenField,
      deal_id: z.string().min(1).max(20),
      fields: z.object({
        stage: stageEnum.optional(),
        next_step: z.string().min(1).max(300).optional(),
        owner: z.string().min(1).max(60).optional().describe("A staff member's full name"),
      }),
    }),
    annotations: { title: "Update CRM deal", ...WRITE },
  }, async (a) => {
    const r = refuse(a.approval_token, "crm_update_deal"); if (r) return r;
    const d = sample().deals.find((x) => x.id === a.deal_id);
    if (!d) return fail(`Unknown deal id: ${a.deal_id}.`);
    const f = a.fields;
    if (!f.stage && !f.next_step && !f.owner) return fail("Nothing to change: give at least one of fields.stage, fields.next_step, fields.owner.");
    if (f.owner && !STAFF.some((s) => s.name.toLowerCase() === f.owner!.toLowerCase())) return fail(`Unknown owner: ${f.owner}. Use a staff member's full name (docs_read team-directory).`);
    const changes = Object.entries(f).filter(([, v]) => v).map(([k, v]) => `${k}: "${clip(String(v), 80)}"`).join(", ");
    return done(a.approval_token, `Deal ${d.id} (${d.customer}) updated: ${changes}.`);
  });

  server.registerTool("crm_add_note", {
    title: "Add CRM note",
    description: "Add an approved note to a CRM deal (e.g. a complaint record)." + writeNote,
    inputSchema: z.object({ approval_token: tokenField, deal_id: z.string().min(1).max(20), note: z.string().min(1).max(2000) }),
    annotations: { title: "Add CRM note", ...WRITE },
  }, async (a) => {
    const r = refuse(a.approval_token, "crm_add_note"); if (r) return r;
    const d = sample().deals.find((x) => x.id === a.deal_id);
    if (!d) return fail(`Unknown deal id: ${a.deal_id}.`);
    return done(a.approval_token, `Note added to ${d.id} (${d.customer}): "${clip(a.note, 80)}".`);
  });

  server.registerTool("tasks_create", {
    title: "Create task",
    description: "Create an approved task for a staff member (e.g. an escalation to compliance)." + writeNote,
    inputSchema: z.object({
      approval_token: tokenField,
      assignee: z.string().min(1).max(60).describe("Staff member's full name"),
      title: z.string().min(1).max(200),
      due: z.string().min(1).max(40).describe("Due date, YYYY-MM-DD"),
      details: z.string().max(2000).optional(),
    }),
    annotations: { title: "Create task", ...WRITE },
  }, async (a) => {
    const r = refuse(a.approval_token, "tasks_create"); if (r) return r;
    return done(a.approval_token, `Task for ${a.assignee}, due ${a.due}: "${clip(a.title, 100)}".`);
  });

  server.registerTool("chat_post_message", {
    title: "Post chat message",
    description: `Post an approved message to an internal chat channel (${CHANNELS.join(", ")}).` + writeNote,
    inputSchema: z.object({ approval_token: tokenField, channel: z.string().min(1).max(40).describe("e.g. #ops-desk"), text: z.string().min(1).max(4000) }),
    annotations: { title: "Post chat message", ...WRITE },
  }, async (a) => {
    const r = refuse(a.approval_token, "chat_post_message"); if (r) return r;
    const ch = a.channel.startsWith("#") ? a.channel : `#${a.channel}`;
    if (!CHANNELS.includes(ch)) return fail(`Unknown channel: ${a.channel}. Channels: ${CHANNELS.join(", ")}.`);
    return done(a.approval_token, `Posted to ${ch} (${a.text.length} characters).`);
  });
}
