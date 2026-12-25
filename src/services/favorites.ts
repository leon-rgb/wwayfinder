import { buildGpx, buildTcx } from './router';
import type { RouteHistoryEntry } from './history';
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

export const MAX_FAVORITE_ROUTES = 20;
export const FAVORITES_STORAGE_KEY = 'wwayfinder_route_favorites_v1';

const FAVORITES_SCHEMA_VERSION = 1;
const MAX_STORED_POIS_PER_FAVORITE = 60;

export interface FavoriteRouteEntry {
  id: string;
  savedAt: string;
  updatedAt: string;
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
  fingerprint: string;
  sourceHistoryId?: string;
}

export interface SaveFavoriteParams {
  id?: string;
  name: string;
  activityMode?: ActivityMode;
  mode: RouteMode;
  bikeType: BikeType;
  elevationPref: ElevationPreference;
  route: GeneratedRoute;
  sourceHistoryId?: string;
}

export type FavoriteErrorReason =
  | 'limit_reached'
  | 'quota_exceeded'
  | 'storage_error'
  | 'invalid_route'
  | 'invalid_name'
  | 'not_found';

export type FavoriteSaveResult =
  | {
      ok: true;
      status: 'added' | 'updated';
      entry: FavoriteRouteEntry;
      favorites: FavoriteRouteEntry[];
    }
  | {
      ok: false;
      reason: 'limit_reached' | 'quota_exceeded' | 'storage_error' | 'invalid_route';
      error: string;
      favorites: FavoriteRouteEntry[];
    };

export type FavoriteToggleResult =
  | {
      ok: true;
      action: 'added' | 'removed';
      entry: FavoriteRouteEntry;
      favorites: FavoriteRouteEntry[];
    }
  | {
      ok: false;
      reason: 'limit_reached' | 'quota_exceeded' | 'storage_error' | 'invalid_route';
      error: string;
      favorites: FavoriteRouteEntry[];
    };

export type FavoriteMutationResult =
  | {
      ok: true;
      favorites: FavoriteRouteEntry[];
      entry?: FavoriteRouteEntry;
    }
  | {
      ok: false;
      reason: 'not_found' | 'quota_exceeded' | 'storage_error' | 'invalid_name';
      error: string;
      favorites: FavoriteRouteEntry[];
    };

/** Compact on-disk representation: delta-encoded coords, RLE surfaces, no GPX/TCX/cumDistKm/photos */
interface StoredFavoriteV1 {
  v: 1;
  id: string;
  savedAt: string;
  updatedAt: string;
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
  coordsDelta: number[];
  surfacesRle: (string | number)[];
  fingerprint: string;
  sourceHistoryId?: string;
}

const VALID_MODES: RouteMode[] = ['roundtrip', 'point_to_point'];
const VALID_BIKES: BikeType[] = ['race', 'asphalt_tour', 'gravel', 'mtb'];
const VALID_ELEVATIONS: ElevationPreference[] = ['flat', 'rolling', 'hilly'];

const SURFACE_TO_CODE: Record<SurfaceCategory, string> = {
  asphalt: 'a',
  paved: 'p',
  gravel: 'g',
  unpaved: 'u',
  cobbles: 'c',
  other: 'o',
};

const CODE_TO_SURFACE: Record<string, SurfaceCategory> = {
  a: 'asphalt',
  p: 'paved',
  g: 'gravel',
  u: 'unpaved',
  c: 'cobbles',
  o: 'other',
  asphalt: 'asphalt',
  paved: 'paved',
  gravel: 'gravel',
  unpaved: 'unpaved',
  cobbles: 'cobbles',
  other: 'other',
};

const EMPTY_SURFACES: SurfaceBreakdown = {
  asphalt: 0,
  paved: 0,
  gravel: 0,
  unpaved: 0,
  cobbles: 0,
  other: 0,
};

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

function roundCoord(c: [number, number, number]): [number, number, number] {
  return [
    Math.round(c[0] * 100000) / 100000,
    Math.round(c[1] * 100000) / 100000,
    Math.round(c[2] * 10) / 10,
  ];
}

