import type { POI, RoutePhoto, SurfaceCategory, Waypoint } from '../types';

export const MAX_ROUTE_PHOTOS = 10;
export const KM_PER_PHOTO = 5;
export const MAX_PANORAMAX_ROUTE_DIST_M = 60;
export const MAX_COMMONS_ROUTE_DIST_M = 250;
export const MAX_COMMONS_LANDMARK_DIST_M = 650;
export const MAX_WIKIPEDIA_ROUTE_DIST_M = 750;

export interface PhotoSampleSpot {
  lat: number;
  lon: number;
  routeKm: number;
  label: string;
  isNamedSpot: boolean;
}

interface RouteContext {
  coords: [number, number, number][];
  cumDistKm: number[];
  coordSurfaces: SurfaceCategory[];
  scenicLabels: { lat: number; lon: number; label: string }[];
  medianEleM: number;
}

interface RankedPhoto {
  photo: RoutePhoto;
  score: number;
}

const routePhotoCache = new Map<string, RoutePhoto[]>();

export function clearPhotoCache(): void {
  routePhotoCache.clear();
}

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

export function distanceToRoutePolylineM(
  lat: number,
  lon: number,
  coords: [number, number, number][],
  cumDistKm: number[]
): { distM: number; routeKm: number; coordIdx: number } {
  if (coords.length === 0) {
    return { distM: Infinity, routeKm: 0, coordIdx: 0 };
  }
  if (coords.length === 1) {
    return {
      distM: haversineKm(lat, lon, coords[0][1], coords[0][0]) * 1000,
      routeKm: cumDistKm[0] ?? 0,
      coordIdx: 0,
    };
  }

  let bestDistM = Infinity;
  let bestRouteKm = cumDistKm[0] ?? 0;
  let bestCoordIdx = 0;

  const metersPerDegLat = 111320;
  const metersPerDegLon = 111320 * Math.cos((lat * Math.PI) / 180);

  for (let i = 0; i < coords.length - 1; i++) {
    const [lon1, lat1] = coords[i];
    const [lon2, lat2] = coords[i + 1];

    const abx = (lon2 - lon1) * metersPerDegLon;
    const aby = (lat2 - lat1) * metersPerDegLat;
    const apx = (lon - lon1) * metersPerDegLon;
    const apy = (lat - lat1) * metersPerDegLat;

    const ab2 = abx * abx + aby * aby;
    const t = ab2 > 1e-9 ? Math.max(0, Math.min(1, (apx * abx + apy * aby) / ab2)) : 0;

    const dx = apx - t * abx;
    const dy = apy - t * aby;
    const dM = Math.hypot(dx, dy);

    if (dM < bestDistM) {
      bestDistM = dM;
      const km0 = cumDistKm[i] ?? 0;
      const km1 = cumDistKm[i + 1] ?? km0;
      bestRouteKm = km0 + t * (km1 - km0);
      bestCoordIdx = t >= 0.5 ? i + 1 : i;
    }
  }

  return { distM: bestDistM, routeKm: bestRouteKm, coordIdx: bestCoordIdx };
}

