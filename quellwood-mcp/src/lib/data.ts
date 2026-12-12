// Sample data for Quellwood Lending, a MADE-UP mortgage and car-loan broker in Brisbane (14 staff).
// Every person, lender, email address and number here is fictional. Dates are generated relative to the
// request time in Australia/Brisbane (UTC+10 all year, no daylight saving) so "this week" and "last month"
// always line up with the demo scenarios.

export const COMPANY = {
  name: "Quellwood Lending",
  city: "Brisbane, Australia",
  timezone: "Australia/Brisbane",
  staff_count: 14,
};

export type Product = "home_purchase" | "refinance" | "investment" | "car_loan";
export type Stage = "new_lead" | "contacted" | "quoted" | "application" | "lodged" | "approved" | "settled" | "lost";
export const PRODUCTS: Product[] = ["home_purchase", "refinance", "investment", "car_loan"];
export const STAGES: Stage[] = ["new_lead", "contacted", "quoted", "application", "lodged", "approved", "settled", "lost"];
export const OPEN_STAGES: Stage[] = ["new_lead", "contacted", "quoted", "application", "lodged", "approved"];

export const STAFF = [
  { name: "Dana Whitcombe", role: "Principal and director", team: "leadership" },
  { name: "Sam Okafor", role: "Senior mortgage broker", team: "sales", status: "on annual leave for two weeks; cover: Aiko Tanaka" },
  { name: "Lena Marsh", role: "Mortgage broker", team: "sales" },
  { name: "Aiko Tanaka", role: "Mortgage broker", team: "sales" },
  { name: "Ryan Hollis", role: "Mortgage broker", team: "sales" },
  { name: "Josh Pereira", role: "Car-loan specialist", team: "sales" },
  { name: "Ruth Delaney", role: "Compliance manager", team: "compliance" },
  { name: "Marco Bellini", role: "Finance and operations manager", team: "finance-ops" },
  { name: "Hannah Lowe", role: "Settlements officer", team: "finance-ops" },
  { name: "Nadia Brooks", role: "Loan processor", team: "finance-ops" },
  { name: "Kiri Walsh", role: "Call centre team lead", team: "call-centre" },
  { name: "Owen Pike", role: "Call centre consultant", team: "call-centre" },
  { name: "Tess Moran", role: "Call centre consultant", team: "call-centre" },
  { name: "Felix Grant", role: "Marketing and lead generation", team: "sales" },
];

export const CHANNELS = ["#ops-desk", "#sales", "#compliance", "#call-centre"];

// ---------------------------------------------------------------- time helpers (Brisbane wall clock)

const OFF = 10 * 3600_000;
const pad = (n: number) => String(n).padStart(2, "0");

