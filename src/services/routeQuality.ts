import type { BikeType, SurfaceBreakdown, SurfaceCategory } from '../types';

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

export type RouteQualityGrade = 'A' | 'B' | 'C' | 'D';

export interface RouteQualityReport {
  bikeType: BikeType;
  passed: boolean;
  score: number;
  grade: RouteQualityGrade;
  violations: string[];
  metrics: RouteSurfaceMetrics;
  civilization?: RouteCivilizationMetrics;
  smoothness?: RouteSmoothnessMetrics;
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

/**
 * Classifies an OSM/BRouter WayTags string into a SurfaceCategory.
 * Uses explicit `surface=` first, and infers from `tracktype=` and `highway=`
 * when `surface=` is omitted so forest/farm gravel tracks aren't hidden in `other`.
 */
export function classifySurfaceTag(tagStr: string): SurfaceCategory {
  const surfaceMatch = tagStr.match(/(?:^|\s)surface=([^\s]+)/);
  const s = surfaceMatch ? surfaceMatch[1].toLowerCase() : '';

  if (s === 'asphalt') return 'asphalt';
  if (
    s === 'paved' ||
    s === 'concrete' ||
    s === 'concrete:plates' ||
    s === 'concrete:lanes' ||
    s === 'paving_stones' ||
    s === 'metal'
  ) {
    return 'paved';
  }
  if (
    s === 'gravel' ||
    s === 'fine_gravel' ||
    s === 'compacted' ||
    s === 'pebblestone' ||
    s === 'crushed_limestone'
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
    s === 'unpaved'
  ) {
    return 'unpaved';
  }
  if (s === 'sett' || s === 'cobblestone' || s === 'unhewn_cobblestone') {
    return 'cobbles';
  }

  // Fallback inference when OSM surface tag is omitted
  const tracktypeMatch = tagStr.match(/(?:^|\s)tracktype=([^\s]+)/);
  const tt = tracktypeMatch ? tracktypeMatch[1].toLowerCase() : '';
  if (tt === 'grade1') return 'paved';
  if (tt === 'grade2') return 'gravel';
  if (tt === 'grade3' || tt === 'grade4' || tt === 'grade5') return 'unpaved';

  const highwayMatch = tagStr.match(/(?:^|\s)highway=([^\s]+)/);
  const hw = highwayMatch ? highwayMatch[1].toLowerCase() : '';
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

export function computeSurfaceMetrics(surfaces: SurfaceBreakdown): RouteSurfaceMetrics {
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
  };
}

export function analyzeRouteCivilization(messages: unknown[]): RouteCivilizationMetrics | undefined {
  if (!Array.isArray(messages) || messages.length < 2) return undefined;
  const header = messages[0];
  if (!Array.isArray(header)) return undefined;

  const idxDist = header.indexOf('Distance');
  const idxWayTags = header.indexOf('WayTags');
  const idxNodeTags = header.indexOf('NodeTags');
  if (idxDist === -1 || idxWayTags === -1) return undefined;

  let totalM = 0;
  let urbanM = 0;
  let highTrafficM = 0;
  let scenicRuralM = 0;
  let trafficSignals = 0;

  for (let i = 1; i < messages.length; i++) {
    const row = messages[i];
    if (!Array.isArray(row)) continue;
    const dist = Number(row[idxDist]) || 0;
    const wt = String(row[idxWayTags] || '');
    const nt = idxNodeTags !== -1 ? String(row[idxNodeTags] || '') : '';

    totalM += dist;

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

    if (/traffic_signals/.test(nt)) {
      trafficSignals += 1;
    }
  }

  if (totalM <= 0) return undefined;

  const pct = (m: number) => Math.round((m / totalM) * 1000) / 10;
  const urbanPct = pct(urbanM);
  const highTrafficPct = pct(highTrafficM);
  const scenicRuralPct = pct(scenicRuralM);
  const distKm = Math.max(totalM / 1000, 0.5);
  const signalsPer10Km = Math.round((trafficSignals / distKm) * 100) / 10;

  // Scenic countryside score (0..100): penalize residential/commuter streets, heavy traffic, and traffic lights
  const urbanPenalty = Math.max(0, urbanPct - 10) * 0.9;
  const trafficPenalty = highTrafficPct * 1.4;
  const signalPenalty = Math.min(35, Math.max(0, signalsPer10Km - 2.0) * 3.0);
  const ruralBonus = Math.min(20, scenicRuralPct * 0.25);
  const scenicScore = Math.max(
    0,
    Math.min(100, Math.round(85 - urbanPenalty - trafficPenalty - signalPenalty + ruralBonus))
  );

  return {
    urbanPct,
    highTrafficPct,
    scenicRuralPct,
    trafficSignals,
    signalsPer10Km,
    scenicScore,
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

export function evaluateRouteQuality(
  surfaces: SurfaceBreakdown,
  bikeType: BikeType,
  civilization?: RouteCivilizationMetrics,
  smoothness?: RouteSmoothnessMetrics
): RouteQualityReport {
  const criteria = ROUTE_QUALITY_CRITERIA[bikeType];
  const metrics = computeSurfaceMetrics(surfaces);
  const violations: string[] = [];

  if (metrics.totalM <= 0) {
    return {
      bikeType,
      passed: true,
      score: 75,
      grade: 'B',
      violations: [],
      metrics,
      civilization,
      smoothness,
      summary: `${criteria.label} · surface metadata unavailable`,
    };
  }

  let penalty = 0;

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

  // Fine-grained bonus/adjustment within passing routes
  if (bikeType === 'race') {
    penalty += metrics.gravelPct * 2.5 + metrics.unpavedPct * 6 + metrics.cobblesPct * 1.5;
  } else if (bikeType === 'asphalt_tour') {
    penalty += metrics.gravelPct * 1.0 + metrics.unpavedPct * 3;
  } else if (criteria.targetOffroadPct !== undefined) {
    const distFromTarget = Math.abs(metrics.offroadPct - criteria.targetOffroadPct);
    penalty += distFromTarget * 0.25;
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
    summary,
  };
}
