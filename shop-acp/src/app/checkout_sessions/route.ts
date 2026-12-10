import { createSession } from "@/lib/checkout";
import { acpEndpoint } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return acpEndpoint(req, "create", (body) => createSession(body));
}
