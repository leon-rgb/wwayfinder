import type { ActivityMode, BikeType, ElevationPreference, SurfaceBreakdown, SurfaceCategory } from '../types';
import { countSteepRampsFromGrades } from '../utils/elevationGradient';

export interface CategoryQualityCriteria {
  bikeType: BikeType;
  label: string;
  /** Minimum combined asphalt + paved percentage (0..100) */
  minSmoothPct?: number;
  /** Maximum gravel percentage (0..100) */
  maxGravelPct?: number;
  /** Maximum unpaved (dirt/mud/grass/trail) percentage (0..100) */
  maxUnpavedPct?: number;
  /** Maximum combined gravel + unpaved percentage (0..100) */
  maxOffroadPct?: number;
  /** Maximum cobblestones percentage (0..100) */
  maxCobblesPct?: number;
  /** Minimum combined gravel + unpaved percentage (0..100) for off-road bikes */
  minOffroadPct?: number;
  /** Minimum unpaved trail percentage (0..100) for MTB */
  minUnpavedPct?: number;
  /** Maximum pure asphalt percentage (0..100) for off-road bikes */
  maxAsphaltPct?: number;
  /** Ideal off-road percentage center for scoring gravel/MTB */
  targetOffroadPct?: number;
}

export interface RouteSurfaceMetrics {
  totalM: number;
  asphaltPct: number;
  pavedPct: number;
  smoothPct: number;
  gravelPct: number;
  unpavedPct: number;
  offroadPct: number;
  cobblesPct: number;
  otherPct: number;
  /** % of route distance where OSM omitted an explicit `surface=` tag */
  unknownSurfacePct?: number;
}

export interface RouteGeometryMetrics {
  /** % of route length overlapping itself: core (<=22 m) + 0.5x sustained parallel counter-flow (22..42 m >=1.5 km) */
  overlapPct: number;
  /** % of route length in sustained (>=1.5 km) parallel 22..42 m counter-flow corridors */
  parallelCorridorPct?: number;
  /** Number of avoidable sharp >= 150 deg U-turns outside 200 m of start/finish (excluding monotonic hill switchbacks) */
  uTurnCount: number;
  /** Number of out-and-back dead-end spurs >= 1.5 km one-way */
  longSpurCount: number;
  /** Isoperimetric circularity 4*pi*Area/Perimeter^2 (1.0 = circle, <0.12 = lollipop/out-and-back) */
  circularity: number;
  /** Number of steep >= 8% ramps over 100 m windows */
  steepRampCount: number;
  /** 0..100 score where higher means a clean, open loop with minimal overlap/U-turns */
  geometryScore: number;
}

export interface RouteCivilizationMetrics {
  /** % of distance on residential / living_street / footway / pedestrian / service streets */
  urbanPct: number;
  /** % of distance on high-traffic roads (estimated_traffic_class>=4, primary, trunk) */
  highTrafficPct: number;
  /** % of distance on scenic rural roads (paved farm/forest tracks, unclassified, rcn/ncn/icn, rural cycleways) */
  scenicRuralPct: number;
  /** Total number of traffic-light nodes encountered along the route */
  trafficSignals: number;
  /** Average traffic lights per 10 km */
  signalsPer10Km: number;
  /** Average traffic lights per 10 km outside the first/last 1.5 km exit/return zone (when dist >= 12 km) */
  outerSignalsPer10Km?: number;
  /** 0..100 score where higher means less city/commuter traffic and more scenic open cycling roads */
  scenicScore: number;
}

export interface RouteSmoothnessMetrics {
  /** Number of significant direction turns (>= 50 deg) along the track */
  sharpTurns: number;
  /** Average significant turns per 10 km */
  turnsPer10Km: number;
  /** Average BRouter TurnCost per km (when available in messages) */
  turnCostPerKm: number;
  /** 0..100 score where higher means longer flowing corridors and fewer zig-zag turns */
  smoothnessScore: number;
}

export interface RouteFerryMetrics {
  /** True when the route contains at least one OSM `route=ferry` segment */
  hasFerry: boolean;
  /** Number of distinct contiguous ferry crossings along the route */
  ferryCount: number;
  /** Total distance (km) spent on ferry segments */
  ferryDistanceKm: number;
}

export type RouteQualityGrade = 'A' | 'B' | 'C' | 'D';

export interface RouteQualityReport {
  bikeType: BikeType;
  activityMode?: ActivityMode;
  passed: boolean;
  score: number;
  grade: RouteQualityGrade;
  violations: string[];
  metrics: RouteSurfaceMetrics;
  civilization?: RouteCivilizationMetrics;
  smoothness?: RouteSmoothnessMetrics;
  geometry?: RouteGeometryMetrics;
  ferry?: RouteFerryMetrics;
  summary: string;
}

/**
 * Strict surface-quality criteria for each of the four bike categories.
 * - race: road bike — almost pure smooth asphalt/paved (>=95%), max 2.5% gravel/off-road, max 0.5% unpaved.
 * - asphalt_tour: endurance/touring road bike — >=90% smooth paved, max 6% gravel, max 1.5% unpaved, max 7% off-road.
 * - gravel: mixed road + forest/farm gravel tracks — >=15% off-road, <=85% pure asphalt, <=35% rough unpaved.
 * - mtb: trail/forest mountain bike — >=25% off-road, >=8% unpaved trails, <=70% pure asphalt.
 */
export const ROUTE_QUALITY_CRITERIA: Record<BikeType, CategoryQualityCriteria> = {
  race: {
    bikeType: 'race',
    label: 'Race Bike',
    minSmoothPct: 95,
    maxGravelPct: 2.5,
    maxUnpavedPct: 0.5,
    maxOffroadPct: 2.5,
    maxCobblesPct: 2.0,
  },
  asphalt_tour: {
    bikeType: 'asphalt_tour',
    label: 'Asphalt Tour',
    minSmoothPct: 90,
    maxGravelPct: 6.0,
    maxUnpavedPct: 1.5,
    maxOffroadPct: 7.0,
    maxCobblesPct: 4.0,
  },
  gravel: {
    bikeType: 'gravel',
    label: 'Gravel',
    minOffroadPct: 15,
    maxUnpavedPct: 35,
    maxAsphaltPct: 85,
    targetOffroadPct: 45,
  },
  mtb: {
    bikeType: 'mtb',
    label: 'MTB',
    minOffroadPct: 25,
    minUnpavedPct: 8,
    maxAsphaltPct: 70,
    targetOffroadPct: 65,
  },
};

export function hasExplicitSurfaceTag(tagStr: string): boolean {
  return /(?:^|\s)surface=[^\s]+/.test(tagStr);
}

/**
 * Classifies an OSM/BRouter WayTags string into a SurfaceCategory.
 * Uses explicit `surface=` first; when omitted (common outside Germany), combines
 * `smoothness=`, `tracktype=`, and `highway=` conservatively without Germany-only assumptions.
 */
