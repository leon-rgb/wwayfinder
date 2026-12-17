import type {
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
import {
  analyzeRouteCivilization,
  analyzeRouteSmoothness,
  classifySurfaceTag,
  evaluateRouteQuality,
} from './routeQuality';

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

export function selectBrouterProfile(
  bikeType: BikeType,
  _isDampOrCold: boolean
): string {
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

export function selectFallbackBrouterProfile(bikeType: BikeType): string | null {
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

export function buildBrouterTerrainParams(
  bikeType: BikeType,
  elevationPref: ElevationPreference = 'rolling',
  profileOverride?: string
): string {
  const activeProfile = profileOverride || selectBrouterProfile(bikeType, false);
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
export function buildUrbanSoftNogos(waypoints: Waypoint[], avoidCities = false): string {
  if (!avoidCities || waypoints.length < 2) return '';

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
    .slice(0, 6);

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
): { surfaces: SurfaceBreakdown; coordSurfaces: SurfaceCategory[] } {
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
    return { surfaces: result, coordSurfaces };
  }
  const header: string[] = messages[0];
  const idxTags = header.indexOf('WayTags');
  const idxDist = header.indexOf('Distance');
  if (idxTags === -1 || idxDist === -1) {
    return { surfaces: result, coordSurfaces };
  }

  const segEndsKm: { endKm: number; cat: SurfaceCategory }[] = [];
  let accKm = 0;

  for (let i = 1; i < messages.length; i++) {
    const row = messages[i];
    const dist = Number(row[idxDist]) || 0;
    const cat = classifySurfaceTag(row[idxTags] || '');
    result[cat] += dist;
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

  return { surfaces: result, coordSurfaces };
}

export function buildGpx(coords: [number, number, number][], name: string): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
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
    <trkseg>
${trkpts}
    </trkseg>
  </trk>
</gpx>`;
}

export function buildTcx(
  coords: [number, number, number][],
  cumDistKm: number[],
  name: string
): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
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
    <Course>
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

  const protectedWps = waypoints.slice(1, -1).filter(
    (wp) => wp.isPoi || wp.id.startsWith('wp-custom-') || wp.id.startsWith('wp-stop-')
  );

  const removeRanges: [number, number][] = [];
  let i = 8;
  while (i < coords.length - 9) {
    let bestJ = -1;
    for (let j = Math.min(coords.length - 8, i + 100); j >= i + 3; j--) {
      const span = cumDistKm[j] - cumDistKm[i];
      if (span < 0.06 || span > 2.5) continue;
      const d = haversineKm(coords[i][1], coords[i][0], coords[j][1], coords[j][0]);
      if (d < 0.022) {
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

function enqueueBrouterTask<T>(task: () => Promise<T>): Promise<T> {
  const run = brouterQueueTail.then(task, task);
  brouterQueueTail = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function getRetryDelayMs(attempt: number): number {
  // Keep unit tests instantaneous while giving brouter.de real breathing room in production
  if (import.meta.env?.MODE === 'test') return 5;
  const baseDelays = [650, 1400, 2600];
  const base = baseDelays[Math.min(attempt, baseDelays.length - 1)];
  return base + Math.round(Math.random() * 250);
}

function isRetryableBrouterError(status: number, errText: string): boolean {
  if (status === 429 || status === 502 || status === 503 || status === 504) return true;
  const lower = errText.toLowerCase();
  if (status === 403 && (lower.includes('retry') || lower.includes('limit') || lower.includes('busy'))) {
    return true;
  }
  if (status === 400) {
    return lower.includes('watchdog') || lower.includes('timeout') || lower.includes('overload');
  }
  return false;
}

async function fetchBrouterWithRetry(
  primaryUrl: string,
  fallbackNoNogoUrl?: string
): Promise<any> {
  const maxAttempts = 4;
  let lastStatus = 0;
  let lastErrText = '';

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const useFallback = attempt === maxAttempts - 1 && Boolean(fallbackNoNogoUrl);
    const targetUrl = useFallback ? fallbackNoNogoUrl! : primaryUrl;

    try {
      const res = await fetch(targetUrl);
      if (res.ok) {
        return await res.json();
      }
      lastStatus = res.status;
      lastErrText = (await res.text().catch(() => '')).trim();
      if (!isRetryableBrouterError(res.status, lastErrText) || attempt === maxAttempts - 1) {
        break;
      }
    } catch (err: any) {
      lastStatus = 0;
      lastErrText = String(err?.message || 'Network error');
      if (attempt === maxAttempts - 1) {
        break;
      }
    }

    await new Promise((resolve) => setTimeout(resolve, getRetryDelayMs(attempt)));
  }

  if (
    lastErrText.toLowerCase().includes('watchdog') ||
    lastErrText.toLowerCase().includes('retry later') ||
    lastStatus === 429 ||
    lastStatus === 503
  ) {
    throw new Error(
      'Routing server is temporarily busy (BRouter load limit). Please tap Generate again in a few seconds.'
    );
  }
  throw new Error(
    `Routing failed (${lastStatus || 'network'}): ${lastErrText || 'Check waypoint placement'}`
  );
}

export async function routeFromWaypoints(
  waypoints: Waypoint[],
  bikeType: BikeType,
  isDampOrCold: boolean,
  poisNearby: POI[] = [],
  routeName = 'WWayfinder Ride',
  elevationPref: ElevationPreference = 'rolling',
  profileOverride?: string,
  avoidCities = false
): Promise<GeneratedRoute> {
  if (waypoints.length < 2) {
    throw new Error('At least 2 waypoints are required.');
  }
  const profile = profileOverride || selectBrouterProfile(bikeType, isDampOrCold);
  const terrainParams = buildBrouterTerrainParams(bikeType, elevationPref, profile);
  const nogoParams = buildUrbanSoftNogos(waypoints, avoidCities);
  const lonlats = waypoints.map((w) => `${w.lon.toFixed(6)},${w.lat.toFixed(6)}`).join('|');
  const url = `https://brouter.de/brouter?lonlats=${lonlats}&profile=${profile}${terrainParams}${nogoParams}&alternativeidx=0&format=geojson`;
  const noNogoUrl = nogoParams
    ? `https://brouter.de/brouter?lonlats=${lonlats}&profile=${profile}${terrainParams}&alternativeidx=0&format=geojson`
    : undefined;

  const data = await enqueueBrouterTask(() => fetchBrouterWithRetry(url, noNogoUrl));
  const feature = data.features?.[0];
  if (!feature) throw new Error('No route found between selected waypoints.');

  const props = feature.properties || {};
  const rawCoords: [number, number, number][] = feature.geometry.coordinates;
  const rawMetrics = computeCumDist(rawCoords);

  const { surfaces, coordSurfaces: rawCoordSurfaces } = parseSurfaces(
    props.messages || [],
    rawMetrics.cumDistKm
  );
  const civilization = analyzeRouteCivilization(props.messages || []);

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
  const estMinutes = Math.round((Number(props['total-time']) || 0) / 60);
  const smoothness = analyzeRouteSmoothness(coords, cumDistKm, props.messages || []);
  const quality = evaluateRouteQuality(surfaces, bikeType, civilization, smoothness);

  const gpx = buildGpx(coords, routeName);
  const tcx = buildTcx(coords, cumDistKm, routeName);

  return {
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
  const nearStuttgartSuburbs = distToStuttgartCenter > 2.5 && distToStuttgartCenter < 18.0;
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

async function selectTerrainBearings(
  config: RouteRequestConfig,
  weather: WeatherData | null,
  radiusKm: number
): Promise<{ bearings: { theta: number; clockwise: boolean }[]; startEle: number | null }> {
  const avoidCities = Boolean(config.avoidCities);
  if (config.elevationPref === 'rolling') {
    const primary = chooseLoopBearing(config, weather);
    if (config.bikeType === 'gravel' || config.bikeType === 'mtb' || avoidCities) {
      return {
        bearings: [
          primary,
          { theta: (primary.theta + 135) % 360, clockwise: !primary.clockwise },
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

  const distToStuttgartCenter = haversineKm(config.start.lat, config.start.lon, 48.778, 9.180);
  const nearStuttgartSuburbs = distToStuttgartCenter > 2.5 && distToStuttgartCenter < 18.0;
  const bearingToStuttgart = nearStuttgartSuburbs
    ? bearingDeg(config.start.lat, config.start.lon, 48.778, 9.180)
    : 0;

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

  if (elevations) {
    startEle = elevations[0];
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

      const valleySpread = maxEle - minEle;
      const flatCost = climbSum + valleySpread * 1.1;
      const centerPenalty =
        nearStuttgartSuburbs && angularDiff(b, bearingToStuttgart) < 35 ? 120 : 0;
      return { bearing: b, score: -(flatCost + centerPenalty) };
    });

    scored.sort((a, b) => b.score - a.score);
    rankedBearings = scored.map((s) => s.bearing);
  } else {
    rankedBearings =
      config.elevationPref === 'hilly'
        ? [205, 150, 225, 125, 45, 250]
        : [350, 15, 75, 315, 45];
  }

  // Always keep top terrain candidates; use wind only to order secondary/tie-break options
  const topTerrain = rankedBearings.slice(0, 3);
  const windSorted = useWind
    ? [...rankedBearings.slice(0, 4)].sort((a, b) => angularDiff(a, windFrom) - angularDiff(b, windFrom))
    : rankedBearings.slice(0, 4);
  const pool = Array.from(
    new Set([topTerrain[0], windSorted[0], topTerrain[1], topTerrain[2], ...rankedBearings])
  ).slice(0, 4);

  const firstIdx = loopVariationCounter % Math.min(2, pool.length);
  const candidateIndices = [firstIdx, (firstIdx + 1) % pool.length];
  const uniqueIndices = Array.from(new Set(candidateIndices));
  const baseCw = loopVariationCounter % 2 === 0;
  loopVariationCounter++;

  const pickCw = (theta: number, fallbackCw: boolean) => {
    if (!useWind) return fallbackCw;
    const cwHead = angularDiff((theta - 54 + 360) % 360, windFrom);
    const ccwHead = angularDiff((theta + 54) % 360, windFrom);
    return cwHead <= ccwHead;
  };

  return {
    bearings: uniqueIndices.map((idx, slot) => ({
      theta: pool[idx],
      clockwise: pickCw(pool[idx], slot % 2 === 0 ? baseCw : !baseCw),
    })),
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
  loopCenter?: { lat: number; lon: number }
): { id: string; lat: number; lon: number; label: string; isPoi: boolean } | null {
  const isOffroadBike = bikeType === 'gravel' || bikeType === 'mtb';
  // Strictly bound anchor snap distance to targetDistKm so short loops (e.g. 30 km) never inflate to 55-60 km
  const distBoundSnap = Math.max(1.4, targetDistKm * 0.095);
  const rawMaxAnchorDist =
    elevationPref === 'hilly'
      ? Math.min(5.5, radKm * 0.72)
      : elevationPref === 'flat'
        ? Math.min(4.8, radKm * 0.65)
        : isOffroadBike || avoidCities
          ? Math.min(3.8, radKm * 0.6)
          : Math.min(2.2, radKm * 0.5);
  const maxAnchorDist = Math.min(rawMaxAnchorDist, distBoundSnap);

  // Max straight-line reach from start for a loop of targetDistKm (~37% allows smooth road factor without overshoot)
  const maxStartDist = Math.min(
    targetDistKm * (elevationPref === 'flat' ? 0.39 : 0.36),
    radKm * (elevationPref === 'flat' || elevationPref === 'hilly' ? 2.65 : 2.45)
  );
  const minStartDist = Math.min(2.2, Math.max(1.2, targetDistKm * 0.05));

  const vertexSectorBrng = loopCenter
    ? bearingDeg(loopCenter.lat, loopCenter.lon, vertexLat, vertexLon)
    : null;

  let bestAnchor: RegionalAnchor | null = null;
  let bestAnchorScore = Infinity;

  for (const anchor of REGIONAL_CYCLING_ANCHORS) {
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

  const maxPoiDist = Math.min(1.6, radKm * 0.38, distBoundSnap * 0.75);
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
  radiusKm: number
): Promise<Waypoint[]> {
  if (elevationPref === 'rolling') return waypoints;

  const editableIndices: number[] = [];
  for (let i = 1; i < waypoints.length - 1; i++) {
    if (!waypoints[i].isPoi) editableIndices.push(i);
  }
  if (editableIndices.length === 0) return waypoints;

  const stepKm = Math.min(3.0, Math.max(0.65, radiusKm * 0.28));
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

    const estimateLoopClimb = (offsets: number[]) => {
      let climb = 0;
      let prev = refEle;
      offsets.forEach((off, slot) => {
        const e = elevations[slot * stencilPerIdx + off];
        if (e > prev) climb += e - prev;
        prev = e;
      });
      if (refEle > prev) climb += refEle - prev;
      return climb;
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

  // Locate each waypoint monotonically along the track so duplicate/parallel legs never collide
  const wpTrackIdx: number[] = new Array(newWps.length).fill(0);
  wpTrackIdx[0] = 0;
  wpTrackIdx[newWps.length - 1] = n - 1;
  let searchFrom = 1;
  for (let idx = 1; idx < newWps.length - 1; idx++) {
    const wp = newWps[idx];
    const searchTo = Math.max(searchFrom, n - 2 - (newWps.length - 2 - idx));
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

  const maxSpurSpanKm = Math.min(2.6, Math.max(0.5, totalTrackKm * 0.14));
  const maxBulgeSpanKm = Math.min(3.2, Math.max(0.8, totalTrackKm * 0.16));
  const removeIndices = new Set<number>();

  for (let idx = 1; idx < newWps.length - 1; idx++) {
    const wp = newWps[idx];
    const p = wpTrackIdx[idx];
    const prevBound = Math.min(p - 1, Math.max(wpTrackIdx[idx - 1] + 2, p - 140));
    const nextBound = Math.max(p + 1, Math.min(wpTrackIdx[idx + 1] - 2, p + 140));
    if (prevBound >= p || nextBound <= p) continue;

    const isProtected = wp.id.startsWith('wp-custom-') || wp.id.startsWith('wp-stop-');
    let bestNeck: { i: number; j: number; d: number; span: number; isBulge: boolean } | null = null;

    for (let i = prevBound; i < p; i++) {
      if (cumDistKm[p] - cumDistKm[i] > 1.8) continue;
      for (let j = p + 1; j <= nextBound; j++) {
        const span = cumDistKm[j] - cumDistKm[i];
        if (span < 0.08 || span > maxBulgeSpanKm) continue;
        const d = haversineKm(coords[i][1], coords[i][0], coords[j][1], coords[j][0]);

        // Check whether the track continues in roughly the same direction before i and after j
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

        // 1. Tight dead-end spur (out-and-back along a side street, not a valley turnaround apex)
        const isDeadEndSpur =
          !isTurnaroundApex &&
          span <= maxSpurSpanKm &&
          ((d < 0.032 && span > 0.08) || (d < 0.075 && span > Math.max(0.22, d * 10.0)));

        // 2. River-bridge / parallel-bank zig-zag bulge: track continues forward (< 75 deg) after detouring sideways
        const isBridgeOrZigZagBulge =
          !isProtected &&
          !wp.isPoi &&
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

    if (bestNeck) {
      const remainingAfterPrune = newWps.length - removeIndices.size - 1;
      if (bestNeck.isBulge && remainingAfterPrune >= 4) {
        // Dropping the redundant geometric pin lets BRouter stay on one continuous corridor/bank
        removeIndices.add(idx);
        changed = true;
        removedKm += Math.max(0, bestNeck.span - bestNeck.d);
        continue;
      }

      const pick = Math.min(nextBound, bestNeck.j + 1);
      const candLat = coords[pick][1];
      const candLon = coords[pick][0];

      // Guard: never collapse a waypoint onto the start/finish or right on top of a neighbor waypoint
      const distToStart = haversineKm(newWps[0].lat, newWps[0].lon, candLat, candLon);
      const distToEnd = haversineKm(
        newWps[newWps.length - 1].lat,
        newWps[newWps.length - 1].lon,
        candLat,
        candLon
      );
      const distToPrev = haversineKm(newWps[idx - 1].lat, newWps[idx - 1].lon, candLat, candLon);
      const distToNext = haversineKm(newWps[idx + 1].lat, newWps[idx + 1].lon, candLat, candLon);

      if (distToStart >= 0.7 && distToEnd >= 0.7 && distToPrev >= 0.5 && distToNext >= 0.5) {
        newWps[idx] = {
          ...wp,
          lat: candLat,
          lon: candLon,
        };
        changed = true;
        removedKm += Math.max(0, bestNeck.span - bestNeck.d);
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
  avoidCities = false
): Promise<GeneratedRoute> {
  const primary = await routeFromWaypoints(
    waypoints,
    bikeType,
    isDampOrCold,
    poisNearby,
    routeName,
    elevationPref,
    undefined,
    avoidCities
  );

  if (primary.quality?.passed) {
    return primary;
  }

  const fallbackProfile = selectFallbackBrouterProfile(bikeType);
  if (!fallbackProfile) {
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
      avoidCities
    );
    const primaryPassed = Boolean(primary.quality?.passed);
    const fallbackPassed = Boolean(fallback.quality?.passed);
    if (fallbackPassed && !primaryPassed) return fallback;
    if ((fallback.quality?.score ?? 0) > (primary.quality?.score ?? 0)) return fallback;
    return primary;
  } catch {
    return primary;
  }
}

export async function generateSmartRoute(
  config: RouteRequestConfig,
  weather: WeatherData | null,
  pois: POI[]
): Promise<GeneratedRoute> {
  const avoidCities = Boolean(config.avoidCities);
  const isDampOrCold =
    config.weatherMode === 'cold_damp' ||
    config.weatherMode === 'rainy' ||
    (config.weatherMode === 'auto' && Boolean(weather?.isDampOrCold));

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
      avoidCities
    );
  }

  let radiusKm = Math.max(1.5, config.targetDistKm / (5.878 * 1.28));
  const { bearings, startEle } = await selectTerrainBearings(config, weather, radiusKm);

  const maxStartReachKm = Math.max(3.5, config.targetDistKm * (config.elevationPref === 'flat' ? 0.39 : 0.36));

  const buildLoopWaypoints = async (
    theta: number,
    clockwise: boolean,
    rad: number,
    allowAnchors = true
  ): Promise<Waypoint[]> => {
    const usedIds = new Set<string>();
    let rawVertices: { lat: number; lon: number }[];
    let loopCenter: { lat: number; lon: number };

    if (config.elevationPref === 'flat') {
      const longReach = rad * 1.55;
      const sideOffset = Math.min(4.8, rad * 0.42);
      const sideSign = clockwise ? 1 : -1;
      loopCenter = destinationPoint(config.start.lat, config.start.lon, theta, longReach * 0.55);
      const offsetPoint = (fwdKm: number, latKm: number) => {
        const along = destinationPoint(config.start.lat, config.start.lon, theta, fwdKm);
        if (Math.abs(latKm) < 1e-4) return along;
        const sideBrng = latKm >= 0 ? (theta + 90) % 360 : (theta + 270) % 360;
        return destinationPoint(along.lat, along.lon, sideBrng, Math.abs(latKm));
      };
      const pattern = [
        { fwd: 0.42 * longReach, latSide: 0.85 * sideOffset * sideSign },
        { fwd: 0.96 * longReach, latSide: 0.45 * sideOffset * sideSign },
        { fwd: 1.00 * longReach, latSide: -0.45 * sideOffset * sideSign },
        { fwd: 0.44 * longReach, latSide: -0.85 * sideOffset * sideSign },
      ];
      rawVertices = pattern.map((o) => offsetPoint(o.fwd, o.latSide));
    } else {
      loopCenter = destinationPoint(config.start.lat, config.start.lon, theta, rad);
      const angles = clockwise
        ? [
            (theta - 108 + 360) % 360,
            (theta - 36 + 360) % 360,
            (theta + 36) % 360,
            (theta + 108) % 360,
          ]
        : [
            (theta + 108) % 360,
            (theta + 36) % 360,
            (theta - 36 + 360) % 360,
            (theta - 108 + 360) % 360,
          ];
      rawVertices = angles.map((angle) => destinationPoint(loopCenter.lat, loopCenter.lon, angle, rad));
    }

    // Push raw vertices out of dense city centers into scenic countryside without inflating route distance
    const cleanVertices = rawVertices.map((v) =>
      pushVertexOutOfUrbanZones(
        v.lat,
        v.lon,
        avoidCities,
        config.start.lat,
        config.start.lon,
        maxStartReachKm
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
          avoidCities,
          config.targetDistKm,
          loopCenter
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

    return nudgeVerticesForTerrain(rawWps, config.elevationPref, startEle, rad);
  };

  const routeName = `WWayfinder ${config.targetDistKm}km Loop`;
  let winningBearing = bearings[0];
  let waypoints: Waypoint[];
  let route: GeneratedRoute;

  if (bearings.length > 1) {
    const candidateWps = await Promise.all(
      bearings.map((b) => buildLoopWaypoints(b.theta, b.clockwise, radiusKm))
    );

    const successes: { idx: number; route: GeneratedRoute; wps: Waypoint[] }[] = [];
    let firstError: unknown = null;

    // Route candidates sequentially to avoid triggering brouter.de's per-IP thread-priority-watchdog
    for (let idx = 0; idx < candidateWps.length; idx++) {
      try {
        const candidateRoute = await routeFromWaypoints(
          candidateWps[idx],
          config.bikeType,
          isDampOrCold,
          pois,
          routeName,
          config.elevationPref,
          undefined,
          avoidCities
        );
        successes.push({ idx, route: candidateRoute, wps: candidateWps[idx] });
      } catch (err) {
        if (firstError === null) firstError = err;
      }
    }

    if (successes.length === 0) {
      throw firstError instanceof Error ? firstError : new Error('Routing failed.');
    }

    successes.sort((a, b) => {
      const aPass = a.route.quality?.passed ? 1 : 0;
      const bPass = b.route.quality?.passed ? 1 : 0;
      if (aPass !== bPass) return bPass - aPass;

      // Penalize candidates that are wildly off target distance (> 30% error)
      const aDistErr = Math.abs(a.route.distKm - config.targetDistKm) / Math.max(config.targetDistKm, 1);
      const bDistErr = Math.abs(b.route.distKm - config.targetDistKm) / Math.max(config.targetDistKm, 1);
      const aDistPen = Math.max(0, aDistErr - 0.25) * 45;
      const bDistPen = Math.max(0, bDistErr - 0.25) * 45;

      const aQual = a.route.quality?.score ?? 75;
      const bQual = b.route.quality?.score ?? 75;
      const aScenic = a.route.quality?.civilization?.scenicScore ?? 75;
      const bScenic = b.route.quality?.civilization?.scenicScore ?? 75;
      const aFlow = a.route.quality?.smoothness?.smoothnessScore ?? 75;
      const bFlow = b.route.quality?.smoothness?.smoothnessScore ?? 75;

      if (config.elevationPref === 'rolling') {
        if (avoidCities) {
          const aCombined = aQual * 0.45 + aScenic * 0.35 + aFlow * 0.20 - aDistPen;
          const bCombined = bQual * 0.45 + bScenic * 0.35 + bFlow * 0.20 - bDistPen;
          return bCombined - aCombined;
        }
        return (bQual + bFlow * 0.25 - bDistPen) - (aQual + aFlow * 0.25 - aDistPen);
      }

      // If surface quality differs sharply (> 15 pts), prefer the cleaner surface route
      if (Math.abs(aQual - bQual) > 15) {
        return bQual - aQual;
      }

      const aGain = a.route.ascentM / Math.max(a.route.distKm, 1);
      const bGain = b.route.ascentM / Math.max(b.route.distKm, 1);
      if (avoidCities) {
        // Balance strong elevation preference with avoiding urban traffic lights & excessive turns
        const aScore =
          (config.elevationPref === 'hilly' ? aGain * 3.0 : -aGain * 4.5) +
          aScenic * 0.30 +
          aFlow * 0.15 -
          aDistPen;
        const bScore =
          (config.elevationPref === 'hilly' ? bGain * 3.0 : -bGain * 4.5) +
          bScenic * 0.30 +
          bFlow * 0.15 -
          bDistPen;
        return bScore - aScore;
      }
      return config.elevationPref === 'hilly' ? bGain - aGain : aGain - bGain;
    });

    winningBearing = bearings[successes[0].idx];
    waypoints = successes[0].wps;
    route = successes[0].route;
  } else {
    waypoints = await buildLoopWaypoints(winningBearing.theta, winningBearing.clockwise, radiusKm);
    route = await routeFromWaypoints(
      waypoints,
      config.bikeType,
      isDampOrCold,
      pois,
      routeName,
      config.elevationPref,
      undefined,
      avoidCities
    );
  }

  // Track best valid route across distance calibration & detour cleanup so distance can never regress
  const relDistErr = (r: GeneratedRoute) =>
    Math.abs(r.distKm - config.targetDistKm) / Math.max(config.targetDistKm, 1);
  let bestRoute = route;
  let bestWaypoints = waypoints;

  const updateBestIfCloser = (cand: GeneratedRoute, candWps: Waypoint[]) => {
    if (cand.distKm < Math.max(3.0, config.targetDistKm * 0.35)) return;
    if (relDistErr(cand) <= relDistErr(bestRoute) + 0.02) {
      bestRoute = cand;
      bestWaypoints = candWps;
    }
  };

  let snap = snapWaypointsOutOfSpurs(waypoints, route.coords, route.cumDistKm);
  const estCleanKm = Math.max(3.0, route.distKm - snap.removedKm);

  // Bounded 2-pass distance convergence loop (target: within ±13% of targetDistKm)
  for (let pass = 0; pass < 2; pass++) {
    const curKm = pass === 0 ? estCleanKm : Math.max(3.0, route.distKm);
    const ratio = config.targetDistKm / curKm;
    if (ratio >= 0.87 && ratio <= 1.13) break;

    const clampedScale = Math.max(0.58, Math.min(1.75, Math.pow(ratio, 0.88)));
    radiusKm = Math.max(1.4, radiusKm * clampedScale);

    // On pass 2, if fixed regional anchors kept pulling the loop off target, use clean geometry so distance converges accurately
    const allowAnchorsOnPass = pass === 0;
    const resizedWps = await buildLoopWaypoints(
      winningBearing.theta,
      winningBearing.clockwise,
      radiusKm,
      allowAnchorsOnPass
    );
    try {
      const resizedRoute = await routeFromWaypoints(
        resizedWps,
        config.bikeType,
        isDampOrCold,
        pois,
        routeName,
        config.elevationPref,
        undefined,
        avoidCities
      );
      waypoints = resizedWps;
      route = resizedRoute;
      updateBestIfCloser(resizedRoute, resizedWps);
      snap = snapWaypointsOutOfSpurs(waypoints, route.coords, route.cumDistKm);
    } catch {
      break;
    }
  }

  // Prefer the best-distance route found so far before running final spur/bridge-detour cleanup
  route = bestRoute;
  waypoints = bestWaypoints;
  snap = snapWaypointsOutOfSpurs(waypoints, route.coords, route.cumDistKm);

  if (snap.changed) {
    try {
      const cleanedRoute = await routeFromWaypoints(
        snap.waypoints,
        config.bikeType,
        isDampOrCold,
        pois,
        routeName,
        config.elevationPref,
        undefined,
        avoidCities
      );
      // Only accept spur/bulge cleanup if it didn't collapse the route far below target distance
      if (cleanedRoute.distKm >= config.targetDistKm * 0.72) {
        waypoints = snap.waypoints;
        route = cleanedRoute;
      }
    } catch {
      // Keep pre-cleanup route on transient error
    }
  }

  // Final strict quality gate: if the primary profile violated category surface criteria,
  // automatically retry with the stricter/better-suited fallback profile.
  if (!route.quality?.passed) {
    const fallbackProfile = selectFallbackBrouterProfile(config.bikeType);
    if (fallbackProfile) {
      try {
        const fallbackRoute = await routeFromWaypoints(
          waypoints,
          config.bikeType,
          isDampOrCold,
          pois,
          routeName,
          config.elevationPref,
          fallbackProfile,
          avoidCities
        );
        const fbPass = Boolean(fallbackRoute.quality?.passed);
        if (fbPass || (fallbackRoute.quality?.score ?? 0) > (route.quality?.score ?? 0)) {
          route = fallbackRoute;
        }
      } catch {
        // Keep primary route if fallback fails
      }
    }
  }

  return route;
}
