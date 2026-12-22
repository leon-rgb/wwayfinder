/**
 * Reproducible global routing quality benchmark for WWayfinder.
 *
 * Runs the real `generateSmartRoute` + `fetchNearbyPois` pipeline across 6 global cycling hubs
 * (Stuttgart baseline + Girona, Annecy, Lucca, Boulder CO, Kyoto) with disk caching and polite
 * public-API throttling, computes objective geometry/surface/traffic/elevation metrics, and
 * exports GPX + GeoJSON + JSON + Markdown reports into `benchmark-output/` (gitignored).
 *
 * Usage:
 *   node scripts/benchmark-routes.ts
 *   node scripts/benchmark-routes.ts --city=girona
 *   node scripts/benchmark-routes.ts --fresh
 *   node scripts/benchmark-routes.ts --out=benchmark-output/phase-b
 *   node scripts/benchmark-routes.ts --brouter-url=http://localhost:17777/brouter
 *   BROUTER_URL=http://localhost:17777/brouter node scripts/benchmark-routes.ts
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import type {
  BikeType,
  ElevationPreference,
  GeneratedRoute,
  GeoPoint,
  POI,
  RouteRequestConfig,
} from '../src/types';

interface CitySpec {
  id: string;
  label: string;
  country: string;
  start: GeoPoint;
}

interface ScenarioSpec {
  id: string;
  targetDistKm: number;
  bikeType: BikeType;
  elevationPref: ElevationPreference;
  avoidCities: boolean;
}

interface RawWayTagMetrics {
  unknownSurfacePct: number;
  unknownSmoothnessPct: number;
  trackTotalPct: number;
  unknownTracktypeOfTracksPct: number;
  grade2PlusTrackPct: number;
  primaryTrunkPct: number;
  secondaryPct: number;
  quietRoadPct: number;
  cyclewayPct: number;
  residentialServicePct: number;
  trackPathPct: number;
}

interface GeometryMetrics {
  overlapPct: number;
  overlapKm: number;
  spurCount: number;
  longSpurCount: number;
  spurTotalKm: number;
  maxSpurKm: number;
  uTurnCount: number;
  circularity: number;
  selfIntersections: number;
  steepRampCount: number;
  maxGradePct: number;
}

interface BenchmarkRecord {
  cityId: string;
  cityLabel: string;
  scenarioId: string;
  targetDistKm: number;
  bikeType: BikeType;
  elevationPref: ElevationPreference;
  ok: boolean;
  error?: string;
  durationMs: number;
  brouterCalls: number;
  brouterCacheHits: number;
  demCalls: number;
  poiCount: number;
  usedFallbackProfile: boolean;
  winningProfile: string;
  distKm: number;
  distErrorPct: number;
  ascentM: number;
  ascentPerKm: number;
  waypointCount: number;
  poiWaypointsUsed: number;
  qualityGrade: string;
  qualityPassed: boolean;
  qualityScore: number;
  violations: string[];
  smoothPct: number;
  asphaltPct: number;
  pavedPct: number;
  gravelPct: number;
  unpavedPct: number;
  cobblesPct: number;
  otherPct: number;
  urbanPct: number;
  highTrafficPct: number;
  scenicRuralPct: number;
  trafficSignals: number;
  signalsPer10Km: number;
  scenicScore: number;
  turnsPer10Km: number;
  smoothnessScore: number;
  rawTags: RawWayTagMetrics;
  geometry: GeometryMetrics;
}

const CITIES: CitySpec[] = [
  {
    id: 'stuttgart',
    label: 'Stuttgart (Baseline)',
    country: 'DE',
    start: { lat: 48.8612, lon: 9.1855, label: 'Kornwestheim / Stuttgart' },
  },
  {
    id: 'girona',
    label: 'Girona',
    country: 'ES',
    start: { lat: 41.9818, lon: 2.8237, label: 'Girona' },
  },
  {
    id: 'annecy',
    label: 'Annecy',
    country: 'FR',
    start: { lat: 45.8992, lon: 6.1294, label: 'Annecy' },
  },
  {
    id: 'lucca',
    label: 'Lucca',
    country: 'IT',
    start: { lat: 43.8429, lon: 10.5027, label: 'Lucca' },
  },
  {
    id: 'boulder',
    label: 'Boulder, CO',
    country: 'US',
    start: { lat: 40.015, lon: -105.2705, label: 'Boulder, CO' },
  },
  {
    id: 'kyoto',
    label: 'Kyoto',
    country: 'JP',
    start: { lat: 35.0211, lon: 135.7717, label: 'Kyoto' },
  },
];

const SCENARIOS: ScenarioSpec[] = [
  { id: '40km_race_hilly', targetDistKm: 40, bikeType: 'race', elevationPref: 'hilly', avoidCities: true },
  { id: '40km_race_flat', targetDistKm: 40, bikeType: 'race', elevationPref: 'flat', avoidCities: true },
  { id: '80km_race_hilly', targetDistKm: 80, bikeType: 'race', elevationPref: 'hilly', avoidCities: true },
  { id: '40km_asphalt_rolling', targetDistKm: 40, bikeType: 'asphalt_tour', elevationPref: 'rolling', avoidCities: true },
  { id: '40km_gravel_hilly', targetDistKm: 40, bikeType: 'gravel', elevationPref: 'hilly', avoidCities: true },
  { id: '80km_gravel_flat', targetDistKm: 80, bikeType: 'gravel', elevationPref: 'flat', avoidCities: true },
];

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const CACHE_DIR = path.join(ROOT_DIR, '.benchmark-cache');

export function resolveBrouterUrl(
  args: string[] = process.argv.slice(2),
  env: Record<string, string | undefined> = process.env
): string | null {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('--brouter-url=')) {
      const val = a.slice('--brouter-url='.length).trim().replace(/\/+$/, '');
      if (val) return val;
    } else if (a === '--brouter-url' && args[i + 1]) {
      const val = args[i + 1].trim().replace(/\/+$/, '');
      if (val) return val;
    }
  }
  const envVal = (env.BROUTER_URL || env.VITE_BROUTER_URL || '').trim().replace(/\/+$/, '');
  return envVal || null;
}

function parseArgs() {
  const args = process.argv.slice(2);
  let cityFilter: string | null = null;
  let fresh = false;
  let disableRegionalAnchors = false;
  let outDir = path.join(ROOT_DIR, 'benchmark-output');
  for (const a of args) {
    if (a.startsWith('--city=')) cityFilter = a.slice('--city='.length).toLowerCase();
    else if (a === '--fresh') fresh = true;
    else if (a === '--no-anchors') disableRegionalAnchors = true;
    else if (a.startsWith('--out=')) outDir = path.resolve(ROOT_DIR, a.slice('--out='.length));
  }
  const brouterUrl = resolveBrouterUrl(args, process.env);
  return { cityFilter, fresh, disableRegionalAnchors, outDir, brouterUrl };
}

function bearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const y = Math.sin(((lon2 - lon1) * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180);
  const x =
    Math.cos((lat1 * Math.PI) / 180) * Math.sin((lat2 * Math.PI) / 180) -
    Math.sin((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.cos(((lon2 - lon1) * Math.PI) / 180);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function angularDiff(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}

function analyzeRawWayTags(messages: unknown[]): RawWayTagMetrics {
  const empty: RawWayTagMetrics = {
    unknownSurfacePct: 0,
    unknownSmoothnessPct: 0,
    trackTotalPct: 0,
    unknownTracktypeOfTracksPct: 0,
    grade2PlusTrackPct: 0,
    primaryTrunkPct: 0,
    secondaryPct: 0,
    quietRoadPct: 0,
    cyclewayPct: 0,
    residentialServicePct: 0,
    trackPathPct: 0,
  };
  if (!Array.isArray(messages) || messages.length < 2 || !Array.isArray(messages[0])) return empty;
  const header = messages[0] as string[];
  const idxDist = header.indexOf('Distance');
  const idxTags = header.indexOf('WayTags');
  if (idxDist === -1 || idxTags === -1) return empty;

  let totalM = 0;
  let unknownSurfaceM = 0;
  let unknownSmoothnessM = 0;
  let trackM = 0;
  let unknownTracktypeM = 0;
  let grade2PlusM = 0;
  let primaryTrunkM = 0;
  let secondaryM = 0;
  let quietRoadM = 0;
  let cyclewayM = 0;
  let residentialServiceM = 0;
  let trackPathM = 0;

  for (let i = 1; i < messages.length; i++) {
    const row = messages[i];
    if (!Array.isArray(row)) continue;
    const dist = Number(row[idxDist]) || 0;
    if (dist <= 0) continue;
    const wt = String(row[idxTags] || '');
    totalM += dist;

    if (!/(?:^|\s)surface=[^\s]+/.test(wt)) unknownSurfaceM += dist;
    if (!/(?:^|\s)smoothness=[^\s]+/.test(wt)) unknownSmoothnessM += dist;

    const hwMatch = wt.match(/(?:^|\s)highway=([^\s]+)/);
    const hw = hwMatch ? hwMatch[1].toLowerCase() : '';
    const ttMatch = wt.match(/(?:^|\s)tracktype=([^\s]+)/);
    const tt = ttMatch ? ttMatch[1].toLowerCase() : '';

    if (hw === 'track') {
      trackM += dist;
      if (!tt) {
        unknownTracktypeM += dist;
        grade2PlusM += dist;
      } else if (tt !== 'grade1') {
        grade2PlusM += dist;
      }
    } else if (tt && tt !== 'grade1') {
      grade2PlusM += dist;
    }

    if (hw === 'primary' || hw === 'trunk' || hw === 'primary_link' || hw === 'trunk_link') {
      primaryTrunkM += dist;
    } else if (hw === 'secondary' || hw === 'secondary_link') {
      secondaryM += dist;
    } else if (hw === 'tertiary' || hw === 'tertiary_link' || hw === 'unclassified') {
      quietRoadM += dist;
    } else if (hw === 'cycleway') {
      cyclewayM += dist;
    } else if (
      hw === 'residential' ||
      hw === 'living_street' ||
      hw === 'service' ||
      hw === 'pedestrian' ||
      hw === 'footway'
    ) {
      residentialServiceM += dist;
    } else if (hw === 'track' || hw === 'path' || hw === 'bridleway') {
      trackPathM += dist;
    }
  }

  if (totalM <= 0) return empty;
  const pct = (m: number) => Math.round((m / totalM) * 1000) / 10;

  return {
    unknownSurfacePct: pct(unknownSurfaceM),
    unknownSmoothnessPct: pct(unknownSmoothnessM),
    trackTotalPct: pct(trackM),
    unknownTracktypeOfTracksPct: trackM > 0 ? Math.round((unknownTracktypeM / trackM) * 1000) / 10 : 0,
    grade2PlusTrackPct: pct(grade2PlusM),
    primaryTrunkPct: pct(primaryTrunkM),
    secondaryPct: pct(secondaryM),
    quietRoadPct: pct(quietRoadM),
    cyclewayPct: pct(cyclewayM),
    residentialServicePct: pct(residentialServiceM),
    trackPathPct: pct(trackPathM),
  };
}

function resampleTrack(
  coords: [number, number, number][],
  cumDistKm: number[],
  stepKm = 0.05
): { lat: number; lon: number; ele: number; km: number }[] {
  if (coords.length < 2) return [];
  const totalKm = cumDistKm[cumDistKm.length - 1] || 0;
  if (totalKm <= 0) return [];

  const out: { lat: number; lon: number; ele: number; km: number }[] = [
    { lat: coords[0][1], lon: coords[0][0], ele: coords[0][2], km: 0 },
  ];
  let idx = 0;
  for (let target = stepKm; target < totalKm; target += stepKm) {
    while (idx < cumDistKm.length - 2 && cumDistKm[idx + 1] < target) idx++;
    const k0 = cumDistKm[idx];
    const k1 = cumDistKm[idx + 1];
    const t = k1 > k0 ? Math.max(0, Math.min(1, (target - k0) / (k1 - k0))) : 0;
    const lon = coords[idx][0] + t * (coords[idx + 1][0] - coords[idx][0]);
    const lat = coords[idx][1] + t * (coords[idx + 1][1] - coords[idx][1]);
    const ele = coords[idx][2] + t * (coords[idx + 1][2] - coords[idx][2]);
    out.push({ lat, lon, ele, km: target });
  }
  const last = coords[coords.length - 1];
  out.push({ lat: last[1], lon: last[0], ele: last[2], km: totalKm });
  return out;
}

function segmentsIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): boolean {
  const ccw = (p1x: number, p1y: number, p2x: number, p2y: number, p3x: number, p3y: number) =>
    (p3y - p1y) * (p2x - p1x) > (p2y - p1y) * (p3x - p1x);
  return (
    ccw(ax, ay, cx, cy, dx, dy) !== ccw(bx, by, cx, cy, dx, dy) &&
    ccw(ax, ay, bx, by, cx, cy) !== ccw(ax, ay, bx, by, dx, dy)
  );
}

function analyzeGeometry(coords: [number, number, number][], cumDistKm: number[]): GeometryMetrics {
  const empty: GeometryMetrics = {
    overlapPct: 0,
    overlapKm: 0,
    spurCount: 0,
    longSpurCount: 0,
    spurTotalKm: 0,
    maxSpurKm: 0,
    uTurnCount: 0,
    circularity: 0,
    selfIntersections: 0,
    steepRampCount: 0,
    maxGradePct: 0,
  };
  const totalKm = cumDistKm[cumDistKm.length - 1] || 0;
  if (coords.length < 4 || totalKm < 0.5) return empty;

  const stepKm = 0.05; // 50 m uniform samples
  const pts = resampleTrack(coords, cumDistKm, stepKm);
  const n = pts.length;
  if (n < 6) return empty;

  const refLat = pts[0].lat;
  const kmPerDegLat = 111.32;
  const kmPerDegLon = 111.32 * Math.cos((refLat * Math.PI) / 180);
  const xy = pts.map((p) => ({
    x: (p.lon - pts[0].lon) * kmPerDegLon,
    y: (p.lat - pts[0].lat) * kmPerDegLat,
  }));

  // 1. Out-and-back / corridor overlap (within 40 m of another point >= 0.35 km away along track, excluding 150 m start/end junction)
  const corridorKm = 0.04;
  const minTrackSepIdx = Math.ceil(0.35 / stepKm);
  let overlapCount = 0;
  const isOverlapping = new Array<boolean>(n).fill(false);

  for (let i = 0; i < n; i++) {
    const p = xy[i];
    for (let j = 0; j < n; j++) {
      if (Math.abs(i - j) < minTrackSepIdx) continue;
      // Ignore exact start/finish closure within 150 m of endpoints
      if (
        (pts[i].km < 0.15 && totalKm - pts[j].km < 0.15) ||
        (pts[j].km < 0.15 && totalKm - pts[i].km < 0.15)
      ) {
        continue;
      }
      const dx = p.x - xy[j].x;
      const dy = p.y - xy[j].y;
      if (dx * dx + dy * dy <= corridorKm * corridorKm) {
        isOverlapping[i] = true;
        break;
      }
    }
    if (isOverlapping[i]) overlapCount++;
  }
  const overlapKm = Math.round(overlapCount * stepKm * 100) / 100;
  const overlapPct = Math.round((overlapCount / n) * 1000) / 10;

  // 2. U-turns (>= 150 deg reversal over 50..150 m, outside 200 m of start/end)
  let uTurnCount = 0;
  let lastUTurnKm = -1;
  for (let i = 2; i < n - 2; i++) {
    if (pts[i].km < 0.2 || totalKm - pts[i].km < 0.2) continue;
    const inBrng = bearingDeg(pts[i - 2].lat, pts[i - 2].lon, pts[i].lat, pts[i].lon);
    const outBrng = bearingDeg(pts[i].lat, pts[i].lon, pts[i + 2].lat, pts[i + 2].lon);
    if (angularDiff(inBrng, outBrng) >= 150 && pts[i].km - lastUTurnKm >= 0.15) {
      uTurnCount++;
      lastUTurnKm = pts[i].km;
    }
  }

  // 3. Dead-end spurs (out-and-back segments >= 0.4 km total, and long spurs >= 1.5 km one-way = 3.0 km total or >= 1.5 km total)
  // Using prompt definition: "mehr als 1,5 km geradeaus hin und praktisch identisch wieder zurück" (one-way >= 1.5 km => span >= 3.0 km, plus track any spur span >= 0.5 km)
  let spurCount = 0;
  let longSpurCount = 0;
  let spurTotalKm = 0;
  let maxSpurKm = 0;
  let i = 3;
  while (i < n - 6) {
    if (pts[i].km < 0.25 || totalKm - pts[i].km < 0.25) {
      i++;
      continue;
    }
    let bestJ = -1;
    const maxJ = Math.min(n - 3, i + Math.ceil(16 / stepKm)); // detect spurs up to 8 km each way
    for (let j = maxJ; j >= i + Math.ceil(0.5 / stepKm); j--) {
      const dx = xy[i].x - xy[j].x;
      const dy = xy[i].y - xy[j].y;
      if (dx * dx + dy * dy <= 0.05 * 0.05) {
        // Verify at least 55% of intermediate points are overlapping (true out-and-back spur, not a sub-loop)
        let ov = 0;
        const count = j - i + 1;
        for (let k = i; k <= j; k++) {
          if (isOverlapping[k]) ov++;
        }
        if (ov / count >= 0.55) {
          bestJ = j;
          break;
        }
      }
    }
    if (bestJ !== -1) {
      const spanKm = pts[bestJ].km - pts[i].km;
      const oneWayKm = spanKm / 2;
      spurCount++;
      spurTotalKm += spanKm;
      if (oneWayKm > maxSpurKm) maxSpurKm = oneWayKm;
      if (oneWayKm >= 1.5) longSpurCount++;
      i = bestJ + 2;
    } else {
      i++;
    }
  }

  // 4. Isoperimetric circularity = 4 * pi * |Area| / Perimeter^2 (1.0 = circle, <0.15 = lollipop/out-and-back)
  let shoelace = 0;
  for (let k = 0; k < n - 1; k++) {
    shoelace += xy[k].x * xy[k + 1].y - xy[k + 1].x * xy[k].y;
  }
  shoelace += xy[n - 1].x * xy[0].y - xy[0].x * xy[n - 1].y;
  const areaKm2 = Math.abs(shoelace) / 2;
  const circularity = Math.round(((4 * Math.PI * areaKm2) / (totalKm * totalKm)) * 1000) / 1000;

  // 5. Self-intersections on coarsened 250 m chords (excludes adjacent chords & start/end closure)
  const coarse = xy.filter((_, idx) => idx % 5 === 0);
  let selfIntersections = 0;
  for (let a = 0; a < coarse.length - 1; a++) {
    for (let b = a + 3; b < coarse.length - 1; b++) {
      if (a === 0 && b >= coarse.length - 3) continue;
      if (
        segmentsIntersect(
          coarse[a].x,
          coarse[a].y,
          coarse[a + 1].x,
          coarse[a + 1].y,
          coarse[b].x,
          coarse[b].y,
          coarse[b + 1].x,
          coarse[b + 1].y
        )
      ) {
        selfIntersections++;
      }
    }
  }

  // 6. Steep ramps (>= 8% grade over 100 m window) & max smoothed 100 m grade
  let steepRampCount = 0;
  let maxGradePct = 0;
  let inSteepRamp = false;
  for (let k = 2; k < n; k++) {
    const dKm = pts[k].km - pts[k - 2].km;
    if (dKm <= 0.05) continue;
    const gradePct = ((pts[k].ele - pts[k - 2].ele) / (dKm * 1000)) * 100;
    if (gradePct > maxGradePct) maxGradePct = gradePct;
    if (gradePct >= 8.0) {
      if (!inSteepRamp) {
        steepRampCount++;
        inSteepRamp = true;
      }
    } else if (gradePct < 5.0) {
      inSteepRamp = false;
    }
  }

  return {
    overlapPct,
    overlapKm,
    spurCount,
    longSpurCount,
    spurTotalKm: Math.round(spurTotalKm * 100) / 100,
    maxSpurKm: Math.round(maxSpurKm * 100) / 100,
    uTurnCount,
    circularity,
    selfIntersections,
    steepRampCount,
    maxGradePct: Math.round(maxGradePct * 10) / 10,
  };
}

function routeToGeoJson(route: GeneratedRoute, meta: Record<string, unknown>): string {
  return JSON.stringify(
    {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: meta,
          geometry: {
            type: 'LineString',
            coordinates: route.coords,
          },
        },
        ...route.waypoints.map((wp, idx) => ({
          type: 'Feature',
          properties: {
            role: idx === 0 ? 'start' : idx === route.waypoints.length - 1 ? 'end' : 'via',
            index: idx,
            id: wp.id,
            label: wp.label,
            isPoi: Boolean(wp.isPoi),
          },
          geometry: {
            type: 'Point',
            coordinates: [wp.lon, wp.lat],
          },
        })),
      ],
    },
    null,
    2
  );
}

async function main() {
  const { cityFilter, fresh, disableRegionalAnchors, outDir, brouterUrl } = parseArgs();
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.mkdirSync(path.join(outDir, 'gpx'), { recursive: true });
  fs.mkdirSync(path.join(outDir, 'geojson'), { recursive: true });

  const effectiveBrouterUrl = brouterUrl || 'https://brouter.de/brouter';
  const brouterHost = new URL(effectiveBrouterUrl).hostname;
  const isLocalBrouter = brouterHost === 'localhost' || brouterHost === '127.0.0.1';
  if (brouterUrl) {
    console.log(`Using custom BRouter endpoint: ${brouterUrl}`);
  }

  // Intercept fetch with disk cache + polite per-host throttling + BRouter message capture
  const realFetch = globalThis.fetch.bind(globalThis);
  const lastHostCallMs = new Map<string, number>();
  const hostDelayMs: Record<string, number> = {
    'brouter.de': 950,
    'overpass.private.coffee': 1300,
    'overpass-api.de': 1300,
    'lz4.overpass-api.de': 1300,
    'api.open-meteo.com': 350,
    ...(isLocalBrouter ? { [brouterHost]: 40 } : {}),
  };

  let runBrouterCalls = 0;
  let runBrouterCacheHits = 0;
  let runDemCalls = 0;
  const runBrouterResponses: {
    url: string;
    profile: string;
    coordsCount: number;
    distKm: number;
    messages: unknown[];
  }[] = [];

  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method || 'GET').toUpperCase();
    const bodyStr = typeof init?.body === 'string' ? init.body : '';
    const u = new URL(urlStr);
    const host = u.hostname;

    const isBrouter =
      host === brouterHost || host.includes('brouter.de') || u.pathname.includes('/brouter');
    const isDem = host.includes('open-meteo.com');
    if (isBrouter) runBrouterCalls++;
    if (isDem) runDemCalls++;

    const hash = crypto
      .createHash('sha256')
      .update(`${method}:${urlStr}:${bodyStr}`)
      .digest('hex')
      .slice(0, 24);
    const cacheFile = path.join(CACHE_DIR, `${host.replace(/[^a-z0-9.-]/gi, '_')}_${hash}.json`);

    let status = 200;
    let text = '';

    if (!fresh && fs.existsSync(cacheFile)) {
      const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      status = cached.status;
      text = cached.text;
      if (isBrouter) runBrouterCacheHits++;
    } else {
      const minGap = hostDelayMs[host] ?? 400;
      const last = lastHostCallMs.get(host) ?? 0;
      const wait = minGap - (Date.now() - last);
      if (wait > 0) {
        await new Promise((r) => setTimeout(r, wait));
      }
      lastHostCallMs.set(host, Date.now());
      const reqHeaders = new Headers(init?.headers || {});
      if (!reqHeaders.has('User-Agent')) {
        reqHeaders.set('User-Agent', 'WWayfinder-Benchmark/1.0 (+https://github.com/leon-rgb/wwayfinder)');
      }
      if (!reqHeaders.has('Accept')) {
        reqHeaders.set('Accept', 'application/json, text/plain, */*');
      }
      const res = await realFetch(input, { ...init, headers: reqHeaders });
      status = res.status;
      text = await res.text();
      if (status >= 200 && status < 300) {
        fs.writeFileSync(cacheFile, JSON.stringify({ url: urlStr, status, text }), 'utf8');
      } else if (host.includes('overpass')) {
        console.log(`    [overpass ${host} HTTP ${status}]: ${text.slice(0, 120).replace(/\s+/g, ' ')}`);
      }
    }

    if (isBrouter && status >= 200 && status < 300) {
      try {
        const parsed = JSON.parse(text);
        const feat = parsed?.features?.[0];
        const coords = feat?.geometry?.coordinates || [];
        const props = feat?.properties || {};
        const profile = u.searchParams.get('profile') || 'unknown';
        runBrouterResponses.push({
          url: urlStr,
          profile,
          coordsCount: coords.length,
          distKm: Math.round((Number(props['track-length']) / 1000) * 10) / 10,
          messages: Array.isArray(props.messages) ? props.messages : [],
        });
      } catch {
        // ignore parse errors
      }
    }

    return new Response(text, {
      status,
      headers: { 'content-type': 'application/json' },
    });
  };

  const vite = await createServer({
    root: ROOT_DIR,
    logLevel: 'error',
    server: { middlewareMode: true },
    appType: 'custom',
  });

  try {
    const routerMod = (await vite.ssrLoadModule('/src/services/router.ts')) as {
      generateSmartRoute: (
        config: RouteRequestConfig,
        weather: null,
        pois: POI[]
      ) => Promise<GeneratedRoute>;
      selectBrouterProfile: (bikeType: BikeType, isDampOrCold: boolean) => string;
      setBrouterBaseUrlOverride: (url: string | null) => void;
    };
    if (brouterUrl) {
      routerMod.setBrouterBaseUrlOverride(brouterUrl);
    }
    const poiMod = (await vite.ssrLoadModule('/src/services/poi.ts')) as {
      fetchNearbyPois: (lat: number, lon: number, radiusM: number) => Promise<POI[]>;
    };

    const selectedCities = cityFilter
      ? CITIES.filter((c) => c.id === cityFilter)
      : CITIES;

    const records: BenchmarkRecord[] = [];
    const cityPoiCache = new Map<string, POI[]>();

    for (const city of selectedCities) {
      console.log(`\n=== ${city.label} (${city.country}) ===`);
      let cityPois = cityPoiCache.get(city.id);
      if (!cityPois) {
        const tPoi = Date.now();
        cityPois = await poiMod.fetchNearbyPois(city.start.lat, city.start.lon, 12000);
        cityPoiCache.set(city.id, cityPois);
        console.log(`  POIs fetched (12 km): ${cityPois.length} (${Date.now() - tPoi} ms)`);
      }

      for (const sc of SCENARIOS) {
        runBrouterCalls = 0;
        runBrouterCacheHits = 0;
        runDemCalls = 0;
        runBrouterResponses.length = 0;

        const t0 = Date.now();
        const primaryProfile = routerMod.selectBrouterProfile(sc.bikeType, false);
        try {
          const route = await routerMod.generateSmartRoute(
            {
              mode: 'roundtrip',
              start: city.start,
              targetDistKm: sc.targetDistKm,
              elevationPref: sc.elevationPref,
              bikeType: sc.bikeType,
              weatherMode: 'sunny_dry',
              includePois: true,
              windAware: false,
              avoidCities: sc.avoidCities,
              disableRegionalAnchors,
            },
            null,
            cityPois
          );
          const durationMs = Date.now() - t0;

          // Match the winning BRouter response to extract raw OSM WayTags
          const matchedResp =
            [...runBrouterResponses]
              .reverse()
              .find((r) => Math.abs(r.distKm - route.distKm) <= 0.3) ||
            runBrouterResponses[runBrouterResponses.length - 1];

          const rawTags = analyzeRawWayTags(matchedResp?.messages || []);
          const geometry = analyzeGeometry(route.coords, route.cumDistKm);
          const q = route.quality;
          const m = q?.metrics;
          const civ = q?.civilization;
          const sm = q?.smoothness;
          const winningProfile = matchedResp?.profile || primaryProfile;
          const usedFallbackProfile = winningProfile !== primaryProfile;
          const distErrorPct =
            Math.round(((route.distKm - sc.targetDistKm) / sc.targetDistKm) * 1000) / 10;

          const rec: BenchmarkRecord = {
            cityId: city.id,
            cityLabel: city.label,
            scenarioId: sc.id,
            targetDistKm: sc.targetDistKm,
            bikeType: sc.bikeType,
            elevationPref: sc.elevationPref,
            ok: true,
            durationMs,
            brouterCalls: runBrouterCalls,
            brouterCacheHits: runBrouterCacheHits,
            demCalls: runDemCalls,
            poiCount: cityPois.length,
            usedFallbackProfile,
            winningProfile,
            distKm: route.distKm,
            distErrorPct,
            ascentM: route.ascentM,
            ascentPerKm: Math.round((route.ascentM / Math.max(route.distKm, 1)) * 10) / 10,
            waypointCount: route.waypoints.length,
            poiWaypointsUsed: route.waypoints.filter((w) => w.isPoi).length,
            qualityGrade: q?.grade || '?',
            qualityPassed: Boolean(q?.passed),
            qualityScore: q?.score ?? 0,
            violations: q?.violations || [],
            smoothPct: m?.smoothPct ?? 0,
            asphaltPct: m?.asphaltPct ?? 0,
            pavedPct: m?.pavedPct ?? 0,
            gravelPct: m?.gravelPct ?? 0,
            unpavedPct: m?.unpavedPct ?? 0,
            cobblesPct: m?.cobblesPct ?? 0,
            otherPct: m?.otherPct ?? 0,
            urbanPct: civ?.urbanPct ?? 0,
            highTrafficPct: civ?.highTrafficPct ?? 0,
            scenicRuralPct: civ?.scenicRuralPct ?? 0,
            trafficSignals: civ?.trafficSignals ?? 0,
            signalsPer10Km: civ?.signalsPer10Km ?? 0,
            scenicScore: civ?.scenicScore ?? 0,
            turnsPer10Km: sm?.turnsPer10Km ?? 0,
            smoothnessScore: sm?.smoothnessScore ?? 0,
            rawTags,
            geometry,
          };
          records.push(rec);

          const stem = `${city.id}_${sc.id}`;
          fs.writeFileSync(path.join(outDir, 'gpx', `${stem}.gpx`), route.gpx, 'utf8');
          fs.writeFileSync(
            path.join(outDir, 'geojson', `${stem}.geojson`),
            routeToGeoJson(route, { ...rec }),
            'utf8'
          );

          console.log(
            `  [OK] ${sc.id.padEnd(21)} ${String(rec.distKm).padStart(5)}km (${distErrorPct >= 0 ? '+' : ''}${distErrorPct}%) | ↑${String(rec.ascentM).padStart(4)}m (${rec.ascentPerKm}/km) | Gr:${rec.qualityGrade}${rec.qualityPassed ? '✓' : '✗'} | Ov:${geometry.overlapPct}% Sp:${geometry.spurCount}(>${1.5}k:${geometry.longSpurCount}) UT:${geometry.uTurnCount} Circ:${geometry.circularity} | UnkSurf:${rawTags.unknownSurfacePct}% HiTraf:${rec.highTrafficPct}% | ${winningProfile}${usedFallbackProfile ? '*' : ''} (${durationMs}ms, ${runBrouterCalls}BR)`
          );
        } catch (err: any) {
          const durationMs = Date.now() - t0;
          const rec: BenchmarkRecord = {
            cityId: city.id,
            cityLabel: city.label,
            scenarioId: sc.id,
            targetDistKm: sc.targetDistKm,
            bikeType: sc.bikeType,
            elevationPref: sc.elevationPref,
            ok: false,
            error: String(err?.message || err),
            durationMs,
            brouterCalls: runBrouterCalls,
            brouterCacheHits: runBrouterCacheHits,
            demCalls: runDemCalls,
            poiCount: cityPois.length,
            usedFallbackProfile: false,
            winningProfile: primaryProfile,
            distKm: 0,
            distErrorPct: 0,
            ascentM: 0,
            ascentPerKm: 0,
            waypointCount: 0,
            poiWaypointsUsed: 0,
            qualityGrade: 'F',
            qualityPassed: false,
            qualityScore: 0,
            violations: [String(err?.message || err)],
            smoothPct: 0,
            asphaltPct: 0,
            pavedPct: 0,
            gravelPct: 0,
            unpavedPct: 0,
            cobblesPct: 0,
            otherPct: 0,
            urbanPct: 0,
            highTrafficPct: 0,
            scenicRuralPct: 0,
            trafficSignals: 0,
            signalsPer10Km: 0,
            scenicScore: 0,
            turnsPer10Km: 0,
            smoothnessScore: 0,
            rawTags: analyzeRawWayTags([]),
            geometry: analyzeGeometry([], []),
          };
          records.push(rec);
          console.log(`  [FAIL] ${sc.id}: ${rec.error}`);
        }
      }
      fs.writeFileSync(path.join(outDir, 'results.json'), JSON.stringify(records, null, 2), 'utf8');
    }

    fs.writeFileSync(path.join(outDir, 'results.json'), JSON.stringify(records, null, 2), 'utf8');

    const mdLines: string[] = [
      '# WWayfinder Routing Benchmark Results',
      '',
      `Generated: ${new Date().toISOString()}`,
      '',
      '| City | Scenario | Dist (err%) | Ascent (m/km) | Grade | Smooth% / Offroad% | UnkSurf% | HiTraf% / Urban% | Overlap% | Spurs (≥1.5k) | U-Turns | Circ | Turns/10k | Profile |',
      '|---|---|---:|---:|:---:|---:|---:|---:|---:|---:|---:|---:|---:|---|',
    ];
    for (const r of records) {
      if (!r.ok) {
        mdLines.push(`| ${r.cityLabel} | ${r.scenarioId} | ERROR: ${r.error} | | | | | | | | | | | |`);
        continue;
      }
      const offroad = (r.gravelPct + r.unpavedPct).toFixed(1);
      mdLines.push(
        `| ${r.cityLabel} | ${r.scenarioId} | ${r.distKm} km (${r.distErrorPct >= 0 ? '+' : ''}${r.distErrorPct}%) | ↑${r.ascentM}m (${r.ascentPerKm}) | ${r.qualityGrade}${r.qualityPassed ? '✓' : '⚠'} | ${r.smoothPct}% / ${offroad}% | ${r.rawTags.unknownSurfacePct}% | ${r.highTrafficPct}% / ${r.urbanPct}% | ${r.geometry.overlapPct}% | ${r.geometry.spurCount} (${r.geometry.longSpurCount}) | ${r.geometry.uTurnCount} | ${r.geometry.circularity} | ${r.turnsPer10Km} | ${r.winningProfile}${r.usedFallbackProfile ? ' (fb)' : ''} |`
      );
    }
    fs.writeFileSync(path.join(outDir, 'summary.md'), mdLines.join('\n'), 'utf8');
    console.log(`\nSaved benchmark results to ${outDir}`);
  } finally {
    await vite.close();
  }
}

const isDirectRun =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