export function classifySurfaceTag(tagStr: string): SurfaceCategory {
  const surfaceMatch = tagStr.match(/(?:^|\s)surface=([^\s]+)/);
  const s = surfaceMatch ? surfaceMatch[1].toLowerCase() : '';

  if (s === 'asphalt' || s === 'tarmac' || s === 'chipseal' || s.startsWith('asphalt:')) {
    return 'asphalt';
  }
  if (
    s === 'paved' ||
    s === 'concrete' ||
    s === 'concrete:plates' ||
    s === 'concrete:lanes' ||
    s === 'paving_stones' ||
    s === 'metal' ||
    s.startsWith('paved:')
  ) {
    return 'paved';
  }
  if (
    s === 'gravel' ||
    s === 'fine_gravel' ||
    s === 'compacted' ||
    s === 'pebblestone' ||
    s === 'crushed_limestone' ||
    s === 'rock'
  ) {
    return 'gravel';
  }
  if (
    s === 'dirt' ||
    s === 'earth' ||
    s === 'ground' ||
    s === 'grass' ||
    s === 'mud' ||
    s === 'sand' ||
    s === 'woodchips' ||
    s === 'unpaved' ||
    s === 'clay'
  ) {
    return 'unpaved';
  }
  if (s === 'sett' || s === 'cobblestone' || s === 'unhewn_cobblestone') {
    return 'cobbles';
  }

  // Fallback inference when OSM surface tag is omitted: check smoothness + tracktype + highway
  const smoothnessMatch = tagStr.match(/(?:^|\s)smoothness=([^\s]+)/);
  const sm = smoothnessMatch ? smoothnessMatch[1].toLowerCase() : '';
  const tracktypeMatch = tagStr.match(/(?:^|\s)tracktype=([^\s]+)/);
  const tt = tracktypeMatch ? tracktypeMatch[1].toLowerCase() : '';
  const highwayMatch = tagStr.match(/(?:^|\s)highway=([^\s]+)/);
  const hw = highwayMatch ? highwayMatch[1].toLowerCase() : '';

  if (sm === 'horrible' || sm === 'very_horrible' || sm === 'impassable') {
    return 'unpaved';
  }
  if (sm === 'bad' || sm === 'very_bad') {
    if (hw === 'path' || hw === 'bridleway' || tt === 'grade3' || tt === 'grade4' || tt === 'grade5') {
      return 'unpaved';
    }
    if (hw === 'track' || hw === 'service' || hw === 'unclassified' || hw === 'cycleway') {
      return 'gravel';
    }
  }
  if (sm === 'excellent' || sm === 'good') {
    if (hw === 'track' || hw === 'cycleway' || hw === 'path' || hw === 'service') {
      return 'paved';
    }
  }

  if (tt === 'grade1') {
    // Do not assume grade1 is pristine asphalt globally; treat as generic paved (or gravel if intermediate/rough)
    return sm === 'intermediate' ? 'gravel' : 'paved';
  }
  if (tt === 'grade2') return 'gravel';
  if (tt === 'grade3' || tt === 'grade4' || tt === 'grade5') return 'unpaved';

  if (
    hw === 'motorway' ||
    hw === 'trunk' ||
    hw === 'primary' ||
    hw === 'secondary' ||
    hw === 'tertiary' ||
    hw === 'unclassified' ||
    hw === 'residential' ||
    hw === 'living_street' ||
    hw === 'primary_link' ||
    hw === 'secondary_link' ||
    hw === 'tertiary_link'
  ) {
    return 'asphalt';
  }
  if (hw === 'cycleway' || hw === 'service' || hw === 'pedestrian' || hw === 'footway') {
    return 'paved';
  }
  if (hw === 'track') return 'gravel';
  if (hw === 'path' || hw === 'bridleway') return 'unpaved';

  return 'other';
}

export function computeSurfaceMetrics(
  surfaces: SurfaceBreakdown,
  unknownSurfacePct?: number
): RouteSurfaceMetrics {
  const totalM =
    surfaces.asphalt +
    surfaces.paved +
    surfaces.gravel +
    surfaces.unpaved +
    surfaces.cobbles +
    surfaces.other;

  const pct = (val: number) => (totalM > 0 ? Math.round((val / totalM) * 1000) / 10 : 0);

  const asphaltPct = pct(surfaces.asphalt);
  const pavedPct = pct(surfaces.paved);
  const gravelPct = pct(surfaces.gravel);
  const unpavedPct = pct(surfaces.unpaved);
  const cobblesPct = pct(surfaces.cobbles);
  const otherPct = pct(surfaces.other);
  const smoothPct = Math.round((asphaltPct + pavedPct) * 10) / 10;
  const offroadPct = Math.round((gravelPct + unpavedPct) * 10) / 10;

  return {
    totalM,
    asphaltPct,
    pavedPct,
    smoothPct,
    gravelPct,
    unpavedPct,
    offroadPct,
    cobblesPct,
    otherPct,
    ...(unknownSurfacePct !== undefined ? { unknownSurfacePct } : {}),
  };
}

