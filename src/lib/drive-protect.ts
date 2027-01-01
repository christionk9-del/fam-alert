import { haversineMeters, mpsToMph } from "./geo";

export type DriveSample = {
  lat: number;
  lng: number;
  speedMps: number;
  at: number;
};

export type DriveStats = {
  distanceM: number;
  maxSpeedMps: number;
  hardBrakes: number;
  rapidAccels: number;
  speedingEvents: number;
  phoneMoves: number;
  crashSuspected: boolean;
};

export const CRASH_SPEED_MPH = 25;
export const HARD_EVENT_MPH = 8;
export const SPEEDING_MPH = 80;

export function emptyStats(): DriveStats {
  return {
    distanceM: 0,
    maxSpeedMps: 0,
    hardBrakes: 0,
    rapidAccels: 0,
    speedingEvents: 0,
    phoneMoves: 0,
    crashSuspected: false,
  };
}

export function updateDriveStats(
  stats: DriveStats,
  previous: DriveSample | null,
  sample: DriveSample,
  speedingSince: number | null,
): { stats: DriveStats; speedingSince: number | null } {
  const next = { ...stats };
  const mph = mpsToMph(sample.speedMps);
  next.maxSpeedMps = Math.max(next.maxSpeedMps, sample.speedMps);
  if (previous) {
    const dt = Math.max(0.2, (sample.at - previous.at) / 1000);
    next.distanceM += haversineMeters(previous.lat, previous.lng, sample.lat, sample.lng);
    const deltaMph = mpsToMph(sample.speedMps) - mpsToMph(previous.speedMps);
    if (dt <= 1.6 && deltaMph <= -HARD_EVENT_MPH) next.hardBrakes += 1;
    if (dt <= 1.6 && deltaMph >= HARD_EVENT_MPH) next.rapidAccels += 1;
  }
  let nextSpeeding = speedingSince;
  if (mph >= SPEEDING_MPH) {
    nextSpeeding ??= sample.at;
    if (sample.at - nextSpeeding >= 30000) {
      next.speedingEvents += 1;
      nextSpeeding = sample.at;
    }
  } else {
    nextSpeeding = null;
  }
  return { stats: next, speedingSince: nextSpeeding };
}

export function looksLikeCrash(options: {
  previous: DriveSample | null;
  sample: DriveSample;
  impactG: number;
}): boolean {
  const { previous, sample, impactG } = options;
  if (!previous) return false;
  const prevMph = mpsToMph(previous.speedMps);
  const mph = mpsToMph(sample.speedMps);
  const suddenStop = prevMph >= CRASH_SPEED_MPH && mph <= Math.max(8, prevMph - 18);
  const hardImpact = impactG >= 2.6 && prevMph >= CRASH_SPEED_MPH;
  return suddenStop || hardImpact;
}

export function impactGFromMotion(event: DeviceMotionEvent): number {
  const acc = event.accelerationIncludingGravity;
  if (!acc) return 0;
  const x = acc.x ?? 0;
  const y = acc.y ?? 0;
  const z = acc.z ?? 0;
  return Math.sqrt(x * x + y * y + z * z) / 9.81;
}
