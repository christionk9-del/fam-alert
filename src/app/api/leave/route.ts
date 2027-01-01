import { memberFromRequest, unauthorized } from "@/lib/auth";
import { sql } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const member = await memberFromRequest(request);
  if (!member) return unauthorized();
  await sql("delete from location_history where member_id = $1", [member.id]);
  await sql("delete from member_places where member_id = $1", [member.id]);
  await sql("delete from alerts where member_id = $1", [member.id]);
  await sql("delete from drives where member_id = $1", [member.id]);
  await sql("delete from members where id = $1", [member.id]);
  const remaining = await sql<{ n: string }>("select count(*)::text as n from members where circle_id = $1", [
    member.circle_id,
  ]);
  if (Number(remaining[0]?.n ?? 0) === 0) {
    await sql("delete from places where circle_id = $1", [member.circle_id]);
    await sql("delete from circles where id = $1", [member.circle_id]);
  }
  return Response.json({ ok: true }, { headers: { "cache-control": "private, no-store" } });
}