export function analyzeRouteCivilization(
  messages: unknown[],
  activityMode: ActivityMode = 'cycling'
): RouteCivilizationMetrics | undefined {
  if (!Array.isArray(messages) || messages.length < 2) return undefined;
  const header = messages[0];
  if (!Array.isArray(header)) return undefined;

  const idxDist = header.indexOf('Distance');
  const idxWayTags = header.indexOf('WayTags');
  const idxNodeTags = header.indexOf('NodeTags');
  if (idxDist === -1 || idxWayTags === -1) return undefined;

  const isRunning = activityMode === 'running';
  let totalM = 0;
  let urbanM = 0;
  let highTrafficM = 0;
  let scenicRuralM = 0;
  let trafficSignals = 0;
  const signalPositionsKm: number[] = [];

  for (let i = 1; i < messages.length; i++) {
    const row = messages[i];
    if (!Array.isArray(row)) continue;
    const dist = Number(row[idxDist]) || 0;
    const wt = String(row[idxWayTags] || '');
    const nt = idxNodeTags !== -1 ? String(row[idxNodeTags] || '') : '';

    const segEndKm = (totalM + dist) / 1000;
    totalM += dist;

    if (isRunning) {
      const hasSidewalkOrPath =
        /(?:^|\s)(?:sidewalk=(?:left|right|both|yes|separate)|foot=designated|cycleway=(?:track|separate))(?:\s|$)/.test(
          wt
        );
      const isHighTraffic =
        /(?:^|\s)estimated_traffic_class=[4-9](?:\s|$)/.test(wt) ||
        /(?:^|\s)highway=(primary|trunk|primary_link|trunk_link)(?:\s|$)/.test(wt) ||
        (/(?:^|\s)highway=(secondary|secondary_link)(?:\s|$)/.test(wt) && !hasSidewalkOrPath);
      const isRunnableGreenOrQuietWay =
        /(?:^|\s)highway=(footway|path|pedestrian|track|cycleway|living_street|unclassified)(?:\s|$)/.test(
          wt
        ) || /(?:^|\s)route_(?:hiking|foot|bicycle)_[a-z]*=yes(?:\s|$)/.test(wt);
      const isUrbanStreet = /(?:^|\s)highway=service(?:\s|$)/.test(wt);

      if (isUrbanStreet) urbanM += dist;
      if (isHighTraffic) highTrafficM += dist;
      if (isRunnableGreenOrQuietWay && !isHighTraffic) {
        scenicRuralM += dist;
      }
    } else {
      const isRuralTrackOrPath = /(?:^|\s)highway=(track|cycleway|path)(?:\s|$)/.test(wt);
      const isUrbanStreet =
        /(?:^|\s)highway=(residential|living_street|pedestrian|footway|service)(?:\s|$)/.test(wt) ||
        (!isRuralTrackOrPath && /(?:^|\s)maxspeed=(10|20|30)(?:\s|$)/.test(wt));
      const isHighTraffic =
        /(?:^|\s)estimated_traffic_class=[4-9](?:\s|$)/.test(wt) ||
        /(?:^|\s)highway=(primary|trunk|primary_link|trunk_link)(?:\s|$)/.test(wt);
      const isCyclingNetwork = /(?:^|\s)route_bicycle_(rcn|ncn|icn)=yes(?:\s|$)/.test(wt);
      const isRuralWay =
        /(?:^|\s)highway=(track|unclassified|cycleway)(?:\s|$)/.test(wt) ||
        (/(?:^|\s)highway=tertiary(?:\s|$)/.test(wt) && !isHighTraffic);

      if (isUrbanStreet) urbanM += dist;
      if (isHighTraffic) highTrafficM += dist;
      if ((isCyclingNetwork || isRuralWay) && !isUrbanStreet && !isHighTraffic) {
        scenicRuralM += dist;
      }
    }

    if (/traffic_signals/.test(nt)) {
      trafficSignals += 1;
      signalPositionsKm.push(segEndKm);
    }
  }

  if (totalM <= 0) return undefined;

  const pct = (m: number) => Math.round((m / totalM) * 1000) / 10;
  const urbanPct = pct(urbanM);
  const highTrafficPct = pct(highTrafficM);
  const scenicRuralPct = pct(scenicRuralM);
  const distKm = Math.max(totalM / 1000, 0.5);
  const signalsPer10Km = Math.round((trafficSignals / distKm) * 100) / 10;

  // Measure traffic lights outside the initial/final 1.5 km urban exit zone on routes >= 12 km
  let outerSignalsPer10Km = signalsPer10Km;
  if (distKm >= 12) {
    const exitZoneKm = 1.5;
    const outerKm = Math.max(1, distKm - 2 * exitZoneKm);
    const outerSignals = signalPositionsKm.filter(
      (km) => km >= exitZoneKm && km <= distKm - exitZoneKm
    ).length;
    outerSignalsPer10Km = Math.round((outerSignals / outerKm) * 100) / 10;
  }

  const scenicScore = isRunning
    ? (() => {
        const urbanPenalty = Math.max(0, urbanPct - 20) * 0.5;
        const trafficPenalty = highTrafficPct * 2.0;
        const signalPenalty = Math.min(25, Math.max(0, signalsPer10Km - 3.0) * 2.2);
        const greenBonus = Math.min(20, scenicRuralPct * 0.25);
        return Math.max(
          0,
          Math.min(100, Math.round(85 - urbanPenalty - trafficPenalty - signalPenalty + greenBonus))
        );
      })()
    : (() => {
        // Scenic countryside score (0..100): penalize residential/commuter streets, heavy traffic, and traffic lights
        const urbanPenalty = Math.max(0, urbanPct - 10) * 0.9;
        const trafficPenalty = highTrafficPct * 1.4;
        const signalPenalty = Math.min(35, Math.max(0, signalsPer10Km - 2.0) * 3.0);
        const ruralBonus = Math.min(20, scenicRuralPct * 0.25);
        return Math.max(
          0,
          Math.min(100, Math.round(85 - urbanPenalty - trafficPenalty - signalPenalty + ruralBonus))
        );
      })();

  return {
    urbanPct,
    highTrafficPct,
    scenicRuralPct,
    trafficSignals,
    signalsPer10Km,
    outerSignalsPer10Km,
    scenicScore,
  };
}

/**
 * Extracts OSM `route=ferry` crossing metrics from BRouter GeoJSON `messages`.
 * Works across all BRouter profiles since `route=ferry` is included in standard `WayTags`.
 */
export function analyzeRouteFerries(messages: unknown[]): RouteFerryMetrics {
  const empty: RouteFerryMetrics = {
    hasFerry: false,
    ferryCount: 0,
    ferryDistanceKm: 0,
  };
  if (!Array.isArray(messages) || messages.length < 2) return empty;
  const header = messages[0];
  if (!Array.isArray(header)) return empty;

  const idxDist = header.indexOf('Distance');
  const idxWayTags = header.indexOf('WayTags');
  if (idxDist === -1 || idxWayTags === -1) return empty;

  let ferryCount = 0;
  let ferryM = 0;
  let inFerry = false;

  for (let i = 1; i < messages.length; i++) {
    const row = messages[i];
    if (!Array.isArray(row)) continue;
    const dist = Number(row[idxDist]) || 0;
    const wt = String(row[idxWayTags] || '');
    const isFerry = /(?:^|\s)route=ferry(?:\s|$)/i.test(wt);
    if (isFerry) {
      if (!inFerry) {
        ferryCount++;
        inFerry = true;
      }
      if (dist > 0) ferryM += dist;
    } else {
      inFerry = false;
    }
  }

  return {
    hasFerry: ferryCount > 0,
    ferryCount,
    ferryDistanceKm: Math.round((ferryM / 1000) * 100) / 100,
  };
}

function segmentBearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const y = Math.sin(((lon2 - lon1) * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180);
  const x =
    Math.cos((lat1 * Math.PI) / 180) * Math.sin((lat2 * Math.PI) / 180) -
    Math.sin((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.cos(((lon2 - lon1) * Math.PI) / 180);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export function analyzeRouteSmoothness(
  coords: [number, number, number][],
  cumDistKm: number[],
  messages: unknown[] = []
): RouteSmoothnessMetrics | undefined {
  const totalKm = cumDistKm[cumDistKm.length - 1] || 0;
  if (coords.length < 4 || totalKm < 0.2) return undefined;

  // Sample heading vectors every ~50 m so curved roads don't trigger false turns
  const chordKm = 0.05;
  const bearings: { distKm: number; brng: number }[] = [];
  let prevIdx = 0;
  for (let i = 1; i < coords.length; i++) {
    if (cumDistKm[i] - cumDistKm[prevIdx] >= chordKm) {
      const brng = segmentBearingDeg(
        coords[prevIdx][1],
        coords[prevIdx][0],
        coords[i][1],
        coords[i][0]
      );
      bearings.push({ distKm: cumDistKm[i], brng });
      prevIdx = i;
    }
  }

  let sharpTurns = 0;
  let lastTurnDistKm = -1;
  for (let i = 1; i < bearings.length; i++) {
    const rawDiff = Math.abs(bearings[i].brng - bearings[i - 1].brng) % 360;
    const diff = rawDiff > 180 ? 360 - rawDiff : rawDiff;
    if (diff >= 50 && bearings[i].distKm - lastTurnDistKm >= 0.09) {
      sharpTurns += 1;
      lastTurnDistKm = bearings[i].distKm;
    }
  }

  let totalTurnCost = 0;
  if (Array.isArray(messages) && messages.length >= 2 && Array.isArray(messages[0])) {
    const idxTurnCost = (messages[0] as unknown[]).indexOf('TurnCost');
    if (idxTurnCost !== -1) {
      for (let i = 1; i < messages.length; i++) {
        const row = messages[i];
        if (Array.isArray(row)) {
          totalTurnCost += Number(row[idxTurnCost]) || 0;
        }
      }
    }
  }

  const turnsPer10Km = Math.round((sharpTurns / Math.max(totalKm, 0.5)) * 100) / 10;
  const turnCostPerKm = Math.round((totalTurnCost / Math.max(totalKm, 0.5)) * 10) / 10;

  // Smoothness score (0..100): flowing corridors (< 8 turns/10km) score 80-100; zig-zag routes drop fast
  const turnPenalty = Math.max(0, turnsPer10Km - 5) * 2.4;
  const costPenalty = Math.max(0, turnCostPerKm - 120) * 0.08;
  const smoothnessScore = Math.max(0, Math.min(100, Math.round(98 - turnPenalty - costPenalty)));

  return {
    sharpTurns,
    turnsPer10Km,
    turnCostPerKm,
    smoothnessScore,
  };
}

/**
 * Analyzes loop geometry quality in O(N) using spatial hashing:
 * out-and-back overlap %, U-turns, long dead-end spurs (>= 1.5 km one-way),
 * isoperimetric circularity, and steep ramp count (>= 8% over 100 m).
 */
export function analyzeRouteGeometry(
  coords: [number, number, number][],
  cumDistKm: number[]
): RouteGeometryMetrics | undefined {
  const totalKm = cumDistKm[cumDistKm.length - 1] || 0;
  if (coords.length < 8 || totalKm < 0.5) return undefined;

  const stepKm = 0.05; // 50 m uniform resample
  const pts: { lat: number; lon: number; ele: number; km: number }[] = [
    { lat: coords[0][1], lon: coords[0][0], ele: coords[0][2], km: 0 },
  ];
  let srcIdx = 0;
  for (let target = stepKm; target < totalKm; target += stepKm) {
    while (srcIdx < cumDistKm.length - 2 && cumDistKm[srcIdx + 1] < target) srcIdx++;
    const k0 = cumDistKm[srcIdx];
    const k1 = cumDistKm[srcIdx + 1];
    const t = k1 > k0 ? Math.max(0, Math.min(1, (target - k0) / (k1 - k0))) : 0;
    pts.push({
      lat: coords[srcIdx][1] + t * (coords[srcIdx + 1][1] - coords[srcIdx][1]),
      lon: coords[srcIdx][0] + t * (coords[srcIdx + 1][0] - coords[srcIdx][0]),
      ele: coords[srcIdx][2] + t * (coords[srcIdx + 1][2] - coords[srcIdx][2]),
      km: target,
    });
  }
  const last = coords[coords.length - 1];
  pts.push({ lat: last[1], lon: last[0], ele: last[2], km: totalKm });

  const n = pts.length;
  if (n < 6) return undefined;

  const refLat = pts[0].lat;
  const kmPerDegLat = 111.32;
  const kmPerDegLon = 111.32 * Math.cos((refLat * Math.PI) / 180);
  const xy = pts.map((p) => ({
    x: (p.lon - pts[0].lon) * kmPerDegLon,
    y: (p.lat - pts[0].lat) * kmPerDegLat,
  }));

  // Spatial grid hash (cell = 50 m) for fast O(N) overlap & spur detection
  const cellSize = 0.05;
  const grid = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    const gx = Math.floor(xy[i].x / cellSize);
    const gy = Math.floor(xy[i].y / cellSize);
    const key = `${gx},${gy}`;
    let bucket = grid.get(key);
    if (!bucket) {
      bucket = [];
      grid.set(key, bucket);
    }
    bucket.push(i);
  }

  // Two-band overlap detection:
  // - Core overlap (<= 22 m): identical road out-and-back (weight 1.0)
  // - Sustained parallel counter-flow (22..42 m in contiguous runs >= 1.5 km): wide road / twin path out-and-back (weight 0.5)
  // Short opposite-riverbank or bridge crossings in 22..42 m (< 1.5 km) are NOT falsely penalized as overlap.
  const coreKm = 0.022;
  const parallelKm = 0.042;
  const minTrackSepIdx = Math.ceil(0.35 / stepKm);
  const isCoreOverlap = new Array<boolean>(n).fill(false);
  const isParallelBand = new Array<boolean>(n).fill(false);
  const isOverlapping = new Array<boolean>(n).fill(false);
  let coreOverlapCount = 0;

  for (let i = 0; i < n; i++) {
    const gx = Math.floor(xy[i].x / cellSize);
    const gy = Math.floor(xy[i].y / cellSize);
    let minD = Infinity;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = grid.get(`${gx + dx},${gy + dy}`);
        if (!bucket) continue;
        for (const j of bucket) {
          if (Math.abs(i - j) < minTrackSepIdx) continue;
          if (
            (pts[i].km < 0.15 && totalKm - pts[j].km < 0.15) ||
            (pts[j].km < 0.15 && totalKm - pts[i].km < 0.15)
          ) {
            continue;
          }
          const ddx = xy[i].x - xy[j].x;
          const ddy = xy[i].y - xy[j].y;
          const d = Math.hypot(ddx, ddy);
          if (d < minD) minD = d;
        }
      }
    }
    if (minD <= coreKm) {
      isCoreOverlap[i] = true;
      isOverlapping[i] = true;
      coreOverlapCount++;
    } else if (minD <= parallelKm) {
      isParallelBand[i] = true;
      isOverlapping[i] = true;
    }
  }

  // Count parallel 22..42 m points only inside sustained >= 1.5 km contiguous runs (30 * 50 m samples)
  let sustainedParallelCount = 0;
  let runStart = -1;
  let gapCount = 0;
  const minSustainedPts = Math.ceil(1.5 / stepKm);
  for (let idx = 0; idx < n; idx++) {
    if (isOverlapping[idx]) {
      if (runStart === -1) runStart = idx;
      gapCount = 0;
    } else if (runStart !== -1) {
      gapCount++;
      if (gapCount > 2) {
        const runEnd = idx - gapCount;
        if (runEnd - runStart + 1 >= minSustainedPts) {
          for (let k = runStart; k <= runEnd; k++) {
            if (isParallelBand[k]) sustainedParallelCount++;
          }
        }
        runStart = -1;
        gapCount = 0;
      }
    }
  }
  if (runStart !== -1 && n - runStart >= minSustainedPts) {
    for (let k = runStart; k < n; k++) {
      if (isParallelBand[k]) sustainedParallelCount++;
    }
  }

  const parallelCorridorPct = Math.round((sustainedParallelCount / n) * 1000) / 10;
  const overlapPct =
    Math.round(((coreOverlapCount + sustainedParallelCount * 0.5) / n) * 1000) / 10;

  // Sharp U-turns (>= 150 deg over 100 m window, outside 200 m of start/end).
  // Genuine monotonic mountain switchbacks/hairpins (eleBefore -> eleTurn -> eleAfter all ascending
  // or all descending with |net delta| >= 10 m over 200 m) are excluded; uphill dead-end spurs
  // (up to an anchor then back down, net delta ~ 0) are STILL strictly counted as U-turns!
  let uTurnCount = 0;
  let lastUTurnKm = -1;
  for (let i = 2; i < n - 2; i++) {
    if (pts[i].km < 0.2 || totalKm - pts[i].km < 0.2) continue;
    const inBrng = segmentBearingDeg(pts[i - 2].lat, pts[i - 2].lon, pts[i].lat, pts[i].lon);
    const outBrng = segmentBearingDeg(pts[i].lat, pts[i].lon, pts[i + 2].lat, pts[i + 2].lon);
    const rawDiff = Math.abs(inBrng - outBrng) % 360;
    const diff = rawDiff > 180 ? 360 - rawDiff : rawDiff;
    if (diff >= 150 && pts[i].km - lastUTurnKm >= 0.15) {
      const dBefore = pts[i].ele - pts[i - 2].ele;
      const dAfter = pts[i + 2].ele - pts[i].ele;
      const netDelta = pts[i + 2].ele - pts[i - 2].ele;
      const isMonotonicSwitchback =
        Math.abs(netDelta) >= 10 &&
        dBefore * dAfter > 0 &&
        Math.abs(dBefore) >= 2.5 &&
        Math.abs(dAfter) >= 2.5;
      if (!isMonotonicSwitchback) {
        uTurnCount++;
        lastUTurnKm = pts[i].km;
      }
    }
  }

  // Long dead-end spurs (>= 1.5 km one-way, >= 3.0 km total span with >= 55% overlap)
  let longSpurCount = 0;
  const minLongSpanIdx = Math.ceil(3.0 / stepKm);
  const maxSpurSpanIdx = Math.ceil(16.0 / stepKm);
  let i = 3;
  while (i < n - minLongSpanIdx) {
    if (pts[i].km < 0.25 || totalKm - pts[i].km < 0.25) {
      i++;
      continue;
    }
    const gx = Math.floor(xy[i].x / cellSize);
    const gy = Math.floor(xy[i].y / cellSize);
    let bestJ = -1;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = grid.get(`${gx + dx},${gy + dy}`);
        if (!bucket) continue;
        for (const j of bucket) {
          if (j < i + minLongSpanIdx || j > Math.min(n - 3, i + maxSpurSpanIdx)) continue;
          const ddx = xy[i].x - xy[j].x;
          const ddy = xy[i].y - xy[j].y;
          if (ddx * ddx + ddy * ddy <= 0.05 * 0.05 && j > bestJ) {
            bestJ = j;
          }
        }
      }
    }
    if (bestJ !== -1) {
      let ov = 0;
      const count = bestJ - i + 1;
      for (let k = i; k <= bestJ; k++) {
        if (isOverlapping[k]) ov++;
      }
      if (ov / count >= 0.55) {
        longSpurCount++;
        i = bestJ + 2;
        continue;
      }
    }
    i++;
  }

  // Isoperimetric circularity (meaningful for closed/nearly-closed loops)
  let shoelace = 0;
  for (let k = 0; k < n - 1; k++) {
    shoelace += xy[k].x * xy[k + 1].y - xy[k + 1].x * xy[k].y;
  }
  shoelace += xy[n - 1].x * xy[0].y - xy[0].x * xy[n - 1].y;
  const areaKm2 = Math.abs(shoelace) / 2;
  const circularity = Math.round(((4 * Math.PI * areaKm2) / (totalKm * totalKm)) * 1000) / 1000;

  // Steep ramps (>= 8% over 100 m window, using shared hysteresis logic from elevationGradient)
  const windowGrades: number[] = [];
  for (let k = 2; k < n; k++) {
    const dKm = pts[k].km - pts[k - 2].km;
    if (dKm <= 0.05) continue;
    windowGrades.push(((pts[k].ele - pts[k - 2].ele) / (dKm * 1000)) * 100);
  }
  const steepRampCount = countSteepRampsFromGrades(windowGrades);

  const isLoop = Math.hypot(xy[0].x - xy[n - 1].x, xy[0].y - xy[n - 1].y) <= Math.max(1.5, totalKm * 0.15);
  const overlapPen = Math.max(0, overlapPct - 8) * 1.35;
  const uTurnPen = uTurnCount * 7.5;
  const spurPen = longSpurCount * 15;
  const circPen = isLoop && circularity < 0.12 ? (0.12 - circularity) * 110 : 0;
  const geometryScore = Math.max(
    0,
    Math.min(100, Math.round(100 - overlapPen - uTurnPen - spurPen - circPen))
  );

  return {
    overlapPct,
    parallelCorridorPct,
    uTurnCount,
    longSpurCount,
    circularity,
    steepRampCount,
    geometryScore,
  };
}

