import { describe, expect, it } from 'vitest';
import {
  buildClimbZoomRange,
  computeRangeStats,
  computeSmoothedGradients,
  countSteepRampsFromGrades,
  detectClimbs,
  formatGradientPct,
  getGradientBand,
  GRADIENT_BANDS,
} from './elevationGradient';

describe('elevationGradient utility', () => {
  it('computes 0.0% gradient across a completely flat track', () => {
    const coords: [number, number, number][] = [];
    const cumDistKm: number[] = [];
    for (let i = 0; i <= 40; i++) {
      coords.push([9.0 + i * 0.0002, 48.0, 250]);
      cumDistKm.push(i * 0.02); // 800 m total
    }

    const profile = computeSmoothedGradients(coords, cumDistKm);
    expect(profile.hasValidElevation).toBe(true);
    expect(profile.maxGradePct).toBe(0);
    expect(profile.minGradePct).toBe(0);
    expect(profile.steepRampCount).toBe(0);
    expect(profile.gradesPct.every((g) => g === 0)).toBe(true);
  });

  it('accurately measures a steady 10% climb ramp and counts 1 steep ramp', () => {
    // 200 m flat -> 400 m steady 10% climb (+40 m) -> 200 m flat, 10 m spacing
    const coords: [number, number, number][] = [];
    const cumDistKm: number[] = [];
    for (let i = 0; i <= 80; i++) {
      const distM = i * 10;
      let ele = 200;
      if (distM > 200 && distM <= 600) {
        ele = 200 + (distM - 200) * 0.1;
      } else if (distM > 600) {
        ele = 240;
      }
      coords.push([9.0 + i * 0.0001, 48.0, ele]);
      cumDistKm.push(distM / 1000);
    }

    const profile = computeSmoothedGradients(coords, cumDistKm);
    expect(profile.hasValidElevation).toBe(true);
    // Midpoint of climb at index 40 (400 m) should be exact +10.0%
    expect(profile.gradesPct[40]).toBe(10);
    expect(profile.maxGradePct).toBeCloseTo(10, 1);
    expect(profile.steepRampCount).toBe(1);
    expect(getGradientBand(profile.gradesPct[40]).id).toBe('steep');
  });

  it('suppresses noisy single-point GPS/DEM elevation spikes on a flat track', () => {
    // 500 m flat road at 10 m point spacing with a +5 m single-point spike (raw +50%!)
    const coords: [number, number, number][] = [];
    const cumDistKm: number[] = [];
    for (let i = 0; i <= 50; i++) {
      const ele = i === 25 ? 205 : 200;
      coords.push([9.0 + i * 0.0001, 48.0, ele]);
      cumDistKm.push((i * 10) / 1000);
    }

    const profile = computeSmoothedGradients(coords, cumDistKm);
    expect(profile.maxGradePct).toBeLessThan(2.0);
    expect(profile.minGradePct).toBeGreaterThan(-2.0);
    expect(profile.steepRampCount).toBe(0);
  });

  it('handles steady descents with negative percentage values and calm flat/descent band', () => {
    // 500 m steady -6% downhill (-30 m), 10 m spacing
    const coords: [number, number, number][] = [];
    const cumDistKm: number[] = [];
    for (let i = 0; i <= 50; i++) {
      const distM = i * 10;
      coords.push([9.0 + i * 0.0001, 48.0, 300 - distM * 0.06]);
      cumDistKm.push(distM / 1000);
    }

    const profile = computeSmoothedGradients(coords, cumDistKm);
    expect(profile.gradesPct[25]).toBe(-6);
    expect(profile.minGradePct).toBe(-6);
    expect(formatGradientPct(profile.gradesPct[25])).toBe('-6.0%');
    expect(getGradientBand(profile.gradesPct[25]).id).toBe('flat');
    expect(profile.steepRampCount).toBe(0);
  });

  it('safely handles invalid/missing elevations, NaNs, empty, and ultra-short tracks', () => {
    // Empty & 1-point tracks
    const empty = computeSmoothedGradients([], []);
    expect(empty.hasValidElevation).toBe(false);
    expect(empty.gradesPct).toEqual([]);

    const single = computeSmoothedGradients([[9.0, 48.0, 250]], [0]);
    expect(single.hasValidElevation).toBe(false);
    expect(single.gradesPct).toEqual([0]);

    // Zero-distance & ultra-short (< 15 m) tracks
    const zeroDist = computeSmoothedGradients(
      [
        [9.0, 48.0, 250],
        [9.0, 48.0, 260],
      ],
      [0, 0]
    );
    expect(zeroDist.gradesPct).toEqual([0, 0]);
    expect(zeroDist.maxGradePct).toBe(0);

    const tiny = computeSmoothedGradients(
      [
        [9.0, 48.0, 250],
        [9.0001, 48.0, 255],
      ],
      [0, 0.008]
    );
    expect(tiny.gradesPct).toEqual([0, 0]);
    expect(tiny.maxGradePct).toBe(0);

    // All NaN elevations
    const allNaN = computeSmoothedGradients(
      [
        [9.0, 48.0, Number.NaN],
        [9.01, 48.0, Number.NaN],
      ],
      [0, 0.5]
    );
    expect(allNaN.hasValidElevation).toBe(false);
    expect(allNaN.gradesPct).toEqual([0, 0]);

    // Isolated NaN point is linearly interpolated instead of breaking output
    const isolatedNaN = computeSmoothedGradients(
      [
        [9.0, 48.0, 200],
        [9.002, 48.0, Number.NaN],
        [9.004, 48.0, 220],
      ],
      [0, 0.1, 0.2]
    );
    expect(isolatedNaN.hasValidElevation).toBe(true);
    expect(isolatedNaN.sanitizedElevations[1]).toBe(210);
    expect(isolatedNaN.gradesPct.every((g) => Number.isFinite(g))).toBe(true);
    expect(isolatedNaN.gradesPct[1]).toBe(10);
  });

  it('classifies gradient bands and formats signed percentages cleanly', () => {
    expect(GRADIENT_BANDS).toHaveLength(5);
    expect(getGradientBand(-5).id).toBe('flat');
    expect(getGradientBand(2.9).id).toBe('flat');
    expect(getGradientBand(3.0).id).toBe('easy');
    expect(getGradientBand(4.9).id).toBe('easy');
    expect(getGradientBand(5.0).id).toBe('moderate');
    expect(getGradientBand(7.9).id).toBe('moderate');
    expect(getGradientBand(8.0).id).toBe('steep');
    expect(getGradientBand(12.0).id).toBe('steep');
    expect(getGradientBand(12.1).id).toBe('very_steep');

    expect(formatGradientPct(6.44)).toBe('+6.4%');
    expect(formatGradientPct(-3.21)).toBe('-3.2%');
    expect(formatGradientPct(-0.02)).toBe('0.0%');
    expect(formatGradientPct(Number.NaN)).toBe('0.0%');

    expect(countSteepRampsFromGrades([2, 8.5, 9.2, 6.0, 8.1, 4.0, 8.4])).toBe(2);
  });
});

