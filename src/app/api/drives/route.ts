import { memberFromRequest, unauthorized } from "@/lib/auth";
import { sql } from "@/lib/db";
import { newId } from "@/lib/ids";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const member = await memberFromRequest(request);
  if (!member) return unauthorized();
  const open = await sql<{ id: string }>(
    "select id from drives where member_id = $1 and ended_at is null order by started_at desc limit 1",
    [member.id],
  );
  if (open[0]) {
    await sql("update members set driving = true where id = $1", [member.id]);
    return Response.json({ id: open[0].id }, { headers: { "cache-control": "private, no-store" } });
  }
  const id = newId();
  await sql("insert into drives (id, circle_id, member_id) values ($1, $2, $3)", [id, member.circle_id, member.id]);
  await sql("update members set driving = true where id = $1", [member.id]);
  return Response.json({ id }, { headers: { "cache-control": "private, no-store" } });
}

export async function PATCH(request: Request) {
  const member = await memberFromRequest(request);
  if (!member) return unauthorized();
  const body = (await request.json().catch(() => ({}))) as {
    id?: unknown;
    distanceM?: unknown;
    maxSpeedMps?: unknown;
    hardBrakes?: unknown;
    rapidAccels?: unknown;
    speedingEvents?: unknown;
    phoneMoves?: unknown;
    crashSuspected?: unknown;
    end?: unknown;
  };
  const id = String(body.id ?? "");
  const drives = await sql<{ id: string }>(
    "select id from drives where id = $1 and member_id = $2",
    [id, member.id],
  );
  if (!drives[0]) return Response.json({ error: "Drive not found." }, { status: 404 });
  const num = (value: unknown, max: number) =>
    typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(max, value)) : 0;
  await sql(
    `update drives
        set distance_m = $3,
            max_speed_mps = $4,
            hard_brakes = $5,
            rapid_accels = $6,
            speeding_events = $7,
            phone_moves = $8,
            crash_suspected = crash_suspected or $9,
            ended_at = case when $10 then now() else ended_at end
      where id = $1 and member_id = $2`,
    [
      id,
      member.id,
      num(body.distanceM, 2_000_000),
      num(body.maxSpeedMps, 90),
      Math.round(num(body.hardBrakes, 500)),
      Math.round(num(body.rapidAccels, 500)),
      Math.round(num(body.speedingEvents, 500)),
      Math.round(num(body.phoneMoves, 500)),
      body.crashSuspected === true,
      body.end === true,
    ],
  );
  if (body.end === true) {
    await sql("update members set driving = false where id = $1", [member.id]);
  }
  return Response.json({ ok: true }, { headers: { "cache-control": "private, no-store" } });
}
