import React from 'react';
import {
  Camera,
  Compass,
  Mountain,
  RotateCcw,
  Settings,
  Ship,
  Trees,
  Wind,
  X,
} from 'lucide-react';
import type { BikeType, ElevationPreference, RouteMode, WeatherMode } from '../types';
import type { AppSettings } from '../services/settings';

interface SettingsModalProps {
  settings: AppSettings;
  onUpdateSettings: (next: AppSettings) => void;
  onApplyDefaultsToPlanner: (settings: AppSettings) => void;
  onResetFactoryDefaults: () => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  onUpdateSettings,
  onApplyDefaultsToPlanner,
  onResetFactoryDefaults,
  onClose,
}) => {
  const patch = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    onUpdateSettings({ ...settings, [key]: value });
  };

  return (
    <div className="fixed inset-0 z-[1000] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto p-5 shadow-2xl space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-semibold text-slate-100 flex items-center gap-2">
            <Settings className="w-4 h-4 text-sky-400" />
            <span>App &amp; Default Routing Settings</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* General App Settings */}
        <div className="space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            General
          </div>
          <label className="flex items-start justify-between gap-3 bg-slate-950/80 border border-slate-800 rounded-xl p-3 cursor-pointer">
            <div className="space-y-0.5">
              <span className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
                <Camera className="w-3.5 h-3.5 text-yellow-400" />
                <span>Show Route Spot Photos</span>
              </span>
              <p className="text-[11px] text-slate-400 leading-snug">
                Fetch and show Panoramax &amp; landmark photos along generated routes. Turn off to
                disable pictures completely and save data.
              </p>
            </div>
            <input
              type="checkbox"
              aria-label="Show route spot photos"
              checked={settings.photosEnabled}
              onChange={(e) => patch('photosEnabled', e.target.checked)}
              className="accent-sky-500 w-4 h-4 mt-0.5 shrink-0"
            />
          </label>
        </div>

        {/* Default Routing Preferences */}
        <div className="space-y-3 pt-2 border-t border-slate-800">
          <div className="flex items-center justify-between gap-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Default Routing Menu Settings
            </div>
            <button
              type="button"
              onClick={onResetFactoryDefaults}
              className="text-[11px] font-medium text-slate-400 hover:text-sky-300 flex items-center gap-1"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Factory Defaults</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-950 rounded-xl border border-slate-800">
            {(
              [
                { id: 'roundtrip', label: 'Round-Trip Loop' },
                { id: 'point_to_point', label: 'Start → End' },
              ] as { id: RouteMode; label: string }[]
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => patch('defaultMode', m.id)}
                className={`py-1.5 rounded-lg text-xs font-medium transition ${
                  settings.defaultMode === m.id
                    ? 'bg-sky-500 text-slate-950 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <label htmlFor="settings-default-dist" className="text-slate-300 font-medium">
                Default Target Distance
              </label>
              <span className="font-mono text-sky-400 font-semibold">
                {settings.defaultTargetDistKm} km
              </span>
            </div>
            <input
              id="settings-default-dist"
              type="range"
              min={15}
              max={120}
              step={5}
              value={settings.defaultTargetDistKm}
              onChange={(e) => patch('defaultTargetDistKm', Number(e.target.value))}
              className="w-full accent-sky-500"
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <label htmlFor="settings-default-run-dist" className="text-slate-300 font-medium">
                Default Running Target Distance
              </label>
              <span className="font-mono text-emerald-400 font-semibold">
                {settings.defaultRunningTargetDistKm ?? 10} km
              </span>
            </div>
            <input
              id="settings-default-run-dist"
              type="range"
              min={5}
              max={50}
              step={1}
              value={settings.defaultRunningTargetDistKm ?? 10}
              onChange={(e) => patch('defaultRunningTargetDistKm', Number(e.target.value))}
              className="w-full accent-emerald-500"
            />
          </div>

          <div className="space-y-1.5">
            <div className="text-xs font-medium text-slate-300">Default Bike &amp; Surface</div>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: 'race', label: 'Race (Asphalt)' },
                  { id: 'asphalt_tour', label: 'Asphalt Tour' },
                  { id: 'gravel', label: 'Gravel' },
                  { id: 'mtb', label: 'MTB / Trail' },
                ] as { id: BikeType; label: string }[]
              ).map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => patch('defaultBikeType', b.id)}
                  className={`py-1.5 px-2.5 rounded-lg text-xs border text-left transition ${
                    settings.defaultBikeType === b.id
                      ? 'bg-sky-500/15 border-sky-400 text-sky-300 font-semibold'
                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {b.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-xs font-medium text-slate-300 flex items-center gap-1.5">
              <Mountain className="w-3.5 h-3.5 text-slate-400" />
              <span>Default Elevation Profile</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(['flat', 'rolling', 'hilly'] as ElevationPreference[]).map((ev) => (
                <button
                  key={ev}
                  type="button"
                  onClick={() => patch('defaultElevationPref', ev)}
                  className={`py-1.5 rounded-lg text-xs capitalize border transition ${
                    settings.defaultElevationPref === ev
                      ? 'bg-sky-500/15 border-sky-400 text-sky-300 font-semibold'
                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {ev}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-xs font-medium text-slate-300">Default Weather Mode</div>
            <div className="grid grid-cols-5 gap-1">
              {(
                [
                  { id: 'auto', label: 'Auto' },
                  { id: 'sunny_dry', label: 'Dry' },
                  { id: 'cold_damp', label: 'Damp' },
                  { id: 'windy', label: 'Wind' },
                  { id: 'rainy', label: 'Rain' },
                ] as { id: WeatherMode; label: string }[]
              ).map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => patch('defaultWeatherMode', w.id)}
                  className={`py-1.5 rounded-lg text-[11px] border transition ${
                    settings.defaultWeatherMode === w.id
                      ? 'bg-sky-500/15 border-sky-400 text-sky-300 font-semibold'
                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {w.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <label className="flex items-center justify-between gap-2 bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-2 cursor-pointer">
              <span className="text-xs text-slate-300 flex items-center gap-1.5">
                <Trees className="w-3.5 h-3.5 text-emerald-400" />
                <span>Avoid Cities &amp; Traffic Lights by Default</span>
              </span>
              <input
                type="checkbox"
                aria-label="Avoid cities by default"
                checked={settings.defaultAvoidCities}
                onChange={(e) => patch('defaultAvoidCities', e.target.checked)}
                className="accent-sky-500 w-4 h-4 shrink-0"
              />
            </label>

            <label className="flex items-center justify-between gap-2 bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-2 cursor-pointer">
              <span className="text-xs text-slate-300 flex items-center gap-1.5">
                <Ship className="w-3.5 h-3.5 text-cyan-400" />
                <span>Avoid Ferries by Default</span>
              </span>
              <input
                type="checkbox"
                aria-label="Avoid ferries by default"
                checked={settings.defaultAvoidFerries}
                onChange={(e) => patch('defaultAvoidFerries', e.target.checked)}
                className="accent-sky-500 w-4 h-4 shrink-0"
              />
            </label>

            <label className="flex items-center justify-between gap-2 bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-2 cursor-pointer">
              <span className="text-xs text-slate-300 flex items-center gap-1.5">
                <Compass className="w-3.5 h-3.5 text-purple-400" />
                <span>Include Popular POIs by Default</span>
              </span>
              <input
                type="checkbox"
                aria-label="Include POIs by default"
                checked={settings.defaultIncludePois}
                onChange={(e) => patch('defaultIncludePois', e.target.checked)}
                className="accent-sky-500 w-4 h-4 shrink-0"
              />
            </label>

            <label className="flex items-center justify-between gap-2 bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-2 cursor-pointer">
              <span className="text-xs text-slate-300 flex items-center gap-1.5">
                <Wind className="w-3.5 h-3.5 text-sky-400" />
                <span>Wind-Aware Routing by Default</span>
              </span>
              <input
                type="checkbox"
                aria-label="Wind-aware routing by default"
                checked={settings.defaultWindAware}
                onChange={(e) => patch('defaultWindAware', e.target.checked)}
                className="accent-sky-500 w-4 h-4 shrink-0"
              />
            </label>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800">
          <button
            type="button"
            onClick={() => onApplyDefaultsToPlanner(settings)}
            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-sky-300 border border-slate-700 text-xs font-medium transition"
          >
            Apply to Current Plan
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold transition"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