export function computeCumDistKm(coords: [number, number, number][]): number[] {
  if (coords.length === 0) return [];
  const cum: number[] = [0];
  let acc = 0;
  for (let i = 1; i < coords.length; i++) {
    acc += haversineKm(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]);
    cum.push(Math.round(acc * 1000) / 1000);
  }
  return cum;
}

export function encodeCoordsDelta(coords: [number, number, number][]): number[] {
  const out: number[] = new Array(coords.length * 3);
  let prevLon = 0;
  let prevLat = 0;
  let prevEle = 0;
  for (let i = 0; i < coords.length; i++) {
    const lonInt = Math.round(coords[i][0] * 100000);
    const latInt = Math.round(coords[i][1] * 100000);
    const eleInt = Math.round(coords[i][2] * 10);
    const base = i * 3;
    out[base] = lonInt - prevLon;
    out[base + 1] = latInt - prevLat;
    out[base + 2] = eleInt - prevEle;
    prevLon = lonInt;
    prevLat = latInt;
    prevEle = eleInt;
  }
  return out;
}

export function decodeCoordsDelta(delta: number[]): [number, number, number][] {
  if (!Array.isArray(delta) || delta.length < 3) return [];
  const count = Math.floor(delta.length / 3);
  const out: [number, number, number][] = new Array(count);
  let lonInt = 0;
  let latInt = 0;
  let eleInt = 0;
  for (let i = 0; i < count; i++) {
    const base = i * 3;
    const dLon = Number(delta[base]);
    const dLat = Number(delta[base + 1]);
    const dEle = Number(delta[base + 2]);
    if (!Number.isFinite(dLon) || !Number.isFinite(dLat) || !Number.isFinite(dEle)) {
      return [];
    }
    lonInt += dLon;
    latInt += dLat;
    eleInt += dEle;
    out[i] = [lonInt / 100000, latInt / 100000, eleInt / 10];
  }
  return out;
}

export function encodeSurfacesRle(surfaces: SurfaceCategory[]): (string | number)[] {
  if (!Array.isArray(surfaces) || surfaces.length === 0) return [];
  const rle: (string | number)[] = [];
  let current = SURFACE_TO_CODE[surfaces[0]] ?? 'o';
  let run = 1;
  for (let i = 1; i < surfaces.length; i++) {
    const code = SURFACE_TO_CODE[surfaces[i]] ?? 'o';
    if (code === current) {
      run++;
    } else {
      rle.push(current, run);
      current = code;
      run = 1;
    }
  }
  rle.push(current, run);
  return rle;
}

export function decodeSurfacesRle(
  rle: (string | number)[],
  expectedLength: number
): SurfaceCategory[] {
  if (!Array.isArray(rle) || rle.length === 0) {
    return expectedLength > 0 ? new Array<SurfaceCategory>(expectedLength).fill('other') : [];
  }
  const out: SurfaceCategory[] = [];
  for (let i = 0; i + 1 < rle.length; i += 2) {
    const cat = CODE_TO_SURFACE[String(rle[i])] ?? 'other';
    const count = Math.max(0, Math.min(100000, Math.floor(Number(rle[i + 1]) || 0)));
    for (let j = 0; j < count; j++) {
      out.push(cat);
    }
  }
  if (expectedLength > 0) {
    if (out.length > expectedLength) {
      return out.slice(0, expectedLength);
    }
    while (out.length < expectedLength) {
      out.push(out[out.length - 1] ?? 'other');
    }
  }
  return out;
}

/**
 * Computes a deterministic route fingerprint based on route parameters,
 * waypoint positions, and sampled track geometry (intentionally independent of route name).
 */
