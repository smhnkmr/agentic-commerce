import { headers } from "next/headers";
import { STORE } from "@/lib/catalog";
import { CopyButton } from "./copy-button";

export const dynamic = "force-dynamic";

const TOOLS: [string, string][] = [
  ["search_products", "Search the catalog by keyword, category, price and stock."],
  ["get_product", "Full details and specs for one product."],
  ["compare_products", "Side-by-side table for 2 to 4 products, with a best-for line each."],
  ["check_availability", "Stock check for a list of items, with a subtotal."],
  ["start_checkout", "Open a checkout session and return the page where the buyer pays."],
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

  return (
    <main>
      <div className="brand">
        <span className="mark" aria-hidden="true">
          <svg viewBox="0 0 16 16" fill="none" stroke="#fff" strokeWidth="1.6"><path d="M5 4 1.5 8 5 12M11 4l3.5 4-3.5 4" /></svg>
        </span>
        {STORE.name}
      </div>

      <header className="head">
        <div>
          <h1>Connect the store to your assistant</h1>
          <p className="lede">
            A demo remote MCP server for a made-up coffee-gear store. Your assistant can browse the catalog, compare
            products, check stock and start a checkout. Nothing here is a real shop.
          </p>
        </div>
        <span className="badge">No sign-in</span>
      </header>

      <section>
        <h2>Server URL</h2>
        <div className="endpoint">
          <code>{url}</code>
          <CopyButton text={url} />
        </div>
      </section>

      <section className="two">
        <div className="panel">
          <h3>Claude</h3>
          <ol>
            <li>Open Settings, then Connectors.</li>
            <li>Choose Add custom connector.</li>
            <li>Paste the server URL and save.</li>
          </ol>
        </div>
        <div className="panel">
          <h3>ChatGPT</h3>
          <ol>
            <li>Turn on developer mode in Settings, under Apps and Connectors, Advanced.</li>
            <li>Choose Create connector.</li>
            <li>Paste the server URL. No authentication is needed.</li>
          </ol>
        </div>
      </section>

      <section>
        <h2>What your assistant can do</h2>
        <table className="tools">
          <tbody>
            {TOOLS.map(([name, desc]) => (
              <tr key={name}>
                <th scope="row"><code>{name}</code></th>
                <td>{desc}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section>
        <h2>Try it from a terminal</h2>
        <p className="note">Streamable HTTP needs both content types in the Accept header.</p>
        <pre><code>{curl}</code></pre>
      </section>
    </main>
  );
}
