import React from 'react';
import type { SurfaceBreakdown } from '../types';

interface ElevationProfileProps {
  coords: [number, number, number][];
  cumDistKm: number[];
  surfaces: SurfaceBreakdown;
  onHoverPoint: (pt: [number, number] | null) => void;
}

export const ElevationProfile: React.FC<ElevationProfileProps> = ({
  coords,
  cumDistKm,
  surfaces,
  onHoverPoint,
}) => {
  const [hoverInfo, setHoverInfo] = React.useState<{ x: number; y: number; km: number; ele: number } | null>(null);

  if (coords.length < 2) return null;

  const W = 600;
  const H = 96;
  const padL = 34;
  const padR = 10;
  const padT = 10;
  const padB = 18;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const maxKm = cumDistKm[cumDistKm.length - 1] || 1;
  const eles = coords.map((c) => c[2]);
  const minEle = Math.floor(Math.min(...eles) / 10) * 10 - 10;
  const maxEle = Math.ceil(Math.max(...eles) / 10) * 10 + 10;
  const spanEle = Math.max(maxEle - minEle, 20);

  const ex = (km: number) => padL + (km / maxKm) * plotW;
  const ey = (ele: number) => padT + (1 - (ele - minEle) / spanEle) * plotH;

  // Downsample for fast SVG rendering
  const step = Math.max(1, Math.floor(coords.length / 160));
  const pts: { lon: number; lat: number; ele: number; km: number }[] = [];
  for (let i = 0; i < coords.length; i += step) {
    pts.push({ lon: coords[i][0], lat: coords[i][1], ele: coords[i][2], km: cumDistKm[i] });
  }
  const lastIdx = coords.length - 1;
  pts.push({
    lon: coords[lastIdx][0],
    lat: coords[lastIdx][1],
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
    let best = pts[0];
    let bestDiff = Infinity;
    for (const p of pts) {
      const d = Math.abs(p.km - km);
      if (d < bestDiff) {
        bestDiff = d;
        best = p;
      }
    }
    setHoverInfo({ x: ex(best.km), y: ey(best.ele), km: best.km, ele: best.ele });
    onHoverPoint([best.lon, best.lat]);
  };

  return (
    <div className="bg-slate-900/95 border-t border-slate-800 px-3 py-2 select-none">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-1">
        <div className="flex items-center gap-3 text-slate-400">
          <span className="font-medium text-slate-200">Elevation</span>
          {hoverInfo ? (
            <span className="font-mono text-amber-400">
              {hoverInfo.km.toFixed(1)} km · {Math.round(hoverInfo.ele)} m
            </span>
          ) : (
            <span>Hover to inspect</span>
          )}
        </div>
        <div className="flex items-center gap-2 text-[11px] text-slate-400">
          <span className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-sky-400" />
            Asphalt {pct(surfaces.asphalt + surfaces.paved)}%
          </span>
          {pct(surfaces.gravel) > 0 && (
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-amber-400" />
              Gravel {pct(surfaces.gravel)}%
            </span>
          )}
          {pct(surfaces.cobbles) > 0 && (
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-rose-400" />
              Cobbles {pct(surfaces.cobbles)}%
            </span>
          )}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-20 block cursor-crosshair"
        onMouseMove={(e) => handleMove(e.clientX, e.currentTarget.getBoundingClientRect())}
        onTouchMove={(e) => {
          if (e.touches[0]) handleMove(e.touches[0].clientX, e.currentTarget.getBoundingClientRect());
        }}
        onMouseLeave={() => {
          setHoverInfo(null);
          onHoverPoint(null);
        }}
      >
        <defs>
          <linearGradient id="velograd" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.4" />
            <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.03" />
          </linearGradient>
        </defs>
        <text x={padL - 4} y={padT + 8} textAnchor="end" fill="#94a3b8" fontSize="10">
          {Math.round(maxEle)}m
        </text>
        <text x={padL - 4} y={padT + plotH} textAnchor="end" fill="#94a3b8" fontSize="10">
          {Math.round(minEle)}m
        </text>
        <path d={areaD} fill="url(#velograd)" />
        <path d={lineD} fill="none" stroke="#38bdf8" strokeWidth="2" />
        <text x={padL} y={H - 3} fill="#64748b" fontSize="10">
          0 km
        </text>
        <text x={W - padR} y={H - 3} textAnchor="end" fill="#64748b" fontSize="10">
          {maxKm.toFixed(1)} km
        </text>
        {hoverInfo && (
          <>
            <line
              x1={hoverInfo.x}
              y1={padT}
              x2={hoverInfo.x}
              y2={padT + plotH}
              stroke="#f59e0b"
              strokeWidth="1.5"
              strokeDasharray="3,2"
            />
            <circle cx={hoverInfo.x} cy={hoverInfo.y} r="4" fill="#f59e0b" stroke="#0f172a" strokeWidth="1.5" />
          </>
        )}
      </svg>
    </div>
  );
};