export function computeRouteFingerprint(params: {
  activityMode?: ActivityMode;
  mode: RouteMode;
  bikeType: BikeType;
  elevationPref: ElevationPreference;
  distKm: number;
  ascentM: number;
  waypoints: Pick<Waypoint, 'lat' | 'lon'>[];
  coords: [number, number, number][];
}): string {
  const wpKey = params.waypoints
    .map((w) => `${Math.round(w.lat * 1e4)},${Math.round(w.lon * 1e4)}`)
    .join(';');

  const n = params.coords.length;
  const sampleIndices =
    n === 0
      ? []
      : Array.from(
          new Set([
            0,
            Math.floor((n - 1) * 0.25),
            Math.floor((n - 1) * 0.5),
            Math.floor((n - 1) * 0.75),
            n - 1,
          ])
        );
  const trackKey = sampleIndices
    .map((idx) => {
      const c = params.coords[idx];
      return `${Math.round(c[0] * 1e4)},${Math.round(c[1] * 1e4)}`;
    })
    .join(';');

  const distRounded = Math.round((Number(params.distKm) || 0) * 10);
  const ascentRounded = Math.round((Number(params.ascentM) || 0) / 5) * 5;
  const actPrefix = params.activityMode === 'running' ? 'run|' : '';

  return `${actPrefix}${params.mode}|${params.bikeType}|${params.elevationPref}|d${distRounded}|a${ascentRounded}|n${n}|w:${wpKey}|t:${trackKey}`;
}

function sanitizeSurfaces(raw: unknown): SurfaceBreakdown {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_SURFACES };
  const s = raw as Partial<Record<keyof SurfaceBreakdown, unknown>>;
  const num = (v: unknown) => (Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0);
  return {
    asphalt: num(s.asphalt),
    paved: num(s.paved),
    gravel: num(s.gravel),
    unpaved: num(s.unpaved),
    cobbles: num(s.cobbles),
    other: num(s.other),
  };
}

