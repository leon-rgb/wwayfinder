import type {
  ActivityMode,
  BikeType,
  ElevationPreference,
  GeneratedRoute,
  POI,
  RouteRequestConfig,
  SurfaceBreakdown,
  SurfaceCategory,
  Waypoint,
  WeatherData,
} from '../types';
import { getExportSportType } from './routeExport';
import {
  analyzeRouteCivilization,
  analyzeRouteFerries,
  analyzeRouteGeometry,
  analyzeRouteSmoothness,
  classifySurfaceTag,
  computeCompositeRouteScore,
  evaluateRouteQuality,
  hasExplicitSurfaceTag,
  shouldAcceptFallbackRoute,
} from './routeQuality';
import {
  compassDirectionToBearing,
  getPreferredDirectionCandidates,
} from '../utils/compassDirection';

type AnchorTerrain = 'flat' | 'rolling' | 'hilly';

interface RegionalAnchor {
  id: string;
  lat: number;
  lon: number;
  name: string;
  terrain: AnchorTerrain;
  eleM: number;
  surface?: 'road' | 'offroad';
  urban?: boolean;
}

interface UrbanAvoidZone {
  name: string;
  lat: number;
  lon: number;
  radiusM: number;
  weight: number;
}

// Curated metropolitan & dense town centers avoided with soft BRouter nogos when "Avoid Cities" is ON
const URBAN_AVOID_ZONES: UrbanAvoidZone[] = [
  // Stuttgart metro & dense suburbs
  { name: 'Stuttgart Center', lat: 48.7758, lon: 9.1829, radiusM: 3800, weight: 28 },
  { name: 'Bad Cannstatt', lat: 48.8050, lon: 9.2180, radiusM: 2000, weight: 22 },
  { name: 'Stuttgart-Feuerbach / Zuffenhausen', lat: 48.8260, lon: 9.1660, radiusM: 2100, weight: 22 },
  { name: 'Stuttgart-Vaihingen', lat: 48.7310, lon: 9.1110, radiusM: 1800, weight: 20 },
  { name: 'Ludwigsburg Center', lat: 48.8973, lon: 9.1918, radiusM: 1900, weight: 22 },
  { name: 'Kornwestheim Center', lat: 48.8605, lon: 9.1850, radiusM: 1100, weight: 14 },
  { name: 'Fellbach Center', lat: 48.8095, lon: 9.2775, radiusM: 1300, weight: 18 },
  { name: 'Waiblingen Center', lat: 48.8315, lon: 9.3170, radiusM: 1400, weight: 18 },
  { name: 'Esslingen Center', lat: 48.7425, lon: 9.3070, radiusM: 1800, weight: 22 },
  { name: 'Bietigheim-Bissingen Center', lat: 48.9595, lon: 9.1295, radiusM: 1400, weight: 18 },
  { name: 'Leonberg Center', lat: 48.8015, lon: 9.0135, radiusM: 1300, weight: 16 },
  { name: 'Sindelfingen / Böblingen', lat: 48.6980, lon: 9.0080, radiusM: 2400, weight: 22 },
  { name: 'Heilbronn Center', lat: 49.1427, lon: 9.2109, radiusM: 2400, weight: 22 },
  { name: 'Backnang Center', lat: 48.9465, lon: 9.4310, radiusM: 1400, weight: 16 },
  { name: 'Schorndorf Center', lat: 48.8055, lon: 9.5270, radiusM: 1300, weight: 16 },
  { name: 'Göppingen Center', lat: 48.7035, lon: 9.6525, radiusM: 1800, weight: 18 },
  { name: 'Pforzheim Center', lat: 48.8922, lon: 8.6946, radiusM: 2200, weight: 20 },
  { name: 'Tübingen Center', lat: 48.5216, lon: 9.0576, radiusM: 1600, weight: 18 },
  { name: 'Reutlingen Center', lat: 48.4914, lon: 9.2043, radiusM: 2000, weight: 20 },
  // Major German urban centers (for trips outside the Stuttgart region)
  { name: 'Karlsruhe Center', lat: 49.0069, lon: 8.4037, radiusM: 3200, weight: 24 },
  { name: 'Mannheim Center', lat: 49.4875, lon: 8.4660, radiusM: 3400, weight: 24 },
  { name: 'Heidelberg Center', lat: 49.3988, lon: 8.6724, radiusM: 2200, weight: 20 },
  { name: 'Ulm Center', lat: 48.4011, lon: 9.9876, radiusM: 2400, weight: 22 },
  { name: 'Munich Center', lat: 48.1351, lon: 11.5820, radiusM: 4800, weight: 28 },
  { name: 'Frankfurt Center', lat: 50.1109, lon: 8.6821, radiusM: 4500, weight: 28 },
  { name: 'Nuremberg Center', lat: 49.4521, lon: 11.0767, radiusM: 3600, weight: 24 },
  { name: 'Freiburg Center', lat: 47.9990, lon: 7.8421, radiusM: 2200, weight: 20 },
  { name: 'Cologne Center', lat: 50.9375, lon: 6.9603, radiusM: 4500, weight: 28 },
  { name: 'Berlin Center', lat: 52.5200, lon: 13.4050, radiusM: 5500, weight: 28 },
  { name: 'Hamburg Center', lat: 53.5511, lon: 9.9937, radiusM: 4800, weight: 28 },
];

// Curated through-road cycling corridor anchors around Stuttgart, Kornwestheim, Ludwigsburg & Heilbronn
const REGIONAL_CYCLING_ANCHORS: RegionalAnchor[] = [
  // Hills & climbs (verified elevations & through-roads around Kornwestheim / Stuttgart / Remstal / Stromberg)
  { id: 'anchor-solitude', lat: 48.7868, lon: 9.0842, name: 'Schloss Solitude Climb', terrain: 'hilly', eleM: 494 },
  { id: 'anchor-schillerhoehe', lat: 48.7885, lon: 9.0685, name: 'Gerlingen Schillerhöhe', terrain: 'hilly', eleM: 489 },
  { id: 'anchor-birkenkopf', lat: 48.7658, lon: 9.1325, name: 'Birkenkopf · Rotenwald Climb', terrain: 'hilly', eleM: 486, urban: true },
  { id: 'anchor-frauenkopf', lat: 48.7645, lon: 9.2135, name: 'Stuttgart Frauenkopf Climb', terrain: 'hilly', eleM: 442, urban: true },
  { id: 'anchor-bopser', lat: 48.7558, lon: 9.1905, name: 'Bopser · Fernsehturm Climb', terrain: 'hilly', eleM: 483, urban: true },
  { id: 'anchor-engelberg', lat: 48.8015, lon: 9.0195, name: 'Leonberg Engelberg Climb', terrain: 'hilly', eleM: 481 },
  { id: 'anchor-buocher-hoehe', lat: 48.8470, lon: 9.4240, name: 'Buocher Höhe Climb', terrain: 'hilly', eleM: 510 },
  { id: 'anchor-manolzweiler', lat: 48.7655, lon: 9.4150, name: 'Schurwald · Manolzweiler', terrain: 'hilly', eleM: 485 },
  { id: 'anchor-kappelberg', lat: 48.7985, lon: 9.2885, name: 'Kappelberg · Fellbach Climb', terrain: 'hilly', eleM: 469 },
  { id: 'anchor-korber-kopf', lat: 48.8548, lon: 9.3685, name: 'Korber Kopf Climb', terrain: 'hilly', eleM: 436 },
  { id: 'anchor-jaegerhaus', lat: 48.7860, lon: 9.3180, name: 'Kernen · Stetten Jägerhaus', terrain: 'hilly', eleM: 418 },
  { id: 'anchor-killesberg', lat: 48.7928, lon: 9.1605, name: 'Killesberg · Bismarckturm', terrain: 'hilly', eleM: 404, urban: true },
  { id: 'anchor-hohenhaslach', lat: 48.9990, lon: 9.0155, name: 'Stromberg · Hohenhaslach', terrain: 'hilly', eleM: 405 },
  { id: 'anchor-ochsenbach', lat: 49.0265, lon: 8.9790, name: 'Stromberg · Ochsenbach Climb', terrain: 'hilly', eleM: 410 },
  { id: 'anchor-schnait-ridge', lat: 48.7920, lon: 9.3835, name: 'Remstal · Schnait Vineyard Climb', terrain: 'hilly', eleM: 425 },
  { id: 'anchor-kleinheppach', lat: 48.8365, lon: 9.3800, name: 'Kleinheppacher Kopf', terrain: 'hilly', eleM: 393 },
  { id: 'anchor-wunnenstein', lat: 49.0315, lon: 9.2775, name: 'Wunnenstein Climb', terrain: 'hilly', eleM: 393 },
  { id: 'anchor-loewenstein', lat: 49.0925, lon: 9.3920, name: 'Löwensteiner Platte Climb', terrain: 'hilly', eleM: 498 },
  { id: 'anchor-grabkapelle', lat: 48.7820, lon: 9.2706, name: 'Rotenberg · Grabkapelle', terrain: 'hilly', eleM: 384 },
  { id: 'anchor-hohenasperg', lat: 48.9102, lon: 9.1388, name: 'Hohenasperg Ridge', terrain: 'hilly', eleM: 348 },
  { id: 'anchor-hochdorf', lat: 48.9020, lon: 9.2990, name: 'Hochdorf Panorama Ridge', terrain: 'hilly', eleM: 325 },
  { id: 'anchor-affalterbach', lat: 48.9205, lon: 9.3190, name: 'Affalterbach Plateau', terrain: 'hilly', eleM: 315 },

  // Forest & gravel/MTB off-road trail anchors (skipped by race / asphalt_tour)
  { id: 'anchor-rotwildpark-forest', lat: 48.7655, lon: 9.0880, name: 'Rotwildpark Forest Tracks', terrain: 'rolling', eleM: 445, surface: 'offroad' },
  { id: 'anchor-glemswald-trails', lat: 48.7485, lon: 9.0550, name: 'Glemswald Gravel Trails', terrain: 'hilly', eleM: 465, surface: 'offroad' },
  { id: 'anchor-hartwald-forest', lat: 48.8425, lon: 9.2890, name: 'Hartwald · Remseck Forest', terrain: 'rolling', eleM: 295, surface: 'offroad' },
  { id: 'anchor-lemberg-forest', lat: 48.9480, lon: 9.3380, name: 'Lemberg · Affalterbach Forest', terrain: 'hilly', eleM: 365, surface: 'offroad' },
  { id: 'anchor-stromberg-gravel', lat: 49.0185, lon: 9.0480, name: 'Stromberg Forest Tracks', terrain: 'hilly', eleM: 390, surface: 'offroad' },
  { id: 'anchor-schurwald-gravel', lat: 48.7810, lon: 9.3650, name: 'Schurwald Gravel Ridge', terrain: 'hilly', eleM: 460, surface: 'offroad' },
  { id: 'anchor-hardtwald-gravel', lat: 48.9830, lon: 9.2590, name: 'Hardtwald · Steinheim Forest', terrain: 'rolling', eleM: 270, surface: 'offroad' },
  { id: 'anchor-enz-gravel', lat: 48.9380, lon: 9.0210, name: 'Enztal Gravel Towpath', terrain: 'flat', eleM: 205, surface: 'offroad' },
  { id: 'anchor-neckar-gravel', lat: 48.9265, lon: 9.2355, name: 'Neckar Gravel Bank', terrain: 'flat', eleM: 202, surface: 'offroad' },

  // Rolling corridors & scenic countryside road-cycling classics (zero city traffic lights)
  { id: 'anchor-baerensee', lat: 48.7585, lon: 9.0970, name: 'Rotwildpark · Bärensee Road', terrain: 'rolling', eleM: 435 },
  { id: 'anchor-mahdental', lat: 48.7655, lon: 9.0510, name: 'Glemswald · Mahdental Road', terrain: 'rolling', eleM: 395 },
  { id: 'anchor-krummbachtal', lat: 48.7650, lon: 9.0760, name: 'Krummbachtal Road', terrain: 'rolling', eleM: 390 },
  { id: 'anchor-weissach-hecken', lat: 48.8470, lon: 8.9210, name: 'Heckengäu · Weissach Country Road', terrain: 'rolling', eleM: 375 },
  { id: 'anchor-eberdingen', lat: 48.8810, lon: 8.9655, name: 'Strohgäu · Eberdingen Country Loop', terrain: 'rolling', eleM: 325 },
  { id: 'anchor-bottwartal', lat: 49.0245, lon: 9.3180, name: 'Bottwartal · Oberstenfeld', terrain: 'rolling', eleM: 270 },
  { id: 'anchor-beilstein', lat: 49.0405, lon: 9.3140, name: 'Bottwartal · Beilstein Vineyards', terrain: 'rolling', eleM: 260 },
  { id: 'anchor-kirchberg-murr', lat: 48.9420, lon: 9.3385, name: 'Murrtal · Kirchberg Country Road', terrain: 'rolling', eleM: 290 },
  { id: 'anchor-rietenau', lat: 48.9785, lon: 9.3860, name: 'Rietenau · Großaspach Countryside', terrain: 'rolling', eleM: 315 },
  { id: 'anchor-rosswag-enz', lat: 48.9380, lon: 8.9185, name: 'Enztal · Roßwag Vineyard Loop', terrain: 'rolling', eleM: 235 },
  { id: 'anchor-solitudeallee', lat: 48.8475, lon: 9.1670, name: 'Solitudeallee Cycleway', terrain: 'rolling', eleM: 295 },
  { id: 'anchor-poppenweiler', lat: 48.9065, lon: 9.2610, name: 'Poppenweiler Neckar Slope', terrain: 'rolling', eleM: 280 },
  { id: 'anchor-markgroeningen', lat: 48.9045, lon: 9.0805, name: 'Glemstal-Radweg · Markgröningen', terrain: 'rolling', eleM: 255 },
  { id: 'anchor-unterriexingen', lat: 48.9365, lon: 9.0525, name: 'Enztal · Unterriexingen', terrain: 'rolling', eleM: 215 },

  // Flat valley floors & level Strohgäu / Neckar / Enz / Rems plains
  { id: 'anchor-moeglingen', lat: 48.8880, lon: 9.1450, name: 'Strohgäu Plain · Möglingen', terrain: 'flat', eleM: 295 },
  { id: 'anchor-muenchingen', lat: 48.8550, lon: 9.0910, name: 'Strohgäu · Münchingen Flat', terrain: 'flat', eleM: 300 },
  { id: 'anchor-hochdorf-enz', lat: 48.8935, lon: 9.0010, name: 'Strohgäu · Hochdorf an der Enz', terrain: 'flat', eleM: 298 },
  { id: 'anchor-tamm', lat: 48.9200, lon: 9.1220, name: 'Tamm · Bietigheim Plain', terrain: 'flat', eleM: 270 },
  { id: 'anchor-nippenburg', lat: 48.8750, lon: 9.0550, name: 'Schwieberdingen · Nippenburg', terrain: 'flat', eleM: 275 },
  { id: 'anchor-ditzingen', lat: 48.8265, lon: 9.0675, name: 'Glemstal · Ditzingen', terrain: 'flat', eleM: 300 },
  { id: 'anchor-aldingen', lat: 48.8712, lon: 9.2555, name: 'Neckartal-Radweg · Remseck-Aldingen', terrain: 'flat', eleM: 205 },
  { id: 'anchor-zugwiesen', lat: 48.8878, lon: 9.2665, name: 'Neckarbiotop Zugwiesen', terrain: 'flat', eleM: 205 },
  { id: 'anchor-hoheneck', lat: 48.9125, lon: 9.2115, name: 'Ludwigsburg-Hoheneck Neckar', terrain: 'flat', eleM: 200, urban: true },
  { id: 'anchor-freiberg', lat: 48.9345, lon: 9.1930, name: 'Freiberg am Neckar', terrain: 'flat', eleM: 210, urban: true },
  { id: 'anchor-marbach', lat: 48.9425, lon: 9.2485, name: 'Marbach–Benningen Neckar Bridge', terrain: 'flat', eleM: 200 },
  { id: 'anchor-mundelsheim', lat: 48.9990, lon: 9.2055, name: 'Mundelsheim Neckar Vineyards', terrain: 'flat', eleM: 185 },
  { id: 'anchor-bietigheim', lat: 48.9590, lon: 9.1350, name: 'Bietigheim-Bissingen Enz-Neckar', terrain: 'flat', eleM: 188, urban: true },
  { id: 'anchor-besigheim', lat: 48.9990, lon: 9.1460, name: 'Besigheim Neckar-Enz', terrain: 'flat', eleM: 178 },
  { id: 'anchor-kirchheim-n', lat: 49.0420, lon: 9.1520, name: 'Kirchheim am Neckar', terrain: 'flat', eleM: 172 },
  { id: 'anchor-lauffen', lat: 49.0760, lon: 9.1520, name: 'Lauffen am Neckar', terrain: 'flat', eleM: 166 },
  { id: 'anchor-heilbronn', lat: 49.1400, lon: 9.2110, name: 'Heilbronn Neckarufer', terrain: 'flat', eleM: 158, urban: true },
  { id: 'anchor-neckarrems', lat: 48.8675, lon: 9.2775, name: 'Remstal-Radweg · Neckarrems', terrain: 'flat', eleM: 210 },
  { id: 'anchor-waiblingen', lat: 48.8330, lon: 9.3175, name: 'Waiblingen Talaue · Rems', terrain: 'flat', eleM: 225, urban: true },
  { id: 'anchor-endersbach', lat: 48.8180, lon: 9.3660, name: 'Weinstadt-Endersbach Rems', terrain: 'flat', eleM: 232 },
  { id: 'anchor-winterbach', lat: 48.8035, lon: 9.4750, name: 'Winterbach Remstal-Radweg', terrain: 'flat', eleM: 245 },
  { id: 'anchor-schorndorf', lat: 48.8050, lon: 9.5270, name: 'Schorndorf Remstal', terrain: 'flat', eleM: 253, urban: true },
  { id: 'anchor-vaihingen-enz', lat: 48.9325, lon: 8.9585, name: 'Vaihingen an der Enz', terrain: 'flat', eleM: 205 },
  { id: 'anchor-muehlacker', lat: 48.9475, lon: 8.8390, name: 'Mühlacker Enztal-Radweg', terrain: 'flat', eleM: 225 },
  { id: 'anchor-muehlhausen', lat: 48.8415, lon: 9.2285, name: 'Neckartal-Radweg · Mühlhausen', terrain: 'flat', eleM: 215 },
  { id: 'anchor-cannstatt', lat: 48.8055, lon: 9.2135, name: 'Bad Cannstatt Neckarweg', terrain: 'flat', eleM: 220, urban: true },
  { id: 'anchor-esslingen', lat: 48.7395, lon: 9.3065, name: 'Esslingen am Neckar', terrain: 'flat', eleM: 235, urban: true },
  { id: 'anchor-plochingen', lat: 48.7110, lon: 9.4165, name: 'Plochingen Neckar-Fils', terrain: 'flat', eleM: 248 },
];

