# shop-apps: MCP Apps in-chat shop

A remote MCP server whose tools render an interactive view (MCP Apps, `@modelcontextprotocol/ext-apps` 2.x):

- `browse_products`, `show_product`: render the view (`_meta.ui.resourceUri = ui://kettle-pine/shop-view.html`).
- `quote_cart`: `visibility: ["app"]`, called only by the view to price the cart.
- `create_checkout`: plain tool, usable from the view or from chat; creates an ACP checkout session on shop-acp.

The view is one self-contained HTML file (bundled by `scripts/build-view.mjs`). It uses `callServerTool`, `updateModelContext` (the model always knows the cart), `sendMessage`, `openLink` and host theme. Every tool also returns complete text plus `structuredContent`, so clients without MCP Apps still work.

The home page is a small host (`AppBridge` + `PostMessageTransport`) with a switch to show the text-only fallback.
