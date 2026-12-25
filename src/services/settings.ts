import type { ActivityMode, BikeType, ElevationPreference, RouteMode, WeatherMode } from '../types';

export const SETTINGS_STORAGE_KEY = 'wwayfinder_settings_v1';

export interface AppSettings {
  /** Master switch to enable or completely disable fetching/showing route photos */
  photosEnabled: boolean;
  /** Default activity mode (legacy missing field defaults to 'cycling') */
  activityMode?: ActivityMode;
  /** Default routing planner settings applied on launch and "Reset to defaults" */
  defaultMode: RouteMode;
  defaultTargetDistKm: number;
  /** Default running target distance in km (5..50, step 1) */
  defaultRunningTargetDistKm?: number;
  defaultBikeType: BikeType;
  defaultElevationPref: ElevationPreference;
  defaultWeatherMode: WeatherMode;
  defaultIncludePois: boolean;
  defaultWindAware: boolean;
  defaultAvoidCities: boolean;
  defaultAvoidFerries: boolean;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  photosEnabled: true,
  activityMode: 'cycling',
  defaultMode: 'roundtrip',
  defaultTargetDistKm: 35,
  defaultRunningTargetDistKm: 10,
  defaultBikeType: 'race',
  defaultElevationPref: 'rolling',
  defaultWeatherMode: 'auto',
  defaultIncludePois: true,
  defaultWindAware: true,
  defaultAvoidCities: true,
  defaultAvoidFerries: true,
};

const VALID_MODES: RouteMode[] = ['roundtrip', 'point_to_point'];
const VALID_BIKES: BikeType[] = ['race', 'asphalt_tour', 'gravel', 'mtb'];
const VALID_ELEVATIONS: ElevationPreference[] = ['flat', 'rolling', 'hilly'];
const VALID_WEATHERS: WeatherMode[] = ['auto', 'sunny_dry', 'cold_damp', 'windy', 'rainy'];

function sanitizeSettings(raw: unknown): AppSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_APP_SETTINGS };
  const obj = raw as Partial<Record<keyof AppSettings, unknown>>;

  const distNum = Number(obj.defaultTargetDistKm);
  const clampedDist = Number.isFinite(distNum)
    ? Math.max(15, Math.min(120, Math.round(distNum / 5) * 5))
    : DEFAULT_APP_SETTINGS.defaultTargetDistKm;

  const runDistNum = Number(obj.defaultRunningTargetDistKm);
  const clampedRunDist = Number.isFinite(runDistNum)
    ? Math.max(5, Math.min(50, Math.round(runDistNum)))
    : (DEFAULT_APP_SETTINGS.defaultRunningTargetDistKm ?? 10);

  return {
    photosEnabled:
      typeof obj.photosEnabled === 'boolean'
        ? obj.photosEnabled
        : DEFAULT_APP_SETTINGS.photosEnabled,
    activityMode: obj.activityMode === 'running' ? 'running' : 'cycling',
    defaultMode: VALID_MODES.includes(obj.defaultMode as RouteMode)
      ? (obj.defaultMode as RouteMode)
      : DEFAULT_APP_SETTINGS.defaultMode,
    defaultTargetDistKm: clampedDist,
    defaultRunningTargetDistKm: clampedRunDist,
    defaultBikeType: VALID_BIKES.includes(obj.defaultBikeType as BikeType)
      ? (obj.defaultBikeType as BikeType)
      : DEFAULT_APP_SETTINGS.defaultBikeType,
    defaultElevationPref: VALID_ELEVATIONS.includes(obj.defaultElevationPref as ElevationPreference)
      ? (obj.defaultElevationPref as ElevationPreference)
      : DEFAULT_APP_SETTINGS.defaultElevationPref,
    defaultWeatherMode: VALID_WEATHERS.includes(obj.defaultWeatherMode as WeatherMode)
      ? (obj.defaultWeatherMode as WeatherMode)
      : DEFAULT_APP_SETTINGS.defaultWeatherMode,
    defaultIncludePois:
      typeof obj.defaultIncludePois === 'boolean'
        ? obj.defaultIncludePois
        : DEFAULT_APP_SETTINGS.defaultIncludePois,
    defaultWindAware:
      typeof obj.defaultWindAware === 'boolean'
        ? obj.defaultWindAware
        : DEFAULT_APP_SETTINGS.defaultWindAware,
    defaultAvoidCities:
      typeof obj.defaultAvoidCities === 'boolean'
        ? obj.defaultAvoidCities
        : DEFAULT_APP_SETTINGS.defaultAvoidCities,
    defaultAvoidFerries:
      typeof obj.defaultAvoidFerries === 'boolean'
        ? obj.defaultAvoidFerries
        : DEFAULT_APP_SETTINGS.defaultAvoidFerries,
  };
}

export function loadAppSettings(): AppSettings {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_APP_SETTINGS };
  }
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_APP_SETTINGS };
    return sanitizeSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_APP_SETTINGS };
  }
}

export function saveAppSettings(next: AppSettings): AppSettings {
  const clean = sanitizeSettings(next);
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // Ignore storage quota or private mode errors
    }
  }
  return clean;
}

export function resetAppSettings(): AppSettings {
  return saveAppSettings({ ...DEFAULT_APP_SETTINGS });
}
