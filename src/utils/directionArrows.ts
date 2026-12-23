export const DEFAULT_ARROW_SPACING_PX = 115;
export const MAX_DIRECTION_ARROWS = 36;
export const MIN_START_END_CLEARANCE_PX = 42;
export const MIN_WAYPOINT_CLEARANCE_PX = 24;
export const MIN_ARROW_SEPARATION_PX = 28;
export const SMOOTH_VECTOR_HALF_PX = 14;

export interface DirectionArrowPoint {
  lat: number;
  lon: number;
  /** CSS rotation angle in degrees where 0° points East (>), 90° South, 180° West, 270° North */
  angleDeg: number;
}

interface ProjectedPt {
  x: number;
  y: number;
  lat: number;
  lon: number;
}

/**
 * Projects WGS84 lat/lon into Web Mercator world pixels at the given Leaflet zoom level.
 * Uses the exact same +x (East) / +y (South) orientation as CSS & SVG transforms.
 */
export function latLonToWorldPx(lat: number, lon: number, zoom: number): { x: number; y: number } {
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const sinLat = Math.sin((clampedLat * Math.PI) / 180);
  const scale = 256 * Math.pow(2, zoom);
  const x = ((lon + 180) / 360) * scale;
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

function interpProjectedAtPx(
  pts: ProjectedPt[],
  cumPx: number[],
  targetPx: number
): ProjectedPt {
  const n = pts.length;
  if (targetPx <= 0) return pts[0];
  if (targetPx >= cumPx[n - 1]) return pts[n - 1];

  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cumPx[mid] <= targetPx) lo = mid;
    else hi = mid;
  }
  const d0 = cumPx[lo];
  const d1 = cumPx[hi];
  const t = d1 > d0 ? (targetPx - d0) / (d1 - d0) : 0;
  return {
    x: pts[lo].x + t * (pts[hi].x - pts[lo].x),
    y: pts[lo].y + t * (pts[hi].y - pts[lo].y),
    lat: pts[lo].lat + t * (pts[hi].lat - pts[lo].lat),
    lon: pts[lo].lon + t * (pts[hi].lon - pts[lo].lon),
  };
}

function normalizeDeg(deg: number): number {
  const n = ((deg % 360) + 360) % 360;
  return Math.round(n * 10) / 10;
}

/**
 * Computes zoom-adaptive, gently spaced direction arrow positions & smoothed headings along a route.
 * - Adapts density via screen-pixel spacing at `zoom` with a hard cap (`maxArrows`) for mobile perf.
 * - Uses a smoothed forward vector (±14 px along track) so micro-zigzags do not jitter arrow angles.
 * - Keeps arrows clear of Start/Finish markers, intermediate waypoints, and overlapping out-and-back arrows.
 */
export function computeDirectionArrows(
  coords: readonly [number, number, number][],
  zoom: number,
  options?: {
    spacingPx?: number;
    maxArrows?: number;
    waypoints?: readonly { lat: number; lon: number }[];
  }
): DirectionArrowPoint[] {
  if (coords.length < 2 || !Number.isFinite(zoom)) return [];

  const pts: ProjectedPt[] = [];
  const cumPx: number[] = [];
  for (let i = 0; i < coords.length; i++) {
    const lon = coords[i]?.[0];
    const lat = coords[i]?.[1];
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const p = latLonToWorldPx(lat, lon, zoom);
    if (pts.length === 0) {
      pts.push({ x: p.x, y: p.y, lat, lon });
      cumPx.push(0);
    } else {
      const prev = pts[pts.length - 1];
      const segPx = Math.hypot(p.x - prev.x, p.y - prev.y);
      if (segPx > 1e-6) {
        pts.push({ x: p.x, y: p.y, lat, lon });
        cumPx.push(cumPx[cumPx.length - 1] + segPx);
      }
    }
  }

  if (pts.length < 2) return [];
  const totalPx = cumPx[cumPx.length - 1];
  if (totalPx < 55) return [];

  const spacingPx = Math.max(60, options?.spacingPx ?? DEFAULT_ARROW_SPACING_PX);
  const maxArrows = Math.max(1, options?.maxArrows ?? MAX_DIRECTION_ARROWS);
  const startPt = pts[0];
  const endPt = pts[pts.length - 1];
  const projectedWaypoints = (options?.waypoints ?? [])
    .filter((w) => Number.isFinite(w.lat) && Number.isFinite(w.lon))
    .map((w) => latLonToWorldPx(w.lat, w.lon, zoom));

  const smoothHalfPx = Math.min(SMOOTH_VECTOR_HALF_PX, totalPx * 0.15);
  const placed: { x: number; y: number; arrow: DirectionArrowPoint }[] = [];

  const tryPlaceAt = (targetPx: number, startEndClearance: number): boolean => {
    const mid = interpProjectedAtPx(pts, cumPx, targetPx);

    // Stay clear of Start & Finish pins
    if (
      Math.hypot(mid.x - startPt.x, mid.y - startPt.y) < startEndClearance ||
      Math.hypot(mid.x - endPt.x, mid.y - endPt.y) < startEndClearance
    ) {
      return false;
    }

    // Stay clear of intermediate waypoint badges
    for (const wp of projectedWaypoints) {
      if (Math.hypot(mid.x - wp.x, mid.y - wp.y) < MIN_WAYPOINT_CLEARANCE_PX) {
        return false;
      }
    }

    // Avoid overlapping arrows on out-and-back / parallel corridors
    for (const existing of placed) {
      if (Math.hypot(mid.x - existing.x, mid.y - existing.y) < MIN_ARROW_SEPARATION_PX) {
        return false;
      }
    }

    const back = interpProjectedAtPx(pts, cumPx, Math.max(0, targetPx - smoothHalfPx));
    const fwd = interpProjectedAtPx(pts, cumPx, Math.min(totalPx, targetPx + smoothHalfPx));
    const dx = fwd.x - back.x;
    const dy = fwd.y - back.y;
    if (Math.hypot(dx, dy) < 1e-4) return false;

    const angleDeg = normalizeDeg((Math.atan2(dy, dx) * 180) / Math.PI);
    placed.push({
      x: mid.x,
      y: mid.y,
      arrow: { lat: mid.lat, lon: mid.lon, angleDeg },
    });
    return true;
  };

  // When zoomed far out (short screen track 55..130 px), place a single clear chevron at midpoint
  if (totalPx < 130) {
    tryPlaceAt(totalPx * 0.5, 22);
    return placed.map((p) => p.arrow);
  }

  const effSpacing = Math.max(spacingPx, totalPx / (maxArrows + 1));
  const startOffset = Math.max(MIN_START_END_CLEARANCE_PX, effSpacing * 0.55);
  const endLimit = totalPx - MIN_START_END_CLEARANCE_PX;

  for (let d = startOffset; d <= endLimit && placed.length < maxArrows; d += effSpacing) {
    tryPlaceAt(d, MIN_START_END_CLEARANCE_PX);
  }

  return placed.map((p) => p.arrow);
}
