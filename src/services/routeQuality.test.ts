import { describe, expect, it } from 'vitest';
import {
  analyzeRouteCivilization,
  analyzeRouteFerries,
  analyzeRouteGeometry,
  analyzeRouteSmoothness,
  classifySurfaceTag,
  computeCompositeRouteScore,
  computeSurfaceMetrics,
  evaluateRouteQuality,
  hasExplicitSurfaceTag,
  ROUTE_QUALITY_CRITERIA,
  shouldAcceptFallbackRoute,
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

  it('infers missing surface tags conservatively using smoothness + tracktype + highway', () => {
    expect(hasExplicitSurfaceTag('highway=secondary surface=asphalt')).toBe(true);
    expect(hasExplicitSurfaceTag('highway=unclassified smoothness=bad')).toBe(false);

    expect(classifySurfaceTag('highway=secondary surface=chipseal')).toBe('asphalt');
    expect(classifySurfaceTag('highway=secondary surface=tarmac')).toBe('asphalt');
    expect(classifySurfaceTag('highway=unclassified smoothness=bad')).toBe('gravel');
    expect(classifySurfaceTag('highway=track smoothness=excellent')).toBe('paved');
    expect(classifySurfaceTag('highway=track tracktype=grade1 smoothness=intermediate')).toBe(
      'gravel'
    );
    expect(classifySurfaceTag('highway=service smoothness=horrible')).toBe('unpaved');
  });

  it('distinguishes clean open loops from out-and-back lollipops and counts steep ramps in analyzeRouteGeometry', () => {
    // 1. Clean ~12 km square/circle loop (radius ~2 km, 80 points)
    const circleCoords: [number, number, number][] = [];
    const circleCum: number[] = [0];
    const radiusDegLat = 0.018;
    const radiusDegLon = 0.027;
    const steps = 80;
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * 2 * Math.PI;
      const lat = 48.86 + Math.sin(a) * radiusDegLat;
      const lon = 9.18 + Math.cos(a) * radiusDegLon;
      circleCoords.push([lon, lat, 300]);
      if (i > 0) {
        const dx = (lon - circleCoords[i - 1][0]) * 73.2;
        const dy = (lat - circleCoords[i - 1][1]) * 111.3;
        circleCum.push(circleCum[i - 1] + Math.hypot(dx, dy));
      }
    }
    const cleanGeom = analyzeRouteGeometry(circleCoords, circleCum)!;
    expect(cleanGeom.overlapPct).toBeLessThan(5);
    expect(cleanGeom.uTurnCount).toBe(0);
    expect(cleanGeom.longSpurCount).toBe(0);
    expect(cleanGeom.circularity).toBeGreaterThan(0.6);
    expect(cleanGeom.geometryScore).toBeGreaterThanOrEqual(90);

    // 2. Pure 10 km out-and-back (5 km north, 180° U-turn, 5 km back south) with a 10% steep ramp
    const outBackCoords: [number, number, number][] = [];
    const outBackCum: number[] = [0];
    const halfSteps = 50; // 100 m each = 5 km each way
    for (let i = 0; i <= halfSteps; i++) {
      const ele = i >= 10 && i <= 15 ? 300 + (i - 10) * 10 : 300; // 10% ramp over 500 m
      outBackCoords.push([9.18, 48.86 + i * 0.0009, ele]);
      if (i > 0) outBackCum.push(outBackCum[i - 1] + 0.1);
    }
    for (let i = halfSteps - 1; i >= 0; i--) {
      outBackCoords.push([9.18005, 48.86 + i * 0.0009, 300]);
      outBackCum.push(outBackCum[outBackCum.length - 1] + 0.1);
    }
    const badGeom = analyzeRouteGeometry(outBackCoords, outBackCum)!;
    expect(badGeom.overlapPct).toBeGreaterThan(75);
    expect(badGeom.uTurnCount).toBeGreaterThanOrEqual(1);
    expect(badGeom.longSpurCount).toBeGreaterThanOrEqual(1);
    expect(badGeom.circularity).toBeLessThan(0.05);
    expect(badGeom.steepRampCount).toBeGreaterThanOrEqual(1);
    expect(badGeom.geometryScore).toBeLessThan(20);

    // High overlap fails quality gate even on 100% asphalt
    const overlapReport = evaluateRouteQuality(
      makeSurfaces({ asphalt: 100 }),
      'race',
      undefined,
      undefined,
      badGeom
    );
    expect(overlapReport.passed).toBe(false);
    expect(overlapReport.violations.some((v) => v.includes('overlap'))).toBe(true);
  });

  it('penalizes high traffic moderately on road profiles and rejects harmful fallback trade-offs', () => {
    const cleanPaved = makeSurfaces({ asphalt: 98, gravel: 2 });
    const slightOffroad = makeSurfaces({ asphalt: 96.5, gravel: 3.5 });

    const primaryLowTraffic = evaluateRouteQuality(
      slightOffroad,
      'race',
      {
        urbanPct: 12,
        highTrafficPct: 6,
        scenicRuralPct: 70,
        trafficSignals: 2,
        signalsPer10Km: 0.5,
        scenicScore: 90,
      },
      { sharpTurns: 25, turnsPer10Km: 6.2, turnCostPerKm: 50, smoothnessScore: 95 },
      {
        overlapPct: 2,
        uTurnCount: 0,
        longSpurCount: 0,
        circularity: 0.45,
        steepRampCount: 2,
        geometryScore: 100,
      }
    );

    const fallbackHighway = evaluateRouteQuality(
      cleanPaved,
      'race',
      {
        urbanPct: 28,
        highTrafficPct: 35,
        scenicRuralPct: 20,
        trafficSignals: 16,
        signalsPer10Km: 4.0,
        scenicScore: 30,
      },
      { sharpTurns: 30, turnsPer10Km: 7.5, turnCostPerKm: 60, smoothnessScore: 92 },
      {
        overlapPct: 4,
        uTurnCount: 0,
        longSpurCount: 0,
        circularity: 0.42,
        steepRampCount: 2,
        geometryScore: 100,
      }
    );

    // 35% high traffic honestly drops below Grade A
    expect(fallbackHighway.grade).not.toBe('A');

    // Fallback guard rejects trading 1.5% gravel for +29% highway traffic
    expect(
      shouldAcceptFallbackRoute({
        primary: { quality: primaryLowTraffic, distKm: 40, ascentM: 400 },
        fallback: { quality: fallbackHighway, distKm: 40, ascentM: 400 },
        targetDistKm: 40,
        elevationPref: 'hilly',
        bikeType: 'race',
      })
    ).toBe(false);

    // Composite score prefers low-overlap hilly route over heavy-overlap route
    const lowOvScore = computeCompositeRouteScore({
      quality: primaryLowTraffic,
      distKm: 40,
      targetDistKm: 40,
      ascentM: 500,
      elevationPref: 'hilly',
      bikeType: 'race',
    });
    expect(lowOvScore).toBeGreaterThan(100);
  });

  it('strongly separates flat vs hilly candidates in computeCompositeRouteScore', () => {
    const baseCiv = {
      urbanPct: 12,
      highTrafficPct: 5,
      scenicRuralPct: 75,
      trafficSignals: 2,
      signalsPer10Km: 0.5,
      scenicScore: 90,
    };
    const baseSmooth = {
      sharpTurns: 30,
      turnsPer10Km: 7.5,
      turnCostPerKm: 55,
      smoothnessScore: 92,
    };

    const flatValleyQuality = evaluateRouteQuality(
      makeSurfaces({ asphalt: 50, gravel: 40, unpaved: 10 }),
      'gravel',
      baseCiv,
      baseSmooth,
      {
        overlapPct: 10,
        uTurnCount: 1,
        longSpurCount: 0,
        circularity: 0.25,
        steepRampCount: 1,
        geometryScore: 86,
      }
    );

    const mountainWallQuality = evaluateRouteQuality(
      makeSurfaces({ asphalt: 50, gravel: 40, unpaved: 10 }),
      'gravel',
      baseCiv,
      baseSmooth,
      {
        overlapPct: 2,
        uTurnCount: 0,
        longSpurCount: 0,
        circularity: 0.55,
        steepRampCount: 45,
        geometryScore: 100,
      }
    );

    // For FLAT preference: true flat valley (4 m/km, 1 ramp) must decisively beat steep mountain wall (30 m/km, 45 ramps)
    const flatValleyScoreForFlat = computeCompositeRouteScore({
      quality: flatValleyQuality,
      distKm: 80,
      targetDistKm: 80,
      ascentM: 320, // 4 m/km
      elevationPref: 'flat',
      bikeType: 'gravel',
    });
    const mountainScoreForFlat = computeCompositeRouteScore({
      quality: mountainWallQuality,
      distKm: 80,
      targetDistKm: 80,
      ascentM: 2400, // 30 m/km
      elevationPref: 'flat',
      bikeType: 'gravel',
    });
    expect(flatValleyScoreForFlat).toBeGreaterThan(mountainScoreForFlat + 80);

    // For HILLY preference: climbing route (18 m/km) must clearly beat a flat plain (3 m/km) even with slightly higher overlap
    const flatPlainQuality = evaluateRouteQuality(
      makeSurfaces({ asphalt: 98, paved: 2 }),
      'race',
      baseCiv,
      baseSmooth,
      {
        overlapPct: 1,
        uTurnCount: 0,
        longSpurCount: 0,
        circularity: 0.55,
        steepRampCount: 0,
        geometryScore: 100,
      }
    );
    const hillyMountainQuality = evaluateRouteQuality(
      makeSurfaces({ asphalt: 98, paved: 2 }),
      'race',
      baseCiv,
      baseSmooth,
      {
        overlapPct: 7,
        uTurnCount: 0,
        longSpurCount: 0,
        circularity: 0.4,
        steepRampCount: 8,
        geometryScore: 95,
      }
    );

    const flatPlainScoreForHilly = computeCompositeRouteScore({
      quality: flatPlainQuality,
      distKm: 40,
      targetDistKm: 40,
      ascentM: 120, // 3 m/km
      elevationPref: 'hilly',
      bikeType: 'race',
    });
    const hillyScoreForHilly = computeCompositeRouteScore({
      quality: hillyMountainQuality,
      distKm: 40,
      targetDistKm: 40,
      ascentM: 720, // 18 m/km
      elevationPref: 'hilly',
      bikeType: 'race',
    });
    expect(hillyScoreForHilly).toBeGreaterThan(flatPlainScoreForHilly + 40);
  });

  it('enforces hard distance priority so an on-target 35 km route decisively beats a 58 km hilly outlier', () => {
    const cleanCiv = {
      urbanPct: 20,
      highTrafficPct: 8,
      scenicRuralPct: 60,
      trafficSignals: 8,
      signalsPer10Km: 2.2,
      outerSignalsPer10Km: 1.8,
      scenicScore: 82,
    };
    const cleanSmooth = {
      sharpTurns: 20,
      turnsPer10Km: 5.5,
      turnCostPerKm: 45,
      smoothnessScore: 95,
    };
    const cleanGeom = {
      overlapPct: 2,
      uTurnCount: 0,
      longSpurCount: 0,
      circularity: 0.45,
      steepRampCount: 6,
      geometryScore: 100,
    };

    const onTarget35 = evaluateRouteQuality(
      makeSurfaces({ asphalt: 97, paved: 2, gravel: 1 }),
      'race',
      cleanCiv,
      cleanSmooth,
      cleanGeom
    );
    const outlier58 = evaluateRouteQuality(
      makeSurfaces({ asphalt: 99, paved: 1 }),
      'race',
      { ...cleanCiv, scenicScore: 92 },
      cleanSmooth,
      cleanGeom
    );

    const score35 = computeCompositeRouteScore({
      quality: onTarget35,
      distKm: 35.5,
      targetDistKm: 35,
      ascentM: 310, // 8.7 m/km
      elevationPref: 'hilly',
      bikeType: 'race',
    });
    const score58 = computeCompositeRouteScore({
      quality: outlier58,
      distKm: 58.0,
      targetDistKm: 35,
      ascentM: 840, // 14.5 m/km (much hillier, but +65% too long!)
      elevationPref: 'hilly',
      bikeType: 'race',
    });

    expect(score35).toBeGreaterThan(score58 + 150);
  });

  it('rewards quiet low-signal flowing corridors over high-signal zig-zag city routes without failing short rides', () => {
    // Verify outerSignalsPer10Km separates urban exit from rural core
    const msgs = [
      ['Longitude', 'Latitude', 'Distance', 'WayTags', 'NodeTags'],
      ['9.18', '48.86', '800', 'highway=residential surface=asphalt', 'highway=traffic_signals'],
      ['9.19', '48.87', '500', 'highway=residential surface=asphalt', 'highway=traffic_signals'],
      ['9.21', '48.89', '15000', 'highway=track surface=asphalt tracktype=grade1', ''],
      ['9.22', '48.90', '2000', 'highway=unclassified surface=asphalt', 'highway=traffic_signals'],
      ['9.18', '48.86', '1000', 'highway=residential surface=asphalt', 'highway=traffic_signals'],
    ];
    const civ = analyzeRouteCivilization(msgs)!;
    expect(civ.trafficSignals).toBe(4);
    expect(civ.outerSignalsPer10Km!).toBeLessThan(civ.signalsPer10Km);

    const quietFlow = evaluateRouteQuality(
      makeSurfaces({ asphalt: 99, paved: 1 }),
      'asphalt_tour',
      {
        urbanPct: 20,
        highTrafficPct: 4,
        scenicRuralPct: 68,
        trafficSignals: 6,
        signalsPer10Km: 2.0,
        outerSignalsPer10Km: 1.5,
        scenicScore: 86,
      },
      { sharpTurns: 15, turnsPer10Km: 5.0, turnCostPerKm: 40, smoothnessScore: 96 },
      { overlapPct: 2, uTurnCount: 0, longSpurCount: 0, circularity: 0.4, steepRampCount: 1, geometryScore: 100 }
    );
    const busyUrban = evaluateRouteQuality(
      makeSurfaces({ asphalt: 99, paved: 1 }),
      'asphalt_tour',
      {
        urbanPct: 30,
        highTrafficPct: 16,
        scenicRuralPct: 30,
        trafficSignals: 45,
        signalsPer10Km: 15.0,
        outerSignalsPer10Km: 14.0,
        scenicScore: 40,
      },
      { sharpTurns: 54, turnsPer10Km: 18.0, turnCostPerKm: 150, smoothnessScore: 62 },
      { overlapPct: 2, uTurnCount: 0, longSpurCount: 0, circularity: 0.4, steepRampCount: 1, geometryScore: 100 }
    );

    // Short urban-edge ride still passes surface quality gate (no artificial fail)
    expect(busyUrban.passed).toBe(true);
    const quietScore = computeCompositeRouteScore({
      quality: quietFlow,
      distKm: 30,
      targetDistKm: 30,
      ascentM: 180,
      elevationPref: 'flat',
      bikeType: 'asphalt_tour',
    });
    const busyScore = computeCompositeRouteScore({
      quality: busyUrban,
      distKm: 30,
      targetDistKm: 30,
      ascentM: 180,
      elevationPref: 'flat',
      bikeType: 'asphalt_tour',
    });
    expect(quietScore).toBeGreaterThan(busyScore + 35);
  });

  it('distinguishes monotonic mountain switchbacks from uphill dead-end spur U-turns and separates short parallel banks from sustained parallel out-and-backs', () => {
    // 1. Monotonic climbing switchback (300 -> 308 -> 316 m over 200 m, 180° hairpin): NOT a bad U-turn
    const switchbackCoords: [number, number, number][] = [];
    const switchbackCum: number[] = [0];
    for (let i = 0; i <= 10; i++) {
      // Go east 500 m climbing 4 m per 50 m step
      switchbackCoords.push([9.18 + i * 0.00068, 48.86, 260 + i * 4]);
      if (i > 0) switchbackCum.push(switchbackCum[i - 1] + 0.05);
    }
    for (let i = 1; i <= 10; i++) {
      // Hairpin turn west (shifted 35 m north) CONTINUING to climb 4 m per 50 m step
      switchbackCoords.push([9.18 + (10 - i) * 0.00068, 48.86032, 300 + i * 4]);
      switchbackCum.push(switchbackCum[switchbackCum.length - 1] + 0.05);
    }
    const switchbackGeom = analyzeRouteGeometry(switchbackCoords, switchbackCum)!;
    expect(switchbackGeom.uTurnCount).toBe(0);
    // 0.5 km parallel section (< 1.5 km sustained threshold) at 35 m separation is NOT falsely flagged as overlap
    expect(switchbackGeom.parallelCorridorPct).toBe(0);
    expect(switchbackGeom.overlapPct).toBe(0);

    // 2. Uphill dead-end spur (climbs 1 km to 360 m at tip then reverses straight back DOWN to 280 m): MUST be counted as U-turn!
    const deadEndHillCoords: [number, number, number][] = [];
    const deadEndHillCum: number[] = [0];
    for (let i = 0; i <= 20; i++) {
      deadEndHillCoords.push([9.18 + i * 0.00068, 48.86, 280 + i * 4]);
      if (i > 0) deadEndHillCum.push(deadEndHillCum[i - 1] + 0.05);
    }
    for (let i = 1; i <= 20; i++) {
      deadEndHillCoords.push([9.18 + (20 - i) * 0.00068, 48.86005, 360 - i * 4]);
      deadEndHillCum.push(deadEndHillCum[deadEndHillCum.length - 1] + 0.05);
    }
    const deadEndGeom = analyzeRouteGeometry(deadEndHillCoords, deadEndHillCum)!;
    expect(deadEndGeom.uTurnCount).toBeGreaterThanOrEqual(1);
    expect(deadEndGeom.overlapPct).toBeGreaterThan(50);

    // 3. Sustained >= 2 km parallel counter-flow at 30 m separation IS detected in parallelCorridorPct & overlapPct
    const sustainedCoords: [number, number, number][] = [];
    const sustainedCum: number[] = [0];
    for (let i = 0; i <= 50; i++) {
      sustainedCoords.push([9.18 + i * 0.00068, 48.86, 250]);
      if (i > 0) sustainedCum.push(sustainedCum[i - 1] + 0.05);
    }
    for (let i = 1; i <= 50; i++) {
      // Return parallel 30 m north (~0.00027 deg lat) for 2.5 km
      sustainedCoords.push([9.18 + (50 - i) * 0.00068, 48.86027, 250]);
      sustainedCum.push(sustainedCum[sustainedCum.length - 1] + 0.05);
    }
    const sustainedGeom = analyzeRouteGeometry(sustainedCoords, sustainedCum)!;
    expect(sustainedGeom.parallelCorridorPct!).toBeGreaterThan(70);
    expect(sustainedGeom.overlapPct).toBeGreaterThan(35);
  });

  it('detects route=ferry segments, penalizes when avoidFerries is enabled, stays neutral when disabled, and protects fallback swaps', () => {
    const messagesWithFerries = [
      ['Longitude', 'Latitude', 'Distance', 'WayTags', 'NodeTags'],
      ['9.18', '48.86', '5000', 'highway=secondary surface=asphalt', ''],
      ['9.19', '48.87', '450', 'route=ferry motor_vehicle=yes', ''],
      ['9.20', '48.87', '350', 'route=ferry bicycle=yes', ''],
      ['9.21', '48.88', '4000', 'highway=tertiary surface=asphalt', ''],
      ['9.22', '48.89', '600', 'route=ferry', ''],
      ['9.23', '48.90', '3000', 'highway=unclassified surface=asphalt', ''],
    ];

    const ferry = analyzeRouteFerries(messagesWithFerries);
    expect(ferry.hasFerry).toBe(true);
    expect(ferry.ferryCount).toBe(2); // two contiguous rows merge into crossing #1, plus crossing #2
    expect(ferry.ferryDistanceKm).toBe(1.4);

    const noFerry = analyzeRouteFerries([
      ['Longitude', 'Latitude', 'Distance', 'WayTags', 'NodeTags'],
      ['9.18', '48.86', '8000', 'highway=secondary surface=asphalt', ''],
    ]);
    expect(noFerry).toEqual({ hasFerry: false, ferryCount: 0, ferryDistanceKm: 0 });

    const cleanSurfaces = makeSurfaces({ asphalt: 98, paved: 2 });
    const ferryQualityAvoid = evaluateRouteQuality(
      cleanSurfaces,
      'race',
      undefined,
      undefined,
      undefined,
      0,
      ferry,
      true
    );
    expect(ferryQualityAvoid.passed).toBe(false);
    expect(ferryQualityAvoid.violations.some((v) => /ferry crossing/i.test(v))).toBe(true);
    expect(ferryQualityAvoid.ferry).toEqual(ferry);

    const ferryQualityAllowed = evaluateRouteQuality(
      cleanSurfaces,
      'race',
      undefined,
      undefined,
      undefined,
      0,
      ferry,
      false
    );
    expect(ferryQualityAllowed.passed).toBe(true);
    expect(ferryQualityAllowed.violations).toHaveLength(0);

    const cleanQuality = evaluateRouteQuality(
      cleanSurfaces,
      'race',
      undefined,
      undefined,
      undefined,
      0,
      noFerry,
      true
    );

    const scoreClean = computeCompositeRouteScore({
      quality: cleanQuality,
      distKm: 40,
      targetDistKm: 40,
      ascentM: 300,
      elevationPref: 'rolling',
      bikeType: 'race',
      avoidFerries: true,
    });
    const scoreFerryAvoid = computeCompositeRouteScore({
      quality: ferryQualityAvoid,
      distKm: 40,
      targetDistKm: 40,
      ascentM: 300,
      elevationPref: 'rolling',
      bikeType: 'race',
      avoidFerries: true,
    });
    const scoreFerryAllowed = computeCompositeRouteScore({
      quality: ferryQualityAllowed,
      distKm: 40,
      targetDistKm: 40,
      ascentM: 300,
      elevationPref: 'rolling',
      bikeType: 'race',
      avoidFerries: false,
    });

    expect(scoreClean).toBeGreaterThan(scoreFerryAvoid + 120);
    expect(scoreFerryAllowed).toBeCloseTo(scoreClean, 5);

    // Fallback guard: NEVER trade ferry-free primary for a fallback containing a ferry when avoidFerries=true
    const worseSurfaceNoFerry = evaluateRouteQuality(
      makeSurfaces({ asphalt: 88, gravel: 12 }),
      'race',
      undefined,
      undefined,
      undefined,
      0,
      noFerry,
      true
    );
    expect(
      shouldAcceptFallbackRoute({
        primary: { quality: worseSurfaceNoFerry, distKm: 40, ascentM: 300 },
        fallback: { quality: ferryQualityAvoid, distKm: 40, ascentM: 300 },
        targetDistKm: 40,
        elevationPref: 'rolling',
        bikeType: 'race',
        avoidFerries: true,
      })
    ).toBe(false);

    // Fallback guard: DOES accept ferry-free fallback when primary contained a ferry
    expect(
      shouldAcceptFallbackRoute({
        primary: { quality: ferryQualityAvoid, distKm: 40, ascentM: 300 },
        fallback: { quality: cleanQuality, distKm: 41, ascentM: 310 },
        targetDistKm: 40,
        elevationPref: 'rolling',
        bikeType: 'race',
        avoidFerries: true,
      })
    ).toBe(true);
  });

  it('approves forest/gravel/footway routes in running mode while penalizing high-traffic roads, U-turns, overlap, and ferries', () => {
    const trailSurfaces = makeSurfaces({ asphalt: 20, gravel: 50, unpaved: 30 });
    const trailMessages = [
      ['Longitude', 'Latitude', 'Distance', 'WayTags', 'NodeTags'],
      ['9.18', '48.86', '3000', 'highway=footway surface=compacted', ''],
      ['9.19', '48.87', '4000', 'highway=track surface=gravel tracktype=grade2', ''],
      ['9.20', '48.88', '3000', 'highway=path surface=ground', ''],
    ];

    // Same route fails race bike quality strictly, yet passes running mode with Grade A!
    const raceReport = evaluateRouteQuality(trailSurfaces, 'race');
    expect(raceReport.passed).toBe(false);

    const runCiv = analyzeRouteCivilization(trailMessages, 'running');
    expect(runCiv?.highTrafficPct).toBe(0);
    expect(runCiv?.scenicRuralPct).toBe(100);

    const cleanGeom = {
      overlapPct: 4,
      uTurnCount: 0,
      longSpurCount: 0,
      circularity: 0.72,
      steepRampCount: 0,
      geometryScore: 98,
    };
    const runReport = evaluateRouteQuality(
      trailSurfaces,
      'race',
      runCiv,
      undefined,
      cleanGeom,
      0,
      { hasFerry: false, ferryCount: 0, ferryDistanceKm: 0 },
      true,
      'running'
    );
    expect(runReport.activityMode).toBe('running');
    expect(runReport.passed).toBe(true);
    expect(runReport.grade).toBe('A');
    expect(runReport.violations).toHaveLength(0);

    // Secondary road WITHOUT sidewalk counts as high-traffic in running mode, WITH sidewalk does not
    const roadMessages = [
      ['Longitude', 'Latitude', 'Distance', 'WayTags', 'NodeTags'],
      ['9.18', '48.86', '2500', 'highway=secondary surface=asphalt', ''],
      ['9.19', '48.87', '2500', 'highway=secondary sidewalk=both surface=asphalt', ''],
      ['9.20', '48.88', '5000', 'highway=residential surface=asphalt', ''],
    ];
    const roadCiv = analyzeRouteCivilization(roadMessages, 'running');
    expect(roadCiv?.highTrafficPct).toBe(25);

    const badRunReport = evaluateRouteQuality(
      makeSurfaces({ asphalt: 100 }),
      'race',
      roadCiv,
      undefined,
      {
        overlapPct: 32,
        uTurnCount: 2,
        longSpurCount: 1,
        circularity: 0.1,
        steepRampCount: 0,
        geometryScore: 40,
      },
      0,
      { hasFerry: true, ferryCount: 1, ferryDistanceKm: 0.4 },
      true,
      'running'
    );
    expect(badRunReport.passed).toBe(false);
    expect(badRunReport.grade).toBe('D');
    expect(badRunReport.violations.some((v) => /high-traffic/i.test(v))).toBe(true);
    expect(badRunReport.violations.some((v) => /overlap/i.test(v))).toBe(true);
    expect(badRunReport.violations.some((v) => /u-turn/i.test(v))).toBe(true);
    expect(badRunReport.violations.some((v) => /spur/i.test(v))).toBe(true);
    expect(badRunReport.violations.some((v) => /ferry/i.test(v))).toBe(true);
  });
});