export class Clock {
  readonly nowMs: number;
  private y: number; private m: number; private d: number;
  constructor(nowMs = Date.now()) {
    this.nowMs = nowMs;
    const l = new Date(nowMs + OFF);
    this.y = l.getUTCFullYear(); this.m = l.getUTCMonth(); this.d = l.getUTCDate();
  }
  /** ISO 8601 with the Brisbane offset, e.g. 2026-12-09T10:15:00+10:00 */
  iso(ms: number) { return new Date(ms + OFF).toISOString().slice(0, 19) + "+10:00"; }
  date(ms: number) { return new Date(ms + OFF).toISOString().slice(0, 10); }
  today() { return this.date(this.nowMs); }
  private at(dayOffset: number, h: number, min: number) { return Date.UTC(this.y, this.m, this.d + dayOffset, h, min) - OFF; }
  /** Mon-Fri, skipping the fixed-date public holidays (25-26 Dec, 1 Jan). */
  private isBiz(dayOffset: number) {
    const t = new Date(Date.UTC(this.y, this.m, this.d + dayOffset));
    const w = t.getUTCDay(), md = `${t.getUTCMonth() + 1}-${t.getUTCDate()}`;
    return w !== 0 && w !== 6 && !["12-25", "12-26", "1-1"].includes(md);
  }
  /** n business days before today (Mon-Fri), at a Brisbane wall-clock time. n >= 1, so always in the past. */
  bizAgo(n: number, h = 10, min = 0) {
    let off = 0;
    for (let c = 0; c < n;) { off--; if (this.isBiz(off)) c++; }
    return this.at(off, h, min);
  }
  /** For the three "quiet quote" deals: business days, unless public holidays would push them past 6 days ago;
   *  then plain calendar days for all of them (keeps the scenario inside the last 7 days on any date). */
  recentAgo(n: number, h = 10, min = 0) {
    const calendar = this.bizAgo(4, 0, 0) < this.nowMs - 6 * 86400_000;
    return calendar ? this.at(-n, h, min) : this.bizAgo(n, h, min);
  }
  /** n business days after today (n = 0 means today). */
  bizAhead(n: number, h = 17, min = 0) {
    let off = 0;
    while (!this.isBiz(off)) off++;
    for (let c = 0; c < n;) { off++; if (this.isBiz(off)) c++; }
    return this.at(off, h, min);
  }
  /** Previous business day (the "yesterday" of a daily report). */
  prevBizDay() { return this.date(this.bizAgo(1)); }
  /** Month key YYYY-MM, offset months from the current Brisbane month. */
  monthKey(offset: number) { const t = new Date(Date.UTC(this.y, this.m + offset, 1)); return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}`; }
  monthLabel(key: string) {
    const [y, m] = key.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, 15)).toLocaleString("en-AU", { month: "long", year: "numeric", timeZone: "UTC" });
  }
  dayOfMonth() { return this.d; }
  daysInMonth() { return new Date(Date.UTC(this.y, this.m + 1, 0)).getUTCDate(); }
  weekday(ms: number) { return new Date(ms + OFF).toLocaleString("en-AU", { weekday: "long", timeZone: "UTC" }); }
}

// ---------------------------------------------------------------- types

export interface Quote { lender: string; rate: string; comparison_rate: string; rate_type: string; term: string; repayment: string; sent_at: string; valid_until: string; }
export interface Entry { at: string; by: string; text: string; }
export interface Activity extends Entry { type: "email_out" | "email_in" | "call" | "stage" | "task" | "note"; }
export interface Deal {
  id: string; customer: string; email: string; product: Product; amount: number; stage: Stage; owner: string;
  source: string; created_at: string; quote: Quote | null; last_customer_reply_at: string | null; last_activity_at: string;
  next_step: string; next_step_due: string; consent: { email: boolean; phone: boolean; marketing: boolean };
  settlement_date?: string; settled_at?: string; lost_reason?: string; lender_ref?: string;
  notes: Entry[]; activity: Activity[];
}
export interface Message { from: string; to: string; at: string; body: string; }
export interface Thread { id: string; subject: string; customer: string | null; deal_id: string | null; direction_of_last: "inbound" | "outbound" | "internal"; messages: Message[]; }
export interface Call {
  id: string; customer: string; deal_id: string | null; staff: string; direction: "inbound" | "outbound"; at: string;
  duration: string; recorded: boolean; summary: string; flags: string[];
  transcript: { t: string; speaker: string; text: string }[];
}

const pct = (n: number) => `${n.toFixed(2)}% p.a.`;

// ---------------------------------------------------------------- the sample world

export function sample(c = new Clock()) {
  const I = (ms: number) => c.iso(ms);
  const D = (ms: number) => c.date(ms);

  // Key timestamps, shared between CRM, inbox and calls so the story is consistent.
  const t = {
    priyaCall: c.recentAgo(4, 15, 40), priyaQuote: c.recentAgo(3, 10, 15), priyaEnquiry: c.bizAgo(5, 19, 5),
    tomEnquiry: c.bizAgo(3, 12, 30), tomCall: c.recentAgo(2, 13, 0), tomQuote: c.recentAgo(2, 13, 20),
    meiEnquiry: c.bizAgo(6, 9, 10), meiReply: c.bizAgo(5, 16, 45), meiQuote: c.recentAgo(4, 11, 5), samLeave: c.recentAgo(2, 8, 0),
    danielQuote: c.bizAgo(5, 14, 0), danielReply: c.bizAgo(1, 8, 50),
    sophieQuote: c.bizAgo(2, 9, 30), sophieReply: c.bizAgo(1, 12, 15),
    grantQuote: c.bizAgo(8, 11, 0), grantReply: c.bizAgo(9, 17, 20),
    carlaRyanCall: c.bizAgo(11, 14, 20), lenderRateRise: c.bizAgo(8, 9, 0), carlaApproval: c.bizAgo(3, 15, 10),
    lenderEmail: c.bizAgo(2, 9, 25), ryanReplyLender: c.bizAgo(2, 10, 2),
    carlaTessCall: c.bizAgo(1, 11, 5), carlaComplaint: c.bizAgo(1, 19, 42),
    jessEnquiry: c.bizAgo(1, 15, 55), jessCall: c.bizAgo(1, 16, 20),
    ruthReminder: c.bizAgo(6, 8, 30),
  };
  const carlaSettlement = D(c.bizAhead(14));

  const consentAll = { email: true, phone: true, marketing: false };

  const deals: Deal[] = [
    {
      id: "QL-2041", customer: "Priya N.", email: "priya.n@example.com", product: "refinance", amount: 612000, stage: "quoted", owner: "Lena Marsh",
      source: "website", created_at: I(t.priyaEnquiry),
      quote: { lender: "Harbourline Bank", rate: pct(6.09), comparison_rate: pct(6.21), rate_type: "variable, principal and interest", term: "27 years", repayment: "about $3,853 a month (about $250 a month less than her current loan)", sent_at: I(t.priyaQuote), valid_until: D(c.bizAhead(7)) },
      last_customer_reply_at: I(t.priyaCall), last_activity_at: I(t.priyaQuote),
      next_step: "Follow up on refinance quote (playbook day 3)", next_step_due: c.today(), consent: consentAll,
      notes: [
        { at: I(t.priyaCall), by: "Lena Marsh", text: "Fact-find done. Currently paying 6.74% p.a. variable with her existing lender, 27 years left, home valued about $1.05m. Wants lower repayments, no cash-out." },
        { at: I(t.priyaQuote), by: "Lena Marsh", text: "Sent Harbourline option by email. Mentioned the quote is indicative and subject to valuation and lender approval." },
      ],
      activity: [
        { at: I(t.priyaEnquiry), type: "email_in", by: "Priya N.", text: "Web enquiry: refinance to lower repayments." },
        { at: I(t.priyaCall), type: "call", by: "Lena Marsh", text: "Fact-find call (CALL-3152)." },
        { at: I(t.priyaQuote), type: "email_out", by: "Lena Marsh", text: "Quote sent (thread TH-5103). No reply since." },
      ],
    },
    {
      id: "QL-2047", customer: "Tom W.", email: "tom.w@example.com", product: "car_loan", amount: 38000, stage: "quoted", owner: "Josh Pereira",
      source: "comparison site", created_at: I(t.tomEnquiry),
      quote: { lender: "Coralway Finance", rate: pct(7.49), comparison_rate: pct(7.92), rate_type: "fixed, secured", term: "5 years", repayment: "about $761 a month", sent_at: I(t.tomQuote), valid_until: D(c.bizAhead(5)) },
      last_customer_reply_at: I(t.tomCall), last_activity_at: I(t.tomQuote),
      next_step: "Check in on car loan quote", next_step_due: c.today(), consent: consentAll,
      notes: [
        { at: I(t.tomEnquiry), by: "Josh Pereira", text: "Used 2023 hybrid SUV from a dealer. Dealer finance offered at 9.9% p.a. Wants to compare." },
        { at: I(t.tomCall), by: "Josh Pereira", text: "Tom asked if this is the lowest rate he can get anywhere. Told him it's competitive against the dealer's 9.9% p.a. but I can't promise it's the lowest on the market. Comparison rate includes the $395 establishment fee. Said he'd talk to his partner and come back this week." },
      ],
      activity: [
        { at: I(t.tomEnquiry), type: "email_in", by: "Tom W.", text: "Enquiry via comparison site." },
        { at: I(t.tomCall), type: "call", by: "Josh Pereira", text: "Gave Tom the quote by phone (CALL-3160)." },
        { at: I(t.tomQuote), type: "email_out", by: "Josh Pereira", text: "Quote sent in writing (thread TH-5104). No reply since." },
      ],
    },
    {
      id: "QL-2052", customer: "Mei L.", email: "mei.l@example.com", product: "investment", amount: 780000, stage: "quoted", owner: "Sam Okafor",
      source: "referral partner", created_at: I(t.meiEnquiry),
      quote: { lender: "Tallowood Mutual", rate: pct(6.39), comparison_rate: pct(6.58), rate_type: "variable, interest-only for 5 years then principal and interest", term: "30 years", repayment: "about $4,154 a month while interest-only", sent_at: I(t.meiQuote), valid_until: D(c.bizAhead(6)) },
      last_customer_reply_at: I(t.meiReply), last_activity_at: I(t.meiQuote),
      next_step: "Follow up on investment loan quote", next_step_due: D(c.bizAgo(1)), consent: consentAll,
      notes: [
        { at: I(t.meiReply), by: "Sam Okafor", text: "Buying a 2-bed unit as an investment, price about $975k, 80% LVR. Has a pre-approval elsewhere that expires soon. Prefers email; travelling for work this week." },
        { at: I(t.meiQuote), by: "Sam Okafor", text: "Sent Tallowood interest-only option. Told her it is indicative and subject to valuation and lender approval." },
        { at: I(t.samLeave), by: "Marco Bellini", text: `Sam Okafor is on annual leave from ${D(t.samLeave)} for two weeks (out of office, not reading email). Aiko Tanaka is covering his deals. This deal still shows Sam as owner.` },
      ],
      activity: [
        { at: I(t.meiEnquiry), type: "email_in", by: "Mei L.", text: "Referral from her accountant." },
        { at: I(t.meiReply), type: "email_in", by: "Mei L.", text: "Sent purchase details." },
        { at: I(t.meiQuote), type: "email_out", by: "Sam Okafor", text: "Quote sent (thread TH-5105). No reply since." },
        { at: I(t.samLeave), type: "note", by: "Marco Bellini", text: "Owner on annual leave (two weeks). Cover: Aiko Tanaka." },
      ],
    },
    {
      id: "QL-2039", customer: "Daniel K.", email: "daniel.k@example.com", product: "home_purchase", amount: 545000, stage: "quoted", owner: "Aiko Tanaka",
      source: "repeat client", created_at: I(c.bizAgo(7, 10, 0)),
      quote: { lender: "Pindari Lending", rate: pct(6.19), comparison_rate: pct(6.30), rate_type: "variable, principal and interest", term: "30 years", repayment: "about $3,334 a month", sent_at: I(t.danielQuote), valid_until: D(c.bizAhead(5)) },
      last_customer_reply_at: I(t.danielReply), last_activity_at: I(t.danielReply),
      next_step: "Reply to Daniel with the document checklist and move to application", next_step_due: c.today(), consent: consentAll,
      notes: [{ at: I(t.danielReply), by: "Aiko Tanaka", text: "Daniel replied: wants to proceed. Needs the document checklist." }],
      activity: [
        { at: I(t.danielQuote), type: "email_out", by: "Aiko Tanaka", text: "Quote sent (thread TH-5106)." },
        { at: I(t.danielReply), type: "email_in", by: "Daniel K.", text: "Wants to proceed. Awaiting our reply." },
      ],
    },
    {
      id: "QL-2050", customer: "Sophie R.", email: "sophie.r@example.com", product: "car_loan", amount: 24500, stage: "application", owner: "Josh Pereira",
      source: "website", created_at: I(c.bizAgo(3, 9, 0)),
      quote: { lender: "Coralway Finance", rate: pct(7.99), comparison_rate: pct(8.61), rate_type: "fixed, secured", term: "4 years", repayment: "about $598 a month", sent_at: I(t.sophieQuote), valid_until: D(c.bizAhead(5)) },
      last_customer_reply_at: I(t.sophieReply), last_activity_at: I(c.bizAgo(1, 14, 0)),
      next_step: "Collect payslips and lodge with Coralway", next_step_due: D(c.bizAhead(1)), consent: consentAll,
      notes: [{ at: I(t.sophieReply), by: "Josh Pereira", text: "Accepted the quote. Application started." }],
      activity: [
        { at: I(t.sophieQuote), type: "email_out", by: "Josh Pereira", text: "Quote sent (thread TH-5107)." },
        { at: I(t.sophieReply), type: "email_in", by: "Sophie R.", text: "Happy to go ahead." },
        { at: I(c.bizAgo(1, 14, 0)), type: "stage", by: "Josh Pereira", text: "Stage quoted -> application." },
      ],
    },
    {
      id: "QL-2028", customer: "Grant P.", email: "grant.p@example.com", product: "refinance", amount: 430000, stage: "quoted", owner: "Ryan Hollis",
      source: "website", created_at: I(c.bizAgo(12, 10, 0)),
      quote: { lender: "Harbourline Bank", rate: pct(6.14), comparison_rate: pct(6.26), rate_type: "variable, principal and interest", term: "22 years", repayment: "about $3,060 a month", sent_at: I(t.grantQuote), valid_until: D(c.bizAgo(1)) },
      last_customer_reply_at: I(t.grantReply), last_activity_at: I(t.grantQuote),
      next_step: "Call Grant: quote has expired, re-price or close", next_step_due: D(c.bizAgo(3)), consent: consentAll,
      notes: [{ at: I(t.grantQuote), by: "Ryan Hollis", text: "Quote sent. Two follow-ups planned, none done yet." }],
      activity: [{ at: I(t.grantQuote), type: "email_out", by: "Ryan Hollis", text: "Quote sent. No reply since." }],
    },
    {
      id: "QL-2019", customer: "Carla D.", email: "carla.d@example.com", product: "home_purchase", amount: 495000, stage: "approved", owner: "Ryan Hollis",
      source: "referral partner", created_at: I(c.bizAgo(20, 10, 0)), lender_ref: "HB-77215",
      quote: { lender: "Harbourline Bank", rate: pct(5.89), comparison_rate: pct(6.02), rate_type: "variable, principal and interest", term: "30 years", repayment: "about $2,933 a month at the quoted rate", sent_at: I(t.carlaRyanCall + 3600_000), valid_until: D(c.bizAgo(4)) },
      last_customer_reply_at: I(t.carlaComplaint), last_activity_at: I(t.carlaComplaint),
      next_step: "Respond to complaint (TH-5101) and escalate to compliance", next_step_due: c.today(), consent: consentAll,
      settlement_date: carlaSettlement,
      notes: [
        { at: I(t.carlaRyanCall), by: "Ryan Hollis", text: "Gave Carla Harbourline pricing 5.89% p.a. variable (comparison 6.02% p.a.). Customer asked about rates rising." },
        { at: I(t.carlaApproval), by: "Nadia Brooks", text: "Conditional approval received at 6.14% p.a. variable (comparison 6.27% p.a.). File shows no rate-lock request and no lock fee lodged with Harbourline." },
        { at: I(t.carlaTessCall), by: "Tess Moran", text: "Customer called upset: says Ryan told her the rate was locked at 5.89%. Logged as a complaint. Promised contact within one business day." },
      ],
      activity: [
        { at: I(t.carlaRyanCall), type: "call", by: "Ryan Hollis", text: "Pricing call (CALL-3107, recorded)." },
        { at: I(t.lenderRateRise), type: "note", by: "Nadia Brooks", text: "Harbourline standard variable up 0.25% for new approvals." },
        { at: I(t.carlaApproval), type: "stage", by: "Nadia Brooks", text: "Stage lodged -> approved (conditional) at 6.14% p.a." },
        { at: I(t.lenderEmail), type: "email_in", by: "Harbourline Bank", text: "Lender confirms no lock was requested (TH-5102)." },
        { at: I(t.carlaTessCall), type: "call", by: "Tess Moran", text: "Complaint call (CALL-3188)." },
        { at: I(t.carlaComplaint), type: "email_in", by: "Carla D.", text: "Formal complaint by email (TH-5101). Not yet answered." },
      ],
    },
    deal("QL-2031", "Hugo F.", "home_purchase", 690000, "lodged", "Sam Okafor", "website", c.bizAgo(18), c.bizAgo(10), "Chase Tallowood for the valuation report", D(c.bizAgo(2)),
      { lender: "Tallowood Mutual", rate: 6.24, cmp: 6.36, sent: c.bizAgo(14) }, "Lodged. Waiting on valuation; no update from the lender for 10 business days."),
    deal("QL-2033", "Elena V.", "refinance", 385000, "lodged", "Aiko Tanaka", "repeat client", c.bizAgo(15), c.bizAgo(4), "Lender assessment underway; check status", D(c.bizAhead(1)),
      { lender: "Pindari Lending", rate: 6.04, cmp: 6.15, sent: c.bizAgo(11) }, "Lodged with Pindari. Assessor asked for one extra payslip, provided."),
    deal("QL-2024", "Marcus T.", "investment", 920000, "approved", "Sam Okafor", "referral partner", c.bizAgo(30), c.bizAgo(2), "Book settlement with Hannah", D(c.bizAhead(2)),
      { lender: "Harbourline Bank", rate: 6.29, cmp: 6.41, sent: c.bizAgo(24) }, "Unconditional approval. Settlement booked.", { settlement_date: D(c.bizAhead(7)) }),
    deal("QL-2036", "Bridget O.", "car_loan", 31200, "approved", "Josh Pereira", "comparison site", c.bizAgo(9), c.bizAgo(1), "Send contract for e-signing", D(c.bizAhead(0)),
      { lender: "Coralway Finance", rate: 7.69, cmp: 8.12, sent: c.bizAgo(7) }, "Approved. Dealer invoice received.", { settlement_date: D(c.bizAhead(2)) }),
    deal("QL-2044", "Kofi A.", "home_purchase", 610000, "application", "Lena Marsh", "website", c.bizAgo(13), c.bizAgo(3), "Collect bank statements for application", D(c.bizAhead(2)),
      { lender: "Tallowood Mutual", rate: 6.24, cmp: 6.36, sent: c.bizAgo(9) }, "Accepted quote. Application half complete."),
    deal("QL-2030", "Ben Y.", "car_loan", 27500, "lodged", "Josh Pereira", "website", c.bizAgo(10), c.bizAgo(5), "Check Coralway decision", D(c.bizAhead(0)),
      { lender: "Coralway Finance", rate: 7.79, cmp: 8.30, sent: c.bizAgo(8) }, "Lodged. Coralway usually decides within 3 business days."),
    deal("QL-2055", "Nina S.", "car_loan", 18900, "contacted", "Josh Pereira", "comparison site", c.bizAgo(2), c.bizAgo(2), "Get vehicle details and price options", D(c.bizAhead(1)),
      null, "First call done. Looking at a small hatchback."),
    deal("QL-2056", "Raj P.", "refinance", 505000, "contacted", "Aiko Tanaka", "website", c.bizAgo(3), c.bizAgo(3), "Fact-find call booked", D(c.bizAhead(1)),
      null, "Wants to consolidate a car loan into the mortgage. Fact-find booked."),
    deal("QL-2058", "Jess M.", "home_purchase", 455000, "new_lead", "Unassigned", "website", t.jessEnquiry, t.jessCall, "Assign a broker and book a first-home-buyer call", c.today(),
      null, "First home buyer, looking around Logan. Spoke to Owen in the call centre (CALL-3194)."),
    deal("QL-2057", "Will H.", "investment", 560000, "new_lead", "Aiko Tanaka", "referral partner", c.bizAgo(1, 9, 30), c.bizAgo(1, 9, 30), "First call", D(c.bizAhead(1)),
      null, "Referral from an accountant partner. Second investment property."),
    deal("QL-2012", "Fiona G.", "home_purchase", 580000, "settled", "Lena Marsh", "repeat client", c.bizAgo(35), c.bizAgo(4), "Post-settlement check-in in 30 days", D(c.bizAhead(18)),
      { lender: "Pindari Lending", rate: 6.09, cmp: 6.20, sent: c.bizAgo(28) }, "Settled.", { settled_at: D(c.bizAgo(4)) }),
    deal("QL-2015", "Lachlan R.", "car_loan", 42000, "settled", "Josh Pereira", "website", c.bizAgo(12), c.bizAgo(6), "None", D(c.bizAhead(20)),
      { lender: "Coralway Finance", rate: 7.59, cmp: 7.98, sent: c.bizAgo(10) }, "Settled. Funds paid to dealer.", { settled_at: D(c.bizAgo(6)) }),
    deal("QL-2021", "Ava D.", "refinance", 470000, "lost", "Ryan Hollis", "website", c.bizAgo(25), c.bizAgo(9), "None", D(c.bizAhead(20)),
      { lender: "Harbourline Bank", rate: 6.19, cmp: 6.31, sent: c.bizAgo(19) }, "Lost: went direct to her own bank after a retention offer.", { lost_reason: "retention offer from existing bank" }),
  ];

  function deal(
    id: string, customer: string, product: Product, amount: number, stage: Stage, owner: string, source: string,
    createdMs: number, lastMs: number, next: string, due: string,
    q: { lender: string; rate: number; cmp: number; sent: number } | null, note: string, extra: Partial<Deal> = {},
  ): Deal {
    const first = customer.split(" ")[0].toLowerCase();
    const initial = customer.split(" ")[1]?.[0]?.toLowerCase() ?? "x";
    const car = product === "car_loan";
    return {
      id, customer, email: `${first}.${initial}@example.com`, product, amount, stage, owner, source, created_at: I(createdMs),
      quote: q ? {
        lender: q.lender, rate: pct(q.rate), comparison_rate: pct(q.cmp), rate_type: car ? "fixed, secured" : "variable, principal and interest",
        term: car ? "5 years" : "30 years", repayment: "see lender quote", sent_at: I(q.sent), valid_until: D(q.sent + 14 * 86400_000),
      } : null,
      last_customer_reply_at: q ? I(q.sent + 26 * 3600_000) : I(lastMs), last_activity_at: I(lastMs),
      next_step: next, next_step_due: due, consent: consentAll,
      notes: [{ at: I(lastMs), by: owner === "Unassigned" ? "Owen Pike" : owner, text: note }],
      activity: [{ at: I(lastMs), type: "note", by: owner === "Unassigned" ? "Owen Pike" : owner, text: note }],
      ...extra,
    };
  }

  // ---------------------------------------------------------------- inbox

  const Q = "quellwood.example";
  const threads: Thread[] = [
    {
      id: "TH-5101", subject: "Formal complaint: the rate I was promised", customer: "Carla D.", deal_id: "QL-2019", direction_of_last: "inbound",
      messages: [{
        from: "Carla D. <carla.d@example.com>", to: `Quellwood Lending <hello@${Q}>`, at: I(t.carlaComplaint),
        body: `Hi, I'm making a formal complaint. When I spoke to Ryan on ${D(t.carlaRyanCall)} he told me my rate "should be locked in" at 5.89%. Harbourline have now approved me at 6.14%. That's about $80 a month more, almost $29,000 over the loan. Nobody told me the lock hadn't happened. I want to know what you are going to do about it before I decide whether to go ahead. Settlement is booked for ${carlaSettlement}. Carla D.`,
      }],
    },
    {
      id: "TH-5102", subject: "File HB-77215 (Carla D.): rate at approval", customer: "Carla D.", deal_id: "QL-2019", direction_of_last: "outbound",
      messages: [
        { from: "Nick Ferris, Harbourline Bank BDM <nick.ferris@harbourline.example>", to: `Ryan Hollis <ryan@${Q}>; cc Ruth Delaney <ruth@${Q}>`, at: I(t.lenderEmail),
          body: `Hi Ryan, re HB-77215. We have no rate-lock request or lock fee on this file. Conditional approval was issued at our standard variable rate for new approvals, 6.14% p.a. (comparison 6.27% p.a.), after the 0.25% increase effective ${D(t.lenderRateRise)}. A lock can't be applied after the fact. Happy to talk through options. Nick` },
        { from: `Ryan Hollis <ryan@${Q}>`, to: "Nick Ferris <nick.ferris@harbourline.example>", at: I(t.ryanReplyLender), body: "Thanks Nick, understood. I'll come back to you." },
      ],
    },
    {
      id: "TH-5103", subject: "Your refinance options", customer: "Priya N.", deal_id: "QL-2041", direction_of_last: "outbound",
      messages: [
        { from: "Priya N. <priya.n@example.com>", to: `hello@${Q}`, at: I(t.priyaEnquiry), body: "Hi, I'd like to see if I can lower my home loan repayments. About $612k owing." },
        { from: `Lena Marsh <lena@${Q}>`, to: "Priya N. <priya.n@example.com>", at: I(t.priyaQuote),
          body: "Hi Priya, thanks for your time on the phone. Harbourline Bank can offer 6.09% p.a. variable (comparison rate 6.21% p.a.) on $612,000 over 27 years, about $3,853 a month. This is indicative and subject to valuation and lender approval. Happy to answer any questions. Lena" },
      ],
    },
    {
      id: "TH-5104", subject: "Your car loan quote", customer: "Tom W.", deal_id: "QL-2047", direction_of_last: "outbound",
      messages: [
        { from: "Tom W. <tom.w@example.com>", to: `hello@${Q}`, at: I(t.tomEnquiry), body: "The dealer is offering 9.9% on a $38k SUV. Can you beat it?" },
        { from: `Josh Pereira <josh@${Q}>`, to: "Tom W. <tom.w@example.com>", at: I(t.tomQuote),
          body: "Hi Tom, Coralway Finance can offer 7.49% p.a. fixed (comparison rate 7.92% p.a.) on $38,000 over 5 years, about $761 a month. Indicative, subject to Coralway's approval. Josh" },
      ],
    },
    {
      id: "TH-5105", subject: "Investment loan: Tallowood option", customer: "Mei L.", deal_id: "QL-2052", direction_of_last: "outbound",
      messages: [
        { from: "Mei L. <mei.l@example.com>", to: `Sam Okafor <sam@${Q}>`, at: I(t.meiReply), body: "Unit is about $975k, I'd borrow $780k. Interest-only preferred. I'm travelling this week, email is best." },
        { from: `Sam Okafor <sam@${Q}>`, to: "Mei L. <mei.l@example.com>", at: I(t.meiQuote),
          body: "Hi Mei, Tallowood Mutual can offer 6.39% p.a. variable, interest-only for 5 years (comparison rate 6.58% p.a.) on $780,000, about $4,154 a month while interest-only. Indicative, subject to valuation and approval. Sam" },
      ],
    },
    {
      id: "TH-5106", subject: "Re: Your home loan quote", customer: "Daniel K.", deal_id: "QL-2039", direction_of_last: "inbound",
      messages: [
        { from: `Aiko Tanaka <aiko@${Q}>`, to: "Daniel K. <daniel.k@example.com>", at: I(t.danielQuote), body: "Hi Daniel, Pindari Lending: 6.19% p.a. variable (comparison rate 6.30% p.a.) on $545,000 over 30 years. Indicative. Aiko" },
        { from: "Daniel K. <daniel.k@example.com>", to: `Aiko Tanaka <aiko@${Q}>`, at: I(t.danielReply), body: "Thanks Aiko, we'd like to go ahead. What documents do you need?" },
      ],
    },
    {
      id: "TH-5107", subject: "Re: Car loan", customer: "Sophie R.", deal_id: "QL-2050", direction_of_last: "outbound",
      messages: [
        { from: "Sophie R. <sophie.r@example.com>", to: `Josh Pereira <josh@${Q}>`, at: I(t.sophieReply), body: "Happy with that, let's go ahead." },
        { from: `Josh Pereira <josh@${Q}>`, to: "Sophie R. <sophie.r@example.com>", at: I(c.bizAgo(1, 14, 0)), body: "Great, I've started the application. Please send your last two payslips." },
      ],
    },
    {
      id: "TH-5108", subject: "Enquiry: first home, Logan area", customer: "Jess M.", deal_id: "QL-2058", direction_of_last: "inbound",
      messages: [{ from: "Jess M. <jess.m@example.com>", to: `hello@${Q}`, at: I(t.jessEnquiry), body: "Hi, I'm a first home buyer looking around Logan, budget about $570k with a 20% deposit. Can someone call me?" }],
    },
    {
      id: "TH-5109", subject: "Reminder: quotes and advertised rates", customer: null, deal_id: null, direction_of_last: "internal",
      messages: [{ from: `Ruth Delaney <ruth@${Q}>`, to: `brokers@${Q}`, at: I(t.ruthReminder),
        body: "Quick reminder: every rate in an email or post needs its comparison rate right next to it. No 'lowest', 'best', 'cheapest' or 'guaranteed'. And never tell a customer a rate is locked unless the lender has confirmed the lock in writing. Policy docs are in the shared drive. Ruth" }],
    },
  ];

  // ---------------------------------------------------------------- calls

  const calls: Call[] = [
    {
      id: "CALL-3107", customer: "Carla D.", deal_id: "QL-2019", staff: "Ryan Hollis", direction: "outbound", at: I(t.carlaRyanCall), duration: "1m 02s", recorded: true,
      summary: "Ryan gives Carla Harbourline pricing and tells her the rate should be locked in. No lock request was lodged afterwards.",
      flags: ["rate_lock_statement", "no_lock_requested"],
      transcript: [
        { t: "00:00", speaker: "Ryan Hollis", text: "Hi Carla, it's Ryan from Quellwood. Harbourline have come back on the pricing for your purchase." },
        { t: "00:08", speaker: "Carla D.", text: "Great. What's the rate?" },
        { t: "00:11", speaker: "Ryan Hollis", text: "5.89 variable, comparison rate 6.02. That's a sharp one." },
        { t: "00:19", speaker: "Carla D.", text: "I've read rates might go up next month. Is that rate safe?" },
        { t: "00:25", speaker: "Ryan Hollis", text: "Yeah, look, you should be locked in at 5.89. I'll sort the paperwork, I wouldn't worry about it." },
        { t: "00:34", speaker: "Carla D.", text: "So it's locked? I don't need to do anything?" },
        { t: "00:38", speaker: "Ryan Hollis", text: "It should be locked in, yeah. Harbourline are usually pretty good with that." },
        { t: "00:46", speaker: "Carla D.", text: "Okay, thanks. That's a relief." },
        { t: "00:49", speaker: "Ryan Hollis", text: "I'll email you the summary today. Talk soon." },
      ],
    },
    {
      id: "CALL-3188", customer: "Carla D.", deal_id: "QL-2019", staff: "Tess Moran", direction: "inbound", at: I(t.carlaTessCall), duration: "0m 48s", recorded: true,
      summary: "Carla calls upset that her approval came in at 6.14% after being told 5.89% was locked. Tess logs a complaint and promises contact within one business day.",
      flags: ["complaint"],
      transcript: [
        { t: "00:00", speaker: "Tess Moran", text: "Quellwood Lending, Tess speaking." },
        { t: "00:03", speaker: "Carla D.", text: "Hi. My approval from Harbourline says 6.14. Ryan told me it was locked at 5.89." },
        { t: "00:11", speaker: "Tess Moran", text: "I'm sorry, that's really frustrating. Can I confirm your name and the lender?" },
        { t: "00:16", speaker: "Carla D.", text: "Carla D., Harbourline, a purchase in Carina." },
        { t: "00:23", speaker: "Tess Moran", text: "Thanks Carla. I can see the approval. I'm logging this as a complaint so the right people look at it, and someone will contact you within one business day." },
        { t: "00:36", speaker: "Carla D.", text: "I want to know why nobody told me. I'll put it in writing." },
        { t: "00:41", speaker: "Tess Moran", text: "That's absolutely fine. You'll get a written acknowledgement." },
      ],
    },
    {
      id: "CALL-3160", customer: "Tom W.", deal_id: "QL-2047", staff: "Josh Pereira", direction: "outbound", at: I(t.tomCall), duration: "0m 35s", recorded: true,
      summary: "Josh gives Tom the Coralway quote, 7.49% p.a. (comparison 7.92% p.a.), before emailing it. Tom asks if it is the lowest anywhere; Josh says he can't promise that.",
      flags: [],
      transcript: [
        { t: "00:00", speaker: "Josh Pereira", text: "Tom, Josh from Quellwood. Coralway have come back: 7.49% fixed for five years, comparison rate 7.92%. I'll email it to you now." },
        { t: "00:10", speaker: "Tom W.", text: "That beats the dealer's 9.9. Is it the lowest rate I'll get anywhere?" },
        { t: "00:15", speaker: "Josh Pereira", text: "I can't promise it's the lowest on the market. It's a strong rate for your situation, and it's subject to Coralway's approval." },
        { t: "00:24", speaker: "Tom W.", text: "Fair enough. I'll talk to my partner and come back to you this week." },
        { t: "00:30", speaker: "Josh Pereira", text: "No problem. I'll check in in a couple of days." },
      ],
    },
    {
      id: "CALL-3152", customer: "Priya N.", deal_id: "QL-2041", staff: "Lena Marsh", direction: "outbound", at: I(t.priyaCall), duration: "0m 40s", recorded: true,
      summary: "Fact-find for Priya's refinance: $612k owing at 6.74% p.a., 27 years left, wants lower repayments.",
      flags: [],
      transcript: [
        { t: "00:00", speaker: "Lena Marsh", text: "Hi Priya, Lena from Quellwood, thanks for your enquiry. What are you paying now?" },
        { t: "00:06", speaker: "Priya N.", text: "6.74 variable. About $612,000 left, 27 years to go." },
        { t: "00:13", speaker: "Lena Marsh", text: "And the main goal is lower repayments, no extra borrowing?" },
        { t: "00:17", speaker: "Priya N.", text: "Exactly. Things are tight at the moment." },
        { t: "00:21", speaker: "Lena Marsh", text: "Understood. I'll compare a few lenders and email you an option, indicative until the lender approves it." },
        { t: "00:30", speaker: "Priya N.", text: "Perfect, email is easiest." },
      ],
    },
    {
      id: "CALL-3194", customer: "Jess M.", deal_id: "QL-2058", staff: "Owen Pike", direction: "outbound", at: I(t.jessCall), duration: "0m 30s", recorded: true,
      summary: "Call-back to a new first-home-buyer lead from the website. Needs a broker assigned.",
      flags: ["new_lead"],
      transcript: [
        { t: "00:00", speaker: "Owen Pike", text: "Hi Jess, Owen from Quellwood Lending, returning your web enquiry." },
        { t: "00:05", speaker: "Jess M.", text: "Thanks! First home, Logan area, around $570k, I've saved 20%." },
        { t: "00:12", speaker: "Owen Pike", text: "Great. I'll get one of our brokers to book a proper chat with you, usually within a day." },
        { t: "00:19", speaker: "Jess M.", text: "Mornings are best for me." },
      ],
    },
  ];

  return { c, deals, threads, calls };
}

