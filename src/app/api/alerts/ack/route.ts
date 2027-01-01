import { memberFromRequest, unauthorized } from "@/lib/auth";
import { sql } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const member = await memberFromRequest(request);
  if (!member) return unauthorized();
  const body = (await request.json().catch(() => ({}))) as { id?: unknown };
  const id = String(body.id ?? "");
  if (!id) return Response.json({ error: "Alert id is required." }, { status: 400 });
  const rows = await sql<{ id: string }>("select id from alerts where id = $1 and circle_id = $2", [
    id,
    member.circle_id,
  ]);
  if (!rows[0]) return Response.json({ error: "Alert not found." }, { status: 404 });
  await sql("update alerts set status = 'closed' where id = $1 and circle_id = $2", [id, member.circle_id]);
  return Response.json({ ok: true }, { headers: { "cache-control": "private, no-store" } });
}