function computeRouteBearingDeg(coords: [number, number, number][], idx: number): number | null {
  if (coords.length < 2) return null;
  const i0 = Math.max(0, Math.min(coords.length - 2, idx));
  let i1 = i0 + 1;
  while (
    i1 < coords.length - 1 &&
    Math.abs(coords[i1][0] - coords[i0][0]) + Math.abs(coords[i1][1] - coords[i0][1]) < 1e-5
  ) {
    i1++;
  }
  const [lon1, lat1] = coords[i0];
  const [lon2, lat2] = coords[i1];
  if (Math.abs(lon2 - lon1) + Math.abs(lat2 - lat1) < 1e-6) return null;

  const φ1 = (lat1 * Math.PI) / 180;
  const φ2 = (lat2 * Math.PI) / 180;
  const Δλ = ((lon2 - lon1) * Math.PI) / 180;
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function angularDiffDeg(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}

export function isValidPhotoUrl(url: string): boolean {
  if (!url || !/^https?:\/\//i.test(url)) return false;
  const lower = url.toLowerCase().split('?')[0];
  if (
    lower.endsWith('.svg') ||
    lower.endsWith('.pdf') ||
    lower.endsWith('.tif') ||
    lower.endsWith('.tiff') ||
    lower.endsWith('.ogg') ||
    lower.endsWith('.webm') ||
    lower.includes('.svg.')
  ) {
    return false;
  }
  const excludedTerms = [
    'wappen',
    'coat_of_arms',
    'locator_map',
    'karte_',
    'flag_of',
    'logo',
    'dop20',
    'lgl-bw',
    'orthophoto',
  ];
  return !excludedTerms.some((t) => lower.includes(t));
}

export function isGoodLandscapeDimensions(
  width?: number,
  height?: number,
  allowPortraitLandmark = false
): boolean {
  if (typeof width === 'number' && width > 0 && typeof height === 'number' && height > 0) {
    if (Math.max(width, height) < 280) return false;
    if (width >= 1500 && height >= 1500 && Math.abs(width - height) / width < 0.05) {
      return false;
    }
    const ratio = width / height;
    if (ratio > 3.2) return false;
    if (allowPortraitLandmark) {
      return ratio >= 0.6 && width >= 280 && height >= 260;
    }
    return width >= 480 && height >= 260 && ratio >= 1.1;
  }
  return true;
}

const ADMIN_PREFIX_RE =
  /^(?:stadt|stadtteil|ortsteil|gemeinde|landkreis|bezirk|kreis|siedlung|gemarkung|wohnplatz)\b/i;

const NON_CYCLING_COMPOUNDS =
  /(hauptbahnhof|rangierbahnhof|bahnhof|stadtbahnhaltestelle|bushaltestelle|haltestelle|haltepunkt|s-bahn|u-bahn|busbahnhof|straßenbahn|strassenbahn|eisenbahn|parkhaus|tiefgarage|tankstelle|autobahn|flughafen|flugplatz|amtsgericht|finanzamt|landratsamt|krankenhaus|klinikum|kindergarten|kirchengebäude|pfarrkirche|stadtkirche|sporthalle|multifunktionshalle|hochhaus|kläranlage|umspannwerk|strommast|kohlekraftwerk|kernkraftwerk|atomkraftwerk|heizkraftwerk|gaskraftwerk|stolperstein|gedenktafel|gedenkstein|luftbild|orthophoto|kataster|dop20|lgl-bw|innenraum|stadtbibliothek|bibliothek|justizvollzug|mastschild|verkehrszeichen|fußballverein|sportverein|turnverein)/i;

const NON_CYCLING_WORDS =
  /\b(gleis|railway|train|station|busstop|tram|airport|subway|metro|rathaus|gericht|polizei|feuerwehr|klinik|sanatorium|schule|gymnasium|realschule|grundschule|hochschule|universität|kita|friedhof|grab|grabstein|kaserne|behörde|wohnhaus|pfarrhaus|schulhaus|steinhaus|gebäude|bauwerk|fabrik|werk|industrie|gewerbe|handball|fußball|fussball|basketball|volleyball|stadion|arena|konzert|hubschrauber|altar|orgel|evangelische kirche|katholische kirche|museum|unternehmen|hersteller|verein|jva|phev|suv|pkw|lkw|bmw|mercedes|audi|porsche|volkswagen|opel|tesla|wappen|logo|locator|flag_of|schild)\b/i;

const NON_CYCLING_PATTERNS =
  /(?:dop\s*-|\b(?:anlage|mast)\s*\d+|(?:straße|strasse|gasse|gässle|platz)\s+\d+)/i;

export function isNonCyclingSubject(title: string, description = ''): boolean {
  const cleanTitle = title.trim();
  const cleanDesc = description.trim();
  if (!cleanTitle && !cleanDesc) return false;

  if (ADMIN_PREFIX_RE.test(cleanDesc) || ADMIN_PREFIX_RE.test(cleanTitle)) {
    return true;
  }

  const combined = cleanDesc ? `${cleanTitle} ${cleanDesc}` : cleanTitle;
  return (
    NON_CYCLING_COMPOUNDS.test(combined) ||
    NON_CYCLING_WORDS.test(combined) ||
    NON_CYCLING_PATTERNS.test(combined)
  );
}

const VISIBLE_LANDMARK_RE =
  /(festung|fortress|schloss|\bpalace\b|\bburg\b|burgruine|ruine|aussichtsturm|\bturm\b|[a-zäöüß]+turm\b|warte|(?:kapelle\b|[a-zäöüß]+kapelle\b)|kloster|gipfel|bergblick|berggipfel|aussicht|panorama(?!mio)|[a-zäöüß]+see\b|\bsee\b|stausee|naturschutz|viadukt|\bbrücke\b|[a-zäöüß]+brücke\b|staustufe|schleuse|hohenasperg|solitude|weinberg|\bcastle\b|\btower\b|\bbridge\b|\blake\b|\bviewpoint\b)/i;

export function isVisibleLandmarkText(text: string): boolean {
  if (!text) return false;
  return VISIBLE_LANDMARK_RE.test(text);
}

const SCENIC_TIER_1_CYCLING: RegExp[] = [
  /radweg/i,
  /radroute/i,
  /radtour/i,
  /radbrücke/i,
  /fahrrad/i,
  /\bcycleway\b/i,
  /\bcycling\b/i,
  /\bbike\b/i,
  /solitudeallee/i,
  /allee\b/i,
  /sträßchen/i,
  /waldweg/i,
  /feldweg/i,
  /wirtschaftsweg/i,
  /uferweg/i,
  /höhenweg/i,
  /weinbergweg/i,
  /panoramastraße/i,
];

const SCENIC_TIER_2_NATURE: RegExp[] = [
  /wald/i,
  /forst/i,
  /weinberg/i,
  /\breben/i,
  /wingert/i,
  /naturschutz/i,
  /landschaftsschutz/i,
  /landschaft/i,
  /(?:\bnatur\b|natur[a-zäöüß]*)/i,
  /aussicht/i,
  /panorama(?!mio)/i,
  /blick/i,
  /(?:\bsee\b|stausee|[a-zäöüß]+see\b)/i,
  /(?:\bteich\b|[a-zäöüß]+teich\b)/i,
  /(?:\bweiher\b|[a-zäöüß]+weiher\b)/i,
  /(?:\bfluss\b|[a-zäöüß]+fluss\b)/i,
  /(?:\bbach\b|bachlauf|bachtal|waldbach|mühlbach)/i,
  /(?:\bufer\b|[a-zäöüß]+ufer\b)/i,
  /\bneckar/i,
  /\brems/i,
  /\benz\b|\benztal/i,
  /\bmurr/i,
  /\bglems/i,
  /\bmetter/i,
  /(?:\btal\b|(?:neckar|rems|enz|murr|würm|glems|metter|fils|bach|wald|berg|fels)tal\b)/i,
  /(?:\bwiese|[a-zäöüß]+wiese)/i,
  /streuobst/i,
  /\bfelsen\b/i,
  /schlucht/i,
  /\bklamm\b/i,
  /\bheide\b/i,
  /\baue\b/i,
  /\binsel\b/i,
  /(?:\bberg\b|bergblick|berggipfel|bergweg|bergpfad|bergkamm)/i,
  /(?:\bgipfel\b|[a-zäöüß]+gipfel\b)/i,
  /(?:\bhöhe\b|[a-zäöüß]+höhe\b)/i,
  /(?:\bkopf\b|[a-zäöüß]+kopf\b)/i,
  /(?:\bsteige\b|[a-zäöüß]+steige\b)/i,
  /\bpass\b/i,
  /\bforest/i,
  /\bnature\b/i,
  /\blandscape/i,
  /\bvineyard/i,
  /\briver/i,
  /\blake\b/i,
  /\bvalley/i,
  /\bmeadow/i,
  /\bwoods\b/i,
  /\bscenic/i,
  /\bviewpoint/i,
  /\btrail/i,
  /\bhill\b/i,
  /\bsummit/i,
];

const SCENIC_TIER_3_LANDMARKS: RegExp[] = [
  /festung/i,
  /\bfortress\b/i,
  /\bpalace\b/i,
  /hohenasperg/i,
  /solitude/i,
  /(?:\bkapelle\b|[a-zäöüß]+kapelle\b)/i,
  /staustufe/i,
  /\bwarte\b/i,
  /(?:\bbrunnen\b|[a-zäöüß]+brunnen\b)/i,
  /altstadt/i,
  /fachwerk/i,
  /(?:\bbrücke\b|[a-zäöüß]+brücke\b)/i,
  /(?:\bsteg\b|[a-zäöüß]+steg\b)/i,
  /viadukt/i,
  /schleuse/i,
  /\bwehr\b/i,
  /schloss/i,
  /(?:\bburg\b|burgruine|burgtor)/i,
  /ruine/i,
  /\bturm\b|[a-zäöüß]+turm\b/i,
  /(?:\bpark\b|[a-zäöüß]+park\b)/i,
  /(?:\bgarten\b|[a-zäöüß]+garten\b)/i,
  /giardino/i,
  /(?:\bmühle\b|[a-zäöüß]+mühle\b)/i,
  /kloster/i,
  /quelle\b/i,
  /wasserfall/i,
  /\bbridge/i,
  /\bcastle/i,
  /\btower/i,
  /\bmill\b/i,
];

export function scoreCyclingScenicText(text: string): number {
  if (!text) return 0;
  let score = 0;
  for (const re of SCENIC_TIER_1_CYCLING) {
    if (re.test(text)) score += 6;
  }
  for (const re of SCENIC_TIER_2_NATURE) {
    if (re.test(text)) score += 4;
  }
  for (const re of SCENIC_TIER_3_LANDMARKS) {
    if (re.test(text)) score += 3.5;
  }
  return score;
}

export function selectPhotoSampleSpots(
  coords: [number, number, number][],
  cumDistKm: number[],
  waypoints: Waypoint[],
  coordSurfaces: SurfaceCategory[] = [],
  poisNearby: POI[] = []
): PhotoSampleSpot[] {
  if (coords.length < 2 || cumDistKm.length < 2) return [];
  const totalKm = cumDistKm[cumDistKm.length - 1] || 0;
  if (totalKm <= 0) return [];

  const maxSpots = Math.min(MAX_ROUTE_PHOTOS, Math.max(1, Math.floor(totalKm / KM_PER_PHOTO)));
  const edgeKm = totalKm >= 12 ? Math.min(2.0, totalKm * 0.08) : totalKm * 0.1;

  let targets: number[];
  if (maxSpots === 1) {
    targets = [totalKm * 0.5];
  } else {
    const maxFittingStep = Math.max(KM_PER_PHOTO, (totalKm - 1.5) / (maxSpots - 1));
    const step = Math.min(
      maxFittingStep,
      Math.max(KM_PER_PHOTO + 0.3, (totalKm - 2 * edgeKm) / maxSpots)
    );
    const span = step * (maxSpots - 1);
    const startKm = Math.max(0.5, (totalKm - span) / 2);
    targets = Array.from({ length: maxSpots }, (_, k) => startKm + k * step);
  }

  // Locate named waypoints and scenic POIs along the route
  const namedCandidates: { lat: number; lon: number; routeKm: number; label: string }[] = [];
  for (let i = 1; i < waypoints.length - 1; i++) {
    const wp = waypoints[i];
    if (!wp.label || /^Via Point \d+$/i.test(wp.label.trim())) continue;

    const proj = distanceToRoutePolylineM(wp.lat, wp.lon, coords, cumDistKm);
    if (proj.distM > 2500) continue;
    if (proj.routeKm < edgeKm || proj.routeKm > totalKm - edgeKm) continue;
    const snapped = coords[proj.coordIdx];
    namedCandidates.push({
      lat: snapped[1],
      lon: snapped[0],
      routeKm: proj.routeKm,
      label: wp.label,
    });
  }

  for (const poi of poisNearby) {
    if (poi.category !== 'viewpoint' && poi.category !== 'peak' && poi.category !== 'castle') {
      continue;
    }
    const proj = distanceToRoutePolylineM(poi.lat, poi.lon, coords, cumDistKm);
    if (proj.distM > 500) continue;
    if (proj.routeKm < edgeKm || proj.routeKm > totalKm - edgeKm) continue;
    if (namedCandidates.some((c) => Math.abs(c.routeKm - proj.routeKm) < 0.35)) continue;
    const snapped = coords[proj.coordIdx];
    namedCandidates.push({
      lat: snapped[1],
      lon: snapped[0],
      routeKm: proj.routeKm,
      label: poi.name,
    });
  }

  const elevations = coords.map((c) => c[2]).filter((e) => Number.isFinite(e)).sort((a, b) => a - b);
  const medianEle = elevations.length > 0 ? elevations[Math.floor(elevations.length / 2)] : 0;

  const pickNearestCoord = (km: number, minAllowedKm = 0): PhotoSampleSpot => {
    let bestWindowIdx = -1;
    let bestWindowScore = -Infinity;

    for (let i = 0; i < cumDistKm.length; i++) {
      const cKm = cumDistKm[i];
      if (cKm < minAllowedKm) continue;
      const diff = Math.abs(cKm - km);
      if (diff <= 0.9) {
        const surf = coordSurfaces[i];
        const surfBonus = surf === 'asphalt' || surf === 'paved' ? 3 : surf === 'gravel' ? 2 : 0;
        const eleBonus = coords[i][2] > medianEle ? 1.5 : 0;
        const score = surfBonus + eleBonus - diff * 1.4;
        if (score > bestWindowScore) {
          bestWindowScore = score;
          bestWindowIdx = i;
        }
      }
    }

    let bestIdx = bestWindowIdx;
    if (bestIdx === -1) {
      let bestDiff = Infinity;
      for (let i = 0; i < cumDistKm.length; i++) {
        if (cumDistKm[i] < minAllowedKm) continue;
        const diff = Math.abs(cumDistKm[i] - km);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestIdx = i;
        }
      }
    }
    if (bestIdx === -1) {
      bestIdx = cumDistKm.length - 1;
    }

    return {
      lat: coords[bestIdx][1],
      lon: coords[bestIdx][0],
      routeKm: Math.round((cumDistKm[bestIdx] ?? km) * 10) / 10,
      label: `Km ${Math.round(cumDistKm[bestIdx] ?? km)}`,
      isNamedSpot: false,
    };
  };

  const selected: PhotoSampleSpot[] = [];
  const usedNamed = new Set<number>();

  for (let slot = 0; slot < targets.length; slot++) {
    const targetKm = targets[slot];
    const nextTargetKm = slot + 1 < targets.length ? targets[slot + 1] : Infinity;

    let chosenNamedIdx = -1;
    let bestNamedDiff = Math.min(3.0, Math.max(1.8, totalKm * 0.08));

    for (let j = 0; j < namedCandidates.length; j++) {
      if (usedNamed.has(j)) continue;
      const cand = namedCandidates[j];
      const tooCloseToPrev = selected.some(
        (s) => Math.round(Math.abs(cand.routeKm - s.routeKm) * 10) < KM_PER_PHOTO * 10
      );
      const tooCloseToNext =
        Number.isFinite(nextTargetKm) && nextTargetKm - cand.routeKm < KM_PER_PHOTO;
      if (tooCloseToPrev || tooCloseToNext) continue;

      const diff = Math.abs(cand.routeKm - targetKm);
      if (diff < bestNamedDiff) {
        bestNamedDiff = diff;
        chosenNamedIdx = j;
      }
    }

    if (chosenNamedIdx !== -1) {
      usedNamed.add(chosenNamedIdx);
      const cand = namedCandidates[chosenNamedIdx];
      selected.push({
        lat: cand.lat,
        lon: cand.lon,
        routeKm: Math.round(cand.routeKm * 10) / 10,
        label: cand.label,
        isNamedSpot: true,
      });
    } else {
      const prevMaxKm = selected.length > 0 ? selected[selected.length - 1].routeKm : -KM_PER_PHOTO;
      const fallbackSpot = pickNearestCoord(targetKm, prevMaxKm + KM_PER_PHOTO + 0.05);
      const tooClose = selected.some(
        (s) => Math.round(Math.abs(fallbackSpot.routeKm - s.routeKm) * 10) < KM_PER_PHOTO * 10
      );
      if (!tooClose) {
        selected.push(fallbackSpot);
      }
    }
  }

  return selected.slice(0, MAX_ROUTE_PHOTOS);
}

async function fetchJsonWithTimeout(
  url: string,
  timeoutMs: number,
  outerSignal?: AbortSignal
): Promise<any | null> {
  if (outerSignal?.aborted) return null;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  outerSignal?.addEventListener('abort', onAbort, { once: true });

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
    outerSignal?.removeEventListener('abort', onAbort);
  }
}

