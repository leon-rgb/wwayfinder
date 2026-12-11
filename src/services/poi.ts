import type { POI, Waypoint } from '../types';

export type StopCategory = 'water' | 'supermarket' | 'bakery';

export async function fetchNearbyPois(
  lat: number,
  lon: number,
  radiusMeters: number
): Promise<POI[]> {
  const clampedRadius = Math.min(Math.max(radiusMeters, 3000), 25000);
  const query = `
    [out:json][timeout:10];
    (
      node["tourism"="viewpoint"]["name"](around:${clampedRadius},${lat},${lon});
      node["historic"="castle"]["name"](around:${clampedRadius},${lat},${lon});
      node["amenity"="cafe"]["name"](around:${clampedRadius},${lat},${lon});
      node["natural"="peak"]["name"](around:${clampedRadius},${lat},${lon});
    );
    out body 40;
  `;

  try {
    const res = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `data=${encodeURIComponent(query)}`,
    });
    if (!res.ok) return [];
    const data = await res.json();
    const elements = data.elements || [];

    return elements
      .filter((el: any) => el.lat && el.lon && el.tags?.name)
      .map((el: any): POI => {
        const t = el.tags;
        let category: POI['category'] = 'viewpoint';
        if (t.historic === 'castle') category = 'castle';
        else if (t.amenity === 'cafe') category = 'cafe';
        else if (t.natural === 'peak') category = 'peak';

        return {
          id: String(el.id),
          lat: el.lat,
          lon: el.lon,
          name: t.name,
          category,
        };
      });
  } catch {
    return [];
  }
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

export interface StopCandidate {
  poi: POI;
  detourKm: number;
  routePct: number;
  insertIndex: number;
}

export async function findTopStopsAlongRoute(
  coords: [number, number, number][],
  existingWaypoints: Waypoint[],
  category: StopCategory,
  limit = 5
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

  // Add ~2 km padding around route bbox
  const pad = 0.02;
  const bbox = `${(minLat - pad).toFixed(4)},${(minLon - pad).toFixed(4)},${(maxLat + pad).toFixed(4)},${(maxLon + pad).toFixed(4)}`;

  let filterBlock = '';
  let defaultName = 'Water Refill';
  if (category === 'water') {
    defaultName = 'Drinking Water';
    filterBlock = `
      node["amenity"="drinking_water"](${bbox});
      node["natural"="spring"]["drinking_water"!="no"](${bbox});
    `;
  } else if (category === 'supermarket') {
    defaultName = 'Supermarket';
    filterBlock = `
      node["shop"="supermarket"](${bbox});
      way["shop"="supermarket"](${bbox});
    `;
  } else {
    defaultName = 'Bakery / Café';
    filterBlock = `
      node["shop"="bakery"](${bbox});
      node["amenity"="cafe"](${bbox});
    `;
  }

  const query = `
    [out:json][timeout:12];
    (
      ${filterBlock}
    );
    out center 100;
  `;

  const res = await fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `data=${encodeURIComponent(query)}`,
  });
  if (!res.ok) return [];
  const data = await res.json();
  const elements = data.elements || [];

  const majorSupermarketRe =
    /\b(rewe|edeka|lidl|aldi|kaufland|penny|netto|norma|tegut|globus|hit|real|e\s?center|nahkauf|dm|rossmann)\b/i;

  // Sample route points every ~15 pts for fast distance scoring
  const sampleStep = Math.max(1, Math.floor(coords.length / 80));
  const sampled: { lon: number; lat: number; frac: number }[] = [];
  for (let i = 0; i < coords.length; i += sampleStep) {
    sampled.push({ lon: coords[i][0], lat: coords[i][1], frac: i / (coords.length - 1) });
  }

  const candidates: { poi: POI; detourKm: number; routePct: number; score: number }[] = [];

  for (const el of elements) {
    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    if (!lat || !lon) continue;

    // Skip if already very close to an existing waypoint (< 150m)
    const alreadyAdded = existingWaypoints.some(
      (w) => haversineKm(w.lat, w.lon, lat, lon) < 0.15
    );
    if (alreadyAdded) continue;

    // Find closest point on route
    let minD = Infinity;
    let bestFrac = 0.5;
    for (const s of sampled) {
      const d = haversineKm(s.lat, s.lon, lat, lon);
      if (d < minD) {
        minD = d;
        bestFrac = s.frac;
      }
    }

    // Must be within 2.5 km of the route
    if (minD > 2.5) continue;

    const middlePenalty = bestFrac < 0.15 || bestFrac > 0.85 ? 0.8 : 0.0;
    const rawName = `${el.tags?.name || ''} ${el.tags?.brand || ''}`;
    const majorBonus =
      category === 'supermarket' && majorSupermarketRe.test(rawName) ? -1.4 : 0.0;
    const score = minD + middlePenalty + majorBonus;
    const name = el.tags?.name || el.tags?.brand || defaultName;

    candidates.push({
      poi: {
        id: String(el.id),
        lat,
        lon,
        name,
        category,
      },
      detourKm: Math.round(minD * 2 * 10) / 10,
      routePct: Math.round(bestFrac * 100),
      score,
    });
  }

  candidates.sort((a, b) => a.score - b.score);

  // Deduplicate candidates within 180m of a higher-ranked one
  const top: StopCandidate[] = [];
  for (const cand of candidates) {
    const dup = top.some(
      (t) => haversineKm(t.poi.lat, t.poi.lon, cand.poi.lat, cand.poi.lon) < 0.18
    );
    if (dup) continue;

    let bestInsertIdx = Math.max(1, existingWaypoints.length - 1);
    let minAddedDist = Infinity;
    for (let i = 0; i < existingWaypoints.length - 1; i++) {
      const a = existingWaypoints[i];
      const b = existingWaypoints[i + 1];
      const orig = haversineKm(a.lat, a.lon, b.lat, b.lon);
      const via =
        haversineKm(a.lat, a.lon, cand.poi.lat, cand.poi.lon) +
        haversineKm(cand.poi.lat, cand.poi.lon, b.lat, b.lon);
      const added = via - orig;
      if (added < minAddedDist) {
        minAddedDist = added;
        bestInsertIdx = i + 1;
      }
    }

    top.push({
      poi: cand.poi,
      detourKm: cand.detourKm,
      routePct: cand.routePct,
      insertIndex: bestInsertIdx,
    });
    if (top.length >= limit) break;
  }

  return top;
}
