import { createMcpHandler } from "mcp-handler";
import { registerTools } from "@/lib/tools";

export const dynamic = "force-dynamic";

const handler = createMcpHandler(registerTools, { serverInfo: { name: "Kettle & Pine shop (MCP Apps)", version: "1.0.0" } });

export { handler as GET, handler as POST };
