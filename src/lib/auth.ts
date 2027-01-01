import { sql } from "./db";
import { hashToken } from "./ids";

export type MemberRow = {
  id: string;
  circle_id: string;
  display_name: string;
  role: string;
  sharing_enabled: boolean;
  bubble_mode: boolean;
  last_lat: number | null;
  last_lng: number | null;
  last_accuracy: number | null;
  last_speed: number | null;
  last_heading: number | null;
  last_battery: number | null;
  driving: boolean;
  last_seen: string | null;
};

export async function memberFromRequest(request: Request): Promise<MemberRow | null> {
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token || token.length > 128) return null;
  const rows = await sql<MemberRow>(
    `select id, circle_id, display_name, role, sharing_enabled, bubble_mode,
            last_lat, last_lng, last_accuracy, last_speed, last_heading, last_battery,
            driving, last_seen
       from members
      where token_hash = $1`,
    [hashToken(token)],
  );
  return rows[0] ?? null;
}

export function unauthorized() {
  return Response.json({ error: "Join or create a circle first." }, { status: 401 });
}
