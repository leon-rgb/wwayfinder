import type { POI, Waypoint } from '../types';

export type StopCategory = 'water' | 'supermarket' | 'bakery';

export interface StopCandidate {
  poi: POI;
  category: StopCategory;
  detourKm: number;
  distanceFromRouteM: number;
  routeKm: number;
  routePct: number;
  insertIndex: number;
  openingHours?: string;
  note?: string;
}

export function isStopInWaypoints(
  stop: Pick<StopCandidate, 'poi'>,
  waypoints: Waypoint[],
  thresholdKm = 0.15
): boolean {
  return waypoints.some(
    (w) =>
      w.id.includes(`-${stop.poi.id}-`) ||
      haversineKm(w.lat, w.lon, stop.poi.lat, stop.poi.lon) < thresholdKm
  );
}

const OVERPASS_MIRRORS = [
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter',
];

const stopCache = new Map<string, StopCandidate[]>();

export function clearStopCache(): void {
  stopCache.clear();
}

async function queryOverpassMirrors(
  query: string,
  perMirrorTimeoutMs = 4500
): Promise<any[] | null> {
  for (const endpoint of OVERPASS_MIRRORS) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), perMirrorTimeoutMs);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `data=${encodeURIComponent(query)}`,
        signal: controller.signal,
      });
      if (!res.ok) continue;
      const data = await res.json();
      if (Array.isArray(data?.elements)) {
        return data.elements;
      }
    } catch {
      // Try next mirror on CORS, timeout, or network failure
    } finally {
      clearTimeout(timeoutId);
    }
  }
  return null;
}

export async function fetchNearbyPois(
  lat: number,
  lon: number,
  radiusMeters: number
): Promise<POI[]> {
  const clampedRadius = Math.min(Math.max(radiusMeters, 3000), 12000);
  const query = `
    [out:json][timeout:4];
    (
      node["tourism"="viewpoint"]["name"](around:${clampedRadius},${lat},${lon});
      node["historic"~"^(castle|monument|ruins)$"]["name"](around:${clampedRadius},${lat},${lon});
    );
    out body 30;
  `;

  const elements = await queryOverpassMirrors(query, 4000);
  if (!elements) return [];

  return elements
    .filter((el: any) => el.lat && el.lon && el.tags?.name)
    .map((el: any): POI => {
      const t = el.tags;
      let category: POI['category'] = 'viewpoint';
      if (t.historic) category = 'castle';

      return {
        id: String(el.id),
        lat: el.lat,
        lon: el.lon,
        name: t.name,
        category,
      };
    });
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

function defaultLabelForCategory(category: StopCategory): string {
  if (category === 'water') return 'Drinking Water';
  if (category === 'supermarket') return 'Supermarket';
  return 'Bakery / Café';
}

function nominatimMatchesCategory(it: any, category: StopCategory): boolean {
  const t = it?.type || '';
  if (category === 'supermarket') return t === 'supermarket';
  if (category === 'bakery') return t === 'bakery' || t === 'cafe';
  return t === 'drinking_water' || t === 'spring' || t === 'water_point';
}

async function runNominatimSearch(
  q: string,
  minLat: number,
  minLon: number,
  maxLat: number,
  maxLon: number
): Promise<{ ok: boolean; items: any[] }> {
  const viewbox = `${minLon.toFixed(4)},${maxLat.toFixed(4)},${maxLon.toFixed(4)},${minLat.toFixed(4)}`;
  const url =
    `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}` +
    `&viewbox=${viewbox}&bounded=1&limit=40&format=json`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return { ok: false, items: [] };
    const data = await res.json();
    return { ok: true, items: Array.isArray(data) ? data : [] };
  } catch {
    return { ok: false, items: [] };
  } finally {
    clearTimeout(timeoutId);
  }
}

