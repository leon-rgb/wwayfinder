export const DEFAULT_GRADIENT_WINDOW_KM = 0.1; // 100 m centered sliding window
export const DEFAULT_ELEVATION_SMOOTH_HALF_KM = 0.035; // ±35 m (70 m) symmetric elevation pre-smoothing
export const MIN_GRADIENT_SPAN_M = 15;
export const MAX_ABS_GRADIENT_PCT = 35;
export const STEEP_RAMP_ENTER_PCT = 8.0;
export const STEEP_RAMP_EXIT_PCT = 5.0;

export const MIN_CLIMB_DIST_KM = 0.5;
export const MIN_CLIMB_ASCENT_M = 25;
export const MIN_CLIMB_AVG_GRADE_PCT = 3.0;
export const CLIMB_ENTER_GRADE_PCT = 2.0;
export const CLIMB_CONTINUE_GRADE_PCT = 1.0;
export const CLIMB_MERGE_MAX_GAP_KM = 0.4;
export const CLIMB_MERGE_MAX_DROP_M = 12;

export interface ElevationRange {
  startKm: number;
  endKm: number;
  climbId?: string | null;
}

export interface DetectedClimb {
  id: string;
  index: number;
  label: string;
  startKm: number;
  endKm: number;
  distKm: number;
  ascentM: number;
  avgGradePct: number;
  maxGradePct: number;
  maxGradeKm: number;
}

export interface ElevationRangeStats {
  startKm: number;
  endKm: number;
  distKm: number;
  ascentM: number;
  descentM: number;
  avgGradePct: number;
  maxGradePct: number;
  maxGradeIndex: number;
}

export type GradientBandId = 'flat' | 'easy' | 'moderate' | 'steep' | 'very_steep';

export interface GradientBand {
  id: GradientBandId;
  label: string;
  shortLabel: string;
  stroke: string;
  fill: string;
  textClass: string;
  swatchClass: string;
}

export const GRADIENT_BANDS: readonly GradientBand[] = [
  {
    id: 'flat',
    label: 'Flat / Descent (< 3%)',
    shortLabel: '<3%',
    stroke: '#34d399', // emerald-400
    fill: '#10b981', // emerald-500
    textClass: 'text-emerald-400',
    swatchClass: 'bg-emerald-400',
  },
  {
    id: 'easy',
    label: 'Easy climb (3–5%)',
    shortLabel: '3–5%',
    stroke: '#facc15', // yellow-400
    fill: '#eab308', // yellow-500
    textClass: 'text-yellow-300',
    swatchClass: 'bg-yellow-400',
  },
  {
    id: 'moderate',
    label: 'Moderate climb (5–8%)',
    shortLabel: '5–8%',
    stroke: '#fb923c', // orange-400
    fill: '#f97316', // orange-500
    textClass: 'text-orange-400',
    swatchClass: 'bg-orange-400',
  },
  {
    id: 'steep',
    label: 'Steep climb (8–12%)',
    shortLabel: '8–12%',
    stroke: '#f43f5e', // rose-500
    fill: '#ef4444', // red-500
    textClass: 'text-rose-400',
    swatchClass: 'bg-rose-500',
  },
  {
    id: 'very_steep',
    label: 'Very steep (> 12%)',
    shortLabel: '>12%',
    stroke: '#c026d3', // fuchsia-600
    fill: '#a21caf', // fuchsia-700
    textClass: 'text-fuchsia-400',
    swatchClass: 'bg-fuchsia-500',
  },
] as const;

export function getGradientBand(gradePct: number): GradientBand {
  const g = Number.isFinite(gradePct) ? gradePct : 0;
  if (g > 12) return GRADIENT_BANDS[4];
  if (g >= 8) return GRADIENT_BANDS[3];
  if (g >= 5) return GRADIENT_BANDS[2];
  if (g >= 3) return GRADIENT_BANDS[1];
  return GRADIENT_BANDS[0];
}

export function formatGradientPct(gradePct: number): string {
  const clean = Number.isFinite(gradePct) ? Math.round(gradePct * 10) / 10 : 0;
  if (clean === 0) return '0.0%';
  return `${clean > 0 ? '+' : ''}${clean.toFixed(1)}%`;
}