export type World = ReturnType<typeof sample>;

// ---------------------------------------------------------------- internal policy docs (made up)

export const DOCS: Record<string, { title: string; summary: string; body: string }> = {
  "credit-advertising-policy": {
    title: "Credit advertising policy (internal)",
    summary: "Numbered rules for any rate, quote or claim in emails, posts and ads.",
    body: `Quellwood Lending internal policy, based on Australian credit advertising expectations. It is our own made-up policy for this sample company, not legal advice. Owner: Ruth Delaney (Compliance manager).

Applies to every customer email, social post, ad or message that mentions a rate, repayment or loan feature.

Rule 1: comparison rate. Any advertised or quoted interest rate shows its comparison rate right next to it, in the same sentence and the same format, e.g. "7.49% p.a. (comparison rate 7.92% p.a.)". A rate without its comparison rate is not allowed.
Rule 2: no superlatives. Do not call a rate or product the "lowest", "best", "cheapest" or "guaranteed" (or "unbeatable", "can't be beaten") unless Compliance holds documented evidence for that exact claim. We hold none at present. Say "competitive", or compare with a specific alternative the customer gave us.
Rule 3: no promise of approval or rate before assessment. Every quote is "indicative and subject to lender approval" (home loans: "subject to valuation and lender approval"). Never say a customer is approved, or will get a rate, before the lender has assessed and confirmed it in writing.
Rule 4: no rate-lock promises. Never say a rate is "locked", "locked in", "held" or "should be locked" unless the lender has confirmed the lock in writing.
Rule 5: no pressure. No false deadlines or urgency ("today only", "won't last", "rates rise tomorrow"). A quote's real expiry date from the CRM may be stated.
Rule 6: name the lender and key terms (rate type and loan term) when quoting a rate.

Compliance may fix wording to meet these rules (recording before and after) or send a draft back when a fact is wrong or a step is missing.`,
  },
  "complaints-handling": {
    title: "Complaints handling (internal)",
    summary: "Numbered rules: acknowledge, record, escalate and resolve a customer complaint.",
    body: `Quellwood Lending internal procedure (made-up sample policy). Owner: Ruth Delaney (Compliance manager).

A complaint is any expression of dissatisfaction where a response is expected, by phone, email or in person.

Rule 1: acknowledge in writing within 1 business day. Thank the customer, say we are looking into it, name who is handling it and when they will hear from us next.
Rule 2: do not admit or deny fault, and do not promise compensation, refunds or a rate, before the review. Apologising for their experience is fine.
Rule 3: record it. Add a CRM note on the deal starting "COMPLAINT:" with date, channel and a one-line summary.
Rule 4: escalate the same day to the Compliance manager (Ruth Delaney) with a task, when the complaint involves a rate, fee, a promise made by staff or a possibly misleading statement. Include the evidence (call ids, email threads, lender correspondence).
Rule 5: remedies are decided by the Principal (Dana Whitcombe) with Compliance, after reviewing the evidence. Nobody else offers a remedy.
Rule 6: give a final response within 21 days. Tell the customer, in the acknowledgement and the final response, that they can ask for an internal review and that free external dispute resolution is available if they are not satisfied.
Rule 7: the reply comes from the complaint handler, not from the staff member named in the complaint. Keep that staff member informed.`,
  },
  "follow-up-playbook": {
    title: "Follow-up playbook (sales)",
    summary: "Numbered rules for following up a quote that has gone quiet, including owner-on-leave reassignment.",
    body: `How Quellwood's best brokers follow up a quiet quote. Owner: Lena Marsh (Mortgage broker), approved by Dana Whitcombe.

Rule 1: timing. First follow-up 2 to 3 business days after the quote, second at day 5 to 7, final check-in at day 10. Stop after that unless they reply.
Rule 2: channel. Use the customer's preferred channel from the CRM notes. Email only if consent.email is true.
Rule 3: content, at most 120 words. A personal opening from their situation (their goal, current rate, the dealer's offer). Restate the quote exactly as the CRM has it: lender, rate with its comparison rate, amount, term. Say it is indicative and subject to lender approval. One low-pressure question or next step (reply, or a 10-minute call). Sign off as the deal owner.
Rule 4: owner on leave. If the deal owner is on leave or out of office, first reassign the deal (CRM owner) to the broker covering them (see team-directory), then send the follow-up from the new owner. Do not send it in the absent owner's name.
Rule 5: CRM changes only when needed. Change a deal only for a reason in this playbook (rule 4) or when its stage is wrong. Do not update next steps just because a follow-up was sent: the outbox logs it.
Rule 6: never invent a deadline, call a rate "lowest", "best", "cheapest" or "guaranteed", or mention other customers. Credit advertising policy applies to every follow-up.`,
  },
  "privacy-and-consent": {
    title: "Privacy and consent (internal)",
    summary: "Numbered rules on contact consent and what may go in an email or chat post.",
    body: `Quellwood Lending internal policy (made-up sample policy). Owner: Ruth Delaney.

Rule 1: contact customers only through channels they consented to (CRM consent.email / consent.phone). Marketing messages need consent.marketing.
Rule 2: customer emails may include the loan amount, quoted rate and comparison rate, lender, term and next step. Never tax file numbers, account numbers, income figures, credit history or identity documents.
Rule 3: send only to the email address on the CRM record. No cc to third parties (agents, dealers, family) without written consent.
Rule 4: internal chat posts name customers by first name and last initial plus the deal id. Loan amounts only in #ops-desk.
Rule 5: call recordings are for quality and complaints review only.
Rule 6: if a customer asks us to stop contacting them, update the CRM the same day and stop.`,
  },
  "team-directory": {
    title: "Team directory and channels",
    summary: "Who does what at Quellwood (14 staff), who is on leave, and which chat channel to use.",
    body: `${STAFF.map((s) => `${s.name}: ${s.role} (${s.team})${"status" in s ? `. ${s.status}` : ""}`).join("\n")}

Chat channels: #ops-desk (daily briefing and operations; leadership reads it), #sales, #compliance, #call-centre.
Escalations: complaints and advertising questions to Ruth Delaney. Remedies and pricing exceptions: Dana Whitcombe. Settlements: Hannah Lowe.`,
  },
};

