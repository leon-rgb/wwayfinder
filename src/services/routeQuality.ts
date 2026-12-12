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

export type RouteQualityGrade = 'A' | 'B' | 'C' | 'D';

export interface RouteQualityReport {
  bikeType: BikeType;
  passed: boolean;
  score: number;
  grade: RouteQualityGrade;
  violations: string[];
  metrics: RouteSurfaceMetrics;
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

export function evaluateRouteQuality(
  surfaces: SurfaceBreakdown,
  bikeType: BikeType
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

  const summary =
    bikeType === 'race' || bikeType === 'asphalt_tour'
      ? `${criteria.label} ${grade} · ${metrics.smoothPct.toFixed(0)}% paved, ${metrics.offroadPct.toFixed(1)}% off-road`
      : `${criteria.label} ${grade} · ${metrics.offroadPct.toFixed(0)}% gravel/trail, ${metrics.asphaltPct.toFixed(0)}% asphalt`;

  return {
    bikeType,
    passed,
    score,
    grade,
    violations,
    metrics,
    summary,
  };
}