async function fetchStopsViaNominatim(
  minLat: number,
  minLon: number,
  maxLat: number,
  maxLon: number,
  category: StopCategory
): Promise<{ ok: boolean; elements: any[] }> {
  const primaryQuery =
    category === 'supermarket'
      ? 'supermarket'
      : category === 'bakery'
        ? 'bakery'
        : 'drinking water';

  const first = await runNominatimSearch(primaryQuery, minLat, minLon, maxLat, maxLon);
  let matched = first.items.filter((it) => nominatimMatchesCategory(it, category));
  let anyOk = first.ok;

  if (category === 'water' && matched.length === 0) {
    const second = await runNominatimSearch('Trinkwasser', minLat, minLon, maxLat, maxLon);
    anyOk = anyOk || second.ok;
    matched = second.items.filter((it) => nominatimMatchesCategory(it, category));
  }

  const defaultName = defaultLabelForCategory(category);
  const elements = matched
    .map((it: any) => {
      const lat = parseFloat(it.lat);
      const lon = parseFloat(it.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
      const displayParts = String(it.display_name || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const placeSummary = displayParts.slice(0, 2).join(', ');
      const rawName = String(it.name || '').trim();
      const name = rawName
        ? placeSummary && !rawName.includes(placeSummary) && category === 'water'
          ? `${rawName} · ${placeSummary}`
          : rawName
        : placeSummary
          ? `${defaultName} · ${placeSummary}`
          : defaultName;

      return {
        id: it.osm_id || it.place_id,
        lat,
        lon,
        tags: {
          name,
          ...(it.type === 'cafe' ? { amenity: 'cafe' } : {}),
        },
      };
    })
    .filter(Boolean);

  return { ok: anyOk, elements };
}

function computeBestInsertIndex(
  existingWaypoints: Waypoint[],
  lat: number,
  lon: number
): number {
  let bestInsertIdx = Math.max(1, existingWaypoints.length - 1);
  let minAddedDist = Infinity;
  for (let i = 0; i < existingWaypoints.length - 1; i++) {
    const a = existingWaypoints[i];
    const b = existingWaypoints[i + 1];
    const orig = haversineKm(a.lat, a.lon, b.lat, b.lon);
    const via = haversineKm(a.lat, a.lon, lat, lon) + haversineKm(lat, lon, b.lat, b.lon);
    const added = via - orig;
    if (added < minAddedDist) {
      minAddedDist = added;
      bestInsertIdx = i + 1;
    }
  }
  return bestInsertIdx;
}

export async function findTopStopsAlongRoute(
  coords: [number, number, number][],
  existingWaypoints: Waypoint[],
  category: StopCategory,
  limit = 5,
  cumDistKm?: number[]
): Promise<StopCandidate[]> {
  if (coords.length < 2) return [];

  let minLat = Infinity,
    maxLat = -Infinity,
    minLon = Infinity,
    maxLon = -Infinity;
  for (const [lon, lat] of coords) {
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
  }

  const pad = 0.02;
  const bbox = `${(minLat - pad).toFixed(4)},${(minLon - pad).toFixed(4)},${(maxLat + pad).toFixed(4)},${(maxLon + pad).toFixed(4)}`;
  const cacheKey = `${category}:${bbox}`;

  const cached = stopCache.get(cacheKey);
  if (cached) {
    return cached
      .filter((c) => !isStopInWaypoints(c, existingWaypoints))
      .map((c) => ({
        ...c,
        insertIndex: computeBestInsertIndex(existingWaypoints, c.poi.lat, c.poi.lon),
      }))
      .slice(0, limit);
  }

  let filterBlock = '';
  const defaultName = defaultLabelForCategory(category);
  if (category === 'water') {
    filterBlock = `
      node["amenity"="drinking_water"](${bbox});
      node["natural"="spring"]["drinking_water"!="no"](${bbox});
      node["man_made"="water_tap"]["drinking_water"!="no"](${bbox});
      node["amenity"="fountain"]["drinking_water"="yes"](${bbox});
    `;
  } else if (category === 'supermarket') {
    filterBlock = `
      node["shop"="supermarket"](${bbox});
      way["shop"="supermarket"](${bbox});
    `;
  } else {
    filterBlock = `
      node["shop"="bakery"](${bbox});
      node["amenity"="cafe"](${bbox});
    `;
  }

  const query = `
    [out:json][timeout:8];
    (
      ${filterBlock}
    );
    out center 80;
  `;

  let elements = await queryOverpassMirrors(query, 4500);
  const overpassFailed = elements === null;

  if (!elements || elements.length === 0) {
    const nom = await fetchStopsViaNominatim(
      minLat - pad,
      minLon - pad,
      maxLat + pad,
      maxLon + pad,
      category
    );
    if (nom.ok && nom.elements.length > 0) {
      elements = nom.elements;
    } else if (overpassFailed && !nom.ok) {
      throw new Error('Stop search servers are temporarily unreachable. Please try again in a moment.');
    } else {
      elements = elements || [];
    }
  }

  const majorSupermarketRe =
    /\b(rewe|edeka|lidl|aldi|kaufland|penny|netto|norma|tegut|globus|hit|real|e\s?center|nahkauf|dm|rossmann)\b/i;

  // Build cumulative distances if not supplied so every candidate carries accurate km from start
  let resolvedCumDist: number[];
  if (cumDistKm && cumDistKm.length === coords.length) {
    resolvedCumDist = cumDistKm;
  } else {
    resolvedCumDist = [0];
    let acc = 0;
    for (let i = 1; i < coords.length; i++) {
      acc += haversineKm(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]);
      resolvedCumDist.push(acc);
    }
  }
  const totalRouteKm = resolvedCumDist[resolvedCumDist.length - 1] || 0;

  const sampleStep = Math.max(1, Math.floor(coords.length / 80));
  const sampled: { lon: number; lat: number; frac: number; km: number }[] = [];
  for (let i = 0; i < coords.length; i += sampleStep) {
    const km = resolvedCumDist[i] ?? 0;
    sampled.push({
      lon: coords[i][0],
      lat: coords[i][1],
      frac: totalRouteKm > 0 ? km / totalRouteKm : i / (coords.length - 1),
      km,
    });
  }

  const candidates: {
    poi: POI;
    detourKm: number;
    distanceFromRouteM: number;
    routeKm: number;
    routePct: number;
    openingHours?: string;
    note?: string;
    score: number;
  }[] = [];

  for (const el of elements) {
    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    if (!lat || !lon) continue;

    let minD = Infinity;
    let bestFrac = 0.5;
    let bestKm = 0;
    for (const s of sampled) {
      const d = haversineKm(s.lat, s.lon, lat, lon);
      if (d < minD) {
        minD = d;
        bestFrac = s.frac;
        bestKm = s.km;
      }
    }

    if (minD > 2.5) continue;

    const middlePenalty = bestFrac < 0.15 || bestFrac > 0.85 ? 0.8 : 0.0;
    const rawName = `${el.tags?.name || ''} ${el.tags?.brand || ''}`;
    const majorBonus =
      category === 'supermarket' && majorSupermarketRe.test(rawName) ? -1.4 : 0.0;
    const score = minD + middlePenalty + majorBonus;

    const poiCategory: POI['category'] =
      category === 'bakery' && el.tags?.amenity === 'cafe' && el.tags?.shop !== 'bakery'
        ? 'cafe'
        : category;
    const fallbackLabel = poiCategory === 'cafe' ? 'Café' : defaultName;

    const addrParts = [el.tags?.['addr:street'], el.tags?.['addr:city']].filter(Boolean);
    const addr = addrParts.join(', ');
    const baseName = el.tags?.name || el.tags?.brand;
    const name = baseName || (addr ? `${fallbackLabel} · ${addr}` : fallbackLabel);

    const openingHours =
      typeof el.tags?.opening_hours === 'string' && el.tags.opening_hours.trim()
        ? el.tags.opening_hours.trim().slice(0, 80)
        : undefined;
    const rawNote =
      typeof el.tags?.description === 'string' && el.tags.description.trim()
        ? el.tags.description.trim()
        : typeof el.tags?.note === 'string' && el.tags.note.trim()
          ? el.tags.note.trim()
          : category === 'water' && el.tags?.fee === 'no'
            ? 'Free drinking water'
            : undefined;
    const note = rawNote ? rawNote.slice(0, 100) : undefined;

    candidates.push({
      poi: {
        id: String(el.id),
        lat,
        lon,
        name,
        category: poiCategory,
      },
      detourKm: Math.round(minD * 2 * 10) / 10,
      distanceFromRouteM: Math.round(minD * 1000),
      routeKm: Math.round(bestKm * 10) / 10,
      routePct: Math.round(bestFrac * 100),
      ...(openingHours ? { openingHours } : {}),
      ...(note ? { note } : {}),
      score,
    });
  }

  candidates.sort((a, b) => a.score - b.score);

  const dedupedAll: StopCandidate[] = [];
  for (const cand of candidates) {
    const dup = dedupedAll.some(
      (t) => haversineKm(t.poi.lat, t.poi.lon, cand.poi.lat, cand.poi.lon) < 0.18
    );
    if (dup) continue;

    dedupedAll.push({
      poi: cand.poi,
      category,
      detourKm: cand.detourKm,
      distanceFromRouteM: cand.distanceFromRouteM,
      routeKm: cand.routeKm,
      routePct: cand.routePct,
      insertIndex: computeBestInsertIndex(existingWaypoints, cand.poi.lat, cand.poi.lon),
      ...(cand.openingHours ? { openingHours: cand.openingHours } : {}),
      ...(cand.note ? { note: cand.note } : {}),
    });
  }

  if (dedupedAll.length > 0) {
    stopCache.set(cacheKey, dedupedAll);
  }

  return dedupedAll
    .filter((c) => !isStopInWaypoints(c, existingWaypoints))
    .slice(0, limit);
}