function sanitizeWaypoints(raw: unknown): Waypoint[] {
  if (!Array.isArray(raw)) return [];
  const clean: Waypoint[] = [];
  for (let i = 0; i < raw.length; i++) {
    const wp = raw[i] as Partial<Waypoint> | null;
    if (!wp || typeof wp !== 'object') continue;
    const lat = Number(wp.lat);
    const lon = Number(wp.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    clean.push({
      id: typeof wp.id === 'string' && wp.id ? wp.id : `wp-${i}`,
      lat: Math.round(lat * 100000) / 100000,
      lon: Math.round(lon * 100000) / 100000,
      label: typeof wp.label === 'string' && wp.label.trim() ? wp.label.trim() : `Waypoint ${i + 1}`,
      ...(wp.isPoi ? { isPoi: true } : {}),
    });
  }
  return clean;
}

function sanitizePois(raw: unknown): POI[] {
  if (!Array.isArray(raw)) return [];
  const clean: POI[] = [];
  for (let i = 0; i < raw.length && clean.length < MAX_STORED_POIS_PER_FAVORITE; i++) {
    const p = raw[i] as Partial<POI> | null;
    if (!p || typeof p !== 'object') continue;
    const lat = Number(p.lat);
    const lon = Number(p.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    clean.push({
      id: typeof p.id === 'string' && p.id ? p.id : `poi-${i}`,
      lat: Math.round(lat * 100000) / 100000,
      lon: Math.round(lon * 100000) / 100000,
      name: typeof p.name === 'string' && p.name.trim() ? p.name.trim() : 'POI',
      category:
        p.category === 'viewpoint' ||
        p.category === 'castle' ||
        p.category === 'cafe' ||
        p.category === 'peak' ||
        p.category === 'water' ||
        p.category === 'supermarket' ||
        p.category === 'bakery'
          ? p.category
          : 'viewpoint',
    });
  }
  return clean;
}

function serializeFavorite(entry: FavoriteRouteEntry): StoredFavoriteV1 {
  return {
    v: FAVORITES_SCHEMA_VERSION,
    id: entry.id,
    savedAt: entry.savedAt,
    updatedAt: entry.updatedAt,
    name: entry.name,
    activityMode: entry.activityMode === 'running' ? 'running' : 'cycling',
    mode: entry.mode,
    bikeType: entry.bikeType,
    elevationPref: entry.elevationPref,
    distKm: entry.distKm,
    ascentM: entry.ascentM,
    descentM: entry.descentM,
    estMinutes: entry.estMinutes,
    surfaces: { ...entry.surfaces },
    waypoints: entry.waypoints.map((w) => ({
      id: w.id,
      lat: Math.round(w.lat * 100000) / 100000,
      lon: Math.round(w.lon * 100000) / 100000,
      label: w.label,
      ...(w.isPoi ? { isPoi: true } : {}),
    })),
    poisNearby: entry.poisNearby.slice(0, MAX_STORED_POIS_PER_FAVORITE).map((p) => ({
      id: p.id,
      lat: Math.round(p.lat * 100000) / 100000,
      lon: Math.round(p.lon * 100000) / 100000,
      name: p.name,
      category: p.category,
    })),
    coordsDelta: encodeCoordsDelta(entry.coords),
    surfacesRle: encodeSurfacesRle(entry.coordSurfaces),
    fingerprint: entry.fingerprint,
    ...(entry.sourceHistoryId ? { sourceHistoryId: entry.sourceHistoryId } : {}),
  };
}

/**
 * Hydrates either a compact v1 StoredFavoriteV1 or a legacy/plain RouteHistoryEntry-like object.
 */
function hydrateFavorite(raw: unknown): FavoriteRouteEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== 'string' || !obj.id.trim()) return null;
  if (typeof obj.name !== 'string' || !obj.name.trim()) return null;

  let coords: [number, number, number][] = [];
  if (Array.isArray(obj.coordsDelta)) {
    coords = decodeCoordsDelta(obj.coordsDelta as number[]);
  } else if (Array.isArray(obj.coords)) {
    for (const pt of obj.coords) {
      if (
        Array.isArray(pt) &&
        pt.length >= 2 &&
        Number.isFinite(Number(pt[0])) &&
        Number.isFinite(Number(pt[1]))
      ) {
        const ele = pt.length >= 3 && Number.isFinite(Number(pt[2])) ? Number(pt[2]) : 0;
        coords.push(roundCoord([Number(pt[0]), Number(pt[1]), ele]));
      }
    }
  }
  if (coords.length < 2) return null;

  const waypoints = sanitizeWaypoints(obj.waypoints);
  if (waypoints.length < 2) return null;

  const mode: RouteMode = VALID_MODES.includes(obj.mode as RouteMode)
    ? (obj.mode as RouteMode)
    : 'roundtrip';
  const bikeType: BikeType = VALID_BIKES.includes(obj.bikeType as BikeType)
    ? (obj.bikeType as BikeType)
    : 'race';
  const elevationPref: ElevationPreference = VALID_ELEVATIONS.includes(
    obj.elevationPref as ElevationPreference
  )
    ? (obj.elevationPref as ElevationPreference)
    : 'rolling';

  let coordSurfaces: SurfaceCategory[];
  if (Array.isArray(obj.surfacesRle)) {
    coordSurfaces = decodeSurfacesRle(obj.surfacesRle as (string | number)[], coords.length);
  } else if (Array.isArray(obj.coordSurfaces)) {
    coordSurfaces = obj.coordSurfaces.map((s) => CODE_TO_SURFACE[String(s)] ?? 'other');
    if (coordSurfaces.length > coords.length) {
      coordSurfaces = coordSurfaces.slice(0, coords.length);
    }
    while (coordSurfaces.length < coords.length) {
      coordSurfaces.push(coordSurfaces[coordSurfaces.length - 1] ?? 'other');
    }
  } else {
    coordSurfaces = new Array<SurfaceCategory>(coords.length).fill('other');
  }

  let cumDistKm: number[];
  if (
    Array.isArray(obj.cumDistKm) &&
    obj.cumDistKm.length === coords.length &&
    obj.cumDistKm.every((d) => Number.isFinite(Number(d)))
  ) {
    cumDistKm = obj.cumDistKm.map((d) => Math.round(Number(d) * 1000) / 1000);
  } else {
    cumDistKm = computeCumDistKm(coords);
  }

  const distKm = Number.isFinite(Number(obj.distKm))
    ? Number(obj.distKm)
    : cumDistKm[cumDistKm.length - 1] ?? 0;
  const ascentM = Number.isFinite(Number(obj.ascentM)) ? Number(obj.ascentM) : 0;
  const descentM = Number.isFinite(Number(obj.descentM)) ? Number(obj.descentM) : 0;
  const estMinutes = Number.isFinite(Number(obj.estMinutes)) ? Number(obj.estMinutes) : 0;

  const fallbackDate = new Date(0).toISOString();
  const savedAt =
    typeof obj.savedAt === 'string' && obj.savedAt
      ? obj.savedAt
      : typeof obj.createdAt === 'string' && obj.createdAt
        ? obj.createdAt
        : fallbackDate;
  const updatedAt =
    typeof obj.updatedAt === 'string' && obj.updatedAt ? obj.updatedAt : savedAt;

  const activityMode: ActivityMode = obj.activityMode === 'running' ? 'running' : 'cycling';

  const fingerprint =
    typeof obj.fingerprint === 'string' && obj.fingerprint
      ? obj.fingerprint
      : computeRouteFingerprint({
          activityMode,
          mode,
          bikeType,
          elevationPref,
          distKm,
          ascentM,
          waypoints,
          coords,
        });

  return {
    id: obj.id,
    savedAt,
    updatedAt,
    name: obj.name.trim(),
    activityMode,
    mode,
    bikeType,
    elevationPref,
    distKm,
    ascentM,
    descentM,
    estMinutes,
    surfaces: sanitizeSurfaces(obj.surfaces),
    waypoints,
    poisNearby: sanitizePois(obj.poisNearby),
    coords,
    coordSurfaces,
    cumDistKm,
    fingerprint,
    ...(typeof obj.sourceHistoryId === 'string' && obj.sourceHistoryId
      ? { sourceHistoryId: obj.sourceHistoryId }
      : {}),
  };
}

