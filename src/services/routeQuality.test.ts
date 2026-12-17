import { describe, expect, it } from 'vitest';
import {
  analyzeRouteCivilization,
  analyzeRouteSmoothness,
  classifySurfaceTag,
  computeSurfaceMetrics,
  evaluateRouteQuality,
  ROUTE_QUALITY_CRITERIA,
} from './routeQuality';
import type { SurfaceBreakdown } from '../types';

function makeSurfaces(pct: Partial<Record<keyof SurfaceBreakdown, number>>): SurfaceBreakdown {
  // 100 km total = 100,000 m so 1% === 1,000 m
  return {
    asphalt: (pct.asphalt ?? 0) * 1000,
    paved: (pct.paved ?? 0) * 1000,
    gravel: (pct.gravel ?? 0) * 1000,
    unpaved: (pct.unpaved ?? 0) * 1000,
    cobbles: (pct.cobbles ?? 0) * 1000,
    other: (pct.other ?? 0) * 1000,
  };
}

describe('classifySurfaceTag', () => {
  it('classifies explicit OSM surface tags accurately', () => {
    expect(classifySurfaceTag('highway=secondary surface=asphalt')).toBe('asphalt');
    expect(classifySurfaceTag('highway=cycleway surface=concrete')).toBe('paved');
    expect(classifySurfaceTag('highway=track surface=fine_gravel')).toBe('gravel');
    expect(classifySurfaceTag('highway=track surface=compacted')).toBe('gravel');
    expect(classifySurfaceTag('highway=path surface=dirt')).toBe('unpaved');
    expect(classifySurfaceTag('highway=residential surface=sett')).toBe('cobbles');
  });

  it('infers surface from tracktype and highway when surface tag is omitted', () => {
    expect(classifySurfaceTag('highway=track tracktype=grade1')).toBe('paved');
    expect(classifySurfaceTag('highway=track tracktype=grade2')).toBe('gravel');
    expect(classifySurfaceTag('highway=track tracktype=grade3')).toBe('unpaved');
    expect(classifySurfaceTag('highway=track')).toBe('gravel');
    expect(classifySurfaceTag('highway=path')).toBe('unpaved');
    expect(classifySurfaceTag('highway=tertiary')).toBe('asphalt');
    expect(classifySurfaceTag('highway=cycleway')).toBe('paved');
    expect(classifySurfaceTag('bridge=yes')).toBe('other');
  });
});

