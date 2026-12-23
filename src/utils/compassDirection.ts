import type { CompassDirection } from '../types';

export interface CompassDirectionMeta {
  id: CompassDirection;
  label: CompassDirection;
  fullName: string;
  bearingDeg: number;
}

export const COMPASS_DIRECTIONS: readonly CompassDirectionMeta[] = [
  { id: 'N', label: 'N', fullName: 'North', bearingDeg: 0 },
  { id: 'NE', label: 'NE', fullName: 'North-East', bearingDeg: 45 },
  { id: 'E', label: 'E', fullName: 'East', bearingDeg: 90 },
  { id: 'SE', label: 'SE', fullName: 'South-East', bearingDeg: 135 },
  { id: 'S', label: 'S', fullName: 'South', bearingDeg: 180 },
  { id: 'SW', label: 'SW', fullName: 'South-West', bearingDeg: 225 },
  { id: 'W', label: 'W', fullName: 'West', bearingDeg: 270 },
  { id: 'NW', label: 'NW', fullName: 'North-West', bearingDeg: 315 },
] as const;

export const COMPASS_DIRECTION_BEARINGS: Record<CompassDirection, number> = {
  N: 0,
  NE: 45,
  E: 90,
  SE: 135,
  S: 180,
  SW: 225,
  W: 270,
  NW: 315,
};

export const PREFERRED_DIRECTION_TOLERANCE_DEG = 20;

export function isValidCompassDirection(value: unknown): value is CompassDirection {
  return typeof value === 'string' && value in COMPASS_DIRECTION_BEARINGS;
}

export function compassDirectionToBearing(dir?: CompassDirection | null): number | null {
  if (!dir || !isValidCompassDirection(dir)) return null;
  return COMPASS_DIRECTION_BEARINGS[dir];
}

export function normalizeBearingDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/**
 * Returns 3 tight candidate bearings centered on the user's chosen compass direction:
 * `[target, target - tolerance, target + tolerance]` with clean 0°/360° wrap-around
 * (e.g. `N` = 0° -> `[0, 340, 20]`).
 */
export function getPreferredDirectionCandidates(
  dir: CompassDirection,
  toleranceDeg = PREFERRED_DIRECTION_TOLERANCE_DEG
): [number, number, number] {
  const target = COMPASS_DIRECTION_BEARINGS[dir];
  return [
    target,
    normalizeBearingDeg(target - toleranceDeg),
    normalizeBearingDeg(target + toleranceDeg),
  ];
}