/**
 * Counts distinct steep climb ramps (>= 8% entry, < 5% hysteresis exit) from a sequence
 * of smoothed local gradient percentages along a track. Shared by `routeQuality.ts` and
 * `ElevationProfile.tsx`.
 */
export function countSteepRampsFromGrades(gradesPct: readonly number[]): number {
  let steepRampCount = 0;
  let inSteepRamp = false;
  for (let i = 0; i < gradesPct.length; i++) {
    const g = gradesPct[i];
    if (!Number.isFinite(g)) continue;
    if (g >= STEEP_RAMP_ENTER_PCT) {
      if (!inSteepRamp) {
        steepRampCount++;
        inSteepRamp = true;
      }
    } else if (g < STEEP_RAMP_EXIT_PCT) {
      inSteepRamp = false;
    }
  }
  return steepRampCount;
}

export interface SmoothedGradientProfile {
  /** Smoothed local gradient (%) per coordinate point */
  gradesPct: number[];
  /** Sanitized finite elevation per coordinate point */
  sanitizedElevations: number[];
  /** Distance-smoothed elevation per coordinate point */
  smoothedElevations: number[];
  /** Maximum smoothed positive gradient (%) */
  maxGradePct: number;
  /** Coordinate index where `maxGradePct` occurs */
  maxGradeIndex: number;
  /** Minimum smoothed gradient (%) (most negative descent) */
  minGradePct: number;
  /** Number of distinct steep ramps (>= 8% over the smoothed window) */
  steepRampCount: number;
  /** True when track has >= 2 points, positive distance, and finite elevation data */
  hasValidElevation: boolean;
}

function interpAtKm(distsKm: number[], values: number[], targetKm: number): number {
  const n = distsKm.length;
  if (n === 0) return 0;
  if (targetKm <= distsKm[0]) return values[0];
  if (targetKm >= distsKm[n - 1]) return values[n - 1];

  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (distsKm[mid] <= targetKm) lo = mid;
    else hi = mid;
  }
  const d0 = distsKm[lo];
  const d1 = distsKm[hi];
  if (d1 <= d0) return values[hi];
  const t = (targetKm - d0) / (d1 - d0);
  return values[lo] + t * (values[hi] - values[lo]);
}

function sanitizeElevations(
  coords: readonly [number, number, number][],
  distsKm: number[]
): { elevations: number[]; hasValidElevation: boolean } {
  const n = coords.length;
  const raw: (number | null)[] = new Array(n);
  let firstValid = -1;
  let lastValid = -1;

  for (let i = 0; i < n; i++) {
    const ele = coords[i]?.[2];
    if (typeof ele === 'number' && Number.isFinite(ele)) {
      raw[i] = ele;
      if (firstValid === -1) firstValid = i;
      lastValid = i;
    } else {
      raw[i] = null;
    }
  }

  if (firstValid === -1) {
    return { elevations: new Array(n).fill(0), hasValidElevation: false };
  }

  const out: number[] = new Array(n);
  for (let i = 0; i < firstValid; i++) out[i] = raw[firstValid]!;
  for (let i = lastValid; i < n; i++) out[i] = raw[lastValid]!;

  let prevIdx = firstValid;
  out[firstValid] = raw[firstValid]!;
  for (let i = firstValid + 1; i <= lastValid; i++) {
    if (raw[i] !== null) {
      out[i] = raw[i]!;
      if (i > prevIdx + 1) {
        const dStart = distsKm[prevIdx];
        const dEnd = distsKm[i];
        const eStart = raw[prevIdx]!;
        const eEnd = raw[i]!;
        for (let k = prevIdx + 1; k < i; k++) {
          const frac =
            dEnd > dStart ? (distsKm[k] - dStart) / (dEnd - dStart) : (k - prevIdx) / (i - prevIdx);
          out[k] = eStart + frac * (eEnd - eStart);
        }
      }
      prevIdx = i;
    }
  }

  return { elevations: out, hasValidElevation: true };
}

