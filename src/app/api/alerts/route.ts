import { memberFromRequest, unauthorized } from "@/lib/auth";
import { sql } from "@/lib/db";
import { isFiniteCoord } from "@/lib/geo";
import { newId } from "@/lib/ids";
import { allow } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const KINDS = new Set(["sos", "crash", "checkin", "ok"]);

export async function POST(request: Request) {
  const member = await memberFromRequest(request);
  if (!member) return unauthorized();
  if (!allow(`alert:${member.id}`, 12, 10 * 60 * 1000)) {
    return Response.json({ error: "Too many alerts. Wait a few minutes." }, { status: 429 });
  }
  const body = (await request.json().catch(() => ({}))) as {
    kind?: unknown;
    lat?: unknown;
    lng?: unknown;
    note?: unknown;
  };
  const kind = String(body.kind ?? "");
  if (!KINDS.has(kind)) {
    return Response.json({ error: "Unknown alert type." }, { status: 400 });
  }
  const lat = isFiniteCoord(body.lat, body.lng) ? body.lat : member.last_lat;
  const lng = isFiniteCoord(body.lat, body.lng) ? (body.lng as number) : member.last_lng;
  const note = String(body.note ?? "")
    .replace(/[<>]/g, "")
    .trim()
    .slice(0, 180);
  const messages: Record<string, string> = {
    sos: `${member.display_name} sent an SOS. Check on them now.`,
    crash: `${member.display_name} may have been in a crash and did not confirm they are OK.`,
    checkin: `${member.display_name} checked in${note ? `: ${note}` : "."}`,
    ok: `${member.display_name} confirmed they are OK after a crash check.`,
  };
  const id = newId();
  await sql(
    `insert into alerts (id, circle_id, member_id, kind, message, lat, lng, status)
     values ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [id, member.circle_id, member.id, kind, messages[kind], lat, lng, kind === "ok" ? "closed" : "open"],
  );
  if (kind === "crash") {
    await sql(
      `update drives set crash_suspected = true
        where member_id = $1 and ended_at is null`,
      [member.id],
    );
  }
  return Response.json({ id }, { headers: { "cache-control": "private, no-store" } });
}
