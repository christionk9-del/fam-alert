import { sql } from "./db";
import { bubblePoint, clampName } from "./geo";
import type { MemberRow } from "./auth";

type CircleRow = { id: string; name: string; invite_code: string };
type PlaceRow = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  radius_m: number;
};
type AlertRow = {
  id: string;
  member_id: string;
  display_name: string;
  kind: string;
  message: string;
  lat: number | null;
  lng: number | null;
  status: string;
  created_at: string;
};
type DriveRow = {
  id: string;
  member_id: string;
  display_name: string;
  started_at: string;
  ended_at: string | null;
  distance_m: number;
  max_speed_mps: number;
  hard_brakes: number;
  rapid_accels: number;
  speeding_events: number;
  phone_moves: number;
  crash_suspected: boolean;
};

export async function loadCircleState(member: MemberRow) {
  const circles = await sql<CircleRow>(
    "select id, name, invite_code from circles where id = $1",
    [member.circle_id],
  );
  const circle = circles[0];
  if (!circle) return null;

  const members = await sql<MemberRow>(
    `select id, circle_id, display_name, role, sharing_enabled, bubble_mode,
            last_lat, last_lng, last_accuracy, last_speed, last_heading, last_battery,
            driving, last_seen
       from members
      where circle_id = $1
      order by created_at asc`,
    [member.circle_id],
  );
  const places = await sql<PlaceRow>(
    "select id, name, lat, lng, radius_m from places where circle_id = $1 order by created_at asc",
    [member.circle_id],
  );
  const alerts = await sql<AlertRow>(
    `select a.id, a.member_id, m.display_name, a.kind, a.message, a.lat, a.lng, a.status, a.created_at
       from alerts a
       join members m on m.id = a.member_id
      where a.circle_id = $1
      order by a.created_at desc
      limit 40`,
    [member.circle_id],
  );
  const drives = await sql<DriveRow>(
    `select d.id, d.member_id, m.display_name, d.started_at, d.ended_at, d.distance_m,
            d.max_speed_mps, d.hard_brakes, d.rapid_accels, d.speeding_events, d.phone_moves,
            d.crash_suspected
       from drives d
       join members m on m.id = d.member_id
      where d.circle_id = $1
      order by d.started_at desc
      limit 30`,
    [member.circle_id],
  );

  return {
    me: {
      id: member.id,
      name: clampName(member.display_name, "Me"),
      role: member.role,
      sharingEnabled: member.sharing_enabled,
      bubbleMode: member.bubble_mode,
      driving: member.driving,
    },
    circle: {
      id: circle.id,
      name: clampName(circle.name, "Family"),
      inviteCode: circle.invite_code,
    },
    members: members.map((row) => publicMember(row, member.id)),
    places: places.map((place) => ({ ...place, name: clampName(place.name, "Place") })),
    alerts: alerts.map((alert) => ({
      ...alert,
      display_name: clampName(alert.display_name, "Member"),
    })),
    drives: drives.map((drive) => ({
      ...drive,
      display_name: clampName(drive.display_name, "Member"),
    })),
  };
}

function publicMember(row: MemberRow, viewerId: string) {
  const self = row.id === viewerId;
  const sharing = row.sharing_enabled && row.last_lat != null && row.last_lng != null;
  let lat = sharing ? row.last_lat : null;
  let lng = sharing ? row.last_lng : null;
  let approximate = false;
  if (sharing && row.bubble_mode && !self && lat != null && lng != null) {
    const bubbled = bubblePoint(lat, lng, row.id);
    lat = bubbled.lat;
    lng = bubbled.lng;
    approximate = true;
  }
  return {
    id: row.id,
    name: clampName(row.display_name, "Member"),
    role: row.role,
    sharingEnabled: row.sharing_enabled,
    bubbleMode: row.bubble_mode,
    driving: row.driving,
    battery: row.last_battery,
    speedMps: sharing ? row.last_speed : null,
    heading: sharing ? row.last_heading : null,
    accuracy: sharing ? row.last_accuracy : null,
    lat,
    lng,
    approximate,
    lastSeen: row.last_seen,
    self,
  };
}
