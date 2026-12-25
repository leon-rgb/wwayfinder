import type { ActivityMode, BikeType, ElevationPreference, POI, RouteMode, Waypoint } from '../types';

const STRIP_ADMIN_PARTS = new Set([
  'germany',
  'deutschland',
  'austria',
  'österreich',
  'switzerland',
  'schweiz',
  'france',
  'italy',
  'baden-württemberg',
  'bayern',
  'bavaria',
  'hessen',
  'nordrhein-westfalen',
  'rheinland-pfalz',
  'saarland',
  'sachsen',
  'thüringen',
  'niedersachsen',
  'brandenburg',
  'schleswig-holstein',
  'mecklenburg-vorpommern',
]);

const STREET_HINT_RE =
  /(\d|straße|strasse|\bstr\.|\bweg\b|allee\b|gasse\b|platz\b|\bring\b|damm\b|ufer\b|chaussee\b|\broad\b|\bstreet\b|\bavenue\b|\blane\b)/i;

const RAW_COORD_RE = /^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/;

const UTILITY_STOP_RE =
  /(rewe|edeka|lidl|aldi|kaufland|penny|netto|norma|tegut|alnatura|denn'?s|bäckerei|backerei|bakery|backhaus|conditorei|konditorei|metzgerei|trinkwasser|wasserstelle|drinking\s*water|\bwater\b|brunnen|fountain|supermarket|tankstelle|gas\s*station)/i;

const SCENIC_HIGHLIGHT_RE =
  /(schloss|burg|ruine|gipfel|kopf|berg|steige|pass|aussicht|turm|see|wald|weinberg|neckar|rems|enz|murr|radweg|allee|park|kapelle|kloster|viadukt|brücke|solitude|hohenasperg|rotenberg|grabkapelle|kernen|jägerhaus|birkenkopf|killesberg|bärensee|favoritepark|monrepos|württemberg|kappelberg|katzenbacher|wunnenstein)/i;

const GENERIC_POI_LABELS = new Set(['viewpoint', 'peak', 'castle', 'aussichtspunkt', 'gipfel', 'schloss']);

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

function truncateClean(text: string, maxLen: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxLen) return trimmed;
  const cut = trimmed.slice(0, maxLen);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace >= Math.floor(maxLen * 0.5) ? cut.slice(0, lastSpace) : cut).trim();
}

export function extractPlaceName(rawLabel?: string): string {
  if (!rawLabel) return '';
  const withoutFinish = rawLabel.replace(/\s*\(Finish\)\s*$/i, '').trim();
  if (!withoutFinish || RAW_COORD_RE.test(withoutFinish)) return '';

  const parts = withoutFinish
    .split(',')
    .map((p) => p.trim())
    .filter((p) => {
      if (!p) return false;
      if (/^\d+[a-z]?$/i.test(p)) return false;
      if (/^\d{4,6}$/.test(p)) return false;
      if (STRIP_ADMIN_PARTS.has(p.toLowerCase())) return false;
      if (
        /^(landkreis|regierungsbezirk|verwaltungsgemeinschaft|gemeindeverwaltungsverband)\s+/i.test(
          p
        )
      ) {
        return false;
      }
      return true;
    });

  if (parts.length === 0) return '';
  const chosen =
    parts.length >= 2 && STREET_HINT_RE.test(parts[0]) ? parts[1] : parts[0];
  return truncateClean(chosen, 30);
}

export function cleanHighlightLabel(rawLabel: string): string {
  const stripped = rawLabel
    .replace(/\s*\((?:Climb|Summit|Viewpoint|Finish|Loop|Neckar|Scenic)\)\s*$/i, '')
    .trim();
  if (!stripped || RAW_COORD_RE.test(stripped)) return '';
  if (stripped.includes(',')) {
    const place = extractPlaceName(stripped);
    if (place) return truncateClean(place, 32);
  }
  return truncateClean(stripped, 34);
}