export function evaluateRouteQuality(
  surfaces: SurfaceBreakdown,
  bikeType: BikeType,
  civilization?: RouteCivilizationMetrics,
  smoothness?: RouteSmoothnessMetrics,
  geometry?: RouteGeometryMetrics,
  unknownSurfacePct?: number,
  ferry?: RouteFerryMetrics,
  avoidFerries = true,
  activityMode: ActivityMode = 'cycling'
): RouteQualityReport {
  const isRunning = activityMode === 'running';
  const criteria = ROUTE_QUALITY_CRITERIA[bikeType];
  const metrics = computeSurfaceMetrics(surfaces, unknownSurfacePct);
  const violations: string[] = [];

  if (metrics.totalM <= 0) {
    return {
      bikeType,
      ...(isRunning ? { activityMode: 'running' as const } : {}),
      passed: !(avoidFerries && ferry?.hasFerry),
      score: avoidFerries && ferry?.hasFerry ? 35 : 75,
      grade: avoidFerries && ferry?.hasFerry ? 'D' : 'B',
      violations:
        avoidFerries && ferry?.hasFerry
          ? [
              `Contains ${ferry.ferryCount} ferry ${ferry.ferryCount === 1 ? 'crossing' : 'crossings'} (${ferry.ferryDistanceKm.toFixed(1)} km)`,
            ]
          : [],
      metrics,
      civilization,
      smoothness,
      geometry,
      ferry,
      summary: `${isRunning ? 'Running' : criteria.label} · surface metadata unavailable`,
    };
  }

  let penalty = 0;

  if (isRunning) {
    // Running welcomes asphalt, paved, gravel, compacted, dirt, ground, and forest/park paths alike.
    // Only excessive cobblestones are penalized on the surface axis.
    if (metrics.cobblesPct > 15) {
      violations.push(
        `Cobbles ${metrics.cobblesPct.toFixed(1)}% exceeds 15% limit`
      );
      penalty += (metrics.cobblesPct - 15) * 2.5;
    }

    if (civilization) {
      if (civilization.highTrafficPct > 10) {
        violations.push(
          `High-traffic roads ${civilization.highTrafficPct.toFixed(1)}% exceeds 10% limit`
        );
        penalty += 12 + (civilization.highTrafficPct - 10) * 2.2;
      } else {
        penalty += civilization.highTrafficPct * 1.2;
      }
    }

    if (geometry) {
      if (geometry.overlapPct > 25) {
        violations.push(
          `Out-and-back overlap ${geometry.overlapPct.toFixed(1)}% exceeds 25% limit`
        );
        penalty += (geometry.overlapPct - 15) * 1.2;
      } else if (geometry.overlapPct > 10) {
        penalty += (geometry.overlapPct - 10) * 0.75;
      }
      if (geometry.longSpurCount >= 1) {
        violations.push(
          `${geometry.longSpurCount} long dead-end ${geometry.longSpurCount === 1 ? 'spur' : 'spurs'} (≥1.5 km)`
        );
        penalty += geometry.longSpurCount * 14;
      }
      if (geometry.uTurnCount >= 2) {
        violations.push(`${geometry.uTurnCount} avoidable 180° U-turns`);
        penalty += Math.min(28, geometry.uTurnCount * 8);
      } else if (geometry.uTurnCount === 1) {
        penalty += 5;
      }
    }

    if (avoidFerries && ferry?.hasFerry) {
      violations.push(
        `Contains ${ferry.ferryCount} ferry ${ferry.ferryCount === 1 ? 'crossing' : 'crossings'} (${ferry.ferryDistanceKm.toFixed(1)} km)`
      );
      penalty += 45 + ferry.ferryCount * 10;
    }

    // Gentle turn-density penalty only for extreme zig-zags (park trails wind naturally)
    if (smoothness && smoothness.turnsPer10Km > 26) {
      penalty += Math.min(8, (smoothness.turnsPer10Km - 26) * 0.8);
    }

    const score = Math.max(0, Math.min(100, Math.round(100 - penalty)));
    const passed = violations.length === 0;
    let grade: RouteQualityGrade;
    if (passed && score >= 88) grade = 'A';
    else if (passed || score >= 75) grade = 'B';
    else if (score >= 55) grade = 'C';
    else grade = 'D';

    const baseSummary = `Running ${grade} · ${metrics.smoothPct.toFixed(0)}% paved, ${metrics.offroadPct.toFixed(0)}% trail/gravel`;
    const extras: string[] = [];
    if (ferry?.hasFerry) {
      extras.push(`Ferry (${ferry.ferryDistanceKm.toFixed(1)} km)`);
    }
    if (geometry && geometry.overlapPct > 5) {
      extras.push(`Overlap ${geometry.overlapPct.toFixed(0)}%`);
    }
    if (civilization) {
      extras.push(
        `Scenic ${civilization.scenicScore}/100 (${civilization.highTrafficPct.toFixed(0)}% high-traffic)`
      );
    }
    if (smoothness) {
      extras.push(`Flow ${smoothness.smoothnessScore}/100 (${smoothness.turnsPer10Km} turns/10km)`);
    }
    const summary = extras.length > 0 ? `${baseSummary} · ${extras.join(' · ')}` : baseSummary;

    return {
      bikeType,
      activityMode: 'running',
      passed,
      score,
      grade,
      violations,
      metrics,
      civilization,
      smoothness,
      geometry,
      ferry,
      summary,
    };
  }

  if (criteria.minSmoothPct !== undefined && metrics.smoothPct < criteria.minSmoothPct) {
    const deficit = criteria.minSmoothPct - metrics.smoothPct;
    violations.push(
      `Smooth paved ${metrics.smoothPct.toFixed(1)}% is below ${criteria.minSmoothPct}% minimum`
    );
    penalty += deficit * 3.5;
  }

  if (criteria.maxGravelPct !== undefined && metrics.gravelPct > criteria.maxGravelPct) {
    const excess = metrics.gravelPct - criteria.maxGravelPct;
    violations.push(
      `Gravel ${metrics.gravelPct.toFixed(1)}% exceeds ${criteria.maxGravelPct}% limit`
    );
    penalty += excess * 6.5;
  }

  if (criteria.maxUnpavedPct !== undefined && metrics.unpavedPct > criteria.maxUnpavedPct) {
    const excess = metrics.unpavedPct - criteria.maxUnpavedPct;
    violations.push(
      `Unpaved ${metrics.unpavedPct.toFixed(1)}% exceeds ${criteria.maxUnpavedPct}% limit`
    );
    penalty += excess * (bikeType === 'race' || bikeType === 'asphalt_tour' ? 12 : 2.5);
  }

  if (criteria.maxOffroadPct !== undefined && metrics.offroadPct > criteria.maxOffroadPct) {
    const excess = metrics.offroadPct - criteria.maxOffroadPct;
    violations.push(
      `Off-road (gravel + unpaved) ${metrics.offroadPct.toFixed(1)}% exceeds ${criteria.maxOffroadPct}% limit`
    );
    penalty += excess * 5;
  }

  if (criteria.maxCobblesPct !== undefined && metrics.cobblesPct > criteria.maxCobblesPct) {
    const excess = metrics.cobblesPct - criteria.maxCobblesPct;
    violations.push(
      `Cobbles ${metrics.cobblesPct.toFixed(1)}% exceeds ${criteria.maxCobblesPct}% limit`
    );
    penalty += excess * 4;
  }

  if (criteria.minOffroadPct !== undefined && metrics.offroadPct < criteria.minOffroadPct) {
    const deficit = criteria.minOffroadPct - metrics.offroadPct;
    violations.push(
      `Off-road ${metrics.offroadPct.toFixed(1)}% is below ${criteria.minOffroadPct}% minimum for ${criteria.label}`
    );
    penalty += deficit * 2.2;
  }

  if (criteria.minUnpavedPct !== undefined && metrics.unpavedPct < criteria.minUnpavedPct) {
    const deficit = criteria.minUnpavedPct - metrics.unpavedPct;
    violations.push(
      `Unpaved trails ${metrics.unpavedPct.toFixed(1)}% is below ${criteria.minUnpavedPct}% minimum for ${criteria.label}`
    );
    penalty += deficit * 3.0;
  }

  if (criteria.maxAsphaltPct !== undefined && metrics.asphaltPct > criteria.maxAsphaltPct) {
    const excess = metrics.asphaltPct - criteria.maxAsphaltPct;
    violations.push(
      `Asphalt ${metrics.asphaltPct.toFixed(1)}% exceeds ${criteria.maxAsphaltPct}% limit for ${criteria.label}`
    );
    penalty += excess * 1.8;
  }

  // Fine-grained surface adjustment within passing routes
  if (bikeType === 'race') {
    penalty += metrics.gravelPct * 2.5 + metrics.unpavedPct * 6 + metrics.cobblesPct * 1.5;
  } else if (bikeType === 'asphalt_tour') {
    penalty += metrics.gravelPct * 1.0 + metrics.unpavedPct * 3;
  } else if (criteria.targetOffroadPct !== undefined) {
    const distFromTarget = Math.abs(metrics.offroadPct - criteria.targetOffroadPct);
    penalty += distFromTarget * 0.25;
  }

  // Loop geometry checks (out-and-back overlap, long spurs, U-turns)
  if (geometry) {
    if (geometry.overlapPct > 30) {
      violations.push(
        `Out-and-back overlap ${geometry.overlapPct.toFixed(1)}% exceeds 30% limit`
      );
      penalty += (geometry.overlapPct - 20) * 1.1;
    } else if (geometry.overlapPct > 12) {
      penalty += (geometry.overlapPct - 12) * 0.65;
    }
    if (geometry.longSpurCount >= 2) {
      violations.push(`${geometry.longSpurCount} long dead-end spurs (≥1.5 km)`);
      penalty += geometry.longSpurCount * 10;
    } else if (geometry.longSpurCount === 1) {
      penalty += 7;
    }
    if (geometry.uTurnCount >= 2) {
      penalty += Math.min(20, (geometry.uTurnCount - 1) * 5.0);
    } else if (geometry.uTurnCount === 1) {
      penalty += 2.0;
    }
  }

  // Moderate traffic penalty for road profiles (calibrated so mountain arterials aren't forced onto dirt,
  // while >30% high-traffic routes honestly drop below Grade A)
  if (civilization) {
    if (bikeType === 'race' && civilization.highTrafficPct > 18) {
      penalty += Math.min(20, (civilization.highTrafficPct - 18) * 0.95);
    } else if (bikeType === 'asphalt_tour' && civilization.highTrafficPct > 12) {
      penalty += Math.min(24, (civilization.highTrafficPct - 12) * 1.0);
    }
  }

  // Ferry avoidance check: strongly fail/penalize ferry crossings when avoidFerries is ON;
  // neutral (no penalty) when user explicitly allows ferries.
  if (avoidFerries && ferry?.hasFerry) {
    violations.push(
      `Contains ${ferry.ferryCount} ferry ${ferry.ferryCount === 1 ? 'crossing' : 'crossings'} (${ferry.ferryDistanceKm.toFixed(1)} km)`
    );
    penalty += 45 + ferry.ferryCount * 10;
  }

  // Mild zig-zag turn density penalty
  if (smoothness && smoothness.turnsPer10Km > 18) {
    penalty += Math.min(10, (smoothness.turnsPer10Km - 18) * 1.1);
  }

  const score = Math.max(0, Math.min(100, Math.round(100 - penalty)));
  const passed = violations.length === 0;

  let grade: RouteQualityGrade;
  if (passed && score >= 88) grade = 'A';
  else if (passed || score >= 75) grade = 'B';
  else if (score >= 55) grade = 'C';
  else grade = 'D';

  const baseSummary =
    bikeType === 'race' || bikeType === 'asphalt_tour'
      ? `${criteria.label} ${grade} · ${metrics.smoothPct.toFixed(0)}% paved, ${metrics.offroadPct.toFixed(1)}% off-road`
      : `${criteria.label} ${grade} · ${metrics.offroadPct.toFixed(0)}% gravel/trail, ${metrics.asphaltPct.toFixed(0)}% asphalt`;

  const extras: string[] = [];
  if (ferry?.hasFerry) {
    extras.push(`Ferry (${ferry.ferryDistanceKm.toFixed(1)} km)`);
  }
  if (geometry && geometry.overlapPct > 5) {
    extras.push(`Overlap ${geometry.overlapPct.toFixed(0)}%`);
  }
  if (civilization) {
    extras.push(
      `Scenic ${civilization.scenicScore}/100 (${civilization.urbanPct.toFixed(0)}% urban, ${civilization.trafficSignals} signals)`
    );
  }
  if (smoothness) {
    extras.push(`Flow ${smoothness.smoothnessScore}/100 (${smoothness.turnsPer10Km} turns/10km)`);
  }
  const summary = extras.length > 0 ? `${baseSummary} · ${extras.join(' · ')}` : baseSummary;

  return {
    bikeType,
    passed,
    score,
    grade,
    violations,
    metrics,
    civilization,
    smoothness,
    geometry,
    ferry,
    summary,
  };
}

