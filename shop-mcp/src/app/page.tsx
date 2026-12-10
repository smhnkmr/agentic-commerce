import { headers } from "next/headers";
import { STORE } from "@/lib/catalog";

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
      <h1>{STORE.name}</h1>
      <p className="tag">{STORE.tagline}</p>
      <p>
        This is a demo remote MCP server for a made-up coffee-gear store. Connect it to an AI assistant and the assistant can
        browse the catalog, compare products, check stock and start a checkout. Nothing here is a real shop.
      </p>

      <h2>Endpoint</h2>
      <code className="endpoint">{url}</code>

      <h2>Add it to your assistant</h2>
      <p><strong>Claude:</strong></p>
      <ol>
        <li>Open Settings, then Connectors.</li>
        <li>Choose Add custom connector.</li>
        <li>Paste the endpoint URL above and save.</li>
      </ol>
      <p><strong>ChatGPT:</strong></p>
      <ol>
        <li>Turn on developer mode in Settings, under Apps and Connectors, Advanced.</li>
        <li>Choose Create connector.</li>
        <li>Paste the endpoint URL above. No authentication is needed.</li>
      </ol>

      <h2>Tools</h2>
      <ul className="tools">
        {TOOLS.map(([name, desc]) => (
          <li key={name}><code>{name}</code> {desc}</li>
        ))}
      </ul>

      <h2>Try it with curl</h2>
      <p>Streamable HTTP needs both content types in the Accept header.</p>
      <pre><code>{curl}</code></pre>
    </main>
  );
}