function findPointAtKm(
  coords: [number, number, number][],
  cumDistKm: number[],
  km: number
): { lat: number; lon: number } {
  let bestIdx = 0;
  let bestDiff = Infinity;
  for (let i = 0; i < cumDistKm.length; i++) {
    const d = Math.abs(cumDistKm[i] - km);
    if (d < bestDiff) {
      bestDiff = d;
      bestIdx = i;
    }
  }
  return { lat: coords[bestIdx][1], lon: coords[bestIdx][0] };
}

function surfaceTitlePrefix(surface?: SurfaceCategory): string {
  if (surface === 'asphalt') return 'Smooth Asphalt Path';
  if (surface === 'paved') return 'Paved Cycling Path';
  if (surface === 'gravel') return 'Gravel Cycling Trail';
  return 'Cycling Path View';
}

function normalizeTitleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/[^a-z0-9äöüß]+/g, ' ')
    .trim();
}

async function sweepPanoramaxTrack(
  routeCtx: RouteContext,
  signal?: AbortSignal
): Promise<RankedPhoto[]> {
  const totalKm = routeCtx.cumDistKm[routeCtx.cumDistKm.length - 1] || 0;
  if (totalKm <= 0) return [];

  const nProbes = Math.min(18, Math.max(4, Math.ceil(totalKm / 3.5)));
  const edge = Math.min(1.0, totalKm * 0.1);
  const span = Math.max(0.5, totalKm - 2 * edge);

  const probeKms: number[] = [];
  for (let k = 0; k < nProbes; k++) {
    const km = nProbes === 1 ? totalKm * 0.5 : edge + ((k + 0.5) / nProbes) * span;
    if (!probeKms.some((prev) => Math.abs(prev - km) < 0.4)) {
      probeKms.push(km);
    }
  }

  const probePts = probeKms.map((km) => findPointAtKm(routeCtx.coords, routeCtx.cumDistKm, km));
  const collected: RankedPhoto[] = [];

  for (let b = 0; b < probePts.length; b += 6) {
    if (signal?.aborted) break;
    const batch = probePts.slice(b, b + 6);
    const payloads = await Promise.all(
      batch.map((pt) => {
        const url =
          `https://api.panoramax.xyz/api/search` +
          `?place_position=${pt.lon.toFixed(5)},${pt.lat.toFixed(5)}` +
          `&place_distance=0-500&limit=15`;
        return fetchJsonWithTimeout(url, 4500, signal);
      })
    );

    for (let j = 0; j < payloads.length; j++) {
      const data = payloads[j];
      const features: any[] = Array.isArray(data?.features) ? data.features : [];
      for (const f of features) {
        const thumbUrl: string = f.assets?.thumb?.href || f.assets?.sd?.href || '';
        const fullUrl: string = f.assets?.sd?.href || f.assets?.hd?.href || thumbUrl;
        if (!isValidPhotoUrl(thumbUrl)) continue;

        const fCoords = f.geometry?.coordinates;
        if (!Array.isArray(fCoords) || !Number.isFinite(fCoords[0]) || !Number.isFinite(fCoords[1])) {
          continue;
        }
        const [lon, lat] = fCoords;

        const proj = distanceToRoutePolylineM(lat, lon, routeCtx.coords, routeCtx.cumDistKm);
        if (proj.distM > MAX_PANORAMAX_ROUTE_DIST_M) continue;

        const surf = routeCtx.coordSurfaces[proj.coordIdx];
        const surfBonus = surf === 'asphalt' ? 12 : surf === 'paved' ? 10 : surf === 'gravel' ? 8 : 0;
        const eleBonus = routeCtx.coords[proj.coordIdx]?.[2] > routeCtx.medianEleM ? 8 : 0;

        const fov = Number(f.properties?.['pers:interior_orientation']?.field_of_view);
        const fovBonus = Number.isFinite(fov) && fov > 0 && fov < 180 ? 10 : 0;

        const azimuth = Number(f.properties?.['view:azimuth']);
        const bearing = computeRouteBearingDeg(routeCtx.coords, proj.coordIdx);
        let bearingBonus = 0;
        if (Number.isFinite(azimuth) && bearing !== null) {
          const diff = angularDiffDeg(azimuth, bearing);
          if (diff <= 45) bearingBonus = 8;
          else if (diff <= 90) bearingBonus = 3;
        }

        const dt = f.properties?.datetime ? String(f.properties.datetime).slice(0, 10) : '';
        const year = dt ? Number(dt.slice(0, 4)) : 0;
        const recencyBonus = year >= 2023 ? 4 : 0;

        const totalScore =
          118 +
          (MAX_PANORAMAX_ROUTE_DIST_M - proj.distM) * 0.4 +
          surfBonus +
          eleBonus +
          fovBonus +
          bearingBonus +
          recencyBonus;

        const producer =
          f.providers?.[0]?.name || f.properties?.['geovisio:producer'] || 'Panoramax Contributor';
        const roundedKm = Math.round(proj.routeKm * 10) / 10;

        let nearestLabel: string | null = null;
        let nearestLabelKm = 0.45;
        for (const sl of routeCtx.scenicLabels) {
          const d = haversineKm(lat, lon, sl.lat, sl.lon);
          if (d <= nearestLabelKm) {
            nearestLabelKm = d;
            nearestLabel = sl.label;
          }
        }

        const title = nearestLabel
          ? `${nearestLabel} · On-Path View`
          : `${surfaceTitlePrefix(surf)} · km ${roundedKm.toFixed(1)}`;

        collected.push({
          score: totalScore,
          photo: {
            id: `px-${f.id}`,
            lat,
            lon,
            routeKm: roundedKm,
            title,
            thumbUrl,
            fullUrl,
            source: 'panoramax',
            attribution: dt ? `${producer} (${dt})` : producer,
            sourceUrl: f.id ? `https://api.panoramax.xyz/#focus=pic&pic=${f.id}` : undefined,
            distanceFromRouteM: Math.round(proj.distM),
            categoryLabel: 'On-Path Cycling View',
          },
        });
      }
    }
  }

  return collected;
}