function smoothElevationsSymmetric(
  distsKm: number[],
  elevations: number[],
  halfSmoothKm: number
): number[] {
  const n = elevations.length;
  const totalKm = distsKm[n - 1] ?? 0;
  if (n < 4 || totalKm < 0.12 || halfSmoothKm <= 0) {
    return elevations;
  }

  const out: number[] = new Array(n);
  let left = 0;
  let right = 0;
  let sum = 0;

  // Use a symmetric half-window near track endpoints so steady ramps do not bias at start/finish
  for (let i = 0; i < n; i++) {
    const d = distsKm[i];
    const effHalf = Math.min(halfSmoothKm, d, totalKm - d);
    if (effHalf <= 0) {
      out[i] = elevations[i];
      continue;
    }

    // Fall back to sliding pointers when in the interior where effHalf is constant (O(N))
    if (effHalf === halfSmoothKm) {
      while (right < n && distsKm[right] - d <= halfSmoothKm) {
        sum += elevations[right];
        right++;
      }
      while (left < right && d - distsKm[left] > halfSmoothKm) {
        sum -= elevations[left];
        left++;
      }
      out[i] = right > left ? sum / (right - left) : elevations[i];
    } else {
      let localSum = 0;
      let localCount = 0;
      for (let j = i; j >= 0 && d - distsKm[j] <= effHalf; j--) {
        localSum += elevations[j];
        localCount++;
      }
      for (let j = i + 1; j < n && distsKm[j] - d <= effHalf; j++) {
        localSum += elevations[j];
        localCount++;
      }
      out[i] = localCount > 0 ? localSum / localCount : elevations[i];
    }
  }

  return out;
}

/**
 * Computes smoothed local gradient (%) along a route using:
 * 1. Finite-value sanitization (linearly filling isolated NaN/missing elevation points),
 * 2. Symmetric ±35 m distance-based elevation pre-smoothing to suppress GPS/DEM single-point spikes,
 * 3. Centered sliding-window slope calculation (default 100 m window, min 15 m span).
 */
export function computeSmoothedGradients(
  coords: readonly [number, number, number][],
  cumDistKm: readonly number[],
  options?: {
    windowKm?: number;
    smoothHalfKm?: number;
  }
): SmoothedGradientProfile {
  const n = coords.length;
  if (n < 2) {
    const fallbackEle = n === 1 && Number.isFinite(coords[0]?.[2]) ? [coords[0][2]] : [];
    return {
      gradesPct: new Array(n).fill(0),
      sanitizedElevations: fallbackEle,
      smoothedElevations: fallbackEle,
      maxGradePct: 0,
      maxGradeIndex: 0,
      minGradePct: 0,
      steepRampCount: 0,
      hasValidElevation: false,
    };
  }

  // Ensure monotonically non-decreasing finite cumulative distances
  const distsKm: number[] = new Array(n);
  let lastDist = 0;
  for (let i = 0; i < n; i++) {
    const rawD = cumDistKm[i];
    if (typeof rawD === 'number' && Number.isFinite(rawD) && rawD >= lastDist) {
      lastDist = rawD;
    }
    distsKm[i] = lastDist;
  }

  const totalKm = distsKm[n - 1];
  const { elevations: sanitizedElevations, hasValidElevation } = sanitizeElevations(coords, distsKm);

  if (!hasValidElevation || totalKm <= 0 || totalKm * 1000 < MIN_GRADIENT_SPAN_M) {
    return {
      gradesPct: new Array(n).fill(0),
      sanitizedElevations,
      smoothedElevations: sanitizedElevations,
      maxGradePct: 0,
      maxGradeIndex: 0,
      minGradePct: 0,
      steepRampCount: 0,
      hasValidElevation: hasValidElevation && totalKm > 0,
    };
  }

  const windowKm = Math.max(0.03, options?.windowKm ?? DEFAULT_GRADIENT_WINDOW_KM);
  const smoothHalfKm = options?.smoothHalfKm ?? DEFAULT_ELEVATION_SMOOTH_HALF_KM;
  const halfWindowKm = windowKm / 2;

  const smoothEles = smoothElevationsSymmetric(distsKm, sanitizedElevations, smoothHalfKm);

  const gradesPct: number[] = new Array(n);
  let maxGradePct = -Infinity;
  let maxGradeIndex = 0;
  let minGradePct = Infinity;

  for (let i = 0; i < n; i++) {
    const d = distsKm[i];
    const d0 = Math.max(0, d - halfWindowKm);
    const d1 = Math.min(totalKm, d + halfWindowKm);
    const spanM = (d1 - d0) * 1000;

    let grade = 0;
    if (spanM >= MIN_GRADIENT_SPAN_M) {
      const e0 = interpAtKm(distsKm, smoothEles, d0);
      const e1 = interpAtKm(distsKm, smoothEles, d1);
      const rawGrade = ((e1 - e0) / spanM) * 100;
      const clamped = Math.max(-MAX_ABS_GRADIENT_PCT, Math.min(MAX_ABS_GRADIENT_PCT, rawGrade));
      grade = Math.round(clamped * 10) / 10;
      if (Object.is(grade, -0)) grade = 0;
    }

    gradesPct[i] = grade;
    if (grade > maxGradePct) {
      maxGradePct = grade;
      maxGradeIndex = i;
    }
    if (grade < minGradePct) {
      minGradePct = grade;
    }
  }

  // Count distinct steep ramps over 50 m uniform samples along the smoothed elevation profile
  const sampleStepKm = 0.05;
  const uniformGrades: number[] = [];
  for (let d = halfWindowKm; d <= totalKm - halfWindowKm + 1e-6; d += sampleStepKm) {
    const d0 = Math.max(0, d - halfWindowKm);
    const d1 = Math.min(totalKm, d + halfWindowKm);
    const spanM = (d1 - d0) * 1000;
    if (spanM < MIN_GRADIENT_SPAN_M) continue;
    const e0 = interpAtKm(distsKm, smoothEles, d0);
    const e1 = interpAtKm(distsKm, smoothEles, d1);
    uniformGrades.push(((e1 - e0) / spanM) * 100);
  }
  const steepRampCount =
    uniformGrades.length > 0
      ? countSteepRampsFromGrades(uniformGrades)
      : countSteepRampsFromGrades(gradesPct);

  return {
    gradesPct,
    sanitizedElevations,
    smoothedElevations: smoothEles,
    maxGradePct: Number.isFinite(maxGradePct) ? maxGradePct : 0,
    maxGradeIndex,
    minGradePct: Number.isFinite(minGradePct) ? minGradePct : 0,
    steepRampCount,
    hasValidElevation: true,
  };
}