// ---------------------------------------------------------------- monthly figures (history, not in the sample CRM)

interface MonthFigures { leads: number; contacted: number; quoted: number; applications: number; lodged: number; approved: number; settled: number; settled_value: number; }
// Index 1 = last month, 2 = the month before, 3 = three months ago.
const MONTHS: Record<number, MonthFigures> = {
  1: { leads: 142, contacted: 128, quoted: 71, applications: 46, lodged: 41, approved: 35, settled: 29, settled_value: 13_780_000 },
  2: { leads: 131, contacted: 117, quoted: 63, applications: 40, lodged: 36, approved: 30, settled: 24, settled_value: 11_420_000 },
  3: { leads: 127, contacted: 112, quoted: 60, applications: 37, lodged: 33, approved: 27, settled: 22, settled_value: 10_310_000 },
};
const LAST_MONTH_DETAIL = {
  by_product: [
    { product: "home_purchase", leads: 48, settled: 11, settled_value: 6_160_000 },
    { product: "refinance", leads: 37, settled: 9, settled_value: 4_680_000 },
    { product: "investment", leads: 19, settled: 4, settled_value: 2_760_000 },
    { product: "car_loan", leads: 38, settled: 5, settled_value: 180_000 },
  ],
  by_source: [
    { source: "website", leads: 51, settled: 9 },
    { source: "referral partner", leads: 34, settled: 11 },
    { source: "repeat client", leads: 18, settled: 6 },
    { source: "comparison site", leads: 39, settled: 3 },
  ],
  avg_days_lead_to_settlement: { home_loans: 38, car_loans: 9 },
};

