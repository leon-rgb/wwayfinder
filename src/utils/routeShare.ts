import type { ActivityMode, BikeType, ElevationPreference, RouteMode, Waypoint } from '../types';

export const SHARE_CODE_PREFIX = 'WWF1.';

export interface SharedRoutePayload {
  name: string;
  mode: RouteMode;
  bikeType: BikeType;
  elevationPref: ElevationPreference;
  activityMode?: ActivityMode;
  waypoints: Waypoint[];
}

interface CompactWirePayload {
  v: 1;
  n: string;
  m: 'r' | 'p';
  b: 'r' | 'a' | 'g' | 'm';
  e: 'f' | 'o' | 'h';
  a?: 'r';
  w: ([number, number, string] | [number, number, string, 1])[];
}

const MODE_TO_SHORT: Record<RouteMode, 'r' | 'p'> = {
  roundtrip: 'r',
  point_to_point: 'p',
};
const SHORT_TO_MODE: Record<string, RouteMode> = {
  r: 'roundtrip',
  p: 'point_to_point',
};

const BIKE_TO_SHORT: Record<BikeType, 'r' | 'a' | 'g' | 'm'> = {
  race: 'r',
  asphalt_tour: 'a',
  gravel: 'g',
  mtb: 'm',
};
const SHORT_TO_BIKE: Record<string, BikeType> = {
  r: 'race',
  a: 'asphalt_tour',
  g: 'gravel',
  m: 'mtb',
};

const ELEV_TO_SHORT: Record<ElevationPreference, 'f' | 'o' | 'h'> = {
  flat: 'f',
  rolling: 'o',
  hilly: 'h',
};
const SHORT_TO_ELEV: Record<string, ElevationPreference> = {
  f: 'flat',
  o: 'rolling',
  h: 'hilly',
};

