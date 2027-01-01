import { sql } from "@/lib/db";
import { clampName } from "@/lib/geo";
import { hashToken, newId, newToken } from "@/lib/ids";
import { allow, clientKey } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!allow(clientKey(request, "join"), 20, 10 * 60 * 1000)) {
    return Response.json({ error: "Too many join attempts. Try again later." }, { status: 429 });
  }
  const body = (await request.json().catch(() => ({}))) as {
    inviteCode?: unknown;
    displayName?: unknown;
    consent?: unknown;
  };
  if (body.consent !== true) {
    return Response.json({ error: "Confirm that you agree to share with this circle." }, { status: 400 });
  }
  const invite = String(body.inviteCode ?? "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 8);
  const displayName = clampName(body.displayName, "Member");
  const circles = await sql<{ id: string; name: string }>(
    "select id, name from circles where invite_code = $1",
    [invite],
  );
  const circle = circles[0];
  if (!circle) {
    return Response.json({ error: "That invite code was not found." }, { status: 404 });
  }
  const count = await sql<{ n: string }>("select count(*)::text as n from members where circle_id = $1", [circle.id]);
  if (Number(count[0]?.n ?? 0) >= 12) {
    return Response.json({ error: "This circle is full." }, { status: 400 });
  }
  const memberId = newId();
  const token = newToken();
  await sql(
    `insert into members (id, circle_id, display_name, token_hash, role, sharing_enabled)
     values ($1, $2, $3, $4, 'member', false)`,
    [memberId, circle.id, displayName, hashToken(token)],
  );
  return Response.json(
    { token, inviteCode: invite, circleName: circle.name, displayName },
    { headers: { "cache-control": "private, no-store" } },
  );
}
