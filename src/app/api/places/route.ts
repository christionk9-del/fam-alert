import { memberFromRequest, unauthorized } from "@/lib/auth";
import { sql } from "@/lib/db";
import { clampName, isFiniteCoord } from "@/lib/geo";
import { newId } from "@/lib/ids";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const member = await memberFromRequest(request);
  if (!member) return unauthorized();
  const body = (await request.json().catch(() => ({}))) as {
    name?: unknown;
    lat?: unknown;
    lng?: unknown;
    radiusM?: unknown;
  };
  if (!isFiniteCoord(body.lat, body.lng)) {
    return Response.json({ error: "Pick a location for this place." }, { status: 400 });
  }
  const count = await sql<{ n: string }>("select count(*)::text as n from places where circle_id = $1", [
    member.circle_id,
  ]);
  if (Number(count[0]?.n ?? 0) >= 20) {
    return Response.json({ error: "This circle already has 20 places." }, { status: 400 });
  }
  const radius = typeof body.radiusM === "number" ? Math.max(50, Math.min(1000, Math.round(body.radiusM))) : 150;
  const id = newId();
  await sql(
    "insert into places (id, circle_id, name, lat, lng, radius_m) values ($1, $2, $3, $4, $5, $6)",
    [id, member.circle_id, clampName(body.name, "Place"), body.lat, body.lng, radius],
  );
  return Response.json({ id }, { headers: { "cache-control": "private, no-store" } });
}

export async function DELETE(request: Request) {
  const member = await memberFromRequest(request);
  if (!member) return unauthorized();
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!id) return Response.json({ error: "Place id is required." }, { status: 400 });
  const places = await sql<{ id: string }>("select id from places where id = $1 and circle_id = $2", [
    id,
    member.circle_id,
  ]);
  if (!places[0]) return Response.json({ error: "Place not found." }, { status: 404 });
  await sql("delete from member_places where place_id = $1", [id]);
  await sql("delete from places where id = $1 and circle_id = $2", [id, member.circle_id]);
  return Response.json({ ok: true }, { headers: { "cache-control": "private, no-store" } });
}