async function queryCommonsCandidatesOnRoute(
  spot: PhotoSampleSpot,
  routeCtx: RouteContext,
  signal?: AbortSignal
): Promise<RankedPhoto[]> {
  const url =
    `https://commons.wikimedia.org/w/api.php?action=query&generator=geosearch` +
    `&ggsnamespace=6&ggscoord=${spot.lat.toFixed(5)}|${spot.lon.toFixed(5)}` +
    `&ggsradius=2000&ggslimit=35&prop=imageinfo|coordinates|categories&cllimit=6&iiprop=url|size&iiurlwidth=640` +
    `&format=json&origin=*`;
  const data = await fetchJsonWithTimeout(url, 4500, signal);
  const pagesObj = data?.query?.pages;
  if (!pagesObj || typeof pagesObj !== 'object') return [];

  const results: RankedPhoto[] = [];
  const pages: any[] = Object.values(pagesObj);

  for (const p of pages) {
    const info = p.imageinfo?.[0];
    const thumbUrl: string = info?.thumburl || info?.url || '';
    const fullUrl: string = info?.url || thumbUrl;
    if (!isValidPhotoUrl(thumbUrl)) continue;

    const coord = p.coordinates?.[0];
    if (!coord || !Number.isFinite(coord.lat) || !Number.isFinite(coord.lon)) continue;
    const proj = distanceToRoutePolylineM(coord.lat, coord.lon, routeCtx.coords, routeCtx.cumDistKm);

    const rawTitle = String(p.title || '')
      .replace(/^File:/i, '')
      .replace(/\.[a-z0-9]+$/i, '')
      .replace(/_/g, ' ')
      .trim();
    const catText = Array.isArray(p.categories)
      ? p.categories.map((c: any) => String(c.title || '').replace(/^Category:/i, '')).join(' ')
      : '';
    const metaText = `${rawTitle} ${catText}`;

    const isVisibleLandmark = isVisibleLandmarkText(metaText);
    const maxAllowedDistM = isVisibleLandmark ? MAX_COMMONS_LANDMARK_DIST_M : MAX_COMMONS_ROUTE_DIST_M;
    if (proj.distM > maxAllowedDistM) continue;

    if (isNonCyclingSubject(rawTitle, catText)) continue;
    const scenicScore = scoreCyclingScenicText(metaText);
    if (scenicScore <= 0) continue;

    if (!isGoodLandscapeDimensions(info?.width, info?.height, isVisibleLandmark)) continue;

    const isLandscape =
      typeof info?.width === 'number' && typeof info?.height === 'number'
        ? info.width > info.height
        : true;
    const nearBonus = proj.distM <= 150 ? 10 : 0;
    const score =
      92 +
      Math.min(28, scenicScore * 3.5) -
      proj.distM * 0.04 +
      (isLandscape ? 8 : 0) +
      nearBonus +
      (spot.isNamedSpot ? 12 : 0);

    results.push({
      score,
      photo: {
        id: `cm-${p.pageid}`,
        lat: coord.lat,
        lon: coord.lon,
        routeKm: Math.round(proj.routeKm * 10) / 10,
        title:
          spot.isNamedSpot && haversineKm(spot.lat, spot.lon, coord.lat, coord.lon) <= 0.4
            ? spot.label
            : rawTitle || spot.label,
        thumbUrl,
        fullUrl,
        source: 'commons',
        attribution: 'Wikimedia Commons',
        sourceUrl: info?.descriptionurl,
        distanceFromRouteM: Math.round(proj.distM),
        categoryLabel: proj.distM <= 150 ? 'Cycling & Nature' : 'Visible Landmark Nearby',
      },
    });
  }

  return results;
}

