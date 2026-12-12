import { headers } from "next/headers";
import { COMPANY } from "@/lib/data";
import { CopyButton } from "./copy-button";

export const dynamic = "force-dynamic";

const READ: [string, string][] = [
  ["crm_search_deals", "Find deals by stage, product, quote age, no reply since quote, or days without activity."],
  ["crm_get_deal", "One deal in full: quote, consent, notes and activity."],
  ["inbox_list_threads", "Email threads, optionally only those waiting for our reply."],
  ["inbox_get_thread", "Every message in one thread."],
  ["calls_search", "Recorded calls by customer and date, with summaries and flags."],
  ["calls_get_transcript", "The transcript of one call."],
  ["docs_list", "Internal policies and the team directory."],
  ["docs_read", "Read one policy: credit advertising, complaints, follow-ups, privacy."],
  ["reports_get", "Monthly conversion, pipeline summary, follow-ups due, call centre daily."],
];
const WRITE: [string, string][] = [
  ["outbox_send_email", "Send an approved email."],
  ["crm_update_deal", "Change a deal's stage, next step or owner."],
  ["crm_add_note", "Add a note to a deal."],
  ["tasks_create", "Create a task for a staff member."],
  ["chat_post_message", "Post to an internal chat channel."],
];

export default async function Home() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const url = `${proto}://${host}/api/mcp`;
  const curl = `curl -s ${url} \\
  -H "Content-Type: application/json" \\
  -H "Accept: application/json, text/event-stream" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`;

  const table = (rows: [string, string][]) => (
    <table className="tools">
      <tbody>
        {rows.map(([name, desc]) => (
          <tr key={name}>
            <th scope="row"><code>{name}</code></th>
            <td>{desc}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <main>
      <div className="brand">
        <span className="mark" aria-hidden="true">
          <svg viewBox="0 0 16 16" fill="none" stroke="#fff" strokeWidth="1.6"><path d="M5 4 1.5 8 5 12M11 4l3.5 4-3.5 4" /></svg>
        </span>
        {COMPANY.name}
      </div>

      <header className="head">
        <div>
          <h1>The company systems behind the Chief of Staff demo</h1>
          <p className="lede">
            A demo MCP server for {COMPANY.name}, a made-up mortgage and car-loan broker in Brisbane with 14 staff. AI agents
            read its CRM, inbox, call recordings, internal policies and reports. Everything is sample data, and dates move with
            today&apos;s date. Nothing is ever really sent or changed.
          </p>
        </div>
        <span className="badge">Sample data</span>
      </header>

      <section>
        <h2>Server URL</h2>
        <div className="endpoint">
          <code>{url}</code>
          <CopyButton text={url} />
        </div>
      </section>

      <section>
        <h2>Read tools</h2>
        {table(READ)}
      </section>

      <section>
        <h2>Write tools: only with a person&apos;s approval</h2>
        <p className="note">
          Every write tool needs an approval token that the showroom signs when a person approves that item. Without a valid,
          unexpired token the server refuses. With one, it confirms the action but still changes nothing.
        </p>
        {table(WRITE)}
      </section>

      <section>
        <h2>Try it from a terminal</h2>
        <p className="note">Streamable HTTP needs both content types in the Accept header.</p>
        <pre><code>{curl}</code></pre>
      </section>
    </main>
  );
}
