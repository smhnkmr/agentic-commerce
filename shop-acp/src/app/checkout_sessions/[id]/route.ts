import { getSession, updateSession } from "@/lib/checkout";
import { acpEndpoint } from "@/lib/http";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Ctx) {
  const { id } = await params;
  return acpEndpoint(req, `get:${id}`, () => getSession(id));
}

export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  return acpEndpoint(req, `update:${id}`, (body) => updateSession(id, body));
}