let loopVariationCounter = 0;

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371.0;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.asin(Math.sqrt(a));
}

function destinationPoint(
  lat: number,
  lon: number,
  bearingDegVal: number,
  distKm: number
): { lat: number; lon: number } {
  const R = 6371.0;
  const brng = (bearingDegVal * Math.PI) / 180;
  const lat1 = (lat * Math.PI) / 180;
  const lon1 = (lon * Math.PI) / 180;
  const dR = distKm / R;

  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(dR) + Math.cos(lat1) * Math.sin(dR) * Math.cos(brng)
  );
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(brng) * Math.sin(dR) * Math.cos(lat1),
      Math.cos(dR) - Math.sin(lat1) * Math.sin(lat2)
    );

  return {
    lat: (lat2 * 180) / Math.PI,
    lon: (lon2 * 180) / Math.PI,
  };
}

function bearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const y = Math.sin(((lon2 - lon1) * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180);
  const x =
    Math.cos((lat1 * Math.PI) / 180) * Math.sin((lat2 * Math.PI) / 180) -
    Math.sin((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.cos(((lon2 - lon1) * Math.PI) / 180);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function angularDiff(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}

export const RUNNING_BROUTER_PROFILE = 'hiking-mountain';

export function selectBrouterProfile(
  bikeType: BikeType,
  _isDampOrCold: boolean,
  activityMode: ActivityMode = 'cycling'
): string {
  if (activityMode === 'running') {
    return RUNNING_BROUTER_PROFILE;
  }
  switch (bikeType) {
    case 'race':
      return 'fastbike-lowtraffic';
    case 'asphalt_tour':
      return 'fastbike-verylowtraffic';
    case 'gravel':
      return 'gravel';
    case 'mtb':
      return 'mtb';
    default:
      return 'fastbike-lowtraffic';
  }
}

export function selectFallbackBrouterProfile(
  bikeType: BikeType,
  activityMode: ActivityMode = 'cycling'
): string | null {
  if (activityMode === 'running') {
    return null;
  }
  switch (bikeType) {
    case 'race':
      return 'fastbike';
    case 'asphalt_tour':
      return 'fastbike-lowtraffic';
    case 'gravel':
      return 'mtb';
    case 'mtb':
      return null;
    default:
      return null;
  }
}

function isManualOrProtectedWaypoint(wp: Waypoint): boolean {
  return (
    wp.id === 'wp-start' ||
    wp.id === 'wp-end' ||
    wp.id === 'start' ||
    wp.id === 'end' ||
    wp.id.startsWith('wp-custom-') ||
    wp.id.startsWith('wp-stop-') ||
    wp.id.startsWith('wp-search-') ||
    wp.id.startsWith('wp-shared-')
  );
}

/**
 * Builds verified BRouter safety/condition profile overrides.
 * Probed live against brouter.de: `avoid_unsafe=1` is supported (HTTP 200) on
 * `fastbike-lowtraffic`, `fastbike-verylowtraffic`, and `gravel`.
 * For running (`hiking-mountain`), `isDampOrCold` is ignored and verified literal globals
 * `SAC_scale_limit=1`, `SAC_scale_preferred=0`, and `consider_noise=1` are applied.
 */
export function buildBrouterSafetyParams(
  bikeType: BikeType,
  profile: string,
  isDampOrCold: boolean,
  avoidCities: boolean,
  activityMode: ActivityMode = 'cycling'
): string {
  if (activityMode === 'running' || profile === RUNNING_BROUTER_PROFILE) {
    return '&profile:SAC_scale_limit=1&profile:SAC_scale_preferred=0&profile:consider_noise=1';
  }
  const supportsAvoidUnsafe =
    profile === 'fastbike-lowtraffic' ||
    profile === 'fastbike-verylowtraffic' ||
    profile === 'gravel';
  if (!supportsAvoidUnsafe) return '';
  if (avoidCities || isDampOrCold || bikeType === 'asphalt_tour') {
    return '&profile:avoid_unsafe=1';
  }
  return '';
}

/**
 * Verified ferry-toggle mapping per BRouter profile, checked directly against official
 * `brouter.de/brouter/profiles2/<profile>.brf` definitions:
 * - `fastbike-lowtraffic`: declares `assign allow_ferries = true` -> `&profile:allow_ferries=0`
 * - `fastbike`: declares `assign allow_ferries = true` -> `&profile:allow_ferries=0`
 * - `mtb`: declares `assign allow_ferries 1` -> `&profile:allow_ferries=0`
 * - `hiking-mountain`: declares `assign allow_ferries true` -> `&profile:allow_ferries=0`
 * - `fastbike-verylowtraffic`: NO `allow_ferries` variable (avoid sending unknown param -> HTTP 500)
 * - `gravel`: NO `allow_ferries` variable (avoid sending unknown param -> HTTP 500)
 * Profiles without a native toggle are protected via `analyzeRouteFerries` + scoring penalty
 * + automatic fallback to a toggle-capable profile (`fastbike-lowtraffic` / `mtb`).
 */
export const BROUTER_FERRY_PROFILE_PARAMS: Readonly<Record<string, string | null>> = {
  'fastbike-lowtraffic': '&profile:allow_ferries=0',
  fastbike: '&profile:allow_ferries=0',
  'fastbike-verylowtraffic': null,
  gravel: null,
  mtb: '&profile:allow_ferries=0',
  'hiking-mountain': '&profile:allow_ferries=0',
};

export function buildBrouterFerryParams(profile: string, avoidFerries = true): string {
  if (!avoidFerries) return '';
  return BROUTER_FERRY_PROFILE_PARAMS[profile] ?? '';
}

export function buildBrouterTerrainParams(
  bikeType: BikeType,
  elevationPref: ElevationPreference = 'rolling',
  profileOverride?: string,
  activityMode: ActivityMode = 'cycling'
): string {
  const activeProfile = profileOverride || selectBrouterProfile(bikeType, false, activityMode);
  if (activeProfile === RUNNING_BROUTER_PROFILE || activityMode === 'running') {
    // In `hiking-mountain.brf`, `uphillcost`/`downhillcost` are computed expressions (never override them directly!).
    // Use the declared top-level literals `consider_elevation`, `uphillcostvalue`, `uphillcutoffvalue`,
    // `downhillcostvalue`, and `downhillcutoffvalue`.
    if (elevationPref === 'flat') {
      return '&profile:consider_elevation=1&profile:uphillcostvalue=45&profile:uphillcutoffvalue=1&profile:downhillcostvalue=20&profile:downhillcutoffvalue=1';
    }
    return '';
  }
  // BRouter's built-in `gravel` profile does not declare uphillcost/downhillcost variables (HTTP 500)
  if (activeProfile === 'gravel' || elevationPref === 'rolling') return '';
  if (elevationPref === 'flat') {
    return '&profile:uphillcost=450&profile:uphillcutoff=0.5&profile:downhillcost=180';
  }
  return '&profile:uphillcost=0&profile:downhillcost=0';
}

/**
 * Builds BRouter soft-nogo query parameter (`&nogos=lon,lat,radius,weight|...`)
 * around nearby city/town centers so routes bypass urban cores, commuter streets,
 * and traffic lights while still allowing clean exits if start/end sits inside a city.
 */
export function buildUrbanSoftNogos(
  waypoints: Waypoint[],
  avoidCities = false,
  maxZones = 6
): string {
  if (!avoidCities || waypoints.length < 2 || maxZones <= 0) return '';

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  for (const wp of waypoints) {
    if (wp.lat < minLat) minLat = wp.lat;
    if (wp.lat > maxLat) maxLat = wp.lat;
    if (wp.lon < minLon) minLon = wp.lon;
    if (wp.lon > maxLon) maxLon = wp.lon;
  }

  const centerLat = (minLat + maxLat) / 2;
  const centerLon = (minLon + maxLon) / 2;
  const spanKm = Math.max(12, haversineKm(minLat, minLon, maxLat, maxLon) * 0.85 + 10);

  const protectedUserStops = waypoints.slice(1, -1).filter(
    (wp) => wp.id.startsWith('wp-custom-') || wp.id.startsWith('wp-stop-')
  );
  const endpoints = [waypoints[0], waypoints[waypoints.length - 1]];

  const relevant = URBAN_AVOID_ZONES.map((z) => ({
    zone: z,
    distKm: haversineKm(centerLat, centerLon, z.lat, z.lon),
  }))
    .filter(({ zone, distKm }) => {
      if (distKm > spanKm + zone.radiusM / 1000) return false;
      // Never fight a user's explicit custom stop inside a town
      const nearUserStop = protectedUserStops.some(
        (wp) => haversineKm(wp.lat, wp.lon, zone.lat, zone.lon) < zone.radiusM / 1000 + 0.5
      );
      return !nearUserStop;
    })
    .sort((a, b) => a.distKm - b.distKm)
    .slice(0, maxZones);

  if (relevant.length === 0) return '';

  const parts = relevant.map(({ zone }) => {
    const endpointInside = endpoints.some(
      (ep) => haversineKm(ep.lat, ep.lon, zone.lat, zone.lon) < zone.radiusM / 1000
    );
    // Soften weight if start/end itself lies inside the town so BRouter exits cleanly without awkward loops
    const weight = endpointInside ? Math.min(10, zone.weight) : zone.weight;
    const radius = endpointInside ? Math.round(zone.radiusM * 0.75) : zone.radiusM;
    return `${zone.lon.toFixed(4)},${zone.lat.toFixed(4)},${radius},${weight}`;
  });

  return `&nogos=${parts.join('|')}`;
}

function pushVertexOutOfUrbanZones(
  lat: number,
  lon: number,
  avoidCities: boolean,
  startLat?: number,
  startLon?: number,
  maxStartDistKm?: number
): { lat: number; lon: number } {
  if (!avoidCities) return { lat, lon };

  let curLat = lat;
  let curLon = lon;
  for (const zone of URBAN_AVOID_ZONES) {
    const radiusKm = zone.radiusM / 1000;
    const d = haversineKm(zone.lat, zone.lon, curLat, curLon);
    if (d < radiusKm + 0.5) {
      const awayBrng = d > 0.05 ? bearingDeg(zone.lat, zone.lon, curLat, curLon) : 45;
      const targetClearance = radiusKm + 1.1;
      const candidate = destinationPoint(zone.lat, zone.lon, awayBrng, targetClearance);

      if (
        startLat !== undefined &&
        startLon !== undefined &&
        maxStartDistKm !== undefined &&
        haversineKm(startLat, startLon, candidate.lat, candidate.lon) > maxStartDistKm
      ) {
        // Outward push would overshoot target route distance — try tangential bypass around the city
        const leftCand = destinationPoint(zone.lat, zone.lon, (awayBrng + 75) % 360, targetClearance);
        const rightCand = destinationPoint(zone.lat, zone.lon, (awayBrng + 285) % 360, targetClearance);
        const leftDist = haversineKm(startLat, startLon, leftCand.lat, leftCand.lon);
        const rightDist = haversineKm(startLat, startLon, rightCand.lat, rightCand.lon);
        const bestTangential = leftDist <= rightDist ? leftCand : rightCand;
        if (Math.min(leftDist, rightDist) <= maxStartDistKm * 1.05) {
          curLat = bestTangential.lat;
          curLon = bestTangential.lon;
        }
      } else {
        curLat = candidate.lat;
        curLon = candidate.lon;
      }
    }
  }
  return { lat: curLat, lon: curLon };
}

function parseSurfaces(
  messages: any[],
  cumDistKm: number[]
): {
  surfaces: SurfaceBreakdown;
  coordSurfaces: SurfaceCategory[];
  unknownSurfacePct: number;
} {
  const result: SurfaceBreakdown = {
    asphalt: 0,
    paved: 0,
    gravel: 0,
    unpaved: 0,
    cobbles: 0,
    other: 0,
  };
  const coordSurfaces: SurfaceCategory[] = new Array(cumDistKm.length).fill('other');
  if (!Array.isArray(messages) || messages.length < 2) {
    return { surfaces: result, coordSurfaces, unknownSurfacePct: 0 };
  }
  const header: string[] = messages[0];
  const idxTags = header.indexOf('WayTags');
  const idxDist = header.indexOf('Distance');
  if (idxTags === -1 || idxDist === -1) {
    return { surfaces: result, coordSurfaces, unknownSurfacePct: 0 };
  }

  const segEndsKm: { endKm: number; cat: SurfaceCategory }[] = [];
  let accKm = 0;
  let totalM = 0;
  let unknownSurfaceM = 0;

  for (let i = 1; i < messages.length; i++) {
    const row = messages[i];
    const dist = Number(row[idxDist]) || 0;
    const tagStr = String(row[idxTags] || '');
    const cat = classifySurfaceTag(tagStr);
    result[cat] += dist;
    totalM += dist;
    if (!hasExplicitSurfaceTag(tagStr)) {
      unknownSurfaceM += dist;
    }
    accKm += dist / 1000;
    segEndsKm.push({ endKm: accKm, cat });
  }

  let segIdx = 0;
  for (let i = 0; i < cumDistKm.length; i++) {
    while (segIdx < segEndsKm.length - 1 && cumDistKm[i] > segEndsKm[segIdx].endKm) {
      segIdx++;
    }
    coordSurfaces[i] = segEndsKm[segIdx]?.cat ?? 'other';
  }

  const unknownSurfacePct =
    totalM > 0 ? Math.round((unknownSurfaceM / totalM) * 1000) / 10 : 0;

  return { surfaces: result, coordSurfaces, unknownSurfacePct };
}

export function estimateRunningMinutes(distKm: number, ascentM: number): number {
  if (distKm <= 0) return 0;
  // ~10 km/h (6:00 min/km) flat pace + 1 minute per 15 m of climbing
  return Math.max(1, Math.round(distKm * 6.0 + Math.max(0, ascentM) / 15));
}

export function buildGpx(
  coords: [number, number, number][],
  name: string,
  activityMode: ActivityMode = 'cycling'
): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const sportType = getExportSportType(activityMode);
  const trkpts = coords
    .map(
      ([lon, lat, ele]) =>
        `      <trkpt lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}"><ele>${ele.toFixed(1)}</ele></trkpt>`
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="WWayfinder Planner" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata>
    <name>${esc(name)}</name>
    <time>${new Date().toISOString()}</time>
  </metadata>
  <trk>
    <name>${esc(name)}</name>
    <type>${sportType}</type>
    <trkseg>
${trkpts}
    </trkseg>
  </trk>
</gpx>`;
}

export function buildTcx(
  coords: [number, number, number][],
  cumDistKm: number[],
  name: string,
  activityMode: ActivityMode = 'cycling'
): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const sportType = getExportSportType(activityMode);
  const startIso = new Date().toISOString();
  const pts = coords
    .map(([lon, lat, ele], idx) => {
      const distM = Math.round((cumDistKm[idx] || 0) * 1000);
      return `          <Trackpoint>
            <Time>${startIso}</Time>
            <Position>
              <LatitudeDegrees>${lat.toFixed(6)}</LatitudeDegrees>
              <LongitudeDegrees>${lon.toFixed(6)}</LongitudeDegrees>
            </Position>
            <AltitudeMeters>${ele.toFixed(1)}</AltitudeMeters>
            <DistanceMeters>${distM}</DistanceMeters>
          </Trackpoint>`;
    })
    .join('\n');

  const totalDistM = Math.round((cumDistKm[cumDistKm.length - 1] || 0) * 1000);
  return `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2">
  <Courses>
    <Course Sport="${sportType}">
      <Name>${esc(name.slice(0, 15))}</Name>
      <Lap>
        <TotalTimeSeconds>3600</TotalTimeSeconds>
        <DistanceMeters>${totalDistM}</DistanceMeters>
        <Intensity>Active</Intensity>
      </Lap>
      <Track>
${pts}
      </Track>
    </Course>
  </Courses>
</TrainingCenterDatabase>`;
}

function computeCumDist(coords: [number, number, number][]): {
  cumDistKm: number[];
  descentM: number;
} {
  const cumDistKm: number[] = [0];
  let descentM = 0;
  for (let i = 1; i < coords.length; i++) {
    cumDistKm.push(
      cumDistKm[i - 1] + haversineKm(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0])
    );
    const diff = coords[i][2] - coords[i - 1][2];
    if (diff < 0) descentM += Math.abs(diff);
  }
  return { cumDistKm, descentM };
}

export function trimResidualBacktracks(
  coords: [number, number, number][],
  coordSurfaces: SurfaceCategory[],
  cumDistKm: number[],
  waypoints: Waypoint[]
): {
  coords: [number, number, number][];
  coordSurfaces: SurfaceCategory[];
  cumDistKm: number[];
  descentM: number;
  trimmed: boolean;
} {
  if (coords.length < 24) {
    const { descentM } = computeCumDist(coords);
    return { coords, coordSurfaces, cumDistKm, descentM, trimmed: false };
  }

  // Protect ONLY genuine user-placed/manual waypoints — never auto-snapped anchors or auto-POIs
  const protectedWps = waypoints.slice(1, -1).filter((wp) => isManualOrProtectedWaypoint(wp));

  const removeRanges: [number, number][] = [];
  let i = 8;
  while (i < coords.length - 9) {
    let bestJ = -1;
    for (let j = Math.min(coords.length - 8, i + 100); j >= i + 2; j--) {
      const span = cumDistKm[j] - cumDistKm[i];
      if (span < 0.025 || span > 2.5) continue;
      const d = haversineKm(coords[i][1], coords[i][0], coords[j][1], coords[j][0]);
      if (d < 0.024) {
        bestJ = j;
        break;
      }
    }

    if (bestJ !== -1) {
      const stubPoints = coords.slice(i + 1, bestJ);
      const hasProtectedStop = protectedWps.some((wp) =>
        stubPoints.some(([lon, lat]) => haversineKm(wp.lat, wp.lon, lat, lon) < 0.12)
      );
      if (!hasProtectedStop) {
        removeRanges.push([i + 1, bestJ]);
      }
      i = bestJ + 1;
    } else {
      i++;
    }
  }

  if (removeRanges.length === 0) {
    const { descentM } = computeCumDist(coords);
    return { coords, coordSurfaces, cumDistKm, descentM, trimmed: false };
  }

  const newCoords: [number, number, number][] = [];
  const newSurfaces: SurfaceCategory[] = [];
  let rangeIdx = 0;

  for (let idx = 0; idx < coords.length; idx++) {
    while (rangeIdx < removeRanges.length && idx >= removeRanges[rangeIdx][1]) {
      rangeIdx++;
    }
    if (
      rangeIdx < removeRanges.length &&
      idx >= removeRanges[rangeIdx][0] &&
      idx < removeRanges[rangeIdx][1]
    ) {
      continue;
    }
    newCoords.push(coords[idx]);
    newSurfaces.push(coordSurfaces[idx] ?? 'other');
  }

  const recomputed = computeCumDist(newCoords);
  return {
    coords: newCoords,
    coordSurfaces: newSurfaces,
    cumDistKm: recomputed.cumDistKm,
    descentM: recomputed.descentM,
    trimmed: true,
  };
}

let brouterQueueTail: Promise<unknown> = Promise.resolve();

function createAbortError(): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('Route request aborted', 'AbortError');
  }
  const err = new Error('Route request aborted');
  err.name = 'AbortError';
  return err;
}

function isAbortError(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && (err as { name?: string }).name === 'AbortError');
}

function waitWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (!signal) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
  if (signal.aborted) {
    return Promise.reject(createAbortError());
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError());
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function enqueueBrouterTask<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  const guardedTask = () => {
    if (signal?.aborted) {
      return Promise.reject(createAbortError());
    }
    return task();
  };
  const run = brouterQueueTail.then(guardedTask, guardedTask);
  brouterQueueTail = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

export const DEFAULT_BROUTER_URL = 'https://brouter.de/brouter';
export const MAX_SMART_ROUTE_BROUTER_CALLS = 8;
export const MAX_SMART_ROUTE_HTTP_REQUESTS = 10;
export const BROUTER_FORBIDDEN_COOLDOWN_MS = 60_000;
export const BROUTER_RATE_LIMIT_COOLDOWN_MS = 20_000;

export type BrouterErrorKind = 'forbidden' | 'rate_limit' | 'watchdog' | 'busy' | 'network' | 'http';

export class BrouterError extends Error {
  readonly kind: BrouterErrorKind;
  readonly status?: number;
  readonly cooldownUntilMs?: number;

  constructor(
    kind: BrouterErrorKind,
    message: string,
    status?: number,
    cooldownUntilMs?: number
  ) {
    super(message);
    this.name = 'BrouterError';
    this.kind = kind;
    this.status = status;
    this.cooldownUntilMs = cooldownUntilMs;
  }
}

export function isBrouterError(err: unknown): err is BrouterError {
  return err instanceof BrouterError || Boolean(err && typeof err === 'object' && (err as { name?: string }).name === 'BrouterError');
}

export interface BrouterHttpBudget {
  used: number;
  max: number;
}

let brouterBaseUrlOverride: string | null = null;
let brouterCooldownUntilMs = 0;
let brouterCooldownKind: BrouterErrorKind | null = null;

export function setBrouterBaseUrlOverride(url: string | null): void {
  brouterBaseUrlOverride = url && url.trim() ? url.trim().replace(/\/+$/, '') : null;
}

export function getBrouterBaseUrl(): string {
  if (brouterBaseUrlOverride) return brouterBaseUrlOverride;
  const envUrl =
    typeof import.meta !== 'undefined' &&
    import.meta.env &&
    typeof import.meta.env.VITE_BROUTER_URL === 'string'
      ? import.meta.env.VITE_BROUTER_URL.trim()
      : '';
  if (envUrl) return envUrl.replace(/\/+$/, '');
  return DEFAULT_BROUTER_URL;
}

export function getBrouterCooldownStatus(nowMs = Date.now()): {
  active: boolean;
  remainingMs: number;
  kind: BrouterErrorKind | null;
  untilMs: number;
} {
  if (brouterCooldownUntilMs > nowMs) {
    return {
      active: true,
      remainingMs: brouterCooldownUntilMs - nowMs,
      kind: brouterCooldownKind,
      untilMs: brouterCooldownUntilMs,
    };
  }
  return { active: false, remainingMs: 0, kind: null, untilMs: 0 };
}

export function resetBrouterCooldown(): void {
  brouterCooldownUntilMs = 0;
  brouterCooldownKind = null;
}

function setBrouterCooldown(kind: BrouterErrorKind, durationMs: number): number {
  const until = Date.now() + durationMs;
  if (until > brouterCooldownUntilMs) {
    brouterCooldownUntilMs = until;
    brouterCooldownKind = kind;
  }
  return brouterCooldownUntilMs;
}

function getRetryDelayMs(attempt: number): number {
  // Keep unit tests instantaneous while giving BRouter breathing room in production
  if (import.meta.env?.MODE === 'test') return 5;
  const baseDelays = [700, 1600];
  const base = baseDelays[Math.min(attempt, baseDelays.length - 1)];
  return base + Math.round(Math.random() * 350);
}

function isWatchdogErrorText(errText: string): boolean {
  return errText.toLowerCase().includes('watchdog');
}

function isLoadLimitErrorText(errText: string): boolean {
  const lower = errText.toLowerCase();
  return (
    lower.includes('retry later') ||
    lower.includes('rate limit') ||
    lower.includes('load limit') ||
    lower.includes('overload')
  );
}

function classifyBrouterFailure(
  status: number,
  errText: string,
  wasNetworkError: boolean
): { kind: BrouterErrorKind; maxRetries: number; cooldownMs: number } {
  if (status === 403) {
    // Fail-fast: 0 retries on HTTP 403 Forbidden + local circuit-breaker cooldown
    return { kind: 'forbidden', maxRetries: 0, cooldownMs: BROUTER_FORBIDDEN_COOLDOWN_MS };
  }
  if (status === 400 && isWatchdogErrorText(errText)) {
    // Per-query BRouter CPU watchdog (often caused by complex soft-nogo polygons):
    // allow at most 1 retry with simplified/reduced nogos, without triggering a 20s global cooldown
    // that would abort distance calibration & U-turn repair passes.
    return { kind: 'watchdog', maxRetries: 1, cooldownMs: 0 };
  }
  if (status === 429 || (status > 0 && isLoadLimitErrorText(errText))) {
    // At most 1 retry (with simplified/nogo-free fallback if available), then fail-fast + cooldown
    return { kind: 'rate_limit', maxRetries: 1, cooldownMs: BROUTER_RATE_LIMIT_COOLDOWN_MS };
  }
  if (status === 502 || status === 503 || status === 504) {
    return { kind: 'busy', maxRetries: 2, cooldownMs: 0 };
  }
  if (wasNetworkError || status === 0) {
    return { kind: 'network', maxRetries: 1, cooldownMs: 0 };
  }
  return { kind: 'http', maxRetries: 0, cooldownMs: 0 };
}

function buildBrouterError(
  kind: BrouterErrorKind,
  status: number,
  errText: string,
  cooldownUntilMs?: number
): BrouterError {
  if (kind === 'forbidden') {
    return new BrouterError(
      'forbidden',
      'Routing server temporarily rejected requests from this connection/client (HTTP 403). Please try again later or configure a local BRouter endpoint (VITE_BROUTER_URL).',
      403,
      cooldownUntilMs
    );
  }
  if (kind === 'watchdog') {
    return new BrouterError(
      'watchdog',
      'Routing server timed out on this complex query (BRouter watchdog). Please try again or adjust waypoints.',
      status || 400
    );
  }
  if (kind === 'rate_limit') {
    return new BrouterError(
      'rate_limit',
      'Routing server rate limit / load limit reached. Please wait briefly before trying again.',
      status || 429,
      cooldownUntilMs
    );
  }
  if (kind === 'busy') {
    return new BrouterError(
      'busy',
      `Routing server temporarily unavailable (HTTP ${status}). Please try again shortly.`,
      status
    );
  }
  if (kind === 'network') {
    return new BrouterError(
      'network',
      `Network error or timeout contacting routing server: ${errText || 'Check your internet connection.'}`
    );
  }
  return new BrouterError(
    'http',
    `Routing failed (HTTP ${status || 'unknown'}): ${errText || 'Check waypoint placement.'}`,
    status || undefined
  );
}

export async function fetchBrouterWithRetry(
  primaryUrl: string,
  fallbackNoNogoUrl?: string,
  signal?: AbortSignal,
  httpBudget?: BrouterHttpBudget
): Promise<any> {
  const cooldown = getBrouterCooldownStatus();
  if (cooldown.active && cooldown.kind) {
    const secs = Math.max(1, Math.ceil(cooldown.remainingMs / 1000));
    if (cooldown.kind === 'forbidden') {
      throw new BrouterError(
        'forbidden',
        `Routing paused (${secs}s cooldown after HTTP 403). Try again later or configure a local BRouter endpoint (VITE_BROUTER_URL).`,
        403,
        cooldown.untilMs
      );
    }
    throw new BrouterError(
      'rate_limit',
      `Routing paused (${secs}s cooldown after rate limit). Please wait briefly before trying again.`,
      429,
      cooldown.untilMs
    );
  }

  let lastStatus = 0;
  let lastErrText = '';
  let lastKind: BrouterErrorKind = 'http';
  let lastCooldownMs = 0;
  let allowedAttempts = 3; // upper cap for transient 502/503/504 (1 initial + max 2 retries)

  for (let attempt = 0; attempt < allowedAttempts; attempt++) {
    if (signal?.aborted) {
      throw createAbortError();
    }
    if (httpBudget && httpBudget.used >= httpBudget.max) {
      throw buildBrouterError(
        lastKind === 'http' ? 'rate_limit' : lastKind,
        lastStatus,
        lastErrText || 'HTTP request budget reached'
      );
    }

    const isRetryAttempt = attempt > 0;
    const useFallback =
      isRetryAttempt &&
      attempt === allowedAttempts - 1 &&
      Boolean(fallbackNoNogoUrl);
    const targetUrl = useFallback ? fallbackNoNogoUrl! : primaryUrl;

    if (httpBudget) {
      httpBudget.used++;
    }

    try {
      const res = signal ? await fetch(targetUrl, { signal }) : await fetch(targetUrl);
      if (res.ok) {
        return await res.json();
      }
      lastStatus = res.status;
      lastErrText = (await res.text().catch(() => '')).trim();
      const classified = classifyBrouterFailure(lastStatus, lastErrText, false);
      lastKind = classified.kind;
      lastCooldownMs = classified.cooldownMs;
      allowedAttempts = Math.min(allowedAttempts, 1 + classified.maxRetries);

      if (attempt >= allowedAttempts - 1) {
        break;
      }
      if (httpBudget && httpBudget.used >= httpBudget.max) {
        break;
      }
    } catch (err: any) {
      if (signal?.aborted || isAbortError(err)) {
        throw createAbortError();
      }
      lastStatus = 0;
      lastErrText = String(err?.message || 'Network error');
      const classified = classifyBrouterFailure(0, lastErrText, true);
      lastKind = classified.kind;
      lastCooldownMs = classified.cooldownMs;
      allowedAttempts = Math.min(allowedAttempts, 1 + classified.maxRetries);

      if (attempt >= allowedAttempts - 1) {
        break;
      }
      if (httpBudget && httpBudget.used >= httpBudget.max) {
        break;
      }
    }

    await waitWithAbort(getRetryDelayMs(attempt), signal);
  }

  const cooldownUntilMs =
    lastCooldownMs > 0 ? setBrouterCooldown(lastKind, lastCooldownMs) : undefined;
  throw buildBrouterError(lastKind, lastStatus, lastErrText, cooldownUntilMs);
}

export async function routeFromWaypoints(
  waypoints: Waypoint[],
  bikeType: BikeType,
  isDampOrCold: boolean,
  poisNearby: POI[] = [],
  routeName = 'WWayfinder Ride',
  elevationPref: ElevationPreference = 'rolling',
  profileOverride?: string,
  avoidCities = false,
  signal?: AbortSignal,
  httpBudget?: BrouterHttpBudget,
  avoidFerries = true,
  activityMode: ActivityMode = 'cycling'
): Promise<GeneratedRoute> {
  if (waypoints.length < 2) {
    throw new Error('At least 2 waypoints are required.');
  }
  if (signal?.aborted) {
    throw createAbortError();
  }
  const isRunning = activityMode === 'running';
  const effIsDampOrCold = isRunning ? false : isDampOrCold;
  const baseUrl = getBrouterBaseUrl();
  const profile = profileOverride || selectBrouterProfile(bikeType, effIsDampOrCold, activityMode);
  const terrainParams = buildBrouterTerrainParams(bikeType, elevationPref, profile, activityMode);
  const safetyParams = buildBrouterSafetyParams(
    bikeType,
    profile,
    effIsDampOrCold,
    avoidCities,
    activityMode
  );
  const ferryParams = buildBrouterFerryParams(profile, avoidFerries);
  // Skip urban soft-nogos in running mode so short runs can use city parks freely and dense footpath graphs stay fast
  const nogoParams = isRunning ? '' : buildUrbanSoftNogos(waypoints, avoidCities, 6);
  const simplifiedNogoParams = nogoParams ? buildUrbanSoftNogos(waypoints, avoidCities, 2) : '';
  const lonlats = waypoints.map((w) => `${w.lon.toFixed(6)},${w.lat.toFixed(6)}`).join('|');
  const url = `${baseUrl}?lonlats=${lonlats}&profile=${profile}${terrainParams}${safetyParams}${ferryParams}${nogoParams}&alternativeidx=0&format=geojson`;
  // Prefer simplified 2-zone nogos on watchdog retry before dropping nogos completely,
  // so major nearby city cores remain avoided whenever possible.
  const retryFallbackUrl =
    simplifiedNogoParams && simplifiedNogoParams !== nogoParams
      ? `${baseUrl}?lonlats=${lonlats}&profile=${profile}${terrainParams}${safetyParams}${ferryParams}${simplifiedNogoParams}&alternativeidx=0&format=geojson`
      : nogoParams
        ? `${baseUrl}?lonlats=${lonlats}&profile=${profile}${terrainParams}${safetyParams}${ferryParams}&alternativeidx=0&format=geojson`
        : undefined;

  let data: any;
  try {
    data = await enqueueBrouterTask(
      () => fetchBrouterWithRetry(url, retryFallbackUrl, signal, httpBudget),
      signal
    );
  } catch (err) {
    if (
      avoidFerries &&
      isBrouterError(err) &&
      err.kind === 'http' &&
      /target island|not mapped|no route|cannot find|unreached|disconnected/i.test(err.message)
    ) {
      throw new BrouterError(
        'http',
        "No land route found while 'Avoid ferries' is enabled (e.g. island or ferry-only crossing). Try disabling 'Avoid ferries' in Advanced Settings or moving a waypoint.",
        err.status
      );
    }
    throw err;
  }
  const feature = data.features?.[0];
  if (!feature) throw new Error('No route found between selected waypoints.');

  const props = feature.properties || {};
  const rawCoords: [number, number, number][] = feature.geometry.coordinates;
  const rawMetrics = computeCumDist(rawCoords);

  const {
    surfaces,
    coordSurfaces: rawCoordSurfaces,
    unknownSurfacePct,
  } = parseSurfaces(props.messages || [], rawMetrics.cumDistKm);
  const civilization = analyzeRouteCivilization(props.messages || [], activityMode);
  const ferry = analyzeRouteFerries(props.messages || []);

  const trimmedResult = trimResidualBacktracks(
    rawCoords,
    rawCoordSurfaces,
    rawMetrics.cumDistKm,
    waypoints
  );

  const coords = trimmedResult.coords;
  const coordSurfaces = trimmedResult.coordSurfaces;
  const cumDistKm = trimmedResult.cumDistKm;

  const rawDistKm = Number(props['track-length']) / 1000;
  const finalTrackKm = cumDistKm[cumDistKm.length - 1] || rawDistKm;
  const distKm = Math.round((trimmedResult.trimmed ? finalTrackKm : rawDistKm) * 10) / 10;
  const ascentM = Math.round(Number(props['filtered ascend']) || 0);
  const estMinutes = isRunning
    ? estimateRunningMinutes(distKm, ascentM)
    : Math.round((Number(props['total-time']) || 0) / 60);
  const smoothness = analyzeRouteSmoothness(coords, cumDistKm, props.messages || []);
  const geometry = analyzeRouteGeometry(coords, cumDistKm);
  const quality = evaluateRouteQuality(
    surfaces,
    bikeType,
    civilization,
    smoothness,
    geometry,
    unknownSurfacePct,
    ferry,
    avoidFerries,
    activityMode
  );

  const gpx = buildGpx(coords, routeName, activityMode);
  const tcx = buildTcx(coords, cumDistKm, routeName, activityMode);

  return {
    activityMode,
    coords,
    coordSurfaces,
    cumDistKm,
    distKm,
    ascentM,
    descentM: Math.round(trimmedResult.descentM),
    estMinutes,
    surfaces,
    quality,
    gpx,
    tcx,
    waypoints,
    poisNearby,
  };
}

async function fetchElevations(
  points: { lat: number; lon: number }[]
): Promise<number[] | null> {
  if (points.length === 0) return null;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 3500);
  try {
    const lats = points.map((p) => p.lat.toFixed(4)).join(',');
    const lons = points.map((p) => p.lon.toFixed(4)).join(',');
    const res = await fetch(
      `https://api.open-meteo.com/v1/elevation?latitude=${lats}&longitude=${lons}`,
      { signal: controller.signal }
    );
    if (!res.ok) return null;
    const data = await res.json();
    if (!Array.isArray(data?.elevation) || data.elevation.length !== points.length) {
      return null;
    }
    const nums = data.elevation.map((v: unknown) => Number(v));
    if (nums.some((n: number) => !Number.isFinite(n))) return null;
    return nums;
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

function chooseLoopBearing(
  config: RouteRequestConfig,
  weather: WeatherData | null
): { theta: number; clockwise: boolean } {
  const useWind =
    config.windAware &&
    (config.weatherMode === 'windy' || (weather !== null && weather.windKmh >= 12));

  const distToStuttgartCenter = haversineKm(config.start.lat, config.start.lon, 48.778, 9.180);
  const isShortRunning = config.activityMode === 'running' && config.targetDistKm <= 18;
  const nearStuttgartSuburbs =
    !isShortRunning && distToStuttgartCenter > 2.5 && distToStuttgartCenter < 18.0;
  const bearingToStuttgart = nearStuttgartSuburbs
    ? bearingDeg(config.start.lat, config.start.lon, 48.778, 9.180)
    : 0;

  if (useWind) {
    const windFrom = weather ? weather.windDirDeg : 240;
    const offsets = [0, 0, 22, -22, 38, -38];
    const offset = offsets[loopVariationCounter % offsets.length];
    let theta = (windFrom + offset + 360) % 360;
    const clockwise = loopVariationCounter % 2 === 0;

    if (nearStuttgartSuburbs && angularDiff(theta, bearingToStuttgart) < 28) {
      const nudge = ((theta - bearingToStuttgart + 360) % 360) < 180 ? 32 : -32;
      theta = (theta + nudge + 360) % 360;
    }

    loopVariationCounter++;
    return { theta, clockwise };
  }

  let candidates = [45, 305, 105, 250, 15, 335, 75, 215];

  if (nearStuttgartSuburbs) {
    const filtered = candidates.filter((b) => angularDiff(b, bearingToStuttgart) > 38);
    if (filtered.length >= 2) {
      candidates = filtered;
    }
  }

  const idx = loopVariationCounter % candidates.length;
  const clockwise = Math.floor(loopVariationCounter / candidates.length) % 2 === 0;
  loopVariationCounter++;
  return { theta: candidates[idx], clockwise };
}

/**
 * Computes maximum straight-line reach from start for auto-generated loop vertices/anchors,
 * tightly coupled to the current `radiusKm` so calibration shrinks genuinely pull loops inward
 * instead of remaining pinned to distant urban bypasses or regional anchors.
 */
export function computeMaxStartReachKm(
  targetDistKm: number,
  radiusKm: number,
  elevationPref: ElevationPreference,
  activityMode: ActivityMode = 'cycling'
): number {
  const targetCap = targetDistKm * (elevationPref === 'flat' ? 0.34 : 0.31);
  const radCap = radiusKm * (elevationPref === 'flat' ? 2.35 : 2.15);
  const minFloor = activityMode === 'running' ? 0.85 : 2.8;
  return Math.max(minFloor, Math.round(Math.min(targetCap, radCap) * 100) / 100);
}

/**
 * Computes DEM-damped lateral `sideOffset` factor (as multiple of `rad`) for `flat` loops.
 * - Open flat plains (<= 45 m lateral relief): wide 0.80 factor for low-overlap circular loops.
 * - Moderate valley flanks (45..140 m): smoothly damped 0.80 -> 0.48.
 * - Steep alpine/basin walls (> 140 m, e.g. Kyoto/Annecy/Boulder): damped down to 0.34.
 * - True narrow valley-floor corridor below a plateau start (`isValleyFloorCorridor = true`):
 *   gently narrowed to 0.22..0.38 so lateral vertices stay along the flat valley floor instead
 *   of climbing across both valley rims, while remaining wide enough to avoid out-and-back collapse.
 */
export function computeFlatSideOffsetFactor(
  lateralReliefM: number,
  isValleyFloorCorridor = false
): number {
  if (isValleyFloorCorridor) {
    if (!Number.isFinite(lateralReliefM) || lateralReliefM <= 55) return 0.38;
    if (lateralReliefM <= 140) {
      return Math.round((0.38 - ((lateralReliefM - 55) / 85) * 0.1) * 100) / 100;
    }
    const clamped = Math.min(260, lateralReliefM);
    return Math.round((0.28 - ((clamped - 140) / 120) * 0.06) * 100) / 100;
  }
  if (!Number.isFinite(lateralReliefM) || lateralReliefM <= 45) return 0.8;
  if (lateralReliefM <= 140) {
    return Math.round((0.8 - ((lateralReliefM - 45) / 95) * 0.32) * 100) / 100;
  }
  const clamped = Math.min(260, lateralReliefM);
  return Math.round((0.48 - ((clamped - 140) / 120) * 0.14) * 100) / 100;
}

export interface TerrainBearingCandidate {
  theta: number;
  clockwise: boolean;
  /** DEM-damped lateral sideOffset multiplier for `flat` loops (0.22..0.80) */
  flatSideFactor?: number;
  /** Optional asymmetry (-1 = flatter on CCW side, +1 = flatter on CW side) */
  flatSideBias?: number;
  /** True when outer corridor lies on a flat valley floor below a higher plateau start */
  isValleyCorridor?: boolean;
}

export async function selectTerrainBearings(
  config: RouteRequestConfig,
  weather: WeatherData | null,
  radiusKm: number
): Promise<{ bearings: TerrainBearingCandidate[]; startEle: number | null }> {
  const avoidCities = Boolean(config.avoidCities);
  const preferredBearing = compassDirectionToBearing(config.preferredDirection);
  const isShortRunning = config.activityMode === 'running' && config.targetDistKm <= 18;
  const distToStuttgartCenter = haversineKm(config.start.lat, config.start.lon, 48.778, 9.180);
  const nearStuttgartSuburbs =
    !isShortRunning && distToStuttgartCenter > 2.5 && distToStuttgartCenter < 18.0;
  const bearingToStuttgart = nearStuttgartSuburbs
    ? bearingDeg(config.start.lat, config.start.lon, 48.778, 9.180)
    : 0;

  // User-selected compass direction always takes precedence over automatic wind / urban / global sector selection
  if (preferredBearing !== null && config.preferredDirection) {
    const candidateAngles = getPreferredDirectionCandidates(config.preferredDirection);
    const baseCw = loopVariationCounter % 2 === 0;
    loopVariationCounter++;

    if (config.elevationPref === 'rolling') {
      return {
        bearings: candidateAngles.map((theta, slot) => ({
          theta,
          clockwise: slot % 2 === 0 ? baseCw : !baseCw,
        })),
        startEle: null,
      };
    }

    // For flat/hilly with a preferred direction, sample DEM on the 3 preferred angles + flanking ±30°/±60°
    // spokes so DEM valley/hill optimization & flat sideOffset damping still work inside the chosen sector.
    const flankAngles = [
      (preferredBearing + 300) % 360,
      (preferredBearing + 330) % 360,
      ...candidateAngles,
      (preferredBearing + 30) % 360,
      (preferredBearing + 60) % 360,
    ];
    const radialMults =
      config.elevationPref === 'hilly' ? [0.85, 1.5, 2.1, 2.6] : [0.6, 1.1, 1.7, 2.3];
    const samplePts: { lat: number; lon: number }[] = [
      { lat: config.start.lat, lon: config.start.lon },
    ];
    for (const b of flankAngles) {
      for (const m of radialMults) {
        samplePts.push(destinationPoint(config.start.lat, config.start.lon, b, radiusKm * m));
      }
    }

    const elevations = await fetchElevations(samplePts);
    let startEle: number | null = null;
    const flatMetaByAngle = new Map<
      number,
      { sideFactor: number; sideBias: number; isValleyCorridor: boolean }
    >();
    let orderedAngles: number[] = [...candidateAngles];

    if (elevations) {
      startEle = elevations[0];
      const spokeRelief = (bi: number) => {
        const e1 = elevations[1 + bi * 4];
        const e2 = elevations[2 + bi * 4];
        const e3 = elevations[3 + bi * 4];
        const e4 = elevations[4 + bi * 4];
        return Math.max(
          Math.abs(e1 - startEle!),
          Math.abs(e2 - startEle!),
          Math.abs(e3 - startEle!),
          Math.abs(e4 - startEle!)
        );
      };

      const leftWall = Math.max(spokeRelief(1), spokeRelief(0) * 0.75);
      const rightWall = Math.max(spokeRelief(5), spokeRelief(6) * 0.75);
      const lateralReliefM = Math.max(leftWall, rightWall);
      const sideBias =
        rightWall + 50 < leftWall ? 0.3 : leftWall + 50 < rightWall ? -0.3 : 0;

      const scored = candidateAngles.map((b, cIdx) => {
        const bi = 2 + cIdx;
        const e1 = elevations[1 + bi * 4];
        const e2 = elevations[2 + bi * 4];
        const e3 = elevations[3 + bi * 4];
        const e4 = elevations[4 + bi * 4];
        const minEle = Math.min(startEle!, e1, e2, e3, e4);
        const maxEle = Math.max(startEle!, e1, e2, e3, e4);
        const climbSum =
          Math.max(0, e1 - startEle!) +
          Math.max(0, e2 - e1) +
          Math.max(0, e3 - e2) +
          Math.max(0, e4 - e3);

        if (config.elevationPref === 'hilly') {
          const relief = maxEle - minEle + Math.max(0, maxEle - startEle!) * 1.5 + climbSum * 0.8;
          return { bearing: b, score: relief };
        }

        const outerMin = Math.min(e2, e3, e4);
        const outerMax = Math.max(e2, e3, e4);
        const outerSpread = outerMax - outerMin;
        const outerAvg = (e2 + e3 + e4) / 3;
        const outerClimb =
          Math.max(0, e2 - e1) + Math.max(0, e3 - e2) + Math.max(0, e4 - e3);
        const climbAboveStart =
          Math.max(0, e1 - startEle!) + Math.max(0, maxEle - startEle!);
        const oneTimeDropBelowStart = Math.max(0, startEle! - outerAvg);

        const isValleyCorridor =
          oneTimeDropBelowStart >= 25 &&
          outerSpread <= 28 &&
          outerClimb <= 25 &&
          lateralReliefM >= 55;
        const sideFactor = computeFlatSideOffsetFactor(lateralReliefM, isValleyCorridor);
        flatMetaByAngle.set(b, { sideFactor, sideBias, isValleyCorridor });

        const dropCost = Math.min(25, oneTimeDropBelowStart * 0.25);
        const flatCost =
          outerClimb * 1.4 + outerSpread * 1.35 + climbAboveStart * 1.15 + dropCost;
        return { bearing: b, score: -flatCost };
      });

      scored.sort((a, b) => b.score - a.score);
      orderedAngles = scored.map((s) => s.bearing);
    }

    return {
      bearings: orderedAngles.map((theta, slot) => {
        const meta = flatMetaByAngle.get(theta);
        return {
          theta,
          clockwise: slot % 2 === 0 ? baseCw : !baseCw,
          ...(meta
            ? {
                flatSideFactor: meta.sideFactor,
                flatSideBias: meta.sideBias,
                isValleyCorridor: meta.isValleyCorridor,
              }
            : {}),
        };
      }),
      startEle,
    };
  }

  if (config.elevationPref === 'rolling') {
    const primary = chooseLoopBearing(config, weather);
    if (
      config.bikeType === 'gravel' ||
      config.bikeType === 'mtb' ||
      avoidCities ||
      !nearStuttgartSuburbs
    ) {
      return {
        bearings: [
          primary,
          { theta: (primary.theta + 120) % 360, clockwise: !primary.clockwise },
          { theta: (primary.theta + 240) % 360, clockwise: primary.clockwise },
        ],
        startEle: null,
      };
    }
    return { bearings: [primary], startEle: null };
  }

  const useWind =
    config.windAware &&
    (config.weatherMode === 'windy' || (weather !== null && weather.windKmh >= 12));
  const windFrom = weather ? weather.windDirDeg : 240;

  const compassBearings = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330];
  const samplePts: { lat: number; lon: number }[] = [
    { lat: config.start.lat, lon: config.start.lon },
  ];
  const radialMults =
    config.elevationPref === 'hilly' ? [0.85, 1.5, 2.1, 2.6] : [0.6, 1.1, 1.7, 2.3];
  for (const b of compassBearings) {
    for (const m of radialMults) {
      samplePts.push(destinationPoint(config.start.lat, config.start.lon, b, radiusKm * m));
    }
  }

  const elevations = await fetchElevations(samplePts);
  let startEle: number | null = null;
  let rankedBearings: number[];
  const flatMetaByBearing = new Map<
    number,
    { sideFactor: number; sideBias: number; isValleyCorridor: boolean }
  >();

  if (elevations) {
    startEle = elevations[0];
    const reliefByIdx = compassBearings.map((_b, bi) => {
      const e1 = elevations[1 + bi * 4];
      const e2 = elevations[2 + bi * 4];
      const e3 = elevations[3 + bi * 4];
      const e4 = elevations[4 + bi * 4];
      return Math.max(
        Math.abs(e1 - startEle!),
        Math.abs(e2 - startEle!),
        Math.abs(e3 - startEle!),
        Math.abs(e4 - startEle!)
      );
    });

    const scored = compassBearings.map((b, bi) => {
      const e1 = elevations[1 + bi * 4];
      const e2 = elevations[2 + bi * 4];
      const e3 = elevations[3 + bi * 4];
      const e4 = elevations[4 + bi * 4];
      const minEle = Math.min(startEle!, e1, e2, e3, e4);
      const maxEle = Math.max(startEle!, e1, e2, e3, e4);
      const climbSum =
        Math.max(0, e1 - startEle!) +
        Math.max(0, e2 - e1) +
        Math.max(0, e3 - e2) +
        Math.max(0, e4 - e3);

      if (config.elevationPref === 'hilly') {
        const relief = maxEle - minEle + Math.max(0, maxEle - startEle!) * 1.5 + climbSum * 0.8;
        const centerPenalty =
          nearStuttgartSuburbs && angularDiff(b, bearingToStuttgart) < (avoidCities ? 36 : 12)
            ? avoidCities
              ? 180
              : 30
            : 0;
        return { bearing: b, score: relief - centerPenalty };
      }

      // Compute DEM lateral cross-slope from adjacent ±30° and ±60° compass spokes (0 extra API calls)
      const ccw30 = reliefByIdx[(bi + 11) % 12];
      const cw30 = reliefByIdx[(bi + 1) % 12];
      const ccw60 = reliefByIdx[(bi + 10) % 12];
      const cw60 = reliefByIdx[(bi + 2) % 12];
      const leftWall = Math.max(ccw30, ccw60 * 0.75);
      const rightWall = Math.max(cw30, cw60 * 0.75);
      const lateralReliefM = Math.max(leftWall, rightWall);

      // Evaluate outer corridor flatness (e2..e4) separately from a one-time descent off a start plateau
      // so river/valley floors worldwide are recognized as genuine flat corridors.
      const outerMin = Math.min(e2, e3, e4);
      const outerMax = Math.max(e2, e3, e4);
      const outerSpread = outerMax - outerMin;
      const outerAvg = (e2 + e3 + e4) / 3;
      const outerClimb =
        Math.max(0, e2 - e1) + Math.max(0, e3 - e2) + Math.max(0, e4 - e3);
      const climbAboveStart =
        Math.max(0, e1 - startEle!) + Math.max(0, maxEle - startEle!);
      const oneTimeDropBelowStart = Math.max(0, startEle! - outerAvg);

      const isValleyCorridor =
        oneTimeDropBelowStart >= 25 &&
        outerSpread <= 28 &&
        outerClimb <= 25 &&
        lateralReliefM >= 55;

      const sideFactor = computeFlatSideOffsetFactor(lateralReliefM, isValleyCorridor);
      const sideBias =
        rightWall + 50 < leftWall ? 0.3 : leftWall + 50 < rightWall ? -0.3 : 0;
      flatMetaByBearing.set(b, { sideFactor, sideBias, isValleyCorridor });

      const dropCost = Math.min(25, oneTimeDropBelowStart * 0.25);
      const lateralPenalty = isValleyCorridor
        ? Math.max(0, lateralReliefM - 90) * 0.15
        : Math.max(0, lateralReliefM - 60) * 0.45;
      const flatCost =
        outerClimb * 1.4 +
        outerSpread * 1.35 +
        climbAboveStart * 1.15 +
        dropCost +
        lateralPenalty;
      const centerPenalty =
        nearStuttgartSuburbs && angularDiff(b, bearingToStuttgart) < 35 ? 120 : 0;
      return { bearing: b, score: -(flatCost + centerPenalty) };
    });

    scored.sort((a, b) => b.score - a.score);
    rankedBearings = scored.map((s) => s.bearing);
  } else {
    rankedBearings =
      config.elevationPref === 'hilly'
        ? [205, 85, 325, 150, 45, 250]
        : [350, 110, 230, 75, 315];
  }

  // For hilly: keep 2nd sector >= 45° so both top sectors stay in mountain terrain on one-sided mountain cities
  // (e.g. Boulder West / Lucca North), while 3rd sector stays >= 75° as a broad fallback.
  const diverseBearings: number[] = [];
  const seedOrder = useWind
    ? Array.from(
        new Set([
          rankedBearings[0],
          ...[...rankedBearings.slice(0, 5)].sort(
            (a, b) => angularDiff(a, windFrom) - angularDiff(b, windFrom)
          ),
          ...rankedBearings,
        ])
      )
    : rankedBearings;

  for (const b of seedOrder) {
    const minSep =
      config.elevationPref === 'hilly' && diverseBearings.length === 1 ? 45 : 75;
    if (diverseBearings.every((chosen) => angularDiff(chosen, b) >= minSep)) {
      diverseBearings.push(b);
      if (diverseBearings.length >= 3) break;
    }
  }
  for (const b of seedOrder) {
    if (diverseBearings.length >= 3) break;
    if (!diverseBearings.includes(b)) diverseBearings.push(b);
  }

  const startOffset = loopVariationCounter % Math.min(2, diverseBearings.length);
  const ordered = [
    ...diverseBearings.slice(startOffset),
    ...diverseBearings.slice(0, startOffset),
  ];
  const baseCw = loopVariationCounter % 2 === 0;
  loopVariationCounter++;

  const pickCw = (theta: number, fallbackCw: boolean) => {
    if (!useWind) return fallbackCw;
    const cwHead = angularDiff((theta - 54 + 360) % 360, windFrom);
    const ccwHead = angularDiff((theta + 54) % 360, windFrom);
    return cwHead <= ccwHead;
  };

  return {
    bearings: ordered.map((theta, slot) => {
      const flatMeta = flatMetaByBearing.get(theta);
      return {
        theta,
        clockwise: pickCw(theta, slot % 2 === 0 ? baseCw : !baseCw),
        ...(flatMeta
          ? {
              flatSideFactor: flatMeta.sideFactor,
              flatSideBias: flatMeta.sideBias,
              isValleyCorridor: flatMeta.isValleyCorridor,
            }
          : {}),
      };
    }),
    startEle,
  };
}

function pickBestAnchorOrPoi(
  startLat: number,
  startLon: number,
  vertexLat: number,
  vertexLon: number,
  pois: POI[],
  usedIds: Set<string>,
  radKm: number,
  elevationPref: ElevationPreference,
  bikeType: BikeType = 'race',
  avoidCities = false,
  targetDistKm = 35,
  loopCenter?: { lat: number; lon: number },
  disableRegionalAnchors = false,
  activityMode: ActivityMode = 'cycling'
): { id: string; lat: number; lon: number; label: string; isPoi: boolean } | null {
  const isRunning = activityMode === 'running';
  const isOffroadBike = !isRunning && (bikeType === 'gravel' || bikeType === 'mtb');
  // Strictly bound anchor snap distance to targetDistKm so short loops (e.g. 30 km cycling or 5-10 km running) never inflate
  const distBoundSnap = isRunning
    ? Math.max(0.45, targetDistKm * 0.08)
    : Math.max(1.4, targetDistKm * 0.095);
  const rawMaxAnchorDist =
    elevationPref === 'hilly'
      ? Math.min(5.5, radKm * 0.72)
      : elevationPref === 'flat'
        ? Math.min(4.8, radKm * 0.65)
        : isOffroadBike || avoidCities
          ? Math.min(3.8, radKm * 0.6)
          : Math.min(2.2, radKm * 0.5);
  const maxAnchorDist = Math.min(rawMaxAnchorDist, distBoundSnap);

  // Max straight-line reach from start coupled tightly to current radiusKm so short/shrunk loops stay on target
  const maxStartDist = computeMaxStartReachKm(targetDistKm, radKm, elevationPref, activityMode);
  const minStartDist = isRunning
    ? Math.min(1.5, Math.max(0.45, targetDistKm * 0.08))
    : Math.min(2.2, Math.max(1.2, targetDistKm * 0.05));

  const vertexSectorBrng = loopCenter
    ? bearingDeg(loopCenter.lat, loopCenter.lon, vertexLat, vertexLon)
    : null;

  let bestAnchor: RegionalAnchor | null = null;
  let bestAnchorScore = Infinity;

  const anchorPool = disableRegionalAnchors || isRunning ? [] : REGIONAL_CYCLING_ANCHORS;
  for (const anchor of anchorPool) {
    if (usedIds.has(anchor.id)) continue;
    // Skip city-center anchors when "Avoid Cities" is enabled
    if (avoidCities && anchor.urban) continue;
    // Road bikes strictly skip forest/gravel off-road anchors
    if (!isOffroadBike && anchor.surface === 'offroad') continue;
    if (elevationPref === 'flat' && anchor.terrain !== 'flat') continue;
    if (elevationPref === 'hilly' && anchor.terrain === 'flat') continue;
    if (elevationPref === 'rolling' && anchor.terrain === 'hilly' && !isOffroadBike) continue;

    const distFromStart = haversineKm(startLat, startLon, anchor.lat, anchor.lon);
    const distFromVertex = haversineKm(vertexLat, vertexLon, anchor.lat, anchor.lon);
    if (
      distFromStart <= minStartDist ||
      distFromStart > maxStartDist ||
      distFromVertex > maxAnchorDist
    ) {
      continue;
    }

    // Prevent an anchor from snapping backward/across the loop or onto the opposite leg of a river corridor
    if (loopCenter && vertexSectorBrng !== null) {
      const anchorSectorBrng = bearingDeg(loopCenter.lat, loopCenter.lon, anchor.lat, anchor.lon);
      if (angularDiff(vertexSectorBrng, anchorSectorBrng) > 40) continue;
    }

    let score = distFromVertex;
    if (isOffroadBike && anchor.surface === 'offroad') {
      score -= 1.6;
    }
    if (elevationPref === 'hilly') {
      const terrainBonus = anchor.terrain === 'hilly' ? -0.9 : 0;
      const climbBonus = -Math.max(0, anchor.eleM - 300) * 0.008;
      score += terrainBonus + climbBonus;
    } else if (elevationPref === 'flat') {
      score += Math.max(0, anchor.eleM - 240) * 0.012;
    }

    if (score < bestAnchorScore) {
      bestAnchorScore = score;
      bestAnchor = anchor;
    }
  }

  if (bestAnchor) {
    return {
      id: `wp-poi-${bestAnchor.id}`,
      lat: bestAnchor.lat,
      lon: bestAnchor.lon,
      label: bestAnchor.name,
      isPoi: true,
    };
  }

  const maxPoiDist = isRunning
    ? Math.min(0.75, radKm * 0.35, distBoundSnap * 0.75)
    : Math.min(1.6, radKm * 0.38, distBoundSnap * 0.75);
  let bestPoi: POI | null = null;
  let bestScore = Infinity;

  for (const poi of pois) {
    if (usedIds.has(poi.id)) continue;
    if (
      elevationPref === 'flat' &&
      (poi.category === 'peak' || poi.category === 'viewpoint' || poi.category === 'castle')
    ) {
      continue;
    }
    const distFromStart = haversineKm(startLat, startLon, poi.lat, poi.lon);
    const distFromVertex = haversineKm(vertexLat, vertexLon, poi.lat, poi.lon);
    if (distFromStart <= minStartDist || distFromStart > maxStartDist || distFromVertex > maxPoiDist)
      continue;
    if (loopCenter && vertexSectorBrng !== null) {
      const poiSectorBrng = bearingDeg(loopCenter.lat, loopCenter.lon, poi.lat, poi.lon);
      if (angularDiff(vertexSectorBrng, poiSectorBrng) > 40) continue;
    }
    const bonus =
      elevationPref === 'hilly' && (poi.category === 'peak' || poi.category === 'viewpoint')
        ? 0.65
        : poi.category === 'viewpoint' || poi.category === 'castle'
          ? 0.8
          : 1.0;
    const score = distFromVertex * bonus;
    if (score < bestScore) {
      bestScore = score;
      bestPoi = poi;
    }
  }

  if (bestPoi) {
    return {
      id: `wp-poi-${bestPoi.id}`,
      lat: bestPoi.lat,
      lon: bestPoi.lon,
      label: bestPoi.name,
      isPoi: true,
    };
  }

  return null;
}

async function nudgeVerticesForTerrain(
  waypoints: Waypoint[],
  elevationPref: ElevationPreference,
  startEle: number | null,
  radiusKm: number,
  isValleyCorridor = false,
  activityMode: ActivityMode = 'cycling'
): Promise<Waypoint[]> {
  if (elevationPref === 'rolling') return waypoints;

  const editableIndices: number[] = [];
  for (let i = 1; i < waypoints.length - 1; i++) {
    if (!waypoints[i].isPoi) editableIndices.push(i);
  }
  if (editableIndices.length === 0) return waypoints;

  const minStepKm = activityMode === 'running' ? 0.15 : 0.5;
  const stepKm = Math.min(1.8, Math.max(minStepKm, radiusKm * 0.2));
  const dirs = [0, 45, 90, 135, 180, 225, 270, 315];
  const stencilPerIdx = 1 + dirs.length;
  const queryPts: { lat: number; lon: number }[] = [];

  for (const idx of editableIndices) {
    const wp = waypoints[idx];
    queryPts.push({ lat: wp.lat, lon: wp.lon });
    for (const brng of dirs) {
      queryPts.push(destinationPoint(wp.lat, wp.lon, brng, stepKm));
    }
  }

  const elevations = await fetchElevations(queryPts);
  if (!elevations) return waypoints;

  const updated = waypoints.map((w) => ({ ...w }));
  const refEle = startEle ?? elevations[0];

  if (elevationPref === 'flat') {
    const seqMinOffsets: number[] = [];
    const seqContourOffsets: number[] = [];
    const seqOrigOffsets: number[] = [];
    let contourPrevEle = refEle;

    editableIndices.forEach((_wpIdx, slot) => {
      const base = slot * stencilPerIdx;
      seqOrigOffsets.push(0);

      let minOff = 0;
      let minEle = Infinity;
      for (let k = 0; k < stencilPerIdx; k++) {
        if (elevations[base + k] < minEle) {
          minEle = elevations[base + k];
          minOff = k;
        }
      }
      seqMinOffsets.push(minOff);

      let contourOff = 0;
      let bestDiff = Infinity;
      for (let k = 0; k < stencilPerIdx; k++) {
        const diff = Math.abs(elevations[base + k] - contourPrevEle);
        if (diff < bestDiff) {
          bestDiff = diff;
          contourOff = k;
        }
      }
      seqContourOffsets.push(contourOff);
      contourPrevEle = elevations[base + contourOff];
    });

    const valleyFloorEle = Math.min(...elevations);
    const estimateLoopClimb = (offsets: number[]) => {
      let internalClimb = 0;
      let ridgePenalty = 0;
      const firstEle = elevations[offsets[0]];
      const startClimb = Math.max(0, firstEle - refEle);
      let prev = firstEle;
      offsets.forEach((off, slot) => {
        const e = elevations[slot * stencilPerIdx + off];
        if (slot > 0 && e > prev) internalClimb += e - prev;
        // On valley corridors, keep all via-points down on the flat valley floor instead of climbing valley rims
        const ridgeCeiling = isValleyCorridor
          ? Math.min(refEle, valleyFloorEle + 28)
          : refEle + 25;
        if (e > ridgeCeiling) ridgePenalty += (e - ridgeCeiling) * 2.2;
        prev = e;
      });
      const returnClimb = isValleyCorridor ? Math.max(0, refEle - prev) * 0.25 : Math.max(0, refEle - prev);
      return startClimb + internalClimb * 1.5 + returnClimb + ridgePenalty;
    };

    const candidates = [seqMinOffsets, seqContourOffsets, seqOrigOffsets];
    candidates.sort((a, b) => estimateLoopClimb(a) - estimateLoopClimb(b));
    const bestSeq = candidates[0];

    editableIndices.forEach((wpIdx, slot) => {
      const chosen = queryPts[slot * stencilPerIdx + bestSeq[slot]];
      updated[wpIdx] = {
        ...updated[wpIdx],
        lat: chosen.lat,
        lon: chosen.lon,
      };
    });
    return updated;
  }

  editableIndices.forEach((wpIdx, slot) => {
    const base = slot * stencilPerIdx;
    const wantPeak = wpIdx % 2 === 1;
    let bestOffset = 0;
    let bestEle = wantPeak ? -Infinity : Infinity;
    for (let k = 0; k < stencilPerIdx; k++) {
      const ele = elevations[base + k];
      if ((wantPeak && ele > bestEle) || (!wantPeak && ele < bestEle)) {
        bestEle = ele;
        bestOffset = k;
      }
    }
    const chosen = queryPts[base + bestOffset];
    updated[wpIdx] = {
      ...updated[wpIdx],
      lat: chosen.lat,
      lon: chosen.lon,
    };
  });

  return updated;
}

function locateWaypointsMonotonically(
  waypoints: Waypoint[],
  coords: [number, number, number][]
): number[] {
  const n = coords.length;
  const wpTrackIdx: number[] = new Array(waypoints.length).fill(0);
  wpTrackIdx[0] = 0;
  wpTrackIdx[waypoints.length - 1] = n - 1;
  let searchFrom = 1;
  for (let idx = 1; idx < waypoints.length - 1; idx++) {
    const wp = waypoints[idx];
    const searchTo = Math.max(searchFrom, n - 2 - (waypoints.length - 2 - idx));
    let bestK = searchFrom;
    let bestDist = Infinity;
    for (let k = searchFrom; k <= searchTo; k++) {
      const d = haversineKm(wp.lat, wp.lon, coords[k][1], coords[k][0]);
      if (d < bestDist) {
        bestDist = d;
        bestK = k;
      }
    }
    wpTrackIdx[idx] = bestK;
    searchFrom = Math.min(n - 2, bestK + 1);
  }
  return wpTrackIdx;
}

function hasOpposingLegClearance(
  candLat: number,
  candLon: number,
  coords: [number, number, number][],
  cumDistKm: number[],
  excludeStartIdx: number,
  excludeEndIdx: number,
  minClearanceKm = 0.35
): boolean {
  const n = coords.length;
  const totalKm = cumDistKm[n - 1] || 0;
  const stride = Math.max(1, Math.floor(n / 250));
  for (let k = 0; k < n; k += stride) {
    if (k >= excludeStartIdx && k <= excludeEndIdx) continue;
    if (cumDistKm[k] < 0.35 || totalKm - cumDistKm[k] < 0.35) continue;
    if (haversineKm(candLat, candLon, coords[k][1], coords[k][0]) < minClearanceKm) {
      return false;
    }
  }
  return true;
}

/**
 * Detects auto-generated loop via-points that landed on unpaved/gravel tracks for road profiles
 * (`race` / `asphalt_tour`) and snaps them onto the nearest clean paved point on the track,
 * while strictly protecting manual/user waypoints and avoiding opposing-leg collisions.
 */
export function repairMisplacedRoadViaPoints(
  waypoints: Waypoint[],
  coords: [number, number, number][],
  coordSurfaces: SurfaceCategory[],
  cumDistKm: number[],
  bikeType: BikeType
): { waypoints: Waypoint[]; changed: boolean } {
  const newWps = waypoints.map((w) => ({ ...w }));
  if (
    (bikeType !== 'race' && bikeType !== 'asphalt_tour') ||
    coords.length < 16 ||
    coordSurfaces.length !== coords.length ||
    newWps.length < 4
  ) {
    return { waypoints: newWps, changed: false };
  }

  const n = coords.length;
  const wpTrackIdx = locateWaypointsMonotonically(newWps, coords);
  let changed = false;

  const isCleanPavedAt = (k: number): boolean => {
    if (k <= 1 || k >= n - 2) return false;
    const ok = (c: SurfaceCategory) => c === 'asphalt' || c === 'paved';
    return ok(coordSurfaces[k - 1]) && ok(coordSurfaces[k]) && ok(coordSurfaces[k + 1]);
  };

  for (let idx = 1; idx < newWps.length - 1; idx++) {
    const wp = newWps[idx];
    if (isManualOrProtectedWaypoint(wp)) continue;

    const p = wpTrackIdx[idx];
    const pKm = cumDistKm[p] ?? 0;
    let windowPts = 0;
    let offroadPts = 0;
    for (let k = Math.max(1, p - 80); k <= Math.min(n - 2, p + 80); k++) {
      if (Math.abs((cumDistKm[k] ?? 0) - pKm) > 0.45) continue;
      windowPts++;
      if (coordSurfaces[k] === 'gravel' || coordSurfaces[k] === 'unpaved') {
        offroadPts++;
      }
    }

    if (windowPts < 3 || offroadPts / windowPts < 0.35) continue;

    const prevBound = Math.max(wpTrackIdx[idx - 1] + 2, 2);
    const nextBound = Math.min(wpTrackIdx[idx + 1] - 2, n - 3);
    let bestK = -1;
    let bestTrackDistKm = Infinity;

    for (let k = prevBound; k <= nextBound; k++) {
      const distAlongKm = Math.abs((cumDistKm[k] ?? 0) - pKm);
      if (distAlongKm > 2.5 || distAlongKm >= bestTrackDistKm) continue;
      if (!isCleanPavedAt(k)) continue;

      const candLat = coords[k][1];
      const candLon = coords[k][0];
      if (
        haversineKm(newWps[0].lat, newWps[0].lon, candLat, candLon) < 0.7 ||
        haversineKm(newWps[newWps.length - 1].lat, newWps[newWps.length - 1].lon, candLat, candLon) < 0.7 ||
        haversineKm(newWps[idx - 1].lat, newWps[idx - 1].lon, candLat, candLon) < 0.5 ||
        haversineKm(newWps[idx + 1].lat, newWps[idx + 1].lon, candLat, candLon) < 0.5
      ) {
        continue;
      }
      if (!hasOpposingLegClearance(candLat, candLon, coords, cumDistKm, prevBound, nextBound, 0.35)) {
        continue;
      }

      bestTrackDistKm = distAlongKm;
      bestK = k;
    }

    if (bestK !== -1) {
      newWps[idx] = {
        ...wp,
        lat: coords[bestK][1],
        lon: coords[bestK][0],
        isPoi: false,
      };
      changed = true;
    }
  }

  return { waypoints: newWps, changed };
}

export function snapWaypointsOutOfSpurs(
  waypoints: Waypoint[],
  coords: [number, number, number][],
  cumDistKm: number[]
): { waypoints: Waypoint[]; changed: boolean; removedKm: number } {
  const newWps = waypoints.map((w) => ({ ...w }));
  let changed = false;
  let removedKm = 0;
  const n = coords.length;
  const totalTrackKm = cumDistKm[n - 1] || 0;
  if (n < 12 || newWps.length < 3 || totalTrackKm < 2.0) {
    return { waypoints: newWps, changed: false, removedKm: 0 };
  }

  const wpTrackIdx = locateWaypointsMonotonically(newWps, coords);

  const maxSpurSpanKm = Math.min(2.6, Math.max(0.5, totalTrackKm * 0.14));
  const maxBulgeSpanKm = Math.min(3.2, Math.max(0.8, totalTrackKm * 0.16));
  const removeIndices = new Set<number>();

  for (let idx = 1; idx < newWps.length - 1; idx++) {
    const wp = newWps[idx];
    // Never move or prune manual/user-placed waypoints
    if (isManualOrProtectedWaypoint(wp)) continue;

    const p = wpTrackIdx[idx];
    const prevBound = Math.min(p - 1, Math.max(wpTrackIdx[idx - 1] + 2, p - 140));
    const nextBound = Math.max(p + 1, Math.min(wpTrackIdx[idx + 1] - 2, p + 140));
    if (prevBound >= p || nextBound <= p) continue;

    let bestNeck: { i: number; j: number; d: number; span: number; isBulge: boolean } | null = null;

    for (let i = prevBound; i < p; i++) {
      if (cumDistKm[p] - cumDistKm[i] > 1.8) continue;
      for (let j = p + 1; j <= nextBound; j++) {
        const span = cumDistKm[j] - cumDistKm[i];
        if (span < 0.08 || span > maxBulgeSpanKm) continue;
        const d = haversineKm(coords[i][1], coords[i][0], coords[j][1], coords[j][0]);

        const iPre = Math.max(0, i - 3);
        const jPost = Math.min(n - 1, j + 3);
        const inBrng =
          i > iPre
            ? bearingDeg(coords[iPre][1], coords[iPre][0], coords[i][1], coords[i][0])
            : null;
        const outBrng =
          jPost > j
            ? bearingDeg(coords[j][1], coords[j][0], coords[jPost][1], coords[jPost][0])
            : null;
        const headingChange =
          inBrng !== null && outBrng !== null ? angularDiff(inBrng, outBrng) : 0;
        const isTurnaroundApex = headingChange > 135;

        // 1. Tight dead-end spur (out-and-back along a side street >= 30 m, not a valley turnaround apex)
        const isDeadEndSpur =
          !isTurnaroundApex &&
          span <= maxSpurSpanKm &&
          ((d < 0.032 && span >= 0.03) || (d < 0.075 && span > Math.max(0.22, d * 10.0)));

        // 2. River-bridge / parallel-bank zig-zag bulge: track continues forward (< 75 deg) after detouring sideways
        const isBridgeOrZigZagBulge =
          headingChange < 75 &&
          span >= 0.35 &&
          span <= maxBulgeSpanKm &&
          d >= 0.06 &&
          d < 0.85 &&
          span / Math.max(d, 0.05) >= 2.5;

        if (isDeadEndSpur || isBridgeOrZigZagBulge) {
          if (!bestNeck || span > bestNeck.span) {
            bestNeck = { i, j, d, span, isBulge: !isDeadEndSpur };
          }
        }
      }
    }

    // 3. Explicit auto-via-point U-turn detector (±80 m window around non-manual via-point):
    // Catches short 10-80 m dead-end stabs onto off-corridor auto-anchors while preserving
    // true monotonic mountain switchbacks (eleBefore -> eleTurn -> eleAfter in same direction).
    let hasLocalAutoUTurn = false;
    let uTurnExitIdx = -1;
    {
      let kIn = p;
      while (kIn > prevBound && cumDistKm[p] - cumDistKm[kIn] < 0.055) kIn--;
      let kOut = p;
      while (kOut < nextBound && cumDistKm[kOut] - cumDistKm[p] < 0.055) kOut++;
      if (kIn < p && kOut > p && cumDistKm[kOut] - cumDistKm[kIn] <= 0.25) {
        const inBrng = bearingDeg(coords[kIn][1], coords[kIn][0], coords[p][1], coords[p][0]);
        const outBrng = bearingDeg(coords[p][1], coords[p][0], coords[kOut][1], coords[kOut][0]);
        if (angularDiff(inBrng, outBrng) >= 140) {
          const dBefore = coords[p][2] - coords[kIn][2];
          const dAfter = coords[kOut][2] - coords[p][2];
          const netDelta = coords[kOut][2] - coords[kIn][2];
          const isMonotonicSwitchback =
            Math.abs(netDelta) >= 10 &&
            dBefore * dAfter > 0 &&
            Math.abs(dBefore) >= 2.5 &&
            Math.abs(dAfter) >= 2.5;
          if (!isMonotonicSwitchback) {
            hasLocalAutoUTurn = true;
            uTurnExitIdx = Math.min(nextBound, kOut + 2);
          }
        }
      }
    }

    if (bestNeck || hasLocalAutoUTurn) {
      // Never collapse a loop below 5 total waypoints (min 3 via points)
      const remainingAfterPrune = newWps.length - removeIndices.size - 1;
      const neighborChordKm = haversineKm(
        newWps[idx - 1].lat,
        newWps[idx - 1].lon,
        newWps[idx + 1].lat,
        newWps[idx + 1].lon
      );
      if (
        bestNeck?.isBulge &&
        removeIndices.size === 0 &&
        remainingAfterPrune >= 5 &&
        neighborChordKm <= totalTrackKm * 0.42
      ) {
        removeIndices.add(idx);
        changed = true;
        removedKm += Math.max(0, bestNeck.span - bestNeck.d);
        continue;
      }

      const pick = bestNeck
        ? Math.min(nextBound, bestNeck.j + 1)
        : uTurnExitIdx !== -1
          ? uTurnExitIdx
          : Math.min(nextBound, p + 2);
      const candLat = coords[pick][1];
      const candLon = coords[pick][0];

      // Guard: never collapse a waypoint onto start/finish, neighbors, or an opposing leg of the loop
      const minEndClear = totalTrackKm < 15 ? Math.max(0.25, totalTrackKm * 0.05) : 0.7;
      const minNeighborClear = totalTrackKm < 15 ? Math.max(0.2, totalTrackKm * 0.04) : 0.5;
      const minOppClear = totalTrackKm < 15 ? Math.max(0.16, totalTrackKm * 0.03) : 0.35;
      const distToStart = haversineKm(newWps[0].lat, newWps[0].lon, candLat, candLon);
      const distToEnd = haversineKm(
        newWps[newWps.length - 1].lat,
        newWps[newWps.length - 1].lon,
        candLat,
        candLon
      );
      const distToPrev = haversineKm(newWps[idx - 1].lat, newWps[idx - 1].lon, candLat, candLon);
      const distToNext = haversineKm(newWps[idx + 1].lat, newWps[idx + 1].lon, candLat, candLon);
      const clearOfOpposingLeg = hasOpposingLegClearance(
        candLat,
        candLon,
        coords,
        cumDistKm,
        prevBound,
        nextBound,
        minOppClear
      );

      // If an auto-anchor itself causes a local U-turn and can't cleanly snap forward, drop this single auto-anchor
      const canDropOffendingAnchor =
        hasLocalAutoUTurn &&
        wp.isPoi &&
        remainingAfterPrune >= 5 &&
        neighborChordKm <= totalTrackKm * 0.45;

      if (
        distToStart >= minEndClear &&
        distToEnd >= minEndClear &&
        distToPrev >= minNeighborClear &&
        distToNext >= minNeighborClear &&
        clearOfOpposingLeg
      ) {
        newWps[idx] = {
          ...wp,
          lat: candLat,
          lon: candLon,
          isPoi: false,
        };
        changed = true;
        if (bestNeck) removedKm += Math.max(0, bestNeck.span - bestNeck.d);
      } else if (canDropOffendingAnchor) {
        removeIndices.add(idx);
        changed = true;
        if (bestNeck) removedKm += Math.max(0, bestNeck.span - bestNeck.d);
      }
    }
  }

  const finalWps =
    removeIndices.size > 0 ? newWps.filter((_, i) => !removeIndices.has(i)) : newWps;

  return { waypoints: finalWps, changed, removedKm };
}

async function routeWithQualityFallback(
  waypoints: Waypoint[],
  bikeType: BikeType,
  isDampOrCold: boolean,
  poisNearby: POI[],
  routeName: string,
  elevationPref: ElevationPreference,
  avoidCities = false,
  httpBudget?: BrouterHttpBudget,
  avoidFerries = true,
  activityMode: ActivityMode = 'cycling'
): Promise<GeneratedRoute> {
  const primary = await routeFromWaypoints(
    waypoints,
    bikeType,
    isDampOrCold,
    poisNearby,
    routeName,
    elevationPref,
    undefined,
    avoidCities,
    undefined,
    httpBudget,
    avoidFerries,
    activityMode
  );

  if (primary.quality?.passed) {
    return primary;
  }

  const fallbackProfile = selectFallbackBrouterProfile(bikeType, activityMode);
  if (
    !fallbackProfile ||
    getBrouterCooldownStatus().active ||
    (httpBudget && httpBudget.used >= httpBudget.max)
  ) {
    return primary;
  }

  try {
    const fallback = await routeFromWaypoints(
      waypoints,
      bikeType,
      isDampOrCold,
      poisNearby,
      routeName,
      elevationPref,
      fallbackProfile,
      avoidCities,
      undefined,
      httpBudget,
      avoidFerries,
      activityMode
    );
    const accept = shouldAcceptFallbackRoute({
      primary,
      fallback,
      targetDistKm: primary.distKm || 30,
      elevationPref,
      bikeType,
      avoidFerries,
    });
    return accept ? fallback : primary;
  } catch {
    return primary;
  }
}

export async function generateSmartRoute(
  config: RouteRequestConfig,
  weather: WeatherData | null,
  pois: POI[]
): Promise<GeneratedRoute> {
  const activityMode: ActivityMode = config.activityMode ?? 'cycling';
  const isRunning = activityMode === 'running';
  const avoidCities = Boolean(config.avoidCities);
  const avoidFerries = config.avoidFerries ?? true;
  const disableRegionalAnchors = isRunning || Boolean(config.disableRegionalAnchors);
  const isDampOrCold = isRunning
    ? false
    : config.weatherMode === 'cold_damp' ||
      config.weatherMode === 'rainy' ||
      (config.weatherMode === 'auto' && Boolean(weather?.isDampOrCold));

  const httpBudget: BrouterHttpBudget = { used: 0, max: MAX_SMART_ROUTE_HTTP_REQUESTS };

  if (config.mode === 'point_to_point' && config.end) {
    const waypoints: Waypoint[] = [
      { id: 'start', lat: config.start.lat, lon: config.start.lon, label: config.start.label },
      { id: 'end', lat: config.end.lat, lon: config.end.lon, label: config.end.label },
    ];
    return routeWithQualityFallback(
      waypoints,
      config.bikeType,
      isDampOrCold,
      pois,
      `${config.start.label} → ${config.end.label}`,
      config.elevationPref,
      avoidCities,
      httpBudget,
      avoidFerries,
      activityMode
    );
  }

  // Running loop via-point scaling: 3 (triangle) for 5-12 km, 4 (pentagon) for 13-35 km, 5 (hexagon) for >35 km
  // Cycling loop via-point scaling: 4 for <70 km, 5 (hexagon) for >=70 km
  const useTriangle = isRunning && config.targetDistKm <= 12;
  const useHexagon = isRunning ? config.targetDistKm > 35 : config.targetDistKm >= 70;
  const perimeterFactor = useTriangle ? 4 * Math.SQRT2 : useHexagon ? 6.0 : 5.878;
  const roadTortuosity = isRunning
    ? 1.3
    : config.bikeType === 'gravel' || config.bikeType === 'mtb'
      ? 1.38
      : 1.26;
  const minInitialRadius = isRunning ? 0.42 : 1.5;
  const minCalibRadius = isRunning ? 0.35 : 1.4;
  let radiusKm = Math.max(minInitialRadius, config.targetDistKm / (perimeterFactor * roadTortuosity));

  const effectiveBearingConfig: RouteRequestConfig = isRunning
    ? {
        ...config,
        activityMode: 'running',
        windAware: false,
        weatherMode: 'sunny_dry',
        avoidCities: config.targetDistKm > 18 ? avoidCities : false,
      }
    : config;
  const effectiveWeather = isRunning ? null : weather;
  const { bearings, startEle } = await selectTerrainBearings(
    effectiveBearingConfig,
    effectiveWeather,
    radiusKm
  );

  const buildLoopWaypoints = async (
    bearing: TerrainBearingCandidate,
    rad: number,
    allowAnchors = true
  ): Promise<Waypoint[]> => {
    const { theta, clockwise } = bearing;
    const usedIds = new Set<string>();
    let rawVertices: { lat: number; lon: number }[];
    let loopCenter: { lat: number; lon: number };

    if (config.elevationPref === 'flat') {
      // DEM-damped flat loop: wide on open plains (0.80*rad), damped in steep valleys (down to 0.34*rad)
      const sideFactor = bearing.flatSideFactor ?? 0.65;
      const sideBias = bearing.flatSideBias ?? 0;
      const longReach = rad * (1.85 - sideFactor * 0.28);
      const sideOffset = rad * sideFactor;
      const sideSign = clockwise ? 1 : -1;
      loopCenter = destinationPoint(config.start.lat, config.start.lon, theta, longReach * 0.55);
      const offsetPoint = (fwdKm: number, latKm: number) => {
        const along = destinationPoint(config.start.lat, config.start.lon, theta, fwdKm);
        if (Math.abs(latKm) < 1e-4) return along;
        const sideBrng = latKm >= 0 ? (theta + 90) % 360 : (theta + 270) % 360;
        return destinationPoint(along.lat, along.lon, sideBrng, Math.abs(latKm));
      };
      const pattern = useTriangle
        ? [
            { fwd: 0.48 * longReach, latSide: (0.88 * sideSign + sideBias) * sideOffset },
            { fwd: 1.02 * longReach, latSide: sideBias * 0.45 * sideOffset },
            { fwd: 0.48 * longReach, latSide: (-0.88 * sideSign + sideBias) * sideOffset },
          ]
        : useHexagon
          ? [
              { fwd: 0.35 * longReach, latSide: (0.92 * sideSign + sideBias) * sideOffset },
              { fwd: 0.85 * longReach, latSide: (0.85 * sideSign + sideBias) * sideOffset },
              { fwd: 1.05 * longReach, latSide: sideBias * 0.5 * sideOffset },
              { fwd: 0.85 * longReach, latSide: (-0.85 * sideSign + sideBias) * sideOffset },
              { fwd: 0.35 * longReach, latSide: (-0.92 * sideSign + sideBias) * sideOffset },
            ]
          : [
              { fwd: 0.38 * longReach, latSide: (0.9 * sideSign + sideBias) * sideOffset },
              { fwd: 0.95 * longReach, latSide: (0.62 * sideSign + sideBias) * sideOffset },
              { fwd: 0.97 * longReach, latSide: (-0.62 * sideSign + sideBias) * sideOffset },
              { fwd: 0.4 * longReach, latSide: (-0.9 * sideSign + sideBias) * sideOffset },
            ];
      rawVertices = pattern.map((o) => offsetPoint(o.fwd, o.latSide));
    } else {
      loopCenter = destinationPoint(config.start.lat, config.start.lon, theta, rad);
      const offsets = useTriangle
        ? clockwise
          ? [-90, 0, 90]
          : [90, 0, -90]
        : useHexagon
          ? clockwise
            ? [-120, -60, 0, 60, 120]
            : [120, 60, 0, -60, -120]
          : clockwise
            ? [-108, -36, 36, 108]
            : [108, 36, -36, -108];
      rawVertices = offsets.map((off) =>
        destinationPoint(loopCenter.lat, loopCenter.lon, (theta + off + 360) % 360, rad)
      );
    }

    const shouldPushUrban = isRunning ? config.targetDistKm > 18 && avoidCities : avoidCities;
    const cleanVertices = rawVertices.map((v) =>
      pushVertexOutOfUrbanZones(
        v.lat,
        v.lon,
        shouldPushUrban,
        config.start.lat,
        config.start.lon,
        computeMaxStartReachKm(config.targetDistKm, rad, config.elevationPref, activityMode)
      )
    );

    const viaWps: Waypoint[] = cleanVertices.map((vertex, idx) => {
      if (config.includePois && allowAnchors) {
        const picked = pickBestAnchorOrPoi(
          config.start.lat,
          config.start.lon,
          vertex.lat,
          vertex.lon,
          pois,
          usedIds,
          rad,
          config.elevationPref,
          config.bikeType,
          shouldPushUrban,
          config.targetDistKm,
          loopCenter,
          disableRegionalAnchors,
          activityMode
        );
        if (picked) {
          usedIds.add(picked.id.replace('wp-poi-', ''));
          return picked;
        }
      }
      return {
        id: `wp-${idx + 1}`,
        lat: vertex.lat,
        lon: vertex.lon,
        label: `Via Point ${idx + 1}`,
      };
    });

    const rawWps: Waypoint[] = [
      { id: 'wp-start', lat: config.start.lat, lon: config.start.lon, label: config.start.label },
      ...viaWps,
      {
        id: 'wp-end',
        lat: config.start.lat,
        lon: config.start.lon,
        label: `${config.start.label} (Finish)`,
      },
    ];

    return nudgeVerticesForTerrain(
      rawWps,
      config.elevationPref,
      startEle,
      rad,
      Boolean(bearing.isValleyCorridor),
      activityMode
    );
  };

  const routeName = `WWayfinder ${config.targetDistKm}km ${isRunning ? 'Run' : 'Loop'}`;
  let brouterCallsUsed = 0;

  const canMakeCall = (reserve = 0): boolean =>
    brouterCallsUsed < MAX_SMART_ROUTE_BROUTER_CALLS - reserve &&
    httpBudget.used < httpBudget.max - reserve &&
    !getBrouterCooldownStatus().active;

  const callRoute = async (
    wps: Waypoint[],
    profileOverride?: string
  ): Promise<GeneratedRoute> => {
    brouterCallsUsed++;
    return routeFromWaypoints(
      wps,
      config.bikeType,
      isDampOrCold,
      pois,
      routeName,
      config.elevationPref,
      profileOverride,
      avoidCities,
      undefined,
      httpBudget,
      avoidFerries,
      activityMode
    );
  };

  const isHardStopBrouterError = (err: unknown): boolean =>
    isBrouterError(err) && (err.kind === 'forbidden' || err.kind === 'rate_limit');

  const scoreCandidate = (r: GeneratedRoute): number =>
    computeCompositeRouteScore({
      quality: r.quality,
      distKm: r.distKm,
      targetDistKm: config.targetDistKm,
      ascentM: r.ascentM,
      elevationPref: config.elevationPref,
      bikeType: config.bikeType,
      avoidFerries,
      activityMode,
    });

  const isStrongEarlyExit = (r: GeneratedRoute): boolean => {
    if (!r.quality?.passed) return false;
    if (avoidFerries && r.quality.ferry?.hasFerry) return false;
    const geom = r.quality.geometry;
    if (geom && (geom.overlapPct > 10 || geom.uTurnCount > 0 || geom.longSpurCount > 0)) {
      return false;
    }
    const distErr = Math.abs(r.distKm - config.targetDistKm) / Math.max(config.targetDistKm, 1);
    if (distErr > 0.14) return false;
    const civ = r.quality.civilization;
    if (isRunning) {
      if (civ && civ.highTrafficPct > 6) return false;
    } else if (avoidCities && civ && (civ.urbanPct >= 25 || civ.highTrafficPct > 18)) {
      return false;
    }
    const gainPerKm = r.ascentM / Math.max(r.distKm, 1);
    if (config.elevationPref === 'hilly' && gainPerKm < 14) return false;
    if (
      config.elevationPref === 'flat' &&
      (gainPerKm > 5.5 || (geom?.steepRampCount ?? 0) > 1)
    ) {
      return false;
    }
    return true;
  };

  // Phase 1: Sector exploration (1..3 sectors with early-exit & immediate abort on 403/429)
  let winningBearing = bearings[0];
  let waypoints: Waypoint[];
  let route: GeneratedRoute;

  const successes: { idx: number; route: GeneratedRoute; wps: Waypoint[]; score: number }[] = [];
  let firstError: unknown = null;

  for (let idx = 0; idx < bearings.length; idx++) {
    if (
      idx >= 2 &&
      successes.some(
        (s) =>
          s.route.quality?.passed &&
          (s.route.quality.geometry?.overlapPct ?? 0) <= 15 &&
          (s.route.quality.geometry?.longSpurCount ?? 0) === 0
      )
    ) {
      break;
    }
    if (brouterCallsUsed >= 3 || !canMakeCall()) break;

    const candWps = await buildLoopWaypoints(bearings[idx], radiusKm);
    try {
      const candRoute = await callRoute(candWps);
      const sc = scoreCandidate(candRoute);
      successes.push({ idx, route: candRoute, wps: candWps, score: sc });
      if (isStrongEarlyExit(candRoute)) {
        break;
      }
    } catch (err) {
      if (firstError === null) firstError = err;
      // Fail-fast: never hammer Sector #2/#3 when BRouter returned 403 Forbidden or 429 rate-limit
      if (isHardStopBrouterError(err)) {
        if (successes.length === 0) throw err;
        break;
      }
    }
  }

  if (successes.length === 0) {
    throw firstError instanceof Error ? firstError : new Error('Routing failed.');
  }

  successes.sort((a, b) => b.score - a.score);
  winningBearing = bearings[successes[0].idx];
  waypoints = successes[0].wps;
  route = successes[0].route;

  // Phase 2: Bounded distance calibration (strictly inside hard HTTP budget)
  const relDistErr = (r: GeneratedRoute) =>
    Math.abs(r.distKm - config.targetDistKm) / Math.max(config.targetDistKm, 1);
  let bestRoute = route;
  let bestWaypoints = waypoints;
  let bestScore = scoreCandidate(route);
  const minValidKm = isRunning ? 2.0 : 3.0;

  const maybeUpdateBest = (cand: GeneratedRoute, candWps: Waypoint[]) => {
    if (cand.distKm < Math.max(minValidKm, config.targetDistKm * 0.45)) return;
    const candScore = scoreCandidate(cand);
    const candErr = relDistErr(cand);
    const bestErr = relDistErr(bestRoute);
    const candOverlap = cand.quality?.geometry?.overlapPct ?? 0;
    const bestOverlap = bestRoute.quality?.geometry?.overlapPct ?? 0;
    const candHasFerry = Boolean(cand.quality?.ferry?.hasFerry);
    const bestHasFerry = Boolean(bestRoute.quality?.ferry?.hasFerry);

    // Never trade a ferry-free route for one with a ferry when avoidFerries is ON
    if (avoidFerries && !bestHasFerry && candHasFerry) return;

    // Hard distance-band guard: never replace an in-band route (<=15%) with a >22% distance outlier
    if (bestErr <= 0.15 && candErr > 0.22 && !(avoidFerries && bestHasFerry && !candHasFerry)) return;

    // Conversely, an in-band route (<=16%) decisively beats a severe >22% distance outlier
    if (bestErr > 0.22 && candErr <= 0.16 && candOverlap <= 35) {
      bestRoute = cand;
      bestWaypoints = candWps;
      bestScore = candScore;
      return;
    }

    const closerDist = candErr < bestErr - 0.03;
    const overlapJump = candOverlap - bestOverlap;
    const fixesSevereDistMiss =
      bestErr > 0.22 && candErr < bestErr - 0.08 && candOverlap <= 30;

    if (
      candScore > bestScore + 1.0 ||
      (fixesSevereDistMiss && candScore >= bestScore - 25) ||
      (closerDist && overlapJump <= 12 && candScore >= bestScore - 8)
    ) {
      bestRoute = cand;
      bestWaypoints = candWps;
      bestScore = candScore;
    }
  };

  let snap = snapWaypointsOutOfSpurs(waypoints, route.coords, route.cumDistKm);
  const estCleanKm = Math.max(minValidKm, route.distKm - snap.removedKm);

  for (let pass = 0; pass < 2; pass++) {
    if (!canMakeCall(2)) break;
    const curKm = pass === 0 ? estCleanKm : Math.max(minValidKm, route.distKm);
    const ratio = config.targetDistKm / curKm;
    if (ratio >= 0.89 && ratio <= 1.11) break;

    const clampedScale = Math.max(0.55, Math.min(1.75, Math.pow(ratio, 0.88)));
    radiusKm = Math.max(minCalibRadius, radiusKm * clampedScale);

    // Disable auto-anchors when shrinking strongly (ratio < 0.82) or on pass 2 so calibration converges cleanly
    const allowAnchorsOnPass = pass === 0 && ratio >= 0.82;
    const resizedWps = await buildLoopWaypoints(winningBearing, radiusKm, allowAnchorsOnPass);
    try {
      const resizedRoute = await callRoute(resizedWps);
      waypoints = resizedWps;
      route = resizedRoute;
      maybeUpdateBest(resizedRoute, resizedWps);
      snap = snapWaypointsOutOfSpurs(waypoints, route.coords, route.cumDistKm);
    } catch {
      break;
    }
  }

  route = bestRoute;
  waypoints = bestWaypoints;

  // Phase 3: Single combined repair pass (misplaced offroad road via-points for cycling + dead-end spurs / auto-anchor U-turns)
  if (canMakeCall(1)) {
    const roadRepair = isRunning
      ? { waypoints, changed: false }
      : repairMisplacedRoadViaPoints(
          waypoints,
          route.coords,
          route.coordSurfaces,
          route.cumDistKm,
          config.bikeType
        );
    const spurRepair = snapWaypointsOutOfSpurs(
      roadRepair.waypoints,
      route.coords,
      route.cumDistKm
    );

    if (roadRepair.changed || spurRepair.changed) {
      try {
        const cleanedRoute = await callRoute(spurRepair.waypoints);
        const cleanedScore = scoreCandidate(cleanedRoute);
        const preScore = scoreCandidate(route);
        const preUTurns = route.quality?.geometry?.uTurnCount ?? 0;
        const cleanedUTurns = cleanedRoute.quality?.geometry?.uTurnCount ?? 0;
        if (
          cleanedRoute.distKm >= config.targetDistKm * 0.72 &&
          (cleanedScore >= preScore - 2.0 ||
            (cleanedUTurns < preUTurns && cleanedScore >= preScore - 8.0) ||
            (cleanedRoute.quality?.passed && !route.quality?.passed))
        ) {
          waypoints = spurRepair.waypoints;
          route = cleanedRoute;
        }
      } catch {
        // Keep pre-cleanup route on transient error
      }
    }
  }

  // Phase 4: Guarded fallback profile (only if primary failed & budget allows & no active cooldown)
  if (!route.quality?.passed && canMakeCall(0)) {
    const fallbackProfile = selectFallbackBrouterProfile(config.bikeType, activityMode);
    if (fallbackProfile) {
      try {
        const fallbackRoute = await callRoute(waypoints, fallbackProfile);
        if (
          shouldAcceptFallbackRoute({
            primary: route,
            fallback: fallbackRoute,
            targetDistKm: config.targetDistKm,
            elevationPref: config.elevationPref,
            bikeType: config.bikeType,
            avoidFerries,
          })
        ) {
          route = fallbackRoute;
        }
      } catch {
        // Keep primary route if fallback fails
      }
    }
  }

  return route;
}