function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; code?: number; message?: string };
  if (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.code === 22 ||
    e.code === 1014
  ) {
    return true;
  }
  const msg = String(e.message || '').toLowerCase();
  return msg.includes('quota') || msg.includes('storage full');
}

function persistFavorites(
  items: FavoriteRouteEntry[]
):
  | { ok: true; favorites: FavoriteRouteEntry[] }
  | { ok: false; reason: 'quota_exceeded' | 'storage_error'; error: string } {
  const capped = items.slice(0, MAX_FAVORITE_ROUTES);
  if (typeof localStorage === 'undefined') {
    return { ok: true, favorites: capped };
  }

  try {
    const serialized = JSON.stringify(capped.map(serializeFavorite));
    localStorage.setItem(FAVORITES_STORAGE_KEY, serialized);
    return { ok: true, favorites: capped };
  } catch (err) {
    if (isQuotaError(err)) {
      return {
        ok: false,
        reason: 'quota_exceeded',
        error:
          'Local storage quota reached. Please delete an older favorite or clear your History to free space — your existing favorites were kept intact.',
      };
    }
    return {
      ok: false,
      reason: 'storage_error',
      error: 'Could not save favorites to local storage. Your browser may be blocking storage.',
    };
  }
}

export function loadFavoriteRoutes(): FavoriteRouteEntry[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(FAVORITES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: FavoriteRouteEntry[] = [];
    const seenIds = new Set<string>();
    for (const item of parsed) {
      const hydrated = hydrateFavorite(item);
      if (!hydrated || seenIds.has(hydrated.id)) continue;
      seenIds.add(hydrated.id);
      out.push(hydrated);
      if (out.length >= MAX_FAVORITE_ROUTES) break;
    }
    return out;
  } catch {
    return [];
  }
}