describe('evaluateRouteQuality — strict 4-category criteria', () => {
  it('defines explicit criteria for all four bike categories', () => {
    expect(Object.keys(ROUTE_QUALITY_CRITERIA).sort()).toEqual([
      'asphalt_tour',
      'gravel',
      'mtb',
      'race',
    ]);
  });

  describe('race (Road / Race Bike)', () => {
    it('passes a clean 98% asphalt / 2% paved route with grade A', () => {
      const report = evaluateRouteQuality(makeSurfaces({ asphalt: 98, paved: 2 }), 'race');
      expect(report.passed).toBe(true);
      expect(report.grade).toBe('A');
      expect(report.violations).toHaveLength(0);
      expect(report.score).toBeGreaterThanOrEqual(95);
    });

    it('passes at the upper gravel boundary (2.0% gravel, 98% asphalt)', () => {
      const report = evaluateRouteQuality(makeSurfaces({ asphalt: 98, gravel: 2.0 }), 'race');
      expect(report.passed).toBe(true);
      expect(report.violations).toHaveLength(0);
    });

    it('rejects a race route with 8.5% gravel as failing strict criteria', () => {
      const report = evaluateRouteQuality(
        makeSurfaces({ asphalt: 89.5, paved: 2.0, gravel: 8.5 }),
        'race'
      );
      expect(report.passed).toBe(false);
      expect(report.violations.some((v) => v.includes('Gravel'))).toBe(true);
      expect(report.violations.some((v) => v.includes('Smooth paved'))).toBe(true);
      expect(report.score).toBeLessThan(60);
    });

    it('rejects race routes with excessive unpaved dirt (>0.5%)', () => {
      const report = evaluateRouteQuality(
        makeSurfaces({ asphalt: 98, unpaved: 2.0 }),
        'race'
      );
      expect(report.passed).toBe(false);
      expect(report.violations.some((v) => v.includes('Unpaved'))).toBe(true);
    });
  });

  describe('asphalt_tour (Asphalt Touring)', () => {
    it('passes a 94% smooth paved / 5% fine gravel touring route', () => {
      const report = evaluateRouteQuality(
        makeSurfaces({ asphalt: 88, paved: 6, gravel: 5, cobbles: 1 }),
        'asphalt_tour'
      );
      expect(report.passed).toBe(true);
      expect(report.violations).toHaveLength(0);
      expect(['A', 'B']).toContain(report.grade);
    });

    it('fails when gravel exceeds 6% or smooth paved drops below 90%', () => {
      const report = evaluateRouteQuality(
        makeSurfaces({ asphalt: 80, paved: 5, gravel: 12, unpaved: 3 }),
        'asphalt_tour'
      );
      expect(report.passed).toBe(false);
      expect(report.violations.length).toBeGreaterThanOrEqual(2);
    });
  });

  describe('gravel (Gravel Bike)', () => {
    it('passes a balanced 45% asphalt / 40% gravel / 15% unpaved route with grade A', () => {
      const report = evaluateRouteQuality(
        makeSurfaces({ asphalt: 45, gravel: 40, unpaved: 15 }),
        'gravel'
      );
      expect(report.passed).toBe(true);
      expect(report.grade).toBe('A');
      expect(report.violations).toHaveLength(0);
    });

    it('fails a 95% asphalt road route because it lacks gravel/off-road character', () => {
      const report = evaluateRouteQuality(
        makeSurfaces({ asphalt: 95, paved: 3, gravel: 2 }),
        'gravel'
      );
      expect(report.passed).toBe(false);
      expect(report.violations.some((v) => v.includes('Off-road'))).toBe(true);
      expect(report.violations.some((v) => v.includes('Asphalt'))).toBe(true);
    });

    it('fails an excessively muddy/unpaved (>35% unpaved) route for gravel bikes', () => {
      const report = evaluateRouteQuality(
        makeSurfaces({ asphalt: 30, gravel: 25, unpaved: 45 }),
        'gravel'
      );
      expect(report.passed).toBe(false);
      expect(report.violations.some((v) => v.includes('Unpaved'))).toBe(true);
    });
  });

  describe('mtb (Mountain Bike)', () => {
    it('passes a trail-heavy 35% asphalt / 35% gravel / 30% unpaved route with grade A', () => {
      const report = evaluateRouteQuality(
        makeSurfaces({ asphalt: 35, gravel: 35, unpaved: 30 }),
        'mtb'
      );
      expect(report.passed).toBe(true);
      expect(report.grade).toBe('A');
      expect(report.violations).toHaveLength(0);
    });

    it('fails an 80% asphalt road route for MTB', () => {
      const report = evaluateRouteQuality(
        makeSurfaces({ asphalt: 80, paved: 10, gravel: 8, unpaved: 2 }),
        'mtb'
      );
      expect(report.passed).toBe(false);
      expect(report.violations.some((v) => v.includes('Off-road'))).toBe(true);
      expect(report.violations.some((v) => v.includes('Unpaved trails'))).toBe(true);
      expect(report.violations.some((v) => v.includes('Asphalt'))).toBe(true);
    });
  });

  it('computes consistent surface percentages in computeSurfaceMetrics', () => {
    const metrics = computeSurfaceMetrics(makeSurfaces({ asphalt: 70, paved: 20, gravel: 10 }));
    expect(metrics.totalM).toBe(100000);
    expect(metrics.smoothPct).toBe(90);
    expect(metrics.offroadPct).toBe(10);
  });

  it('scores scenic rural cycling roads far higher than urban traffic-light routes', () => {
    const scenicMsgs = [
      ['Longitude', 'Latitude', 'Distance', 'WayTags', 'NodeTags'],
      ['9.18', '48.86', '12000', 'highway=track surface=asphalt tracktype=grade1 route_bicycle_rcn=yes', ''],
      ['9.22', '48.92', '8000', 'highway=unclassified surface=asphalt', ''],
    ];
    const urbanMsgs = [
      ['Longitude', 'Latitude', 'Distance', 'WayTags', 'NodeTags'],
      ['9.18', '48.86', '7000', 'highway=residential surface=asphalt maxspeed=30', 'highway=traffic_signals'],
      ['9.19', '48.88', '7000', 'highway=primary surface=asphalt estimated_traffic_class=6', 'highway=crossing crossing=traffic_signals'],
      ['9.20', '48.89', '6000', 'highway=residential surface=asphalt', 'highway=traffic_signals'],
    ];

    const scenic = analyzeRouteCivilization(scenicMsgs)!;
    const urban = analyzeRouteCivilization(urbanMsgs)!;

    expect(scenic.urbanPct).toBe(0);
    expect(scenic.trafficSignals).toBe(0);
    expect(scenic.scenicRuralPct).toBe(100);
    expect(scenic.scenicScore).toBeGreaterThanOrEqual(90);

    expect(urban.urbanPct).toBe(65);
    expect(urban.highTrafficPct).toBe(35);
    expect(urban.trafficSignals).toBe(3);
    expect(urban.scenicScore).toBeLessThan(40);
    expect(scenic.scenicScore).toBeGreaterThan(urban.scenicScore + 50);
  });

  it('scores a straight flowing corridor far smoother than a zig-zag track with frequent turns', () => {
    // 5 km straight line north (~0.045 deg lat in 50 steps of ~100 m)
    const straightCoords: [number, number, number][] = [];
    const straightCum: number[] = [];
    for (let i = 0; i <= 50; i++) {
      straightCoords.push([9.18, 48.86 + i * 0.0009, 250]);
      straightCum.push(i * 0.1);
    }

    // 5 km zig-zag alternating E/N every ~200 m (90-degree turns)
    const zigCoords: [number, number, number][] = [];
    const zigCum: number[] = [];
    let lat = 48.86;
    let lon = 9.18;
    for (let i = 0; i <= 25; i++) {
      zigCoords.push([lon, lat, 250]);
      zigCum.push(i * 0.2);
      if (i % 2 === 0) lon += 0.0027;
      else lat += 0.0018;
    }

    const smoothRes = analyzeRouteSmoothness(straightCoords, straightCum, [
      ['Distance', 'TurnCost'],
      ['5000', '40'],
    ])!;
    const zigRes = analyzeRouteSmoothness(zigCoords, zigCum, [
      ['Distance', 'TurnCost'],
      ['5000', '2200'],
    ])!;

    expect(smoothRes.sharpTurns).toBe(0);
    expect(smoothRes.smoothnessScore).toBeGreaterThanOrEqual(95);
    expect(zigRes.sharpTurns).toBeGreaterThanOrEqual(15);
    expect(zigRes.smoothnessScore).toBeLessThan(55);
  });
});
