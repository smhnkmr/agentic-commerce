"use client";

// A small MCP Apps host, so the view can be tried in a browser without Claude or ChatGPT.
// It connects to this site's MCP server like a chat client would, calls a tool, loads the UI
// resource into a sandboxed iframe and bridges it with AppBridge. The "conversation" is scripted:
// there is no model here, only the host side of the protocol.
import { AppBridge, PostMessageTransport } from "@modelcontextprotocol/ext-apps/app-bridge";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { useCallback, useEffect, useRef, useState } from "react";

const UI_MIME = "text/html;profile=mcp-app";

type Turn =
  | { id: number; who: "user"; text: string; fromView?: boolean }
  | { id: number; who: "assistant"; text: string }
  | { id: number; who: "tool"; tool: string; args: Record<string, unknown>; result: ToolResult; ui: boolean };

type ToolResult = { content?: { type: string; text?: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean };

const PROMPTS: { text: string; tool: string; args: Record<string, unknown>; reply: string }[] = [
  { text: "Show me coffee grinders", tool: "browse_products", args: { category: "grinder" }, reply: "Here are the grinders. Add one to the cart and I can start checkout." },
  { text: "What gear is under $40?", tool: "browse_products", args: { max_price_usd: 40 }, reply: "These are under $40." },
  { text: "Tell me about the gooseneck kettle", tool: "show_product", args: { id: "kettle-goose-1" }, reply: "Here's the electric gooseneck." },
  { text: "Show me everything", tool: "browse_products", args: {}, reply: "Here's the whole catalog." },
];

let nextId = 1;

export default function HostDemo() {
  const clientRef = useRef<{ withUi: Client; textOnly: Client } | null>(null);
  const [uiSupport, setUiSupport] = useState(true);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [modelContext, setModelContext] = useState<string>("");
  const [error, setError] = useState("");
  const [toolsSeen, setToolsSeen] = useState<{ name: string; ui: string | null; visibility: string }[]>([]);

  const connect = useCallback(async () => {
    if (clientRef.current) return clientRef.current;
    const url = new URL("/api/mcp", window.location.origin);
    // One client advertises MCP Apps support, the other doesn't, to show both behaviours.
    const withUi = new Client({ name: "kp-demo-host", version: "1.0.0" }, { capabilities: { extensions: { "io.modelcontextprotocol/ui": { mimeTypes: [UI_MIME] } } } as never });
    const textOnly = new Client({ name: "kp-demo-text-client", version: "1.0.0" }, { capabilities: {} });
    await withUi.connect(new StreamableHTTPClientTransport(url));
    await textOnly.connect(new StreamableHTTPClientTransport(url));
    const list = await withUi.listTools();
    setToolsSeen(
      list.tools.map((t) => {
        const ui = (t._meta as { ui?: { resourceUri?: string; visibility?: string[] } } | undefined)?.ui;
        return { name: t.name, ui: ui?.resourceUri ?? null, visibility: (ui?.visibility ?? ["model", "app"]).join(", ") };
      }),
    );
    clientRef.current = { withUi, textOnly };
    return clientRef.current;
  }, []);

  useEffect(() => {
    connect().catch(() => setError("Couldn't connect to the MCP server."));
  }, [connect]);

  async function ask(p: (typeof PROMPTS)[number]) {
    setBusy(true);
    setError("");
    setTurns((t) => [...t, { id: nextId++, who: "user", text: p.text }]);
    try {
      const c = await connect();
      const client = uiSupport ? c.withUi : c.textOnly;
      const result = (await client.callTool({ name: p.tool, arguments: p.args })) as ToolResult;
      setTurns((t) => [...t, { id: nextId++, who: "tool", tool: p.tool, args: p.args, result, ui: uiSupport }, { id: nextId++, who: "assistant", text: p.reply }]);
    } catch (e) {
      setError(`Tool call failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  const onViewMessage = useCallback((text: string) => {
    setTurns((t) => [...t, { id: nextId++, who: "user", text, fromView: true }, { id: nextId++, who: "assistant", text: "Your checkout is ready. Use Review and pay in the cart to finish; you're only charged when it ships." }]);
  }, []);

  return (
    <div className="host">
      <div className="chat">
        <div className="bar">
          <span className="title">Demo chat host</span>
          <label className="toggle">
            <input type="checkbox" checked={uiSupport} onChange={(e) => setUiSupport(e.target.checked)} /> Client renders MCP Apps
          </label>
          <label className="toggle">
            <input type="checkbox" checked={theme === "dark"} onChange={(e) => setTheme(e.target.checked ? "dark" : "light")} /> Dark theme
          </label>
        </div>
        <div className="turns" aria-live="polite">
          {turns.length === 0 && <p className="hint">Pick a message below. The host calls the MCP tool and renders what the server returns.</p>}
          {turns.map((t) =>
            t.who === "tool" ? (
              <ToolTurn key={t.id} turn={t} connect={connect} theme={theme} onMessage={onViewMessage} onContext={setModelContext} />
            ) : (
              <div key={t.id} className={`msg ${t.who}`}>
                {t.who === "user" && t.fromView && <span className="via">sent by the app</span>}
                {t.text}
              </div>
            ),
          )}
          {error && <p className="err">{error}</p>}
        </div>
        <div className="prompts">
          {PROMPTS.map((p) => (
            <button key={p.text} disabled={busy} onClick={() => ask(p)}>
              {p.text}
            </button>
          ))}
          {turns.length > 0 && (
            <button className="ghost" disabled={busy} onClick={() => { setTurns([]); setModelContext(""); }}>
              Clear
            </button>
          )}
        </div>
      </div>
      <aside className="side">
        <section>
          <h2>What the model knows about the cart</h2>
          <p className="small">The view sends this with <code>ui/update-model-context</code> whenever the cart changes. No chat message is posted.</p>
          <pre>{modelContext || "Nothing yet."}</pre>
        </section>
        <section>
          <h2>Tools on this server</h2>
          <ul className="tools">
            {toolsSeen.map((t) => (
              <li key={t.name}>
                <code>{t.name}</code>
                <span>{t.ui ? `renders ${t.ui.replace("ui://", "")}` : "no view"} · visible to {t.visibility}</span>
              </li>
            ))}
          </ul>
        </section>
      </aside>
    </div>
  );
}

function ToolTurn({ turn, connect, theme, onMessage, onContext }: { turn: Extract<Turn, { who: "tool" }>; connect: () => Promise<{ withUi: Client }>; theme: "light" | "dark"; onMessage: (t: string) => void; onContext: (t: string) => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const bridgeRef = useRef<AppBridge | null>(null);
  const [height, setHeight] = useState(320);
  const [failed, setFailed] = useState("");
  const text = (turn.result.content ?? []).filter((c) => c.type === "text").map((c) => c.text).join("\n");

  useEffect(() => {
    if (!turn.ui) return;
    let cancelled = false;
    (async () => {
      const { withUi } = await connect();
      const tools = await withUi.listTools();
      const uri = (tools.tools.find((t) => t.name === turn.tool)?._meta as { ui?: { resourceUri?: string } } | undefined)?.ui?.resourceUri;
      if (!uri) return;
      const res = await withUi.readResource({ uri });
      const html = (res.contents[0] as { text?: string }).text ?? "";
      if (cancelled || !frame.current) return;
      const bridge = new AppBridge(withUi, { name: "Kettle & Pine demo host", version: "1.0.0" }, { openLinks: {}, serverTools: {}, logging: {}, updateModelContext: { text: {} }, message: { text: {} } } as never, {
        hostContext: { theme, displayMode: "inline", availableDisplayModes: ["inline"], platform: "web" },
      } as never);
      bridge.oninitialized = () => {
        void bridge.sendToolInput({ arguments: turn.args });
        void bridge.sendToolResult(turn.result as never);
      };
      bridge.onsizechange = (p) => {
        if (p.height) setHeight(Math.min(Math.max(p.height, 120), 1400));
      };
      bridge.onopenlink = async ({ url }) => {
        window.open(url, "_blank", "noopener");
        return {};
      };
      bridge.onmessage = async (p) => {
        onMessage((p.content as { type: string; text?: string }[]).filter((c) => c.type === "text").map((c) => c.text).join(" "));
        return {};
      };
      bridge.onupdatemodelcontext = async (p) => {
        onContext((p.content as { type: string; text?: string }[] | undefined)?.filter((c) => c.type === "text").map((c) => c.text).join("\n") ?? JSON.stringify(p.structuredContent));
        return {};
      };
      await bridge.connect(new PostMessageTransport(frame.current.contentWindow!, frame.current.contentWindow!));
      bridgeRef.current = bridge;
      frame.current.srcdoc = html;
    })().catch((e) => setFailed((e as Error).message));
    return () => {
      cancelled = true;
      void bridgeRef.current?.close();
    };
    // The view is set up once per tool turn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void bridgeRef.current?.sendHostContextChange({ theme } as never);
  }, [theme]);

  return (
    <div className="msg tool">
      <div className="call">
        <code>{turn.tool}</code> <span className="args">{JSON.stringify(turn.args)}</span>
      </div>
      {turn.ui && !failed ? (
        <iframe ref={frame} title={`${turn.tool} view`} sandbox="allow-scripts allow-popups" style={{ height }} />
      ) : (
        <>
          {failed && <p className="err">The view didn&apos;t load ({failed}); showing the text result.</p>}
          {!failed && <p className="small">This client doesn&apos;t render MCP Apps, so it shows the tool&apos;s text result:</p>}
          <pre className="fallback">{text}</pre>
        </>
      )}
    </div>
  );
}