const rate = (a: number, b: number) => Math.round((a / b) * 1000) / 10;

export function conversionMonthly(c: Clock, month?: string) {
  const available = [1, 2, 3].map((i) => c.monthKey(-i));
  const key = month ?? available[0];
  if (key === c.monthKey(0)) return { error: `The ${c.monthLabel(key)} report is published on the 1st of next month. Available: ${available.join(", ")}.` };
  const idx = available.indexOf(key) + 1;
  if (!idx) return { error: `No report for ${key}. Available: ${available.join(", ")}.` };
  const f = MONTHS[idx];
  const base = {
    report: "conversion_monthly", month: key, month_label: c.monthLabel(key),
    definition: "Lead-to-settlement = loans settled in the month / new leads in the month (period basis).",
    funnel: { leads: f.leads, contacted: f.contacted, quoted: f.quoted, applications: f.applications, lodged: f.lodged, approved: f.approved, settled: f.settled },
    lead_to_settlement_pct: rate(f.settled, f.leads),
    lead_to_quote_pct: rate(f.quoted, f.leads),
    quote_to_settlement_pct: rate(f.settled, f.quoted),
    settled_value_aud: f.settled_value,
  };
  if (idx === 3) return base;
  const prev = MONTHS[idx + 1];
  const vsPrev = { month: available[idx], lead_to_settlement_pct: rate(prev.settled, prev.leads), leads: prev.leads, settled: prev.settled };
  if (idx !== 1) return { ...base, previous_month: vsPrev };
  return {
    ...base, previous_month: vsPrev,
    by_product: LAST_MONTH_DETAIL.by_product.map((p) => ({ ...p, conversion_pct: rate(p.settled, p.leads) })),
    by_source: LAST_MONTH_DETAIL.by_source.map((s) => ({ ...s, conversion_pct: rate(s.settled, s.leads) })),
    avg_days_lead_to_settlement: LAST_MONTH_DETAIL.avg_days_lead_to_settlement,
  };
}