describe('detectClimbs, buildClimbZoomRange, and computeRangeStats', () => {
  function buildTrackFromProfile(
    totalKm: number,
    stepM: number,
    eleAtKm: (km: number) => number
  ): { coords: [number, number, number][]; cumDistKm: number[] } {
    const coords: [number, number, number][] = [];
    const cumDistKm: number[] = [];
    const steps = Math.round((totalKm * 1000) / stepM);
    for (let i = 0; i <= steps; i++) {
      const km = (i * stepM) / 1000;
      coords.push([9.0 + km * 0.01, 48.0, eleAtKm(km)]);
      cumDistKm.push(km);
    }
    return { coords, cumDistKm };
  }

  it('returns 0 climbs on flat tracks and noisy single-point spikes', () => {
    const flat = buildTrackFromProfile(5.0, 20, () => 250);
    expect(detectClimbs(flat.coords, flat.cumDistKm)).toEqual([]);

    // Noisy single-point +6 m spikes every 500 m on flat road -> 0 climbs
    const noisy = buildTrackFromProfile(4.0, 10, (km) =>
      Math.abs((km * 1000) % 500) < 5 ? 256 : 250
    );
    expect(detectClimbs(noisy.coords, noisy.cumDistKm)).toEqual([]);
  });

  it('detects a single notable climb and builds buffered zoom range & range stats', () => {
    // 1.0 km flat -> 1.2 km @ 6% (+72 m) -> 1.0 km flat
    const { coords, cumDistKm } = buildTrackFromProfile(3.2, 20, (km) => {
      if (km <= 1.0) return 200;
      if (km <= 2.2) return 200 + (km - 1.0) * 60;
      return 272;
    });

    const climbs = detectClimbs(coords, cumDistKm);
    expect(climbs).toHaveLength(1);
    expect(climbs[0].label).toBe('C1');
    expect(climbs[0].distKm).toBeGreaterThanOrEqual(1.0);
    expect(climbs[0].ascentM).toBeGreaterThanOrEqual(65);
    expect(climbs[0].avgGradePct).toBeCloseTo(6.0, 0);

    const zoom = buildClimbZoomRange(climbs[0], 3.2);
    expect(zoom.climbId).toBe('climb-1');
    expect(zoom.startKm).toBeLessThan(climbs[0].startKm);
    expect(zoom.endKm).toBeGreaterThan(climbs[0].endKm);

    const stats = computeRangeStats(coords, cumDistKm, zoom.startKm, zoom.endKm);
    expect(stats.ascentM).toBeGreaterThanOrEqual(65);
    expect(stats.maxGradePct).toBeCloseTo(6.0, 0);
  });

  it('merges a short flat shelf inside a climb into 1 climb while keeping 2 separate hills distinct', () => {
    // Single mountain with a 200 m flat shelf in the middle (0.7 km @ 6% -> 0.2 km flat -> 0.7 km @ 6%)
    const shelfTrack = buildTrackFromProfile(3.0, 20, (km) => {
      if (km <= 0.5) return 200;
      if (km <= 1.2) return 200 + (km - 0.5) * 60; // +42 m
      if (km <= 1.4) return 242; // 200 m flat shelf
      if (km <= 2.1) return 242 + (km - 1.4) * 60; // +42 m -> 284 m
      return 284;
    });
    const mergedClimbs = detectClimbs(shelfTrack.coords, shelfTrack.cumDistKm);
    expect(mergedClimbs).toHaveLength(1);
    expect(mergedClimbs[0].ascentM).toBeGreaterThanOrEqual(78);

    // Two distinct hills separated by a 1.0 km descent (-40 m)
    const twoHills = buildTrackFromProfile(5.0, 20, (km) => {
      if (km <= 0.5) return 200;
      if (km <= 1.3) return 200 + (km - 0.5) * 60; // Hill 1: +48 m -> 248
      if (km <= 2.3) return 248 - (km - 1.3) * 40; // Descent: -40 m -> 208
      if (km <= 3.3) return 208 + (km - 2.3) * 70; // Hill 2: +70 m -> 278
      return 278;
    });
    const separateClimbs = detectClimbs(twoHills.coords, twoHills.cumDistKm);
    expect(separateClimbs).toHaveLength(2);
    expect(separateClimbs[0].label).toBe('C1');
    expect(separateClimbs[1].label).toBe('C2');
    expect(separateClimbs[0].startKm).toBeLessThan(separateClimbs[1].startKm);
  });

  it('supports negative (below-sea-level) climbs and safely ignores missing/NaN elevation data', () => {
    const belowSea = buildTrackFromProfile(2.5, 20, (km) => {
      if (km <= 0.5) return -50;
      if (km <= 1.7) return -50 + (km - 0.5) * 55; // +66 m to +16 m
      return 16;
    });
    const climbs = detectClimbs(belowSea.coords, belowSea.cumDistKm);
    expect(climbs).toHaveLength(1);
    expect(climbs[0].ascentM).toBeGreaterThanOrEqual(60);

    const invalidCoords: [number, number, number][] = [
      [9.0, 48.0, Number.NaN],
      [9.02, 48.0, Number.NaN],
    ];
    expect(detectClimbs(invalidCoords, [0, 2.0])).toEqual([]);
  });
});