export function findMatchingFavorite(
  favorites: FavoriteRouteEntry[],
  target: {
    id?: string | null;
    fingerprint?: string | null;
  }
): FavoriteRouteEntry | undefined {
  if (target.id) {
    const byId = favorites.find((f) => f.id === target.id);
    if (byId) return byId;
  }
  if (target.fingerprint) {
    return favorites.find((f) => f.fingerprint === target.fingerprint);
  }
  return undefined;
}

export function computeRouteFingerprintForGenerated(params: {
  activityMode?: ActivityMode;
  mode: RouteMode;
  bikeType: BikeType;
  elevationPref: ElevationPreference;
  route: GeneratedRoute;
}): string {
  return computeRouteFingerprint({
    activityMode: params.activityMode ?? params.route.activityMode ?? 'cycling',
    mode: params.mode,
    bikeType: params.bikeType,
    elevationPref: params.elevationPref,
    distKm: params.route.distKm,
    ascentM: params.route.ascentM,
    waypoints: params.route.waypoints,
    coords: params.route.coords,
  });
}

export function computeRouteFingerprintForHistoryEntry(entry: RouteHistoryEntry): string {
  return computeRouteFingerprint({
    activityMode: entry.activityMode ?? 'cycling',
    mode: entry.mode,
    bikeType: entry.bikeType,
    elevationPref: entry.elevationPref,
    distKm: entry.distKm,
    ascentM: entry.ascentM,
    waypoints: entry.waypoints,
    coords: entry.coords,
  });
}

