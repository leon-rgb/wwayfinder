import React, { useId, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Map as MapIcon,
  Mountain,
  RotateCcw,
  ZoomIn,
} from 'lucide-react';
import type { SurfaceBreakdown, SurfaceCategory } from '../types';
import {
  buildClimbZoomRange,
  computeRangeStats,
  computeSmoothedGradients,
  detectClimbs,
  formatGradientPct,
  getGradientBand,
  GRADIENT_BANDS,
  type DetectedClimb,
  type ElevationRange,
} from '../utils/elevationGradient';

export type SurfaceFilter = 'asphalt' | 'gravel' | 'unpaved' | 'cobbles';

const MIN_BRUSH_PX = 10;
const MIN_BRUSH_KM = 0.2;

interface ElevationProfileProps {
  coords: [number, number, number][];
  coordSurfaces: SurfaceCategory[];
  cumDistKm: number[];
  surfaces: SurfaceBreakdown;
  hoverIndex: number | null;
  onHoverIndex: (idx: number | null) => void;
  selectedSurface: SurfaceFilter | null;
  onSelectSurface: (s: SurfaceFilter | null) => void;
  steepRampCount?: number;
  zoomRange?: ElevationRange | null;
  onZoomRangeChange?: (range: ElevationRange | null) => void;
  highlightOnMap?: boolean;
  onToggleHighlightOnMap?: () => void;
  onFitZoomedOnMap?: () => void;
}

const SURFACE_LABELS: Record<SurfaceCategory, { label: string; colorClass: string }> = {
  asphalt: { label: 'Asphalt', colorClass: 'text-sky-300' },
  paved: { label: 'Paved', colorClass: 'text-sky-300' },
  gravel: { label: 'Gravel', colorClass: 'text-amber-300' },
  unpaved: { label: 'Unpaved', colorClass: 'text-emerald-300' },
  cobbles: { label: 'Cobbles', colorClass: 'text-rose-300' },
  other: { label: 'Mixed / Road', colorClass: 'text-slate-300' },
};

interface GradientStop {
  offsetPct: number;
  stroke: string;
  fill: string;
}

interface BrushState {
  pointerId: number;
  startClientX: number;
  currentClientX: number;
  startKm: number;
  currentKm: number;
}

function interpArrayAtKm(
  cumDistKm: readonly number[],
  values: readonly number[],
  targetKm: number
): number {
  const n = Math.min(cumDistKm.length, values.length);
  if (n === 0) return 0;
  if (targetKm <= (cumDistKm[0] ?? 0)) return values[0] ?? 0;
  if (targetKm >= (cumDistKm[n - 1] ?? 0)) return values[n - 1] ?? 0;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if ((cumDistKm[mid] ?? 0) <= targetKm) lo = mid;
    else hi = mid;
  }
  const d0 = cumDistKm[lo] ?? 0;
  const d1 = cumDistKm[hi] ?? d0;
  if (d1 <= d0) return values[hi] ?? 0;
  const t = (targetKm - d0) / (d1 - d0);
  return (values[lo] ?? 0) + t * ((values[hi] ?? 0) - (values[lo] ?? 0));
}

