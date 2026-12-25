export type ActivityMode = 'cycling' | 'running';
export type BikeType = 'race' | 'asphalt_tour' | 'gravel' | 'mtb';
export type ElevationPreference = 'flat' | 'rolling' | 'hilly';
export type WeatherMode = 'auto' | 'sunny_dry' | 'cold_damp' | 'windy' | 'rainy';
export type RouteMode = 'roundtrip' | 'point_to_point';
export type CompassDirection = 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW';

export interface GeoPoint {
  lat: number;
  lon: number;
  label: string;
}

export interface Waypoint {
  id: string;
  lat: number;
  lon: number;
  label: string;
  isPoi?: boolean;
}

export interface POI {
  id: string;
  lat: number;
  lon: number;
  name: string;
  category: 'viewpoint' | 'castle' | 'cafe' | 'peak' | 'water' | 'supermarket' | 'bakery';
}

export interface WeatherData {
  tempC: number;
  windKmh: number;
  windDirDeg: number;
  windDirLabel: string;
  tailwindDirLabel: string;
  precipMm: number;
  recentRainMm: number;
  weatherCode: number;
  summary: string;
  advice: string;
  isDampOrCold: boolean;
}

export type SurfaceCategory = 'asphalt' | 'paved' | 'gravel' | 'unpaved' | 'cobbles' | 'other';

export interface SurfaceBreakdown {
  asphalt: number;
  paved: number;
  gravel: number;
  unpaved: number;
  cobbles: number;
  other: number;
}

import type { RouteQualityReport } from './services/routeQuality';

export interface GeneratedRoute {
  name?: string;
  activityMode?: ActivityMode;
  coords: [number, number, number][]; // [lon, lat, ele]
  coordSurfaces: SurfaceCategory[];
  cumDistKm: number[];
  distKm: number;
  ascentM: number;
  descentM: number;
  estMinutes: number;
  surfaces: SurfaceBreakdown;
  quality?: RouteQualityReport;
  gpx: string;
  tcx: string;
  waypoints: Waypoint[];
  poisNearby: POI[];
}

export interface RouteRequestConfig {
  activityMode?: ActivityMode;
  mode: RouteMode;
  start: GeoPoint;
  end?: GeoPoint;
  targetDistKm: number;
  elevationPref: ElevationPreference;
  bikeType: BikeType;
  weatherMode: WeatherMode;
  includePois: boolean;
  windAware: boolean;
  avoidCities?: boolean;
  /** Avoid ferry crossings (default true) */
  avoidFerries?: boolean;
  /** Optional 8-way compass direction override for round-trip loops (null/undefined = Auto) */
  preferredDirection?: CompassDirection | null;
  /** Internal/benchmark hook to evaluate purely generic global routing without DE regional anchors */
  disableRegionalAnchors?: boolean;
}

export interface RoutePhoto {
  id: string;
  lat: number;
  lon: number;
  routeKm: number;
  title: string;
  thumbUrl: string;
  fullUrl: string;
  source: 'panoramax' | 'wikipedia' | 'commons';
  attribution: string;
  sourceUrl?: string;
  distanceFromRouteM?: number;
  categoryLabel?: string;
}
