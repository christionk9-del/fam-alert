export function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function mpsToMph(speed: number | null | undefined): number {
  if (speed == null || Number.isNaN(speed) || speed < 0) return 0;
  return speed * 2.236936;
}

export function bubblePoint(lat: number, lng: number, memberId: string): { lat: number; lng: number } {
  let hash = 0;
  for (let i = 0; i < memberId.length; i += 1) {
    hash = (hash * 31 + memberId.charCodeAt(i)) >>> 0;
  }
  const angle = ((hash % 360) * Math.PI) / 180;
  const meters = 280 + (hash % 120);
  const dLat = (meters * Math.cos(angle)) / 111320;
  const dLng = (meters * Math.sin(angle)) / (111320 * Math.cos((lat * Math.PI) / 180) || 1);
  return { lat: lat + dLat, lng: lng + dLng };
}

export function clampName(value: unknown, fallback = "Member"): string {
  const text = String(value ?? "")
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N} .'\-]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40);
  return text || fallback;
}

export function isFiniteCoord(lat: unknown, lng: unknown): lat is number {
  return coordsOk(lat, lng);
}

export function coordsOk(lat: unknown, lng: unknown): lat is number {
  return (
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}
