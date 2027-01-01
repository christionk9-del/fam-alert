import { memberFromRequest, unauthorized } from "@/lib/auth";
import { loadCircleState } from "@/lib/circle-state";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const member = await memberFromRequest(request);
  if (!member) return unauthorized();
  const state = await loadCircleState(member);
  if (!state) return Response.json({ error: "Circle not found." }, { status: 404 });
  return Response.json(state, { headers: { "cache-control": "private, no-store" } });
}
