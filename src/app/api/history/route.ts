import { memberFromRequest, unauthorized } from "@/lib/auth";
import { sql } from "@/lib/db";
import { bubblePoint } from "@/lib/geo";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const member = await memberFromRequest(request);
  if (!member) return unauthorized();
  const memberId = new URL(request.url).searchParams.get("memberId") || member.id;
  const rows = await sql<{
    id: string;
    sharing_enabled: boolean;
    bubble_mode: boolean;
  }>("select id, sharing_enabled, bubble_mode from members where id = $1 and circle_id = $2", [
    memberId,
    member.circle_id,
  ]);
  const target = rows[0];
  if (!target) return Response.json({ error: "Member not found." }, { status: 404 });
  if (!target.sharing_enabled && target.id !== member.id) {
    return Response.json({ points: [] }, { headers: { "cache-control": "private, no-store" } });
  }
  const points = await sql<{ lat: number; lng: number; recorded_at: string; speed: number | null }>(
    `select lat, lng, recorded_at, speed
       from location_history
      where member_id = $1 and recorded_at > now() - interval '30 days'
      order by recorded_at desc
      limit 200`,
    [memberId],
  );
  const hideExact = target.bubble_mode && target.id !== member.id;
  return Response.json(
    {
      points: points.map((point) => {
        if (!hideExact) return point;
        const bubbled = bubblePoint(point.lat, point.lng, target.id);
        return { ...point, lat: bubbled.lat, lng: bubbled.lng };
      }),
    },
    { headers: { "cache-control": "private, no-store" } },
  );
}
