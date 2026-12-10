import { createMcpHandler } from "mcp-handler";
import { registerTools } from "@/lib/tools";
import { STORE } from "@/lib/catalog";

export const dynamic = "force-dynamic";

const handler = createMcpHandler(registerTools, {
  serverInfo: { name: `${STORE.name} shop`, version: "1.0.0" },
});

export { handler as GET, handler as POST };