export function pickRouteHighlight(params: {
  waypoints: Waypoint[];
  poisNearby: POI[];
  coords: [number, number, number][];
  startPlace: string;
  endPlace?: string;
}): string | null {
  const { waypoints, poisNearby, coords, startPlace, endPlace } = params;
  const startLower = startPlace.trim().toLowerCase();
  const endLower = (endPlace || '').trim().toLowerCase();
  const originLat = waypoints[0]?.lat ?? coords[0]?.[1] ?? 0;
  const originLon = waypoints[0]?.lon ?? coords[0]?.[0] ?? 0;

  let bestWpLabel: string | null = null;
  let bestWpScore = -Infinity;

  for (const wp of waypoints.slice(1, -1)) {
    if (!wp.label || /^Via Point \d+$/i.test(wp.label.trim())) continue;
    const cleaned = cleanHighlightLabel(wp.label);
    if (!cleaned) continue;

    const lower = cleaned.toLowerCase();
    if (lower === startLower || (endLower && lower === endLower)) continue;

    let score = wp.isPoi ? 12 : 5;
    if (UTILITY_STOP_RE.test(cleaned)) score -= 25;
    if (SCENIC_HIGHLIGHT_RE.test(cleaned)) score += 22;

    const distKm = haversineKm(originLat, originLon, wp.lat, wp.lon);
    score += Math.min(8, distKm * 0.45);

    if (score >= 0 && score > bestWpScore) {
      bestWpScore = score;
      bestWpLabel = cleaned;
    }
  }

  if (bestWpLabel) return bestWpLabel;

  if (poisNearby.length > 0 && coords.length > 0) {
    const stride = Math.max(1, Math.floor(coords.length / 200));
    const sampledCoords: [number, number, number][] = [];
    for (let i = 0; i < coords.length; i += stride) {
      sampledCoords.push(coords[i]);
    }

    let bestPoiLabel: string | null = null;
    let bestPoiScore = -Infinity;

    for (const poi of poisNearby) {
      if (poi.category !== 'peak' && poi.category !== 'castle' && poi.category !== 'viewpoint') {
        continue;
      }
      const cleaned = cleanHighlightLabel(poi.name);
      if (!cleaned) continue;
      const lower = cleaned.toLowerCase();
      if (GENERIC_POI_LABELS.has(lower)) continue;
      if (lower === startLower || (endLower && lower === endLower)) continue;
      if (UTILITY_STOP_RE.test(cleaned)) continue;

      let minDistKm = Infinity;
      for (const [lon, lat] of sampledCoords) {
        const d = haversineKm(poi.lat, poi.lon, lat, lon);
        if (d < minDistKm) minDistKm = d;
      }
      if (minDistKm > 0.65) continue;

      const base = poi.category === 'peak' ? 12 : poi.category === 'castle' ? 11 : 8;
      const scenicBoost = SCENIC_HIGHLIGHT_RE.test(cleaned) ? 6 : 0;
      const score = base + scenicBoost - minDistKm * 10;

      if (score > bestPoiScore) {
        bestPoiScore = score;
        bestPoiLabel = cleaned;
      }
    }

    if (bestPoiLabel) return bestPoiLabel;
  }

  return null;
}

export function generateRouteName(params: {
  mode: RouteMode;
  waypoints: Waypoint[];
  poisNearby: POI[];
  coords: [number, number, number][];
  distKm: number;
  ascentM: number;
  bikeType: BikeType;
  elevationPref: ElevationPreference;
  activityMode?: ActivityMode;
  fallbackStartLabel?: string;
}): string {
  const startPlace =
    extractPlaceName(params.waypoints[0]?.label || params.fallbackStartLabel) || 'TourDeWW';
  const endPlace =
    params.mode === 'point_to_point'
      ? extractPlaceName(params.waypoints[params.waypoints.length - 1]?.label)
      : '';

  const highlight = pickRouteHighlight({
    waypoints: params.waypoints,
    poisNearby: params.poisNearby,
    coords: params.coords,
    startPlace,
    endPlace,
  });

  const roundedDist = Math.round(params.distKm * 10) / 10;
  const distLabel = `${roundedDist} km`;
  const eleLabel = `↑${Math.round(params.ascentM)}m`;
  const isRunning = params.activityMode === 'running';

  const bikeTag =
    params.bikeType === 'gravel' ? 'Gravel' : params.bikeType === 'mtb' ? 'MTB' : '';
  const ascentPerKm = params.ascentM / Math.max(params.distKm, 1);
  const terrainTag =
    params.elevationPref === 'hilly' || ascentPerKm >= 11
      ? 'Hilly'
      : params.elevationPref === 'flat' || ascentPerKm <= 6.5
        ? 'Flat'
        : 'Rolling';

  if (
    params.mode === 'point_to_point' &&
    endPlace &&
    endPlace.toLowerCase() !== startPlace.toLowerCase()
  ) {
    const base = highlight ? `${startPlace} → ${endPlace} via ${highlight}` : `${startPlace} → ${endPlace}`;
    if (isRunning) {
      return `${base} Run · ${distLabel} · ${eleLabel}`;
    }
    return `${base}${bikeTag ? ` (${bikeTag})` : ''} · ${distLabel} · ${eleLabel}`;
  }

  if (isRunning) {
    if (highlight) {
      return `${startPlace} – ${highlight} Run · ${distLabel} · ${eleLabel}`;
    }
    return `${startPlace} ${terrainTag} Run · ${distLabel} · ${eleLabel}`;
  }

  if (highlight) {
    return `${startPlace} – ${highlight}${bikeTag ? ` ${bikeTag}` : ''} Loop · ${distLabel} · ${eleLabel}`;
  }

  return `${startPlace} ${bikeTag ? `${bikeTag} ` : ''}${terrainTag} Loop · ${distLabel} · ${eleLabel}`;
}

export function buildExportFilename(routeName: string, ext: 'gpx' | 'tcx'): string {
  const transliterated = (routeName || '')
    .replace(/ä/g, 'ae')
    .replace(/Ä/g, 'Ae')
    .replace(/ö/g, 'oe')
    .replace(/Ö/g, 'Oe')
    .replace(/ü/g, 'ue')
    .replace(/Ü/g, 'Ue')
    .replace(/ß/g, 'ss')
    .replace(/→/g, '-to-')
    .replace(/↑/g, '');

  const cleaned = transliterated
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-_.]+|[-_.]+$/g, '');

  const stem = cleaned.slice(0, 72).replace(/[-_.]+$/g, '') || 'wwayfinder-route';
  return `${stem}.${ext}`;
}
