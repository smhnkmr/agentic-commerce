import { createMcpHandler } from "mcp-handler";
import { registerTools } from "@/lib/tools";
import { COMPANY } from "@/lib/data";
import { allow, clientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const handler = createMcpHandler(registerTools, {
  serverInfo: { name: `${COMPANY.name} (sample data)`, version: "1.0.0" },
});

async function limited(req: Request): Promise<Response> {
  if (!allow(clientIp(req))) {
    return Response.json(
      { jsonrpc: "2.0", id: null, error: { code: -32000, message: "Too many requests. Try again in a minute." } },
      { status: 429, headers: { "retry-after": "60" } },
    );
  }
  return handler(req);
}

export { limited as GET, limited as POST };
