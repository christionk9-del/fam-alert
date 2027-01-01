create table if not exists circles (
  id text primary key,
  name text not null,
  invite_code text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists members (
  id text primary key,
  circle_id text not null references circles(id),
  display_name text not null,
  token_hash text not null unique,
  role text not null default 'member',
  sharing_enabled boolean not null default false,
  bubble_mode boolean not null default false,
  last_lat double precision,
  last_lng double precision,
  last_accuracy double precision,
  last_speed double precision,
  last_heading double precision,
  last_battery integer,
  driving boolean not null default false,
  last_seen timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists places (
  id text primary key,
  circle_id text not null references circles(id),
  name text not null,
  lat double precision not null,
  lng double precision not null,
  radius_m integer not null default 150,
  created_at timestamptz not null default now()
);

create table if not exists member_places (
  member_id text not null references members(id),
  place_id text not null references places(id),
  inside boolean not null default false,
  primary key (member_id, place_id)
);

create table if not exists alerts (
  id text primary key,
  circle_id text not null references circles(id),
  member_id text not null references members(id),
  kind text not null,
  message text not null,
  lat double precision,
  lng double precision,
  status text not null default 'open',
  created_at timestamptz not null default now()
);

create table if not exists drives (
  id text primary key,
  circle_id text not null references circles(id),
  member_id text not null references members(id),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  distance_m double precision not null default 0,
  max_speed_mps double precision not null default 0,
  hard_brakes integer not null default 0,
  rapid_accels integer not null default 0,
  speeding_events integer not null default 0,
  phone_moves integer not null default 0,
  crash_suspected boolean not null default false
);

create table if not exists location_history (
  id text primary key,
  member_id text not null references members(id),
  lat double precision not null,
  lng double precision not null,
  accuracy double precision,
  speed double precision,
  recorded_at timestamptz not null default now()
);

create index if not exists members_circle_id on members (circle_id);
create index if not exists places_circle_id on places (circle_id);
create index if not exists alerts_circle_time on alerts (circle_id, created_at desc);
create index if not exists drives_circle_time on drives (circle_id, started_at desc);
create index if not exists location_history_member_time on location_history (member_id, recorded_at desc);