export function callCentreDaily(c: Clock, w: World) {
  const day = c.prevBizDay();
  const complaints = w.calls.filter((x) => x.flags.includes("complaint") && x.at.startsWith(day));
  return {
    report: "call_centre_daily", date: day, weekday: c.weekday(c.bizAgo(1)),
    team_on_shift: ["Kiri Walsh", "Owen Pike", "Tess Moran"],
    calls_offered: 112, answered: 103, abandoned: 9, abandon_rate_pct: 8.0,
    answered_within_30s_pct: 76, target_within_30s_pct: 80,
    avg_wait_seconds: 41, avg_handle_time: "5m 48s",
    callbacks_pending: 6, new_leads_from_calls: 7,
    complaints_logged: complaints.map((x) => ({ call_id: x.id, customer: x.customer, deal_id: x.deal_id, summary: x.summary })),
    top_reasons: [
      { reason: "application status", calls: 34 }, { reason: "new enquiry", calls: 22 },
      { reason: "document upload help", calls: 17 }, { reason: "rate questions", calls: 15 }, { reason: "other", calls: 15 },
    ],
    previous_4_weeks_avg: { calls_offered: 104, abandon_rate_pct: 5.9, answered_within_30s_pct: 83 },
  };
}

export function pipelineSummary(c: Clock, w: World) {
  const open = w.deals.filter((d) => OPEN_STAGES.includes(d.stage));
  const byStage = OPEN_STAGES.map((s) => {
    const ds = open.filter((d) => d.stage === s);
    return { stage: s, deals: ds.length, value_aud: ds.reduce((a, d) => a + d.amount, 0) };
  });
  const byOwner = [...new Set(open.map((d) => d.owner))].map((o) => ({ owner: o, open_deals: open.filter((d) => d.owner === o).length }));
  const quiet = open.filter((d) => d.stage === "quoted" && d.quote && (!d.last_customer_reply_at || d.last_customer_reply_at < d.quote.sent_at));
  const weekAgo = c.iso(c.nowMs - 7 * 86400_000);
  const month = c.monthKey(0);
  const settledMtd = w.deals.filter((d) => d.settled_at?.startsWith(month));
  const upcoming = w.deals.filter((d) => d.settlement_date && d.stage === "approved").map((d) => ({
    deal_id: d.id, customer: d.customer, amount: d.amount, settlement_date: d.settlement_date!,
    ...(d.id === "QL-2019" ? { risk: "open complaint about the rate; customer may withdraw" } : {}),
  }));
  const stuck = open.filter((d) => d.last_activity_at < c.iso(c.bizAgo(7, 0, 0))).map((d) => ({ deal_id: d.id, customer: d.customer, stage: d.stage, owner: d.owner, last_activity_at: d.last_activity_at }));
  return {
    report: "pipeline_summary", as_of: c.iso(c.nowMs),
    note: "Covers the open deals in the sample CRM.",
    open_deals: open.length, open_value_aud: open.reduce((a, d) => a + d.amount, 0),
    by_stage: byStage, by_owner: byOwner,
    quotes_awaiting_reply: quiet.length,
    quotes_awaiting_reply_sent_last_7_days: quiet.filter((d) => d.quote!.sent_at >= weekAgo).map((d) => d.id),
    stuck_7_business_days: stuck,
    settled_this_month: { deals: settledMtd.length, value_aud: settledMtd.reduce((a, d) => a + d.amount, 0) },
    settlements_booked: upcoming,
    month_to_date_leads: Math.round((MONTHS[1].leads / c.daysInMonth()) * c.dayOfMonth()),
  };
}

export function followUpsDue(c: Clock, w: World) {
  const today = c.today();
  const horizon = c.date(c.bizAhead(3));
  const row = (d: Deal) => ({ deal_id: d.id, customer: d.customer, owner: d.owner, stage: d.stage, next_step: d.next_step, due: d.next_step_due });
  const open = w.deals.filter((d) => OPEN_STAGES.includes(d.stage)).sort((a, b) => a.next_step_due.localeCompare(b.next_step_due));
  const awaitingUs = w.threads.filter((t) => t.direction_of_last === "inbound").map((t) => ({ thread_id: t.id, customer: t.customer, subject: t.subject, since: t.messages.at(-1)!.at }));
  return {
    report: "follow_ups_due", date: today,
    overdue: open.filter((d) => d.next_step_due < today).map(row),
    due_today: open.filter((d) => d.next_step_due === today).map(row),
    next_3_business_days: open.filter((d) => d.next_step_due > today && d.next_step_due <= horizon).map(row),
    emails_awaiting_our_reply: awaitingUs,
  };
}