/**
 * Holistic composite candidate ranking score used during loop candidate selection
 * and fallback-acceptance gating. Balances surface suitability, loop geometry,
 * traffic/scenic flow, elevation fidelity, and distance accuracy.
 */
export function computeCompositeRouteScore(params: {
  quality?: RouteQualityReport;
  distKm: number;
  targetDistKm: number;
  ascentM: number;
  elevationPref: ElevationPreference;
  bikeType: BikeType;
  avoidFerries?: boolean;
  activityMode?: ActivityMode;
}): number {
  const {
    quality,
    distKm,
    targetDistKm,
    ascentM,
    elevationPref,
    bikeType,
    avoidFerries = true,
  } = params;
  const isRunning = (params.activityMode ?? quality?.activityMode ?? 'cycling') === 'running';
  const qScore = quality?.score ?? 70;

  const distErr = Math.abs(distKm - targetDistKm) / Math.max(targetDistKm, 1);
  // Lose passedBonus on severe distance misses (> 25%) so a +60% outlier never beats an on-target route
  const passedBonus = quality?.passed && distErr <= 0.25 ? 18 : 0;
  const ferryPen = avoidFerries && quality?.ferry?.hasFerry ? 140 : 0;

  const geom = quality?.geometry;
  const geomScore = geom?.geometryScore ?? 75;
  // Allow moderate corridor overlap (<= 13%) on flat river-valley loops before penalizing
  const overlapGrace = elevationPref === 'flat' ? 13 : 8;
  const overlapPen = geom
    ? Math.max(0, geom.overlapPct - overlapGrace) * (elevationPref === 'flat' ? 1.05 : 1.15)
    : 0;
  // Prioritize uTurnCount === 0 clearly from the very first avoidable U-turn
  const uTurnPen = geom ? geom.uTurnCount * (isRunning ? 10.0 : 9.0) : 0;
  const spurPen = geom ? geom.longSpurCount * (isRunning ? 14 : 12) : 0;
  // Mild grace for elongated but clean flat valley loops (0.08 <= circularity < 0.12)
  const flatCorridorGrace =
    elevationPref === 'flat' &&
    geom &&
    geom.overlapPct <= 18 &&
    geom.circularity >= 0.08 &&
    geom.circularity < 0.12
      ? 4.0
      : 0;

  const civ = quality?.civilization;
  const scenicScore = civ?.scenicScore ?? 70;
  const highTrafficPen = civ
    ? isRunning
      ? Math.min(38, civ.highTrafficPct * 1.6)
      : bikeType === 'race' || bikeType === 'asphalt_tour'
        ? Math.min(24, civ.highTrafficPct * (bikeType === 'asphalt_tour' ? 0.55 : 0.35))
        : 0
    : 0;

  // Golden-route inspired flow & traffic-signal scoring (moderate, capped, damped on short rides)
  const shortDistDamp = Math.min(1, Math.max(0.45, distKm / 24));
  const effSignalsPer10Km = civ ? (civ.outerSignalsPer10Km ?? civ.signalsPer10Km) : 0;
  const signalDensityPen = civ
    ? Math.min(18, Math.max(0, effSignalsPer10Km - 3.5) * 1.45 * shortDistDamp)
    : 0;

  const smooth = quality?.smoothness;
  const flowScore = smooth?.smoothnessScore ?? 75;
  const turnDensityPen = smooth
    ? isRunning
      ? Math.min(10, Math.max(0, smooth.turnsPer10Km - 14) * 1.0)
      : Math.min(14, Math.max(0, smooth.turnsPer10Km - 8.5) * 1.4)
    : 0;

  // Tiered distance priority: gentle <= 15%, clear edge > 15%, hard barrier > 22%
  const distPen =
    Math.max(0, distErr - 0.08) * 85 +
    Math.max(0, distErr - 0.15) * 180 +
    Math.max(0, distErr - 0.22) * 380;

  const ascentPerKm = ascentM / Math.max(distKm, 1);
  let elevAdj = 0;
  if (elevationPref === 'hilly') {
    // Strongly reward genuine climbing and penalize flat-plain sectors selected for hilly mode
    const climbBonus = Math.min(55, ascentPerKm * 2.4);
    const flatPenalty = ascentPerKm < 9 ? (9 - ascentPerKm) * 5.0 : 0;
    elevAdj = climbBonus - flatPenalty;
  } else if (elevationPref === 'flat') {
    // Uncapped enough so steep hillside loops (>12 m/km or many >=8% ramps) never beat truly flat valley loops
    const excessAscentPen = Math.max(0, ascentPerKm - 6.5) * 4.5;
    const rampPen = (geom?.steepRampCount ?? 0) * 4.0;
    elevAdj = -Math.min(125, ascentPerKm * 3.6 + excessAscentPen + rampPen);
  }

  return (
    qScore * 1.1 +
    passedBonus +
    geomScore * 0.45 +
    scenicScore * 0.25 +
    flowScore * 0.12 +
    flatCorridorGrace -
    overlapPen -
    uTurnPen -
    spurPen -
    highTrafficPen -
    signalDensityPen -
    turnDensityPen -
    ferryPen -
    distPen +
    elevAdj
  );
}

