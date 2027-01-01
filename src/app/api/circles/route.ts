import { sql } from "@/lib/db";
import { clampName } from "@/lib/geo";
import { hashToken, newId, newInviteCode, newToken } from "@/lib/ids";
import { allow, clientKey } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!allow(clientKey(request, "create"), 8, 10 * 60 * 1000)) {
    return Response.json({ error: "Too many circles created from this network. Try again later." }, { status: 429 });
  }
  const body = (await request.json().catch(() => ({}))) as { circleName?: unknown; displayName?: unknown };
  const circleName = clampName(body.circleName, "Family");
  const displayName = clampName(body.displayName, "Me");
  const circleId = newId();
  const memberId = newId();
  const token = newToken();
  let invite = newInviteCode();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const existing = await sql("select id from circles where invite_code = $1", [invite]);
    if (existing.length === 0) break;
    invite = newInviteCode();
  }
  await sql("insert into circles (id, name, invite_code) values ($1, $2, $3)", [circleId, circleName, invite]);
  await sql(
    `insert into members (id, circle_id, display_name, token_hash, role, sharing_enabled)
     values ($1, $2, $3, $4, 'admin', false)`,
    [memberId, circleId, displayName, hashToken(token)],
  );
  return Response.json(
    { token, inviteCode: invite, circleName, displayName },
    { headers: { "cache-control": "private, no-store" } },
  );
}
