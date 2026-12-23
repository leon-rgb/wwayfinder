import type { RouteMode, Waypoint } from '../types';

export type WaypointPlacement = 'optimal' | 'start' | 'end';

export interface WaypointRemovalCheck {
  allowed: boolean;
  reason?: string;
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371.0;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.asin(Math.sqrt(a));
}

export function findOptimalWaypointInsertIndex(
  waypoints: Waypoint[],
  lat: number,
  lon: number
): number {
  if (waypoints.length === 0) return 0;
  if (waypoints.length === 1) return 1;

  let bestIndex = waypoints.length - 1;
  let minAddedDist = Infinity;

  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = waypoints[i];
    const b = waypoints[i + 1];
    const orig = haversineKm(a.lat, a.lon, b.lat, b.lon);
    const via = haversineKm(a.lat, a.lon, lat, lon) + haversineKm(lat, lon, b.lat, b.lon);
    const added = via - orig;
    if (added < minAddedDist) {
      minAddedDist = added;
      bestIndex = i + 1;
    }
  }

  return bestIndex;
}

export function insertWaypointAtPlacement(
  waypoints: Waypoint[],
  newWp: Waypoint,
  placement: WaypointPlacement
): Waypoint[] {
  if (placement === 'start') {
    return [newWp, ...waypoints];
  }
  if (placement === 'end') {
    return [...waypoints, newWp];
  }
  const idx = findOptimalWaypointInsertIndex(waypoints, newWp.lat, newWp.lon);
  const next = [...waypoints];
  next.splice(idx, 0, newWp);
  return next;
}

export function moveWaypointByIndex(
  waypoints: Waypoint[],
  fromIndex: number,
  toIndex: number
): Waypoint[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= waypoints.length ||
    toIndex >= waypoints.length ||
    fromIndex === toIndex
  ) {
    return waypoints;
  }
  const next = [...waypoints];
  const [item] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, item);
  return next;
}

/**
 * Shared guard used identically by the Waypoint Editor and interactive Map Marker Popup.
 * Prevents deleting below 2 waypoints or collapsing a round-trip down to identical Start/Finish points.
 */
export function canRemoveWaypoint(
  waypoints: readonly Waypoint[],
  index: number,
  mode?: RouteMode
): WaypointRemovalCheck {
  if (index < 0 || index >= waypoints.length) {
    return { allowed: false, reason: 'Waypoint not found' };
  }
  if (waypoints.length <= 2) {
    return { allowed: false, reason: 'At least 2 waypoints required' };
  }

  const remaining = waypoints.filter((_, i) => i !== index);
  if (remaining.length === 2) {
    const startEndDistKm = haversineKm(
      remaining[0].lat,
      remaining[0].lon,
      remaining[1].lat,
      remaining[1].lon
    );
    if (startEndDistKm < 0.05 && (mode === 'roundtrip' || mode === undefined)) {
      return { allowed: false, reason: 'Round-trip needs at least 1 via point' };
    }
  }

  return { allowed: true };
}