function utf8ToBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToUtf8(b64url: string): string {
  const padded = b64url
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(b64url.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function encodeSharedRoute(payload: SharedRoutePayload): string {
  if (!Array.isArray(payload.waypoints) || payload.waypoints.length < 2) {
    throw new Error('At least 2 waypoints are required to share a route.');
  }

  const wire: CompactWirePayload = {
    v: 1,
    n: (payload.name || 'WWayfinder Ride').trim().slice(0, 80),
    m: MODE_TO_SHORT[payload.mode] ?? 'r',
    b: BIKE_TO_SHORT[payload.bikeType] ?? 'r',
    e: ELEV_TO_SHORT[payload.elevationPref] ?? 'o',
    ...(payload.activityMode === 'running' ? { a: 'r' as const } : {}),
    w: payload.waypoints.slice(0, 25).map((wp) => {
      const lat = Math.round(wp.lat * 1e5) / 1e5;
      const lon = Math.round(wp.lon * 1e5) / 1e5;
      const label = (wp.label || 'Waypoint').trim().slice(0, 36);
      return wp.isPoi ? [lat, lon, label, 1] : [lat, lon, label];
    }),
  };

  return `${SHARE_CODE_PREFIX}${utf8ToBase64Url(JSON.stringify(wire))}`;
}

/**
 * Extracts and decodes a shared WWayfinder route from a raw `WWF1.` code,
 * a web/deep-link URL (`?route=WWF1...` / `wwayfinder://route?data=WWF1...`),
 * or a full WhatsApp / chat message containing a `WWF1.` token.
 */
export function decodeSharedRoute(rawInput: string): SharedRoutePayload | null {
  if (!rawInput || typeof rawInput !== 'string') return null;

  let candidate = rawInput.trim();
  try {
    const decoded = decodeURIComponent(candidate);
    if (decoded.includes(SHARE_CODE_PREFIX)) {
      candidate = decoded;
    }
  } catch {
    // Keep raw string if not URI-encoded
  }

  const match = candidate.match(/WWF1\.([A-Za-z0-9_-]{12,})/);
  if (!match) return null;

  try {
    const jsonStr = base64UrlToUtf8(match[1]);
    const parsed = JSON.parse(jsonStr) as Partial<CompactWirePayload>;
    if (parsed.v !== 1 || !Array.isArray(parsed.w) || parsed.w.length < 2) {
      return null;
    }

    const waypoints: Waypoint[] = [];
    for (let i = 0; i < parsed.w.length; i++) {
      const tuple = parsed.w[i];
      if (!Array.isArray(tuple) || tuple.length < 2) return null;
      const lat = Number(tuple[0]);
      const lon = Number(tuple[1]);
      if (
        !Number.isFinite(lat) ||
        !Number.isFinite(lon) ||
        lat < -90 ||
        lat > 90 ||
        lon < -180 ||
        lon > 180
      ) {
        return null;
      }
      const label =
        typeof tuple[2] === 'string' && tuple[2].trim()
          ? tuple[2].trim().slice(0, 60)
          : i === 0
            ? 'Start'
            : i === parsed.w.length - 1
              ? 'Finish'
              : `Via Point ${i}`;
      const isPoi = tuple[3] === 1;
      waypoints.push({
        id:
          i === 0
            ? 'wp-start'
            : i === parsed.w.length - 1
              ? 'wp-end'
              : `wp-shared-${i}`,
        lat,
        lon,
        label,
        ...(isPoi ? { isPoi: true } : {}),
      });
    }

    return {
      name:
        typeof parsed.n === 'string' && parsed.n.trim()
          ? parsed.n.trim().slice(0, 120)
          : parsed.a === 'r'
            ? 'Shared WWayfinder Run'
            : 'Shared WWayfinder Ride',
      mode: SHORT_TO_MODE[String(parsed.m)] ?? 'roundtrip',
      bikeType: SHORT_TO_BIKE[String(parsed.b)] ?? 'race',
      elevationPref: SHORT_TO_ELEV[String(parsed.e)] ?? 'rolling',
      ...(parsed.a === 'r' ? { activityMode: 'running' as const } : {}),
      waypoints,
    };
  } catch {
    return null;
  }
}

export function buildShareUrl(code: string, currentHref?: string): string {
  const href = currentHref ?? (typeof window !== 'undefined' ? window.location.href : '');
  if (href) {
    try {
      const u = new URL(href);
      const isWebHost =
        (u.protocol === 'https:' || u.protocol === 'http:') &&
        u.hostname !== 'localhost' &&
        u.hostname !== '127.0.0.1';
      if (isWebHost) {
        return `${u.origin}${u.pathname}?route=${encodeURIComponent(code)}`;
      }
    } catch {
      // Fall through to app deep link
    }
  }
  return `wwayfinder://route?data=${encodeURIComponent(code)}`;
}

const BIKE_DISPLAY: Record<BikeType, string> = {
  race: 'Race Bike',
  asphalt_tour: 'Asphalt Tour',
  gravel: 'Gravel',
  mtb: 'MTB',
};

export function buildShareMessage(
  payload: SharedRoutePayload,
  stats: { distKm: number; ascentM: number },
  currentHref?: string
): { code: string; url: string; text: string } {
  const code = encodeSharedRoute(payload);
  const url = buildShareUrl(code, currentHref);
  const isRunning = payload.activityMode === 'running';
  const text = [
    `${isRunning ? '🏃' : '🚴'} ${payload.name}`,
    `${stats.distKm.toFixed(1)} km · ↑ ${stats.ascentM} m · ${isRunning ? 'Running' : BIKE_DISPLAY[payload.bikeType]} (${payload.elevationPref})`,
    `Open in WWayfinder (TourDeWW):`,
    url,
  ].join('\n');
  return { code, url, text };
}

export function extractSharedRouteFromLocation(
  search: string,
  hash = ''
): SharedRoutePayload | null {
  try {
    const params = new URLSearchParams(search);
    const paramVal = params.get('route') || params.get('data');
    if (paramVal) {
      const decoded = decodeSharedRoute(paramVal);
      if (decoded) return decoded;
    }
  } catch {
    // Ignore malformed search params
  }

  if (hash && hash.includes(SHARE_CODE_PREFIX)) {
    return decodeSharedRoute(hash);
  }
  return null;
}
