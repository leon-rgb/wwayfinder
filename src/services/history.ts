import { buildGpx, buildTcx } from './router';
import type {
  ActivityMode,
  BikeType,
  ElevationPreference,
  GeneratedRoute,
  POI,
  RouteMode,
  SurfaceBreakdown,
  SurfaceCategory,
  Waypoint,
} from '../types';

export const MAX_HISTORY_ITEMS = 10;
export const HISTORY_STORAGE_KEY = 'wwayfinder_route_history_v1';

export interface RouteHistoryEntry {
  id: string;
  createdAt: string;
  name: string;
  activityMode?: ActivityMode;
  mode: RouteMode;
  bikeType: BikeType;
  elevationPref: ElevationPreference;
  distKm: number;
  ascentM: number;
  descentM: number;
  estMinutes: number;
  surfaces: SurfaceBreakdown;
  waypoints: Waypoint[];
  poisNearby: POI[];
  coords: [number, number, number][];
  coordSurfaces: SurfaceCategory[];
  cumDistKm: number[];
}

function roundCoord(c: [number, number, number]): [number, number, number] {
  return [
    Math.round(c[0] * 100000) / 100000,
    Math.round(c[1] * 100000) / 100000,
    Math.round(c[2] * 10) / 10,
  ];
}

function persistHistory(items: RouteHistoryEntry[]): RouteHistoryEntry[] {
  const capped = items.slice(0, MAX_HISTORY_ITEMS);
  if (typeof localStorage === 'undefined') return capped;

  let working = [...capped];
  while (working.length > 0) {
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(working));
      return working;
    } catch {
      working = working.slice(0, -1);
    }
  }
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, '[]');
  } catch {
    // ignore storage blocked
  }
  return [];
}

export function loadRouteHistory(): RouteHistoryEntry[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is RouteHistoryEntry =>
          Boolean(item) &&
          typeof item.id === 'string' &&
          typeof item.name === 'string' &&
          Array.isArray(item.coords) &&
          Array.isArray(item.waypoints)
      )
      .map((item): RouteHistoryEntry => ({
        ...item,
        activityMode: item.activityMode === 'running' ? 'running' : 'cycling',
      }))
      .slice(0, MAX_HISTORY_ITEMS);
  } catch {
    return [];
  }
}

export function saveRouteToHistory(params: {
  id?: string;
  name: string;
  activityMode?: ActivityMode;
  mode: RouteMode;
  bikeType: BikeType;
  elevationPref: ElevationPreference;
  route: GeneratedRoute;
}): { entry: RouteHistoryEntry; history: RouteHistoryEntry[] } {
  const existing = loadRouteHistory();
  const id = params.id || `hist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const actMode: ActivityMode = params.activityMode ?? params.route.activityMode ?? 'cycling';

  const entry: RouteHistoryEntry = {
    id,
    createdAt: new Date().toISOString(),
    name: params.name,
    activityMode: actMode,
    mode: params.mode,
    bikeType: params.bikeType,
    elevationPref: params.elevationPref,
    distKm: params.route.distKm,
    ascentM: params.route.ascentM,
    descentM: params.route.descentM,
    estMinutes: params.route.estMinutes,
    surfaces: { ...params.route.surfaces },
    waypoints: params.route.waypoints.map((w) => ({ ...w })),
    poisNearby: params.route.poisNearby.map((p) => ({ ...p })),
    coords: params.route.coords.map(roundCoord),
    coordSurfaces: [...params.route.coordSurfaces],
    cumDistKm: params.route.cumDistKm.map((d) => Math.round(d * 1000) / 1000),
  };

  const withoutMatch = existing.filter((item) => item.id !== id);
  const next = persistHistory([entry, ...withoutMatch]);
  return { entry, history: next };
}

export function restoreRouteFromHistory(entry: RouteHistoryEntry): GeneratedRoute {
  const actMode: ActivityMode = entry.activityMode === 'running' ? 'running' : 'cycling';
  return {
    name: entry.name,
    activityMode: actMode,
    coords: entry.coords.map((c) => [c[0], c[1], c[2]]),
    coordSurfaces: [...entry.coordSurfaces],
    cumDistKm: [...entry.cumDistKm],
    distKm: entry.distKm,
    ascentM: entry.ascentM,
    descentM: entry.descentM,
    estMinutes: entry.estMinutes,
    surfaces: { ...entry.surfaces },
    gpx: buildGpx(entry.coords, entry.name, actMode),
    tcx: buildTcx(entry.coords, entry.cumDistKm, entry.name, actMode),
    waypoints: entry.waypoints.map((w) => ({ ...w })),
    poisNearby: entry.poisNearby.map((p) => ({ ...p })),
  };
}

export function deleteRouteFromHistory(id: string): RouteHistoryEntry[] {
  const existing = loadRouteHistory();
  return persistHistory(existing.filter((item) => item.id !== id));
}

export function clearRouteHistory(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(HISTORY_STORAGE_KEY);
  } catch {
    // ignore storage blocked
  }
}
