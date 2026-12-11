import React from 'react';
import type { SurfaceBreakdown, SurfaceCategory } from '../types';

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
}

const SURFACE_LABELS: Record<SurfaceCategory, { label: string; colorClass: string }> = {
  asphalt: { label: 'Asphalt', colorClass: 'text-sky-300' },
  paved: { label: 'Paved', colorClass: 'text-sky-300' },
  gravel: { label: 'Gravel', colorClass: 'text-amber-300' },
  unpaved: { label: 'Unpaved', colorClass: 'text-emerald-300' },
  cobbles: { label: 'Cobbles', colorClass: 'text-rose-300' },
  other: { label: 'Mixed / Road', colorClass: 'text-slate-300' },
};

export const ElevationProfile: React.FC<ElevationProfileProps> = ({
  coords,
  coordSurfaces,
  cumDistKm,
  surfaces,
  hoverIndex,
  onHoverIndex,
  selectedSurface,
  onSelectSurface,
}) => {
  if (coords.length < 2) return null;

  const W = 440;
  const H = 128;
  const padL = 38;
  const padR = 12;
  const padT = 12;
  const padB = 20;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const maxKm = cumDistKm[cumDistKm.length - 1] || 1;
  const eles = coords.map((c) => c[2]);
  const minEle = Math.floor(Math.min(...eles) / 10) * 10 - 10;
  const maxEle = Math.ceil(Math.max(...eles) / 10) * 10 + 10;
  const spanEle = Math.max(maxEle - minEle, 20);
  const midEle = Math.round((minEle + maxEle) / 2);

  const ex = (km: number) => padL + (km / maxKm) * plotW;
  const ey = (ele: number) => padT + (1 - (ele - minEle) / spanEle) * plotH;

  const step = Math.max(1, Math.floor(coords.length / 160));
  const pts: { ele: number; km: number }[] = [];
  for (let i = 0; i < coords.length; i += step) {
    pts.push({ ele: coords[i][2], km: cumDistKm[i] });
  }
  const lastIdx = coords.length - 1;
  pts.push({
    ele: coords[lastIdx][2],
    km: cumDistKm[lastIdx],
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
    const svgX = ((clientX - rect.left) / rect.width) * W;
    const km = Math.max(0, Math.min(maxKm, ((svgX - padL) / plotW) * maxKm));
    let bestIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < cumDistKm.length; i++) {
      const d = Math.abs(cumDistKm[i] - km);
      if (d < bestDiff) {
        bestDiff = d;
        bestIdx = i;
      }
    }
    onHoverIndex(bestIdx);
  };

  const activePoint =
    hoverIndex !== null && coords[hoverIndex]
      ? {
          x: ex(cumDistKm[hoverIndex]),
          y: ey(coords[hoverIndex][2]),
          km: cumDistKm[hoverIndex],
          ele: coords[hoverIndex][2],
          surface: SURFACE_LABELS[coordSurfaces[hoverIndex] || 'other'],
        }
      : null;

  return (
    <div className="bg-slate-900/95 border-t border-slate-800 px-3 py-2.5 select-none">
      <div className="flex flex-col md:flex-row md:items-center gap-3">
        <div className="w-full md:max-w-[460px] shrink-0">
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="font-medium text-slate-200">Elevation Profile</span>
            {activePoint ? (
              <span className="font-mono text-amber-300 font-semibold">
                {activePoint.km.toFixed(1)} km · {Math.round(activePoint.ele)} m ·{' '}
                <span className={activePoint.surface.colorClass}>{activePoint.surface.label}</span>
              </span>
            ) : (
              <span className="text-slate-400">Hover graph or route to inspect</span>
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
              <linearGradient id="velograd" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#db2777" stopOpacity="0.45" />
                <stop offset="100%" stopColor="#db2777" stopOpacity="0.04" />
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

            <path d={areaD} fill="url(#velograd)" />
            <path d={lineD} fill="none" stroke="#f43f5e" strokeWidth="2.4" strokeLinejoin="round" />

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
                  fill="#facc15"
                  stroke="#0f172a"
                  strokeWidth="1.5"
                />
              </>
            )}
          </svg>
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
