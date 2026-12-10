# Kettle & Pine shop MCP server

A demo remote MCP server (Streamable HTTP, stateless) for a made-up coffee-gear store. It is app 1 of 3 in the agentic-commerce demo: an AI assistant can search, compare and check stock, then start a checkout that hands the buyer a payment page.

Stack: Next.js 16 App Router, `mcp-handler` 2.x, `@modelcontextprotocol/server` 2.x, zod 4. The endpoint is `/api/mcp`.

## Tools

| Tool | What it does |
|---|---|
| `search_products` | Search by keyword, category, max price, stock; sorted by rating |
| `get_product` | Full detail and specs for one id |
| `compare_products` | 2 to 4 ids, markdown table plus a best-for line each |
| `check_availability` | Per-line in_stock / short / out_of_stock plus subtotal |
| `start_checkout` | Creates a checkout session on the ACP service and returns `continue_url`; local quote only if the service isn't configured |

Quantities are limited to 1-10 per line. The endpoint is public and read-only except `start_checkout`.

## Run locally

```
npm install
cp .env.example .env.local   # optional
npm run build && npm start   # or: npm run dev
```

Landing page: http://localhost:3000. Health: `/api/health`.

Quick check:

```
curl -s http://localhost:3000/api/mcp -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

## Environment variables

| Name | Purpose |
|---|---|
| `ACP_BASE_URL` | Base URL of the checkout service; `start_checkout` POSTs to `${ACP_BASE_URL}/checkout_sessions` |
| `ACP_API_KEY` | Bearer token for that service |

If either is missing, or the call fails, `start_checkout` returns a local quote and says no session was created.

## Deploy on Vercel

Import the repo, set the project Root Directory to `shop-mcp`, framework Next.js, and add the two env vars. Then add `https://<your-domain>/api/mcp` as a custom connector in Claude (Settings, Connectors) or in ChatGPT (developer mode, create connector).

`src/lib/catalog.ts` is a copy of `../shared/catalog.ts`; keep them identical.