async function queryWikipediaCandidatesOnRoute(
  spot: PhotoSampleSpot,
  routeCtx: RouteContext,
  signal?: AbortSignal
): Promise<RankedPhoto[]> {
  const url =
    `https://de.wikipedia.org/w/api.php?action=query&generator=geosearch` +
    `&ggscoord=${spot.lat.toFixed(5)}|${spot.lon.toFixed(5)}` +
    `&ggsradius=2200&ggslimit=25&prop=pageimages|coordinates|info|description&inprop=url` +
    `&piprop=thumbnail|original&pithumbsize=640&format=json&origin=*`;
  const data = await fetchJsonWithTimeout(url, 4500, signal);
  const pagesObj = data?.query?.pages;
  if (!pagesObj || typeof pagesObj !== 'object') return [];

  const results: RankedPhoto[] = [];
  const pages: any[] = Object.values(pagesObj);

  for (const p of pages) {
    const thumbUrl: string = p.thumbnail?.source || '';
    const fullUrl: string = p.original?.source || thumbUrl;
    if (!isValidPhotoUrl(thumbUrl)) continue;
    if (!isGoodLandscapeDimensions(p.thumbnail?.width, p.thumbnail?.height, true)) continue;

    const coord = p.coordinates?.[0];
    if (!coord || !Number.isFinite(coord.lat) || !Number.isFinite(coord.lon)) continue;
    const proj = distanceToRoutePolylineM(coord.lat, coord.lon, routeCtx.coords, routeCtx.cumDistKm);
    if (proj.distM > MAX_WIKIPEDIA_ROUTE_DIST_M) continue;

    const title = String(p.title || '');
    const description = String(p.description || '');
    const metaText = `${title} ${description}`;
    if (isNonCyclingSubject(title, description)) continue;
    const scenicScore = scoreCyclingScenicText(metaText);
    if (scenicScore <= 0) continue;
    if (proj.distM > 250 && !isVisibleLandmarkText(metaText)) continue;

    const score =
      96 +
      Math.min(28, scenicScore * 3.5) -
      proj.distM * 0.03 +
      (spot.isNamedSpot && haversineKm(spot.lat, spot.lon, coord.lat, coord.lon) <= 0.55 ? 18 : 0) +
      (proj.distM <= 250 ? 12 : 0);

    results.push({
      score,
      photo: {
        id: `wp-${p.pageid}`,
        lat: coord.lat,
        lon: coord.lon,
        routeKm: Math.round(proj.routeKm * 10) / 10,
        title: title || spot.label,
        thumbUrl,
        fullUrl,
        source: 'wikipedia',
        attribution: 'Wikipedia / Wikimedia Commons',
        sourceUrl: p.fullurl,
        distanceFromRouteM: Math.round(proj.distM),
        categoryLabel: proj.distM <= 150 ? 'On-Path Scenic Spot' : 'Visible Landmark Nearby',
      },
    });
  }

  return results;
}

