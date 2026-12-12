import { createMcpHandler } from "mcp-handler";
import { registerTools } from "@/lib/tools";
import { COMPANY } from "@/lib/data";

export const dynamic = "force-dynamic";

const handler = createMcpHandler(registerTools, {
  serverInfo: { name: `${COMPANY.name} (sample data)`, version: "1.0.0" },
});

export { handler as GET, handler as POST };