function buildFavoriteEntryFromParams(
  params: SaveFavoriteParams,
  existingMatch?: FavoriteRouteEntry
): FavoriteRouteEntry {
  const now = new Date().toISOString();
  const actMode: ActivityMode = params.activityMode ?? params.route.activityMode ?? 'cycling';
  const roundedCoords = params.route.coords.map(roundCoord);
  const coordSurfaces =
    params.route.coordSurfaces.length === roundedCoords.length
      ? [...params.route.coordSurfaces]
      : decodeSurfacesRle(encodeSurfacesRle(params.route.coordSurfaces), roundedCoords.length);
  const cumDistKm = computeCumDistKm(roundedCoords);
  const waypoints = sanitizeWaypoints(params.route.waypoints);
  const poisNearby = sanitizePois(params.route.poisNearby);
  const fingerprint = computeRouteFingerprint({
    activityMode: actMode,
    mode: params.mode,
    bikeType: params.bikeType,
    elevationPref: params.elevationPref,
    distKm: params.route.distKm,
    ascentM: params.route.ascentM,
    waypoints,
    coords: roundedCoords,
  });

  return {
    id:
      existingMatch?.id ||
      params.id ||
      `fav-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    savedAt: existingMatch?.savedAt || now,
    updatedAt: now,
    name: params.name.trim() || existingMatch?.name || 'WWayfinder Favorite',
    activityMode: actMode,
    mode: params.mode,
    bikeType: params.bikeType,
    elevationPref: params.elevationPref,
    distKm: params.route.distKm,
    ascentM: params.route.ascentM,
    descentM: params.route.descentM,
    estMinutes: params.route.estMinutes,
    surfaces: sanitizeSurfaces(params.route.surfaces),
    waypoints,
    poisNearby,
    coords: roundedCoords,
    coordSurfaces,
    cumDistKm,
    fingerprint,
    ...(params.sourceHistoryId || existingMatch?.sourceHistoryId
      ? { sourceHistoryId: params.sourceHistoryId || existingMatch?.sourceHistoryId }
      : {}),
  };
}

export function saveFavoriteRoute(params: SaveFavoriteParams): FavoriteSaveResult {
  const existing = loadFavoriteRoutes();
  if (
    !params.route ||
    !Array.isArray(params.route.coords) ||
    params.route.coords.length < 2 ||
    !Array.isArray(params.route.waypoints) ||
    params.route.waypoints.length < 2
  ) {
    return {
      ok: false,
      reason: 'invalid_route',
      error: 'Cannot save an empty or incomplete route to Favorites.',
      favorites: existing,
    };
  }

  const candidateFingerprint = computeRouteFingerprintForGenerated({
    activityMode: params.activityMode,
    mode: params.mode,
    bikeType: params.bikeType,
    elevationPref: params.elevationPref,
    route: params.route,
  });

  const existingMatch = findMatchingFavorite(existing, {
    id: params.id,
    fingerprint: candidateFingerprint,
  });

  if (!existingMatch && existing.length >= MAX_FAVORITE_ROUTES) {
    return {
      ok: false,
      reason: 'limit_reached',
      error: `Favorites limit reached (${MAX_FAVORITE_ROUTES} / ${MAX_FAVORITE_ROUTES}). Remove an existing favorite first to save a new route.`,
      favorites: existing,
    };
  }

  const entry = buildFavoriteEntryFromParams(params, existingMatch);
  const nextList = existingMatch
    ? existing.map((item) => (item.id === existingMatch.id ? entry : item))
    : [entry, ...existing];

  const persisted = persistFavorites(nextList);
  if (!persisted.ok) {
    return {
      ok: false,
      reason: persisted.reason,
      error: persisted.error,
      favorites: existing,
    };
  }

  return {
    ok: true,
    status: existingMatch ? 'updated' : 'added',
    entry,
    favorites: persisted.favorites,
  };
}

export function toggleFavoriteRoute(params: SaveFavoriteParams): FavoriteToggleResult {
  const existing = loadFavoriteRoutes();
  if (
    !params.route ||
    !Array.isArray(params.route.coords) ||
    params.route.coords.length < 2 ||
    !Array.isArray(params.route.waypoints) ||
    params.route.waypoints.length < 2
  ) {
    return {
      ok: false,
      reason: 'invalid_route',
      error: 'Cannot favorite an empty or incomplete route.',
      favorites: existing,
    };
  }

  const candidateFingerprint = computeRouteFingerprintForGenerated({
    activityMode: params.activityMode,
    mode: params.mode,
    bikeType: params.bikeType,
    elevationPref: params.elevationPref,
    route: params.route,
  });

  const existingMatch = findMatchingFavorite(existing, {
    id: params.id,
    fingerprint: candidateFingerprint,
  });

  if (existingMatch) {
    const nextList = existing.filter((item) => item.id !== existingMatch.id);
    const persisted = persistFavorites(nextList);
    if (!persisted.ok) {
      return {
        ok: false,
        reason: persisted.reason,
        error: persisted.error,
        favorites: existing,
      };
    }
    return {
      ok: true,
      action: 'removed',
      entry: existingMatch,
      favorites: persisted.favorites,
    };
  }

  const saved = saveFavoriteRoute(params);
  if (!saved.ok) {
    return saved;
  }
  return {
    ok: true,
    action: 'added',
    entry: saved.entry,
    favorites: saved.favorites,
  };
}

function historyEntryToGeneratedStub(entry: RouteHistoryEntry): GeneratedRoute {
  return {
    name: entry.name,
    activityMode: entry.activityMode === 'running' ? 'running' : 'cycling',
    coords: Array.isArray(entry.coords) ? entry.coords : [],
    coordSurfaces: Array.isArray(entry.coordSurfaces) ? entry.coordSurfaces : [],
    cumDistKm: Array.isArray(entry.cumDistKm) ? entry.cumDistKm : [],
    distKm: entry.distKm,
    ascentM: entry.ascentM,
    descentM: entry.descentM,
    estMinutes: entry.estMinutes,
    surfaces: entry.surfaces ?? { ...EMPTY_SURFACES },
    gpx: '',
    tcx: '',
    waypoints: Array.isArray(entry.waypoints) ? entry.waypoints : [],
    poisNearby: Array.isArray(entry.poisNearby) ? entry.poisNearby : [],
  };
}

export function saveFavoriteFromHistoryEntry(entry: RouteHistoryEntry): FavoriteSaveResult {
  return saveFavoriteRoute({
    name: entry.name,
    activityMode: entry.activityMode === 'running' ? 'running' : 'cycling',
    mode: entry.mode,
    bikeType: entry.bikeType,
    elevationPref: entry.elevationPref,
    route: historyEntryToGeneratedStub(entry),
    sourceHistoryId: entry.id,
  });
}

export function toggleFavoriteFromHistoryEntry(entry: RouteHistoryEntry): FavoriteToggleResult {
  return toggleFavoriteRoute({
    name: entry.name,
    activityMode: entry.activityMode === 'running' ? 'running' : 'cycling',
    mode: entry.mode,
    bikeType: entry.bikeType,
    elevationPref: entry.elevationPref,
    route: historyEntryToGeneratedStub(entry),
    sourceHistoryId: entry.id,
  });
}

export function renameFavoriteRoute(id: string, nextName: string): FavoriteMutationResult {
  const existing = loadFavoriteRoutes();
  const trimmed = nextName.trim().slice(0, 120);
  if (!trimmed) {
    return {
      ok: false,
      reason: 'invalid_name',
      error: 'Favorite name cannot be empty.',
      favorites: existing,
    };
  }

  const target = existing.find((item) => item.id === id);
  if (!target) {
    return {
      ok: false,
      reason: 'not_found',
      error: 'Favorite route not found.',
      favorites: existing,
    };
  }

  const updated: FavoriteRouteEntry = {
    ...target,
    name: trimmed,
    updatedAt: new Date().toISOString(),
  };
  const nextList = existing.map((item) => (item.id === id ? updated : item));
  const persisted = persistFavorites(nextList);
  if (!persisted.ok) {
    return {
      ok: false,
      reason: persisted.reason,
      error: persisted.error,
      favorites: existing,
    };
  }

  return {
    ok: true,
    entry: updated,
    favorites: persisted.favorites,
  };
}

export function deleteFavoriteRoute(id: string): FavoriteMutationResult {
  const existing = loadFavoriteRoutes();
  const target = existing.find((item) => item.id === id);
  if (!target) {
    return {
      ok: true,
      favorites: existing,
    };
  }

  const nextList = existing.filter((item) => item.id !== id);
  const persisted = persistFavorites(nextList);
  if (!persisted.ok) {
    return {
      ok: false,
      reason: persisted.reason,
      error: persisted.error,
      favorites: existing,
    };
  }

  return {
    ok: true,
    entry: target,
    favorites: persisted.favorites,
  };
}

export function restoreRouteFromFavorite(entry: FavoriteRouteEntry): GeneratedRoute {
  const actMode: ActivityMode = entry.activityMode === 'running' ? 'running' : 'cycling';
  const coords: [number, number, number][] = entry.coords.map((c) => [c[0], c[1], c[2]]);
  const cumDistKm =
    entry.cumDistKm.length === coords.length ? [...entry.cumDistKm] : computeCumDistKm(coords);

  return {
    name: entry.name,
    activityMode: actMode,
    coords,
    coordSurfaces: [...entry.coordSurfaces],
    cumDistKm,
    distKm: entry.distKm,
    ascentM: entry.ascentM,
    descentM: entry.descentM,
    estMinutes: entry.estMinutes,
    surfaces: { ...entry.surfaces },
    gpx: buildGpx(coords, entry.name, actMode),
    tcx: buildTcx(coords, cumDistKm, entry.name, actMode),
    waypoints: entry.waypoints.map((w) => ({ ...w })),
    poisNearby: entry.poisNearby.map((p) => ({ ...p })),
  };
}

export function clearFavoriteRoutes(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(FAVORITES_STORAGE_KEY);
  } catch {
    // ignore storage blocked
  }
}

export function estimateFavoritesStorageBytes(): number {
  if (typeof localStorage === 'undefined') return 0;
  try {
    const raw = localStorage.getItem(FAVORITES_STORAGE_KEY);
    return raw ? raw.length * 2 : 0; // UTF-16 code units in browser localStorage
  } catch {
    return 0;
  }
}
