import { completeSession } from "@/lib/checkout";
import { acpEndpoint } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return acpEndpoint(req, `complete:${id}`, (body) => completeSession(id, body));
}
