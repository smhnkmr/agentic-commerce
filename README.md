# Kettle & Pine: agentic commerce demos

Three small apps around one made-up coffee-gear store. Each is its own Vercel project (root directory = its folder).

| Folder | What it shows | Live |
|---|---|---|
| `shop-mcp` | A remote MCP server (stateless Streamable HTTP): search, compare, availability, start checkout | https://kettle-pine-mcp.vercel.app (endpoint `/api/mcp`) |
| `shop-apps` | An MCP Apps server: tools render an interactive shop in the chat (cards, cart, checkout), with a text fallback for clients that can't render UI. The home page is a small demo host built on `AppBridge`. | https://kettle-pine-apps.vercel.app (endpoint `/api/mcp`) |
| `shop-acp` | An Agentic Commerce Protocol merchant (spec 2026-04-17) on Stripe with authorize-then-capture: holds at checkout, captures at shipping, partial capture, release, expiry, price and stock re-checks | https://kettle-pine-acp.vercel.app |

The two MCP servers create checkout sessions on `shop-acp` over ACP (`ACP_BASE_URL`, `ACP_API_KEY`).

## Keys still to add (placeholders)

`shop-acp` runs in **simulated payment mode** until a Stripe **test** key is set; it refuses live keys.

| Project | Variable | Where to get it |
|---|---|---|
| kettle-pine-acp | `STRIPE_SECRET_KEY` | Stripe Dashboard, test mode, Developers > API keys (`sk_test_...`) |
| kettle-pine-acp | `STRIPE_WEBHOOK_SECRET` | Add an endpoint `https://kettle-pine-acp.vercel.app/api/stripe/webhook` for `payment_intent.*` and `charge.captured`/`charge.expired`, then copy its `whsec_...` |

Shared payment tokens (the credential agents send) are a Stripe preview. If the account can't create them, the demo falls back to the `pm_card_visa` test PaymentMethod and says so.