/**
 * Guard deciding whether a fallback BRouter profile (e.g. fastbike-lowtraffic -> fastbike,
 * or gravel -> mtb) is genuinely better than the primary route.
 * Prevents trading tiny off-road savings for massive highway traffic, heavy overlap,
 * or silently introducing a ferry when `avoidFerries` is enabled.
 */
export function shouldAcceptFallbackRoute(params: {
  primary: { quality?: RouteQualityReport; distKm: number; ascentM: number };
  fallback: { quality?: RouteQualityReport; distKm: number; ascentM: number };
  targetDistKm: number;
  elevationPref: ElevationPreference;
  bikeType: BikeType;
  avoidFerries?: boolean;
}): boolean {
  const {
    primary,
    fallback,
    targetDistKm,
    elevationPref,
    bikeType,
    avoidFerries = true,
  } = params;
  const pQ = primary.quality;
  const fQ = fallback.quality;

  const pHasFerry = Boolean(pQ?.ferry?.hasFerry);
  const fHasFerry = Boolean(fQ?.ferry?.hasFerry);

  // When avoidFerries is enabled, NEVER trade a ferry-free route for one with a ferry!
  if (avoidFerries && !pHasFerry && fHasFerry) {
    return false;
  }

  const pTraffic = pQ?.civilization?.highTrafficPct ?? 0;
  const fTraffic = fQ?.civilization?.highTrafficPct ?? 0;
  const pOffroad = pQ?.metrics.offroadPct ?? 0;
  const fOffroad = fQ?.metrics.offroadPct ?? 0;
  const pOverlap = pQ?.geometry?.overlapPct ?? 0;
  const fOverlap = fQ?.geometry?.overlapPct ?? 0;

  // When avoidFerries is enabled and primary has a ferry while fallback eliminates it cleanly, accept it
  if (avoidFerries && pHasFerry && !fHasFerry) {
    const fDistErr = Math.abs(fallback.distKm - targetDistKm) / Math.max(targetDistKm, 1);
    if (fOverlap <= 35 && fDistErr <= 0.3) {
      return true;
    }
  }

  // Reject road fallback if it dumps the route onto heavy highways (+12% highTraffic) for minimal off-road gain (<2.5%)
  if (
    (bikeType === 'race' || bikeType === 'asphalt_tour') &&
    fTraffic - pTraffic >= 12 &&
    pOffroad - fOffroad < 2.5
  ) {
    return false;
  }

  // Reject fallback if it dramatically worsens loop overlap (+12% overlap)
  if (fOverlap - pOverlap >= 12 && !fQ?.passed) {
    return false;
  }

  const pComposite = computeCompositeRouteScore({
    quality: pQ,
    distKm: primary.distKm,
    targetDistKm,
    ascentM: primary.ascentM,
    elevationPref,
    bikeType,
    avoidFerries,
  });
  const fComposite = computeCompositeRouteScore({
    quality: fQ,
    distKm: fallback.distKm,
    targetDistKm,
    ascentM: fallback.ascentM,
    elevationPref,
    bikeType,
    avoidFerries,
  });

  // Require real improvement in holistic composite score (not just surface score alone)
  return fComposite > pComposite + 2.0;
}