export async function fetchRoutePhotos(
  coords: [number, number, number][],
  cumDistKm: number[],
  waypoints: Waypoint[],
  signal?: AbortSignal,
  coordSurfaces: SurfaceCategory[] = [],
  poisNearby: POI[] = []
): Promise<RoutePhoto[]> {
  if (coords.length < 2 || cumDistKm.length < 2) return [];
  const totalKm = cumDistKm[cumDistKm.length - 1] || 0;
  if (totalKm <= 0) return [];

  const mid = coords[Math.floor(coords.length / 2)];
  const routeSig = `${coords[0][1].toFixed(2)},${coords[0][0].toFixed(2)}:${mid[1].toFixed(2)},${mid[0].toFixed(2)}`;
  const routeCacheKey = `v4:${routeSig}:${totalKm.toFixed(1)}:${waypoints.length}`;
  if (routePhotoCache.has(routeCacheKey)) {
    return (routePhotoCache.get(routeCacheKey) || []).map((p) => ({ ...p }));
  }

  const spots = selectPhotoSampleSpots(coords, cumDistKm, waypoints, coordSurfaces, poisNearby);
  if (spots.length === 0) return [];

  const elevations = coords.map((c) => c[2]).filter((e) => Number.isFinite(e)).sort((a, b) => a - b);
  const medianEleM = elevations.length > 0 ? elevations[Math.floor(elevations.length / 2)] : 0;

  const scenicLabels: { lat: number; lon: number; label: string }[] = [];
  for (const s of spots) {
    if (s.isNamedSpot) scenicLabels.push({ lat: s.lat, lon: s.lon, label: s.label });
  }
  for (const poi of poisNearby) {
    if (poi.category === 'viewpoint' || poi.category === 'peak' || poi.category === 'castle') {
      scenicLabels.push({ lat: poi.lat, lon: poi.lon, label: poi.name });
    }
  }

  const routeCtx: RouteContext = {
    coords,
    cumDistKm,
    coordSurfaces,
    scenicLabels,
    medianEleM,
  };

  // Stage 1: Dense Panoramax on-track sweep across the full route
  const stage1Panoramax = await sweepPanoramaxTrack(routeCtx, signal);
  if (signal?.aborted) return [];

  // Stage 2: Throttled Wikimedia sweep covering the entire route wherever Panoramax didn't hit or spot is named
  const rawHubs = spots.filter(
    (s) =>
      s.isNamedSpot ||
      !stage1Panoramax.some((px) => Math.abs(px.photo.routeKm - s.routeKm) < 1.5)
  );

  let wikimediaHubs = rawHubs;
  if (rawHubs.length > 8) {
    wikimediaHubs = Array.from({ length: 8 }, (_, k) =>
      rawHubs[Math.round((k * (rawHubs.length - 1)) / 7)]
    );
  }

  const stage2Wikimedia: RankedPhoto[] = [];
  for (let b = 0; b < wikimediaHubs.length; b += 2) {
    if (signal?.aborted) break;
    const batch = wikimediaHubs.slice(b, b + 2);
    const waveResults = await Promise.all(
      batch.flatMap((hub) => [
        queryWikipediaCandidatesOnRoute(hub, routeCtx, signal),
        queryCommonsCandidatesOnRoute(hub, routeCtx, signal),
      ])
    );
    for (const list of waveResults) {
      stage2Wikimedia.push(...list);
    }
    if (b + 2 < wikimediaHubs.length && !signal?.aborted) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 60);
        signal?.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            resolve();
          },
          { once: true }
        );
      });
    }
  }

  if (signal?.aborted) return [];

  // Stage 3: Global merge, deduplication, and >= 5 km spacing selection (up to 10 photos)
  const allCandidates: RankedPhoto[] = [...stage1Panoramax, ...stage2Wikimedia];
  allCandidates.sort((a, b) => b.score - a.score);

  const maxPhotos = Math.min(MAX_ROUTE_PHOTOS, Math.max(1, Math.floor(totalKm / KM_PER_PHOTO)));
  const seenUrls = new Set<string>();
  const seenWikimediaTitles = new Set<string>();
  const accepted: RoutePhoto[] = [];

  for (const item of allCandidates) {
    const { photo } = item;
    if (seenUrls.has(photo.thumbUrl)) continue;
    const titleKey = photo.source !== 'panoramax' ? normalizeTitleKey(photo.title) : '';
    if (titleKey && seenWikimediaTitles.has(titleKey)) continue;

    const respectsSpacing = accepted.every(
      (existing) => Math.round(Math.abs(photo.routeKm - existing.routeKm) * 10) >= KM_PER_PHOTO * 10
    );
    if (!respectsSpacing) continue;

    seenUrls.add(photo.thumbUrl);
    if (titleKey) seenWikimediaTitles.add(titleKey);
    accepted.push(photo);
    if (accepted.length >= maxPhotos) break;
  }

  accepted.sort((a, b) => a.routeKm - b.routeKm);
  routePhotoCache.set(
    routeCacheKey,
    accepted.map((p) => ({ ...p }))
  );
  return accepted;
}
