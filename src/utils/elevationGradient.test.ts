import { describe, expect, it } from 'vitest';
import {
  computeSmoothedGradients,
  countSteepRampsFromGrades,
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