function buildMonotonicDistances(cumDistKm: readonly number[], n: number): number[] {
  const distsKm: number[] = new Array(n);
  let lastDist = 0;
  for (let i = 0; i < n; i++) {
    const rawD = cumDistKm[i];
    if (typeof rawD === 'number' && Number.isFinite(rawD) && rawD >= lastDist) {
      lastDist = rawD;
    }
    distsKm[i] = lastDist;
  }
  return distsKm;
}

/**
 * Automatically detects notable climbs along a route using the shared smoothed elevation/gradient
 * profile, merging brief flat shelves or tiny dips inside a climb and filtering out DEM noise.
 *
 * Default thresholds:
 * - Minimum length: 0.5 km
 * - Minimum net ascent: 25 m
 * - Minimum average grade: 3.0%
 * - Shelf merge tolerance: <= 0.4 km gap with <= 12 m drop
 */
export function detectClimbs(
  coords: readonly [number, number, number][],
  cumDistKm: readonly number[],
  precomputedProfile?: SmoothedGradientProfile
): DetectedClimb[] {
  const n = coords.length;
  if (n < 2) return [];
  const profile = precomputedProfile ?? computeSmoothedGradients(coords, cumDistKm);
  if (!profile.hasValidElevation) return [];

  const distsKm = buildMonotonicDistances(cumDistKm, n);
  const totalKm = distsKm[n - 1] ?? 0;
  if (totalKm < MIN_CLIMB_DIST_KM) return [];

  // Uniform 50 m sampling along the smoothed elevation curve for spacing-independent segmentation
  const stepKm = 0.05;
  const halfWinKm = DEFAULT_GRADIENT_WINDOW_KM / 2;
  const samples: { km: number; ele: number; gradePct: number }[] = [];
  for (let km = 0; km < totalKm - 1e-6; km += stepKm) {
    const ele = interpAtKm(distsKm, profile.smoothedElevations, km);
    const d0 = Math.max(0, km - halfWinKm);
    const d1 = Math.min(totalKm, km + halfWinKm);
    const spanM = (d1 - d0) * 1000;
    const gradePct =
      spanM >= MIN_GRADIENT_SPAN_M
        ? ((interpAtKm(distsKm, profile.smoothedElevations, d1) -
            interpAtKm(distsKm, profile.smoothedElevations, d0)) /
            spanM) *
          100
        : 0;
    samples.push({ km, ele, gradePct });
  }
  {
    const km = totalKm;
    const ele = interpAtKm(distsKm, profile.smoothedElevations, km);
    const d0 = Math.max(0, km - halfWinKm);
    const spanM = (km - d0) * 1000;
    const gradePct =
      spanM >= MIN_GRADIENT_SPAN_M
        ? ((ele - interpAtKm(distsKm, profile.smoothedElevations, d0)) / spanM) * 100
        : 0;
    samples.push({ km, ele, gradePct });
  }

  if (samples.length < 4) return [];

  // 1. Find raw ascending segments
  const rawSegments: { startIdx: number; endIdx: number }[] = [];
  let inClimb = false;
  let segStart = 0;
  for (let i = 0; i < samples.length; i++) {
    const g = samples[i].gradePct;
    if (!inClimb) {
      if (g >= CLIMB_ENTER_GRADE_PCT) {
        inClimb = true;
        segStart = Math.max(0, i - 1);
      }
    } else if (g < CLIMB_CONTINUE_GRADE_PCT) {
      rawSegments.push({ startIdx: segStart, endIdx: i });
      inClimb = false;
    }
  }
  if (inClimb) {
    rawSegments.push({ startIdx: segStart, endIdx: samples.length - 1 });
  }
  if (rawSegments.length === 0) return [];

  // 2. Merge adjacent climbing segments separated only by a brief flat shelf or small dip
  const merged: { startIdx: number; endIdx: number }[] = [{ ...rawSegments[0] }];
  for (let i = 1; i < rawSegments.length; i++) {
    const prev = merged[merged.length - 1];
    const cur = rawSegments[i];
    const gapKm = samples[cur.startIdx].km - samples[prev.endIdx].km;
    let minGapEle = samples[prev.endIdx].ele;
    for (let k = prev.endIdx; k <= cur.startIdx; k++) {
      if (samples[k].ele < minGapEle) minGapEle = samples[k].ele;
    }
    const dropM = samples[prev.endIdx].ele - minGapEle;

    if (gapKm <= CLIMB_MERGE_MAX_GAP_KM && dropM <= CLIMB_MERGE_MAX_DROP_M) {
      const combinedDistKm = samples[cur.endIdx].km - samples[prev.startIdx].km;
      const combinedGainM = samples[cur.endIdx].ele - samples[prev.startIdx].ele;
      const combinedAvg =
        combinedDistKm > 0 ? (combinedGainM / (combinedDistKm * 1000)) * 100 : 0;
      if (combinedAvg >= 2.4) {
        prev.endIdx = cur.endIdx;
        continue;
      }
    }
    merged.push({ ...cur });
  }

  // 3. Refine base/summit endpoints, filter by robust thresholds, and build metadata in ride order
  const climbs: DetectedClimb[] = [];
  for (const seg of merged) {
    let sIdx = seg.startIdx;
    let eIdx = seg.endIdx;

    // Anchor summit to highest smoothed point near segment end and base to lowest point near start
    let bestEnd = eIdx;
    for (let k = sIdx; k <= eIdx; k++) {
      if (samples[k].ele >= samples[bestEnd].ele) bestEnd = k;
    }
    eIdx = bestEnd;

    let bestStart = sIdx;
    for (let k = sIdx; k < eIdx; k++) {
      if (samples[k].ele < samples[bestStart].ele) bestStart = k;
    }
    sIdx = bestStart;

    while (sIdx < eIdx - 1 && samples[sIdx].gradePct < 1.5 && samples[sIdx + 1].ele <= samples[sIdx].ele + 0.5) {
      sIdx++;
    }

    const startKm = Math.round(samples[sIdx].km * 100) / 100;
    const endKm = Math.round(samples[eIdx].km * 100) / 100;
    const distKm = Math.round((endKm - startKm) * 100) / 100;
    const ascentM = Math.round(samples[eIdx].ele - samples[sIdx].ele);
    const avgGradePct =
      distKm > 0 ? Math.round(((ascentM / (distKm * 1000)) * 100) * 10) / 10 : 0;

    if (
      distKm < MIN_CLIMB_DIST_KM ||
      ascentM < MIN_CLIMB_ASCENT_M ||
      avgGradePct < MIN_CLIMB_AVG_GRADE_PCT
    ) {
      continue;
    }

    let maxGradePct = avgGradePct;
    let maxGradeKm = startKm;
    for (let k = sIdx; k <= eIdx; k++) {
      const clamped = Math.min(MAX_ABS_GRADIENT_PCT, samples[k].gradePct);
      if (clamped > maxGradePct) {
        maxGradePct = clamped;
        maxGradeKm = samples[k].km;
      }
    }
    maxGradePct = Math.round(maxGradePct * 10) / 10;

    const index = climbs.length + 1;
    climbs.push({
      id: `climb-${index}`,
      index,
      label: `C${index}`,
      startKm,
      endKm,
      distKm,
      ascentM,
      avgGradePct,
      maxGradePct,
      maxGradeKm: Math.round(maxGradeKm * 100) / 100,
    });
  }

  return climbs;
}

