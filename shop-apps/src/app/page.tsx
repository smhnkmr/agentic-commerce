import { headers } from "next/headers";
import HostDemo from "@/components/HostDemo";

export const dynamic = "force-dynamic";

export default async function Home() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3102";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const endpoint = `${proto}://${host}/api/mcp`;
  return (
    <main className="wrap">
      <header className="top">
        <h1>Kettle &amp; Pine, inside the chat</h1>
        <p>
          A remote MCP server whose tools render an interactive shop in the conversation with MCP Apps: product cards, a cart that prices itself, and checkout. The same server
          works in clients that can&apos;t render it, which get the full result as text. Try it below in a small demo host, or add the server to Claude or ChatGPT.
        </p>
      </header>
      <HostDemo />
      <section className="notes">
        <div>
          <h2>Add it to a chat app</h2>
          <p>
            Server URL: <code>{endpoint}</code>
          </p>
          <p>Claude: Settings, Connectors, Add custom connector, then paste the URL. ChatGPT: turn on developer mode and create a connector with the URL.</p>
        </div>
        <div>
          <h2>How it handles clients without UI</h2>
          <p>
            Only the tools that draw something point at the view (<code>_meta.ui.resourceUri</code>). Every tool also returns complete text and structured data, so a client that
            ignores the view still gets a useful answer, and <code>create_checkout</code> works from plain chat. The cart-pricing tool is marked <code>visibility: [&quot;app&quot;]</code> so
            only the view calls it.
          </p>
        </div>
      </section>
    </main>
  );
}
