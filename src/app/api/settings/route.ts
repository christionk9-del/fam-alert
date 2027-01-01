import { memberFromRequest, unauthorized } from "@/lib/auth";
import { sql } from "@/lib/db";
import { clampName } from "@/lib/geo";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const member = await memberFromRequest(request);
  if (!member) return unauthorized();
  const body = (await request.json().catch(() => ({}))) as {
    displayName?: unknown;
    sharingEnabled?: unknown;
    bubbleMode?: unknown;
  };
  const displayName =
    body.displayName === undefined ? member.display_name : clampName(body.displayName, member.display_name);
  const sharingEnabled =
    typeof body.sharingEnabled === "boolean" ? body.sharingEnabled : member.sharing_enabled;
  const bubbleMode = typeof body.bubbleMode === "boolean" ? body.bubbleMode : member.bubble_mode;
  await sql(
    `update members
        set display_name = $2, sharing_enabled = $3, bubble_mode = $4
      where id = $1`,
    [member.id, displayName, sharingEnabled, bubbleMode],
  );
  if (!sharingEnabled) {
    await sql(
      `update members
          set last_lat = null, last_lng = null, last_accuracy = null, last_speed = null, last_heading = null
        where id = $1`,
      [member.id],
    );
  }
  return Response.json({ ok: true }, { headers: { "cache-control": "private, no-store" } });
}