/**
 * Adds a small context buffer (~10% of climb length, clamped to 150..400 m) on both sides of a climb
 * so approach and crest remain clearly visible in the zoomed elevation view.
 */
export function buildClimbZoomRange(climb: DetectedClimb, totalKm: number): ElevationRange {
  const bufferKm = Math.max(0.15, Math.min(0.4, climb.distKm * 0.1));
  const startKm = Math.max(0, Math.round((climb.startKm - bufferKm) * 100) / 100);
  const endKm = Math.min(
    Math.max(0, totalKm),
    Math.round((climb.endKm + bufferKm) * 100) / 100
  );
  return { startKm, endKm, climbId: climb.id };
}

/**
 * Computes distance, ascent, descent, average grade, and peak smoothed grade for any
 * zoomed `[startKm, endKm]` interval using the exact original track coordinates.
 */
export function computeRangeStats(
  coords: readonly [number, number, number][],
  cumDistKm: readonly number[],
  startKm: number,
  endKm: number,
  precomputedProfile?: SmoothedGradientProfile
): ElevationRangeStats {
  const n = coords.length;
  const profile = precomputedProfile ?? computeSmoothedGradients(coords, cumDistKm);
  if (n < 2 || !profile.hasValidElevation) {
    return {
      startKm: 0,
      endKm: 0,
      distKm: 0,
      ascentM: 0,
      descentM: 0,
      avgGradePct: 0,
      maxGradePct: 0,
      maxGradeIndex: 0,
    };
  }

  const distsKm = buildMonotonicDistances(cumDistKm, n);
  const totalKm = distsKm[n - 1] ?? 0;
  const sKm = Math.max(0, Math.min(totalKm, startKm));
  const eKm = Math.max(sKm, Math.min(totalKm, endKm));
  const distKm = Math.round((eKm - sKm) * 100) / 100;

  const startEle = interpAtKm(distsKm, profile.smoothedElevations, sKm);
  const endEle = interpAtKm(distsKm, profile.smoothedElevations, eKm);

  let ascentM = 0;
  let descentM = 0;
  let prevEle = startEle;
  let maxGradePct = -Infinity;
  let maxGradeIndex = 0;

  for (let i = 0; i < n; i++) {
    const d = distsKm[i];
    if (d < sKm || d > eKm) continue;
    const curEle = profile.smoothedElevations[i];
    const diff = curEle - prevEle;
    if (diff > 0) ascentM += diff;
    else if (diff < 0) descentM += Math.abs(diff);
    prevEle = curEle;

    const g = profile.gradesPct[i] ?? 0;
    if (g > maxGradePct) {
      maxGradePct = g;
      maxGradeIndex = i;
    }
  }
  const endDiff = endEle - prevEle;
  if (endDiff > 0) ascentM += endDiff;
  else if (endDiff < 0) descentM += Math.abs(endDiff);

  if (!Number.isFinite(maxGradePct)) {
    maxGradePct = 0;
    maxGradeIndex = 0;
  }

  const avgGradePct =
    distKm > 0 ? Math.round((((endEle - startEle) / (distKm * 1000)) * 100) * 10) / 10 : 0;

  return {
    startKm: Math.round(sKm * 100) / 100,
    endKm: Math.round(eKm * 100) / 100,
    distKm,
    ascentM: Math.round(ascentM),
    descentM: Math.round(descentM),
    avgGradePct: Object.is(avgGradePct, -0) ? 0 : avgGradePct,
    maxGradePct: Math.round(maxGradePct * 10) / 10,
    maxGradeIndex,
  };
}
