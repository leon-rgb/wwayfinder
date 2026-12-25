import React from 'react';
import { Compass, Wind } from 'lucide-react';
import type { CompassDirection, WeatherData } from '../types';
import {
  COMPASS_DIRECTIONS,
  compassDirectionToBearing,
} from '../utils/compassDirection';

interface CompassDirectionPickerProps {
  value: CompassDirection | null;
  onChange: (next: CompassDirection | null) => void;
  disabled?: boolean;
  weather?: WeatherData | null;
  hideWind?: boolean;
}

function angularDiffDeg(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}

export const CompassDirectionPicker: React.FC<CompassDirectionPickerProps> = ({
  value,
  onChange,
  disabled = false,
  weather = null,
  hideWind = false,
}) => {
  const size = 172;
  const center = size / 2;
  const buttonRadius = 62;
  const selectedBearing = compassDirectionToBearing(value);
  const selectedMeta = value
    ? COMPASS_DIRECTIONS.find((d) => d.id === value) ?? null
    : null;

  const handleSelectDirection = (dir: CompassDirection) => {
    if (disabled) return;
    // Tapping the already active direction resets cleanly back to Auto
    onChange(value === dir ? null : dir);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (e.key === 'Home' || e.key === 'Escape' || e.key === '0') {
      e.preventDefault();
      onChange(null);
      return;
    }
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      const idx = value ? COMPASS_DIRECTIONS.findIndex((d) => d.id === value) : -1;
      onChange(COMPASS_DIRECTIONS[(idx + 1) % COMPASS_DIRECTIONS.length].id);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      const idx = value ? COMPASS_DIRECTIONS.findIndex((d) => d.id === value) : 0;
      onChange(
        COMPASS_DIRECTIONS[(idx - 1 + COMPASS_DIRECTIONS.length) % COMPASS_DIRECTIONS.length].id
      );
    }
  };

  const showWindMarker =
    !hideWind && Boolean(weather && Number.isFinite(weather.windDirDeg) && weather.windKmh >= 8);
  const windAdvisory = (() => {
    if (hideWind || disabled || selectedBearing === null || !weather || weather.windKmh < 15) {
      return null;
    }
    const headDiff = angularDiffDeg(selectedBearing, weather.windDirDeg);
    const tailDiff = angularDiffDeg(selectedBearing, (weather.windDirDeg + 180) % 360);
    if (headDiff <= 40) {
      return `Starts into ${weather.windKmh} km/h ${weather.windDirLabel} headwind (tailwind return)`;
    }
    if (tailDiff <= 40) {
      return `Starts with ${weather.windKmh} km/h ${weather.windDirLabel} tailwind (headwind return)`;
    }
    return null;
  })();

  return (
    <div
      className={`rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 space-y-2 transition ${
        disabled ? 'opacity-55' : ''
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-300 flex items-center gap-1.5">
          <Compass className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span>Preferred Direction</span>
        </span>
        <span
          data-testid="compass-status-label"
          className={`text-[11px] font-medium ${
            disabled
              ? 'text-slate-500'
              : selectedMeta
                ? 'text-sky-300 font-mono'
                : 'text-slate-400'
          }`}
        >
          {disabled
            ? 'Only for round-trips'
            : selectedMeta
              ? `Preferred: ${selectedMeta.label} (${selectedMeta.bearingDeg}°)`
              : hideWind
                ? 'Auto (best terrain)'
                : 'Auto (best terrain & wind)'}
        </span>
      </div>

      <div className="flex flex-col items-center">
        <div
          role="radiogroup"
          aria-label="Preferred route direction"
          aria-disabled={disabled}
          onKeyDown={handleKeyDown}
          style={{ width: `${size}px`, height: `${size}px` }}
          className="relative select-none shrink-0"
        >
          {/* Decorative dial, directional pointer, and subtle wind-from rim marker */}
          <svg
            viewBox={`0 0 ${size} ${size}`}
            className="w-full h-full pointer-events-none"
            aria-hidden="true"
          >
            <circle
              cx={center}
              cy={center}
              r={74}
              fill="#020617"
              fillOpacity="0.65"
              stroke="#1e293b"
              strokeWidth="1.5"
            />
            <circle
              cx={center}
              cy={center}
              r={33}
              fill="none"
              stroke="#1e293b"
              strokeDasharray="2,3"
              strokeWidth="1"
            />
            {[0, 90, 180, 270].map((deg) => (
              <line
                key={deg}
                x1={center}
                y1={center - 74}
                x2={center}
                y2={center - 68}
                stroke="#334155"
                strokeWidth="1.2"
                transform={`rotate(${deg} ${center} ${center})`}
              />
            ))}

            {selectedBearing !== null && !disabled && (
              <g transform={`rotate(${selectedBearing} ${center} ${center})`}>
                <path
                  d={`M ${center} ${center} L ${center - 15} ${center - 46} A 48 48 0 0 1 ${center + 15} ${center - 46} Z`}
                  fill="#38bdf8"
                  fillOpacity="0.18"
                />
                <line
                  x1={center}
                  y1={center - 20}
                  x2={center}
                  y2={center - 44}
                  stroke="#38bdf8"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
                <polygon
                  points={`${center},${center - 49} ${center - 4.5},${center - 41} ${center + 4.5},${center - 41}`}
                  fill="#38bdf8"
                />
              </g>
            )}

            {showWindMarker && weather && (
              <g
                data-testid="compass-wind-marker"
                transform={`rotate(${weather.windDirDeg} ${center} ${center})`}
              >
                <title>{`Wind from ${weather.windDirLabel} (${weather.windKmh} km/h)`}</title>
                <circle cx={center} cy={center - 80} r="3.2" fill="#22d3ee" />
                <polygon
                  points={`${center},${center - 73} ${center - 3},${center - 78} ${center + 3},${center - 78}`}
                  fill="#22d3ee"
                />
              </g>
            )}
          </svg>

          {/* 8 cardinal/intercardinal radio buttons */}
          {COMPASS_DIRECTIONS.map((dir) => {
            const rad = ((dir.bearingDeg - 90) * Math.PI) / 180;
            const left = center + Math.cos(rad) * buttonRadius;
            const top = center + Math.sin(rad) * buttonRadius;
            const active = !disabled && value === dir.id;

            return (
              <button
                key={dir.id}
                type="button"
                role="radio"
                aria-checked={active}
                aria-label={`${dir.fullName} (${dir.bearingDeg}°)`}
                disabled={disabled}
                onClick={() => handleSelectDirection(dir.id)}
                style={{
                  left: `${left.toFixed(1)}px`,
                  top: `${top.toFixed(1)}px`,
                  transform: 'translate(-50%, -50%)',
                }}
                className={`absolute w-[34px] h-[34px] rounded-full text-[11px] font-semibold border flex items-center justify-center transition focus:outline-none focus:ring-2 focus:ring-sky-400/70 disabled:cursor-not-allowed ${
                  active
                    ? 'bg-sky-500 text-slate-950 border-sky-300 shadow-md shadow-sky-500/35 font-bold'
                    : 'bg-slate-950/90 text-slate-300 border-slate-700 hover:border-sky-400/60 hover:text-sky-200'
                }`}
              >
                {dir.label}
              </button>
            );
          })}

          {/* Center Auto radio button */}
          <button
            type="button"
            role="radio"
            aria-checked={!disabled && value === null}
            aria-label="Auto (best terrain and wind)"
            disabled={disabled}
            onClick={() => !disabled && onChange(null)}
            style={{
              left: `${center}px`,
              top: `${center}px`,
              transform: 'translate(-50%, -50%)',
            }}
            className={`absolute w-11 h-11 rounded-full text-[11px] font-semibold border flex items-center justify-center transition focus:outline-none focus:ring-2 focus:ring-sky-400/70 disabled:cursor-not-allowed ${
              !disabled && value === null
                ? 'bg-sky-500/20 text-sky-200 border-sky-400 shadow-inner'
                : 'bg-slate-950 text-slate-400 border-slate-700 hover:border-slate-500 hover:text-slate-200'
            }`}
          >
            Auto
          </button>
        </div>

        {disabled ? (
          <p className="text-[11px] text-slate-400 text-center mt-1">
            Only for round-trips — direction is defined by Start → End.
          </p>
        ) : (
          <div className="w-full space-y-1 mt-1">
            {windAdvisory && (
              <div
                data-testid="compass-wind-advisory"
                className="flex items-center justify-center gap-1 text-[10px] text-cyan-300 text-center"
              >
                <Wind className="w-3 h-3 shrink-0" />
                <span>{windAdvisory}</span>
              </div>
            )}
            <p className="text-[10px] text-slate-500 text-center">
              {value
                ? 'Tap the active direction or Auto to return to automatic selection.'
                : 'Optional: pick a compass sector (±20°) to steer your loop.'}
              {showWindMarker && weather
                ? ` · Cyan dot: wind from ${weather.windDirLabel} (${weather.windKmh} km/h)`
                : ''}
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
