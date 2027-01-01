import { memberFromRequest, unauthorized } from "@/lib/auth";
import { sql } from "@/lib/db";
import { haversineMeters, isFiniteCoord } from "@/lib/geo";
import { newId } from "@/lib/ids";
import { allow } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const member = await memberFromRequest(request);
  if (!member) return unauthorized();
  if (!allow(`loc:${member.id}`, 40, 60 * 1000)) {
    return Response.json({ error: "Location updates are too frequent." }, { status: 429 });
  }
  if (!member.sharing_enabled) {
    return Response.json({ error: "Turn on location sharing first." }, { status: 400 });
  }
  const body = (await request.json().catch(() => ({}))) as {
    lat?: unknown;
    lng?: unknown;
    accuracy?: unknown;
    speed?: unknown;
    heading?: unknown;
    battery?: unknown;
    driving?: unknown;
  };
  if (!isFiniteCoord(body.lat, body.lng)) {
    return Response.json({ error: "Location is missing." }, { status: 400 });
  }
  const lat = body.lat;
  const lng = body.lng as number;
  const accuracy = typeof body.accuracy === "number" && Number.isFinite(body.accuracy) ? body.accuracy : null;
  const speed = typeof body.speed === "number" && Number.isFinite(body.speed) && body.speed >= 0 ? body.speed : null;
  const heading =
    typeof body.heading === "number" && Number.isFinite(body.heading) ? body.heading : null;
  const battery =
    typeof body.battery === "number" && Number.isFinite(body.battery)
      ? Math.max(0, Math.min(100, Math.round(body.battery)))
      : null;
  const driving = body.driving === true;

  await sql(
    `update members
        set last_lat = $2, last_lng = $3, last_accuracy = $4, last_speed = $5, last_heading = $6,
            last_battery = coalesce($7, last_battery), driving = $8, last_seen = now()
      where id = $1`,
    [member.id, lat, lng, accuracy, speed, heading, battery, driving],
  );

  const recent = await sql<{ lat: number; lng: number; recorded_at: string }>(
    `select lat, lng, recorded_at from location_history
      where member_id = $1
      order by recorded_at desc
      limit 1`,
    [member.id],
  );
  const last = recent[0];
  const moved = last ? haversineMeters(last.lat, last.lng, lat, lng) : 999;
  const ageMs = last ? Date.now() - new Date(last.recorded_at).getTime() : 999999;
  if (!last || moved >= 25 || ageMs >= 20000) {
    await sql(
      `insert into location_history (id, member_id, lat, lng, accuracy, speed)
       values ($1, $2, $3, $4, $5, $6)`,
      [newId(), member.id, lat, lng, accuracy, speed],
    );
  }
  await sql("delete from location_history where member_id = $1 and recorded_at < now() - interval '30 days'", [
    member.id,
  ]);

  const places = await sql<{ id: string; name: string; lat: number; lng: number; radius_m: number }>(
    "select id, name, lat, lng, radius_m from places where circle_id = $1",
    [member.circle_id],
  );
  for (const place of places) {
    const inside = haversineMeters(lat, lng, place.lat, place.lng) <= place.radius_m;
    const previous = await sql<{ inside: boolean }>(
      "select inside from member_places where member_id = $1 and place_id = $2",
      [member.id, place.id],
    );
    if (previous.length === 0) {
      await sql("insert into member_places (member_id, place_id, inside) values ($1, $2, $3)", [
        member.id,
        place.id,
        inside,
      ]);
      continue;
    }
    if (previous[0].inside === inside) continue;
    await sql("update member_places set inside = $3 where member_id = $1 and place_id = $2", [
      member.id,
      place.id,
      inside,
    ]);
    const kind = inside ? "arrive" : "leave";
    const message = inside
      ? `${member.display_name} arrived at ${place.name}`
      : `${member.display_name} left ${place.name}`;
    await sql(
      `insert into alerts (id, circle_id, member_id, kind, message, lat, lng)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [newId(), member.circle_id, member.id, kind, message, lat, lng],
    );
  }

  return Response.json({ ok: true }, { headers: { "cache-control": "private, no-store" } });
}
