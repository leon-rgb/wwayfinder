import React, { useId, useMemo, useState } from 'react';
import type { SurfaceBreakdown, SurfaceCategory } from '../types';
import {
  computeSmoothedGradients,
  formatGradientPct,
  getGradientBand,
  GRADIENT_BANDS,
} from '../utils/elevationGradient';

export type SurfaceFilter = 'asphalt' | 'gravel' | 'unpaved' | 'cobbles';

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
}) => {
  const uid = useId().replace(/:/g, '');
  const [showMobileLegend, setShowMobileLegend] = useState(false);

  const gradientProfile = useMemo(
    () => computeSmoothedGradients(coords, cumDistKm),
    [coords, cumDistKm]
  );

  const maxKm = useMemo(() => {
    const raw = cumDistKm[cumDistKm.length - 1];
    return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : 1;
  }, [cumDistKm]);

  const gradientStops = useMemo<GradientStop[]>(() => {
    const n = coords.length;
    if (n < 2 || !gradientProfile.hasValidElevation) {
      const flatBand = GRADIENT_BANDS[0];
      return [
        { offsetPct: 0, stroke: flatBand.stroke, fill: flatBand.fill },
        { offsetPct: 100, stroke: flatBand.stroke, fill: flatBand.fill },
      ];
    }

    const step = Math.max(1, Math.floor(n / 120));
    const sampled: GradientStop[] = [];
    for (let i = 0; i < n; i += step) {
      const km = Number.isFinite(cumDistKm[i]) ? cumDistKm[i] : 0;
      const offsetPct = Math.max(0, Math.min(100, Math.round((km / maxKm) * 1000) / 10));
      const band = getGradientBand(gradientProfile.gradesPct[i] ?? 0);
      sampled.push({ offsetPct, stroke: band.stroke, fill: band.fill });
    }
    const lastBand = getGradientBand(gradientProfile.gradesPct[n - 1] ?? 0);
    if (sampled.length === 0 || sampled[sampled.length - 1].offsetPct < 100) {
      sampled.push({ offsetPct: 100, stroke: lastBand.stroke, fill: lastBand.fill });
    }

    // Compress interior stops with identical color while keeping transition boundaries crisp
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
  }, [coords.length, cumDistKm, gradientProfile, maxKm]);

  if (coords.length < 2) return null;

  const W = 440;
  const H = 128;
  const padL = 38;
  const padR = 12;
  const padT = 12;
  const padB = 20;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const eles = gradientProfile.sanitizedElevations;
  const minEle = Math.floor(Math.min(...eles) / 10) * 10 - 10;
  const maxEle = Math.ceil(Math.max(...eles) / 10) * 10 + 10;
  const spanEle = Math.max(maxEle - minEle, 20);
  const midEle = Math.round((minEle + maxEle) / 2);

  const ex = (km: number) => padL + (km / maxKm) * plotW;
  const ey = (ele: number) => padT + (1 - (ele - minEle) / spanEle) * plotH;

  const step = Math.max(1, Math.floor(coords.length / 160));
  const pts: { ele: number; km: number }[] = [];
  for (let i = 0; i < coords.length; i += step) {
    const km = Number.isFinite(cumDistKm[i]) ? cumDistKm[i] : 0;
    pts.push({ ele: eles[i] ?? 0, km });
  }
  const lastIdx = coords.length - 1;
  pts.push({
    ele: eles[lastIdx] ?? 0,
    km: Number.isFinite(cumDistKm[lastIdx]) ? cumDistKm[lastIdx] : maxKm,
  });

  const lineD = pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${ex(p.km).toFixed(1)},${ey(p.ele).toFixed(1)}`)
    .join(' ');
  const areaD = `${lineD} L${ex(maxKm).toFixed(1)},${padT + plotH} L${ex(0).toFixed(1)},${padT + plotH} Z`;

  const totalSurf =
    surfaces.asphalt +
      surfaces.paved +
      surfaces.gravel +
      surfaces.unpaved +
      surfaces.cobbles +
      surfaces.other || 1;
  const pct = (v: number) => Math.round((v / totalSurf) * 100);

  const handleMove = (clientX: number, rect: DOMRect) => {
    if (rect.width <= 0) return;
    const svgX = ((clientX - rect.left) / rect.width) * W;
    const km = Math.max(0, Math.min(maxKm, ((svgX - padL) / plotW) * maxKm));
    let bestIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < cumDistKm.length; i++) {
      const d = Math.abs((cumDistKm[i] ?? 0) - km);
      if (d < bestDiff) {
        bestDiff = d;
        bestIdx = i;
      }
    }
    onHoverIndex(bestIdx);
  };

  const activePoint =
    hoverIndex !== null && coords[hoverIndex]
      ? (() => {
          const km = Number.isFinite(cumDistKm[hoverIndex]) ? cumDistKm[hoverIndex] : 0;
          const ele = eles[hoverIndex] ?? 0;
          const gradePct = gradientProfile.gradesPct[hoverIndex] ?? 0;
          const band = getGradientBand(gradePct);
          return {
            x: ex(km),
            y: ey(ele),
            km,
            ele,
            gradePct,
            gradeText: formatGradientPct(gradePct),
            gradeBand: band,
            surface: SURFACE_LABELS[coordSurfaces[hoverIndex] || 'other'],
          };
        })()
      : null;

  const maxGradeBand = getGradientBand(gradientProfile.maxGradePct);
  const maxGradeKm = Number.isFinite(cumDistKm[gradientProfile.maxGradeIndex])
    ? cumDistKm[gradientProfile.maxGradeIndex]
    : 0;
  const effectiveSteepRamps =
    typeof steepRampCount === 'number' && Number.isFinite(steepRampCount)
      ? steepRampCount
      : gradientProfile.steepRampCount;

  const strokeGradId = `elev-grade-stroke-${uid}`;
  const areaGradId = `elev-grade-area-${uid}`;

  return (
    <div className="bg-slate-900/95 border-t border-slate-800 px-3 py-2.5 select-none">
      <div className="flex flex-col md:flex-row md:items-center gap-3">
        <div className="w-full md:max-w-[460px] shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs mb-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-medium text-slate-200">Elevation Profile</span>
              {gradientProfile.hasValidElevation && (
                <>
                  <button
                    type="button"
                    data-testid="elevation-max-grade"
                    title={`Steepest smoothed section (${formatGradientPct(gradientProfile.maxGradePct)} at ${maxGradeKm.toFixed(1)} km)`}
                    onMouseEnter={() => onHoverIndex(gradientProfile.maxGradeIndex)}
                    onMouseLeave={() => onHoverIndex(null)}
                    onClick={() => onHoverIndex(gradientProfile.maxGradeIndex)}
                    className={`px-1.5 py-0.5 rounded bg-slate-950/80 border border-slate-800 hover:border-slate-600 font-mono text-[10px] font-semibold transition ${maxGradeBand.textClass}`}
                  >
                    Max {formatGradientPct(gradientProfile.maxGradePct)}
                  </button>
                  {effectiveSteepRamps > 0 && (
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
              <span className="text-slate-400 text-[11px]">Hover graph or route to inspect</span>
            )}
          </div>

          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="w-full h-28 sm:h-32 block cursor-crosshair bg-slate-950/60 rounded-lg border border-slate-800"
            onMouseMove={(e) => handleMove(e.clientX, e.currentTarget.getBoundingClientRect())}
            onTouchMove={(e) => {
              if (e.touches[0])
                handleMove(e.touches[0].clientX, e.currentTarget.getBoundingClientRect());
            }}
            onMouseLeave={() => onHoverIndex(null)}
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

            <text x={padL} y={H - 4} fill="#64748b" fontSize="10">
              0 km
            </text>
            <text x={padL + plotW / 2} y={H - 4} textAnchor="middle" fill="#64748b" fontSize="10">
              {(maxKm / 2).toFixed(1)} km
            </text>
            <text x={W - padR} y={H - 4} textAnchor="end" fill="#64748b" fontSize="10">
              {maxKm.toFixed(1)} km
            </text>

            {activePoint && (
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
            Surface Breakdown <span className="font-normal normal-case">(click to highlight)</span>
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