export const ElevationProfile: React.FC<ElevationProfileProps> = ({
  coords,
  coordSurfaces,
  cumDistKm,
  surfaces,
  hoverIndex,
  onHoverIndex,
  selectedSurface,
  onSelectSurface,
  steepRampCount,
  zoomRange: controlledZoomRange,
  onZoomRangeChange,
  highlightOnMap: controlledHighlightOnMap,
  onToggleHighlightOnMap,
  onFitZoomedOnMap,
}) => {
  const uid = useId().replace(/:/g, '');
  const [showMobileLegend, setShowMobileLegend] = useState(false);
  const [touchSelectMode, setTouchSelectMode] = useState(false);
  const [internalZoomState, setInternalZoomState] = useState<{
    coordsRef: [number, number, number][];
    range: ElevationRange;
  } | null>(null);
  const [internalHighlightOnMap, setInternalHighlightOnMap] = useState(false);
  const [brush, setBrush] = useState<BrushState | null>(null);
  const brushRef = useRef<BrushState | null>(null);

  const isControlledZoom = onZoomRangeChange !== undefined;
  const activeZoomRange = isControlledZoom
    ? (controlledZoomRange ?? null)
    : internalZoomState?.coordsRef === coords
      ? internalZoomState.range
      : null;

  const effectiveHighlightOnMap = controlledHighlightOnMap ?? internalHighlightOnMap;

  const setZoomRange = (next: ElevationRange | null) => {
    if (onZoomRangeChange) {
      onZoomRangeChange(next);
    } else {
      setInternalZoomState(next ? { coordsRef: coords, range: next } : null);
    }
  };

  const handleToggleHighlight = () => {
    if (onToggleHighlightOnMap) {
      onToggleHighlightOnMap();
    } else {
      setInternalHighlightOnMap((v) => !v);
    }
  };

  const gradientProfile = useMemo(
    () => computeSmoothedGradients(coords, cumDistKm),
    [coords, cumDistKm]
  );

  const detectedClimbs = useMemo(
    () => detectClimbs(coords, cumDistKm, gradientProfile),
    [coords, cumDistKm, gradientProfile]
  );

  const maxKm = useMemo(() => {
    const raw = cumDistKm[cumDistKm.length - 1];
    return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : 1;
  }, [cumDistKm]);

  const viewStartKm = activeZoomRange
    ? Math.max(0, Math.min(maxKm, activeZoomRange.startKm))
    : 0;
  const viewEndKm = activeZoomRange
    ? Math.max(viewStartKm + 0.01, Math.min(maxKm, activeZoomRange.endKm))
    : maxKm;
  const viewSpanKm = Math.max(viewEndKm - viewStartKm, 0.01);
  const isZoomed = Boolean(
    activeZoomRange && (viewStartKm > 0.005 || viewEndKm < maxKm - 0.005)
  );

  const rangeStats = useMemo(
    () =>
      isZoomed
        ? computeRangeStats(coords, cumDistKm, viewStartKm, viewEndKm, gradientProfile)
        : null,
    [isZoomed, coords, cumDistKm, viewStartKm, viewEndKm, gradientProfile]
  );

  const visiblePoints = useMemo(() => {
    const n = coords.length;
    if (n < 2) return [] as { km: number; ele: number; gradePct: number }[];
    const eles = gradientProfile.sanitizedElevations;
    const grades = gradientProfile.gradesPct;

    const raw: { km: number; ele: number; gradePct: number }[] = [];
    if (isZoomed) {
      raw.push({
        km: viewStartKm,
        ele: interpArrayAtKm(cumDistKm, eles, viewStartKm),
        gradePct: interpArrayAtKm(cumDistKm, grades, viewStartKm),
      });
    }
    for (let i = 0; i < n; i++) {
      const km = Number.isFinite(cumDistKm[i]) ? cumDistKm[i] : 0;
      if (isZoomed && (km <= viewStartKm || km >= viewEndKm)) continue;
      raw.push({ km, ele: eles[i] ?? 0, gradePct: grades[i] ?? 0 });
    }
    if (isZoomed) {
      raw.push({
        km: viewEndKm,
        ele: interpArrayAtKm(cumDistKm, eles, viewEndKm),
        gradePct: interpArrayAtKm(cumDistKm, grades, viewEndKm),
      });
    }

    if (raw.length <= 165) return raw;
    const step = Math.max(1, Math.floor(raw.length / 160));
    const sampled: { km: number; ele: number; gradePct: number }[] = [];
    for (let i = 0; i < raw.length; i += step) {
      sampled.push(raw[i]);
    }
    const last = raw[raw.length - 1];
    if (sampled[sampled.length - 1] !== last) sampled.push(last);
    return sampled;
  }, [coords.length, cumDistKm, gradientProfile, isZoomed, viewStartKm, viewEndKm]);

  const gradientStops = useMemo<GradientStop[]>(() => {
    if (visiblePoints.length < 2 || !gradientProfile.hasValidElevation) {
      const flatBand = GRADIENT_BANDS[0];
      return [
        { offsetPct: 0, stroke: flatBand.stroke, fill: flatBand.fill },
        { offsetPct: 100, stroke: flatBand.stroke, fill: flatBand.fill },
      ];
    }

    const step = Math.max(1, Math.floor(visiblePoints.length / 120));
    const sampled: GradientStop[] = [];
    for (let i = 0; i < visiblePoints.length; i += step) {
      const p = visiblePoints[i];
      const offsetPct = Math.max(
        0,
        Math.min(100, Math.round(((p.km - viewStartKm) / viewSpanKm) * 1000) / 10)
      );
      const band = getGradientBand(p.gradePct);
      sampled.push({ offsetPct, stroke: band.stroke, fill: band.fill });
    }
    const lastPt = visiblePoints[visiblePoints.length - 1];
    const lastBand = getGradientBand(lastPt.gradePct);
    if (sampled.length === 0 || sampled[sampled.length - 1].offsetPct < 100) {
      sampled.push({ offsetPct: 100, stroke: lastBand.stroke, fill: lastBand.fill });
    }

    const compact: GradientStop[] = [];
    for (let i = 0; i < sampled.length; i++) {
      const prev = sampled[i - 1];
      const cur = sampled[i];
      const next = sampled[i + 1];
      if (prev && next && prev.stroke === cur.stroke && next.stroke === cur.stroke) {
        continue;
      }
      compact.push(cur);
    }
    return compact;
  }, [visiblePoints, gradientProfile.hasValidElevation, viewStartKm, viewSpanKm]);

  if (coords.length < 2) return null;

  const W = 440;
  const H = 128;
  const padL = 38;
  const padR = 12;
  const padT = 12;
  const padB = 20;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const visibleEles =
    visiblePoints.length > 0
      ? visiblePoints.map((p) => p.ele)
      : gradientProfile.sanitizedElevations;
  const minEle = Math.floor(Math.min(...visibleEles) / 10) * 10 - 10;
  const maxEle = Math.ceil(Math.max(...visibleEles) / 10) * 10 + 10;
  const spanEle = Math.max(maxEle - minEle, 20);
  const midEle = Math.round((minEle + maxEle) / 2);

  const ex = (km: number) => padL + ((km - viewStartKm) / viewSpanKm) * plotW;
  const ey = (ele: number) => padT + (1 - (ele - minEle) / spanEle) * plotH;

  const lineD = visiblePoints
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${ex(p.km).toFixed(1)},${ey(p.ele).toFixed(1)}`)
    .join(' ');
  const areaD = `${lineD} L${ex(viewEndKm).toFixed(1)},${padT + plotH} L${ex(viewStartKm).toFixed(1)},${padT + plotH} Z`;

  const totalSurf =
    surfaces.asphalt +
      surfaces.paved +
      surfaces.gravel +
      surfaces.unpaved +
      surfaces.cobbles +
      surfaces.other || 1;
  const pct = (v: number) => Math.round((v / totalSurf) * 100);

  const clientXToKm = (clientX: number, rect: DOMRect): number => {
    if (rect.width <= 0) return viewStartKm;
    const svgX = ((clientX - rect.left) / rect.width) * W;
    const frac = Math.max(0, Math.min(1, (svgX - padL) / plotW));
    return viewStartKm + frac * viewSpanKm;
  };

  const findNearestCoordIndex = (km: number): number => {
    let bestIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < cumDistKm.length; i++) {
      const d = Math.abs((cumDistKm[i] ?? 0) - km);
      if (d < bestDiff) {
        bestDiff = d;
        bestIdx = i;
      }
    }
    return bestIdx;
  };

  const handleHoverAtClientX = (clientX: number, rect: DOMRect) => {
    if (rect.width <= 0) return;
    const km = clientXToKm(clientX, rect);
    onHoverIndex(findNearestCoordIndex(km));
  };

  const finishBrush = (finalClientX?: number, rect?: DOMRect) => {
    const cur = brushRef.current;
    if (!cur) return;
    const endClientX = finalClientX ?? cur.currentClientX;
    const endKm = finalClientX !== undefined && rect ? clientXToKm(finalClientX, rect) : cur.currentKm;
    const dragPx = Math.abs(endClientX - cur.startClientX);
    const sKm = Math.min(cur.startKm, endKm);
    const eKm = Math.max(cur.startKm, endKm);
    const minSpanKm = Math.min(MIN_BRUSH_KM, Math.max(0.05, maxKm * 0.08));

    brushRef.current = null;
    setBrush(null);

    if (dragPx >= MIN_BRUSH_PX && eKm - sKm >= minSpanKm) {
      setZoomRange({
        startKm: Math.round(sKm * 100) / 100,
        endKm: Math.round(eKm * 100) / 100,
        climbId: null,
      });
      setTouchSelectMode(false);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    // On touch devices, only brush-select when explicit "Select range" mode is toggled on
    // so normal vertical page scrolling stays smooth and uninterrupted.
    if (e.pointerType === 'touch' && !touchSelectMode) {
      handleHoverAtClientX(e.clientX, e.currentTarget.getBoundingClientRect());
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const km = clientXToKm(e.clientX, rect);
    const nextBrush: BrushState = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      currentClientX: e.clientX,
      startKm: km,
      currentKm: km,
    };
    brushRef.current = nextBrush;
    setBrush(nextBrush);
    if (typeof e.currentTarget.setPointerCapture === 'function') {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore in synthetic test environments
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (brushRef.current && brushRef.current.pointerId === e.pointerId) {
      const km = clientXToKm(e.clientX, rect);
      const updated: BrushState = {
        ...brushRef.current,
        currentClientX: e.clientX,
        currentKm: km,
      };
      brushRef.current = updated;
      setBrush(updated);
      onHoverIndex(findNearestCoordIndex(km));
      return;
    }
    if (e.pointerType !== 'touch' || touchSelectMode) {
      handleHoverAtClientX(e.clientX, rect);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (brushRef.current && brushRef.current.pointerId === e.pointerId) {
      finishBrush(e.clientX, e.currentTarget.getBoundingClientRect());
    }
  };

  const handleSelectClimbChip = (climb: DetectedClimb) => {
    if (activeZoomRange?.climbId === climb.id) {
      setZoomRange(null);
      return;
    }
    setZoomRange(buildClimbZoomRange(climb, maxKm));
  };

  const activeClimbIdx = activeZoomRange?.climbId
    ? detectedClimbs.findIndex((c) => c.id === activeZoomRange.climbId)
    : -1;

  const handleStepClimb = (delta: -1 | 1) => {
    if (detectedClimbs.length === 0) return;
    const nextIdx =
      activeClimbIdx === -1
        ? delta > 0
          ? 0
          : detectedClimbs.length - 1
        : (activeClimbIdx + delta + detectedClimbs.length) % detectedClimbs.length;
    setZoomRange(buildClimbZoomRange(detectedClimbs[nextIdx], maxKm));
  };

  const eles = gradientProfile.sanitizedElevations;
  const activePoint =
    hoverIndex !== null && coords[hoverIndex]
      ? (() => {
          const km = Number.isFinite(cumDistKm[hoverIndex]) ? cumDistKm[hoverIndex] : 0;
          const ele = eles[hoverIndex] ?? 0;
          const gradePct = gradientProfile.gradesPct[hoverIndex] ?? 0;
          const band = getGradientBand(gradePct);
          const inView = km >= viewStartKm - 0.001 && km <= viewEndKm + 0.001;
          return {
            x: ex(km),
            y: ey(ele),
            km,
            ele,
            gradePct,
            gradeText: formatGradientPct(gradePct),
            gradeBand: band,
            inView,
            surface: SURFACE_LABELS[coordSurfaces[hoverIndex] || 'other'],
          };
        })()
      : null;

  const maxGradePctShown = rangeStats ? rangeStats.maxGradePct : gradientProfile.maxGradePct;
  const maxGradeIndexShown = rangeStats ? rangeStats.maxGradeIndex : gradientProfile.maxGradeIndex;
  const maxGradeBand = getGradientBand(maxGradePctShown);
  const maxGradeKm = Number.isFinite(cumDistKm[maxGradeIndexShown])
    ? cumDistKm[maxGradeIndexShown]
    : 0;
  const effectiveSteepRamps =
    typeof steepRampCount === 'number' && Number.isFinite(steepRampCount)
      ? steepRampCount
      : gradientProfile.steepRampCount;

  const brushRect =
    brush && Math.abs(brush.currentClientX - brush.startClientX) >= 3
      ? {
          x: Math.min(ex(brush.startKm), ex(brush.currentKm)),
          width: Math.max(1, Math.abs(ex(brush.currentKm) - ex(brush.startKm))),
        }
      : null;

  const strokeGradId = `elev-grade-stroke-${uid}`;
  const areaGradId = `elev-grade-area-${uid}`;

  return (
    <div className="bg-slate-900/95 border-t border-slate-800 px-3 py-2.5 select-none">
      <div className="flex flex-col md:flex-row md:items-start gap-3">
        <div className="w-full md:max-w-[500px] shrink-0">
          {/* Header Row */}
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs mb-1">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <span className="font-medium text-slate-200">Elevation Profile</span>
              {gradientProfile.hasValidElevation && (
                <>
                  <button
                    type="button"
                    data-testid="elevation-max-grade"
                    title={`Steepest smoothed section (${formatGradientPct(maxGradePctShown)} at ${maxGradeKm.toFixed(1)} km)`}
                    onMouseEnter={() => onHoverIndex(maxGradeIndexShown)}
                    onMouseLeave={() => onHoverIndex(null)}
                    onClick={() => onHoverIndex(maxGradeIndexShown)}
                    className={`px-1.5 py-0.5 rounded bg-slate-950/80 border border-slate-800 hover:border-slate-600 font-mono text-[10px] font-semibold transition ${maxGradeBand.textClass}`}
                  >
                    Max {formatGradientPct(maxGradePctShown)}
                  </button>
                  {!isZoomed && effectiveSteepRamps > 0 && (
                    <span
                      data-testid="elevation-steep-ramps"
                      className="px-1.5 py-0.5 rounded bg-rose-500/10 border border-rose-500/30 text-rose-300 font-mono text-[10px]"
                    >
                      {effectiveSteepRamps} {effectiveSteepRamps === 1 ? 'ramp' : 'ramps'} ≥8%
                    </span>
                  )}
                </>
              )}
            </div>

            {activePoint ? (
              <span
                data-testid="elevation-hover-readout"
                className="font-mono text-[11px] sm:text-xs text-amber-300 font-semibold"
              >
                {activePoint.km.toFixed(1)} km · {Math.round(activePoint.ele)} m ·{' '}
                <span
                  data-testid="elevation-hover-grade"
                  className={activePoint.gradeBand.textClass}
                >
                  {activePoint.gradeText}
                </span>{' '}
                ·{' '}
                <span className={activePoint.surface.colorClass}>{activePoint.surface.label}</span>
              </span>
            ) : (
              <span className="text-slate-400 text-[11px]">
                {touchSelectMode
                  ? 'Drag across graph to zoom range'
                  : 'Hover or drag graph to zoom'}
              </span>
            )}
          </div>

          {/* Detected Climbs Chip Bar (or subtle flat-route hint) + Mobile Touch Select Toggle */}
          {gradientProfile.hasValidElevation && (
            <div className="flex items-center gap-1.5 mb-1.5">
              {detectedClimbs.length > 0 ? (
                <div
                  data-testid="climb-chips-bar"
                  className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto pb-0.5"
                >
                  {detectedClimbs.map((climb) => {
                    const active = activeZoomRange?.climbId === climb.id;
                    const avgBand = getGradientBand(climb.avgGradePct);
                    return (
                      <button
                        key={climb.id}
                        type="button"
                        data-testid={`climb-chip-${climb.id}`}
                        aria-pressed={active}
                        onClick={() => handleSelectClimbChip(climb)}
                        className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono border transition ${
                          active
                            ? 'bg-sky-500/20 border-sky-400 text-sky-200 font-semibold'
                            : 'bg-slate-950/80 border-slate-800 hover:border-slate-600 text-slate-300'
                        }`}
                      >
                        <Mountain className={`w-2.5 h-2.5 ${avgBand.textClass}`} />
                        <span>
                          {climb.label} · {climb.distKm.toFixed(1)} km · ↑{climb.ascentM} m ·{' '}
                          {climb.avgGradePct.toFixed(1)}%
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <span
                  data-testid="no-climbs-hint"
                  className="flex-1 text-[10px] text-slate-500 truncate"
                >
                  No major climbs detected · drag graph to zoom
                </span>
              )}

              <button
                type="button"
                data-testid="elevation-select-range-toggle"
                aria-pressed={touchSelectMode}
                onClick={() => setTouchSelectMode((v) => !v)}
                title="Toggle touch drag range zoom"
                className={`sm:hidden shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] border transition ${
                  touchSelectMode
                    ? 'bg-sky-500/25 border-sky-400 text-sky-200 font-semibold'
                    : 'bg-slate-950/80 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <ZoomIn className="w-2.5 h-2.5" />
                <span>{touchSelectMode ? 'Selecting…' : 'Select range'}</span>
              </button>
            </div>
          )}

          {/* Main Elevation SVG (Single Graph — Re-scaled when zoomed) */}
          <svg
            data-testid="elevation-profile-svg"
            viewBox={`0 0 ${W} ${H}`}
            style={{ touchAction: touchSelectMode ? 'none' : 'pan-y' }}
            className={`w-full h-28 sm:h-32 block bg-slate-950/60 rounded-lg border transition ${
              isZoomed ? 'border-sky-500/50' : 'border-slate-800'
            } ${brush || touchSelectMode ? 'cursor-ew-resize' : 'cursor-crosshair'}`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={() => finishBrush()}
            onMouseMove={(e) => {
              if (!brushRef.current) {
                handleHoverAtClientX(e.clientX, e.currentTarget.getBoundingClientRect());
              }
            }}
            onTouchMove={(e) => {
              if (!brushRef.current && e.touches[0]) {
                handleHoverAtClientX(e.touches[0].clientX, e.currentTarget.getBoundingClientRect());
              }
            }}
            onMouseLeave={() => {
              if (!brushRef.current) onHoverIndex(null);
            }}
          >
            <defs>
              <linearGradient
                id={strokeGradId}
                gradientUnits="userSpaceOnUse"
                x1={padL}
                y1="0"
                x2={W - padR}
                y2="0"
              >
                {gradientStops.map((s, idx) => (
                  <stop key={`st-${idx}`} offset={`${s.offsetPct}%`} stopColor={s.stroke} />
                ))}
              </linearGradient>
              <linearGradient
                id={areaGradId}
                gradientUnits="userSpaceOnUse"
                x1={padL}
                y1="0"
                x2={W - padR}
                y2="0"
              >
                {gradientStops.map((s, idx) => (
                  <stop
                    key={`ar-${idx}`}
                    offset={`${s.offsetPct}%`}
                    stopColor={s.fill}
                    stopOpacity="0.28"
                  />
                ))}
              </linearGradient>
            </defs>

            {[minEle, midEle, maxEle].map((lvl) => {
              const y = ey(lvl);
              return (
                <g key={lvl}>
                  <line
                    x1={padL}
                    y1={y}
                    x2={W - padR}
                    y2={y}
                    stroke="#1e293b"
                    strokeDasharray="3,3"
                    strokeWidth="1"
                  />
                  <text x={padL - 5} y={y + 3} textAnchor="end" fill="#94a3b8" fontSize="10">
                    {Math.round(lvl)}m
                  </text>
                </g>
              );
            })}

            <path d={areaD} fill={`url(#${areaGradId})`} />
            <path
              d={lineD}
              fill="none"
              stroke={`url(#${strokeGradId})`}
              strokeWidth="2.4"
              strokeLinejoin="round"
            />

            {brushRect && (
              <rect
                data-testid="elevation-brush-rect"
                x={brushRect.x}
                y={padT}
                width={brushRect.width}
                height={plotH}
                fill="#38bdf8"
                fillOpacity="0.22"
                stroke="#38bdf8"
                strokeWidth="1.2"
                strokeDasharray="3,2"
              />
            )}

            <text data-testid="elevation-axis-start" x={padL} y={H - 4} fill="#64748b" fontSize="10">
              {viewStartKm.toFixed(1)} km
            </text>
            <text
              data-testid="elevation-axis-mid"
              x={padL + plotW / 2}
              y={H - 4}
              textAnchor="middle"
              fill="#64748b"
              fontSize="10"
            >
              {((viewStartKm + viewEndKm) / 2).toFixed(1)} km
            </text>
            <text
              data-testid="elevation-axis-end"
              x={W - padR}
              y={H - 4}
              textAnchor="end"
              fill="#64748b"
              fontSize="10"
            >
              {viewEndKm.toFixed(1)} km
            </text>

            {activePoint && activePoint.inView && (
              <>
                <line
                  x1={activePoint.x}
                  y1={padT}
                  x2={activePoint.x}
                  y2={padT + plotH}
                  stroke="#facc15"
                  strokeWidth="1.5"
                  strokeDasharray="3,2"
                />
                <circle
                  cx={activePoint.x}
                  cy={activePoint.y}
                  r="4.5"
                  fill={activePoint.gradeBand.stroke}
                  stroke="#0f172a"
                  strokeWidth="1.5"
                />
              </>
            )}
          </svg>

          {/* Zoomed Range Stats & Controls */}
          {isZoomed && rangeStats && (
            <div
              data-testid="elevation-zoom-bar"
              className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5 rounded-lg bg-sky-500/10 border border-sky-500/30 px-2 py-1 text-[10px]"
            >
              <span data-testid="elevation-zoom-stats" className="font-mono text-sky-200">
                {rangeStats.startKm.toFixed(1)}–{rangeStats.endKm.toFixed(1)} km ·{' '}
                {rangeStats.distKm.toFixed(1)} km · ↑{rangeStats.ascentM} m · Ø{' '}
                {formatGradientPct(rangeStats.avgGradePct)} · Max{' '}
                {formatGradientPct(rangeStats.maxGradePct)}
              </span>

              <div className="flex flex-wrap items-center gap-1">
                {detectedClimbs.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleStepClimb(-1)}
                      aria-label="Previous climb"
                      title="Previous climb"
                      className="p-0.5 rounded bg-slate-900/90 border border-slate-700 hover:border-sky-400 text-slate-300"
                    >
                      <ChevronLeft className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStepClimb(1)}
                      aria-label="Next climb"
                      title="Next climb"
                      className="p-0.5 rounded bg-slate-900/90 border border-slate-700 hover:border-sky-400 text-slate-300"
                    >
                      <ChevronRight className="w-3 h-3" />
                    </button>
                  </>
                )}

                <button
                  type="button"
                  data-testid="elevation-highlight-map-toggle"
                  aria-pressed={effectiveHighlightOnMap}
                  onClick={handleToggleHighlight}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border font-medium transition ${
                    effectiveHighlightOnMap
                      ? 'bg-sky-500/25 border-sky-400 text-sky-100'
                      : 'bg-slate-900/90 border-slate-700 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  <MapIcon className="w-2.5 h-2.5" />
                  <span>Highlight on map</span>
                </button>

                {effectiveHighlightOnMap && onFitZoomedOnMap && (
                  <button
                    type="button"
                    data-testid="elevation-fit-map-btn"
                    onClick={onFitZoomedOnMap}
                    title="Fit map to highlighted section"
                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-900/90 border border-slate-700 hover:border-sky-400 text-sky-200 font-medium transition"
                  >
                    <Crosshair className="w-2.5 h-2.5" />
                    <span>Fit</span>
                  </button>
                )}

                <button
                  type="button"
                  data-testid="elevation-reset-zoom"
                  onClick={() => setZoomRange(null)}
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-900/90 border border-slate-700 hover:border-amber-400 text-amber-200 font-medium transition"
                >
                  <RotateCcw className="w-2.5 h-2.5" />
                  <span>Reset zoom</span>
                </button>
              </div>
            </div>
          )}

          {/* Compact gradient color legend (always 1 slim row on sm+, collapsible on narrow mobile) */}
          <div className="mt-1 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowMobileLegend((v) => !v)}
              aria-expanded={showMobileLegend}
              className="sm:hidden text-[10px] text-slate-400 hover:text-slate-200 underline underline-offset-2"
            >
              {showMobileLegend ? 'Hide gradient legend' : 'Gradient legend'}
            </button>
            <div
              data-testid="elevation-gradient-legend"
              className={`${showMobileLegend ? 'flex' : 'hidden'} sm:flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] text-slate-400`}
            >
              <span className="text-slate-500 font-medium">Grade:</span>
              {GRADIENT_BANDS.map((band) => (
                <span key={band.id} className="inline-flex items-center gap-1" title={band.label}>
                  <span className={`w-2 h-2 rounded-full ${band.swatchClass}`} />
                  <span>{band.shortLabel}</span>
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap md:flex-col gap-2 text-xs text-slate-300">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 hidden md:block">
            Surface Breakdown{' '}
            <span className="font-normal normal-case">
              ({isZoomed ? 'full route · click to highlight' : 'click to highlight'})
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {(
              [
                {
                  id: 'asphalt' as SurfaceFilter,
                  label: 'Asphalt',
                  value: pct(surfaces.asphalt + surfaces.paved),
                  dot: 'bg-sky-400',
                  always: true,
                },
                {
                  id: 'gravel' as SurfaceFilter,
                  label: 'Gravel',
                  value: pct(surfaces.gravel),
                  dot: 'bg-amber-400',
                  always: false,
                },
                {
                  id: 'unpaved' as SurfaceFilter,
                  label: 'Unpaved',
                  value: pct(surfaces.unpaved),
                  dot: 'bg-emerald-400',
                  always: false,
                },
                {
                  id: 'cobbles' as SurfaceFilter,
                  label: 'Cobbles',
                  value: pct(surfaces.cobbles),
                  dot: 'bg-rose-400',
                  always: false,
                },
              ]
            )
              .filter((item) => item.always || item.value > 0)
              .map((item) => {
                const active = selectedSurface === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => onSelectSurface(active ? null : item.id)}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border transition ${
                      active
                        ? 'bg-yellow-400/20 border-yellow-400 text-yellow-200 font-semibold'
                        : 'bg-slate-950/70 border-slate-800 hover:border-slate-600 text-slate-300'
                    }`}
                  >
                    <span className={`w-2.5 h-2.5 rounded-full ${item.dot}`} />
                    <span>
                      {item.label} {item.value}%
                    </span>
                  </button>
                );
              })}
          </div>
        </div>
      </div>
    </div>
  );
};
