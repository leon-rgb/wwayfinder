import type { RoutePhoto, Waypoint } from '../types';

export const MAX_ROUTE_PHOTOS = 5;
export const KM_PER_PHOTO = 10;

export interface PhotoSampleSpot {
  lat: number;
  lon: number;
  routeKm: number;
  label: string;
  isNamedSpot: boolean;
}

const photoSpotCache = new Map<string, RoutePhoto | null>();

export function clearPhotoCache(): void {
  photoSpotCache.clear();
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
  const excludedTerms = ['wappen', 'coat_of_arms', 'locator_map', 'karte_', 'flag_of', 'logo'];
  return !excludedTerms.some((t) => lower.includes(t));
}

export function selectPhotoSampleSpots(
  coords: [number, number, number][],
  cumDistKm: number[],
  waypoints: Waypoint[]
): PhotoSampleSpot[] {
  if (coords.length < 2 || cumDistKm.length < 2) return [];
  const totalKm = cumDistKm[cumDistKm.length - 1] || 0;
  if (totalKm <= 0) return [];

  const maxSpots = Math.min(MAX_ROUTE_PHOTOS, Math.max(1, Math.floor(totalKm / KM_PER_PHOTO)));
  const edgeKm = totalKm >= 15 ? Math.min(2.5, totalKm * 0.08) : totalKm * 0.1;

  let targets: number[];
  if (maxSpots === 1) {
    targets = [totalKm * 0.5];
  } else {
    const maxFittingStep = Math.max(KM_PER_PHOTO, (totalKm - 2) / (maxSpots - 1));
    const step = Math.min(maxFittingStep, Math.max(KM_PER_PHOTO + 0.5, (totalKm - 2 * edgeKm) / maxSpots));
    const span = step * (maxSpots - 1);
    const startKm = Math.max(0.5, (totalKm - span) / 2);
    targets = Array.from({ length: maxSpots }, (_, k) => startKm + k * step);
  }

  // Locate named waypoints along the route (ignoring start/finish and generic "Via Point" markers)
  const namedCandidates: { lat: number; lon: number; routeKm: number; label: string }[] = [];
  for (let i = 1; i < waypoints.length - 1; i++) {
    const wp = waypoints[i];
    if (!wp.label || /^Via Point \d+$/i.test(wp.label.trim())) continue;

    let bestIdx = 0;
    let bestDist = Infinity;
    for (let k = 0; k < coords.length; k++) {
      const d = haversineKm(wp.lat, wp.lon, coords[k][1], coords[k][0]);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = k;
      }
    }
    if (bestDist > 2.5) continue;
    const routeKm = cumDistKm[bestIdx] ?? 0;
    if (routeKm < edgeKm || routeKm > totalKm - edgeKm) continue;
    namedCandidates.push({
      lat: coords[bestIdx][1],
      lon: coords[bestIdx][0],
      routeKm,
      label: wp.label,
    });
  }

  const pickNearestCoord = (km: number, minAllowedKm = 0): PhotoSampleSpot => {
    let bestIdx = -1;
    let bestDiff = Infinity;
    for (let i = 0; i < cumDistKm.length; i++) {
      if (cumDistKm[i] < minAllowedKm) continue;
      const diff = Math.abs(cumDistKm[i] - km);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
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
    let bestNamedDiff = Math.min(3.5, Math.max(2.0, totalKm * 0.08));

    for (let j = 0; j < namedCandidates.length; j++) {
      if (usedNamed.has(j)) continue;
      const cand = namedCandidates[j];
      const tooCloseToPrev = selected.some(
        (s) => Math.abs(cand.routeKm - s.routeKm) < KM_PER_PHOTO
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
      const tooClose = selected.some((s) => Math.abs(fallbackSpot.routeKm - s.routeKm) < KM_PER_PHOTO);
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

async function queryPanoramax(
  spot: PhotoSampleSpot,
  signal?: AbortSignal
): Promise<RoutePhoto | null> {
  const url =
    `https://api.panoramax.xyz/api/search` +
    `?place_position=${spot.lon.toFixed(5)},${spot.lat.toFixed(5)}` +
    `&place_distance=0-180&limit=3`;
  const data = await fetchJsonWithTimeout(url, 4500, signal);
  const features: any[] = Array.isArray(data?.features) ? data.features : [];

  for (const f of features) {
    const thumbUrl: string = f.assets?.thumb?.href || f.assets?.sd?.href || '';
    const fullUrl: string = f.assets?.sd?.href || f.assets?.hd?.href || thumbUrl;
    if (!isValidPhotoUrl(thumbUrl)) continue;

    const coords = f.geometry?.coordinates;
    const lon = Array.isArray(coords) && Number.isFinite(coords[0]) ? coords[0] : spot.lon;
    const lat = Array.isArray(coords) && Number.isFinite(coords[1]) ? coords[1] : spot.lat;
    const producer =
      f.providers?.[0]?.name || f.properties?.['geovisio:producer'] || 'Panoramax Contributor';
    const dt = f.properties?.datetime ? String(f.properties.datetime).slice(0, 10) : '';

    return {
      id: `px-${f.id}`,
      lat,
      lon,
      routeKm: spot.routeKm,
      title: spot.isNamedSpot ? spot.label : `Path View · km ${spot.routeKm.toFixed(1)}`,
      thumbUrl,
      fullUrl,
      source: 'panoramax',
      attribution: dt ? `${producer} (${dt})` : producer,
      sourceUrl: f.id ? `https://api.panoramax.xyz/#focus=pic&pic=${f.id}` : undefined,
    };
  }
  return null;
}

async function queryWikipedia(
  spot: PhotoSampleSpot,
  signal?: AbortSignal
): Promise<RoutePhoto | null> {
  const url =
    `https://de.wikipedia.org/w/api.php?action=query&generator=geosearch` +
    `&ggscoord=${spot.lat.toFixed(5)}|${spot.lon.toFixed(5)}` +
    `&ggsradius=600&ggslimit=6&prop=pageimages|coordinates|info&inprop=url` +
    `&piprop=thumbnail|original&pithumbsize=640&format=json&origin=*`;
  const data = await fetchJsonWithTimeout(url, 4500, signal);
  const pagesObj = data?.query?.pages;
  if (!pagesObj || typeof pagesObj !== 'object') return null;

  const pages: any[] = Object.values(pagesObj);
  for (const p of pages) {
    const thumbUrl: string = p.thumbnail?.source || '';
    const fullUrl: string = p.original?.source || thumbUrl;
    if (!isValidPhotoUrl(thumbUrl)) continue;

    const coord = p.coordinates?.[0];
    const lat = Number.isFinite(coord?.lat) ? coord.lat : spot.lat;
    const lon = Number.isFinite(coord?.lon) ? coord.lon : spot.lon;
    if (haversineKm(spot.lat, spot.lon, lat, lon) > 0.65) continue;

    return {
      id: `wp-${p.pageid}`,
      lat,
      lon,
      routeKm: spot.routeKm,
      title: String(p.title || spot.label),
      thumbUrl,
      fullUrl,
      source: 'wikipedia',
      attribution: 'Wikipedia / Wikimedia Commons',
      sourceUrl: p.fullurl,
    };
  }
  return null;
}

async function queryCommons(
  spot: PhotoSampleSpot,
  signal?: AbortSignal
): Promise<RoutePhoto | null> {
  const url =
    `https://commons.wikimedia.org/w/api.php?action=query&generator=geosearch` +
    `&ggsnamespace=6&ggscoord=${spot.lat.toFixed(5)}|${spot.lon.toFixed(5)}` +
    `&ggsradius=450&ggslimit=6&prop=imageinfo|coordinates&iiprop=url&iiurlwidth=640` +
    `&format=json&origin=*`;
  const data = await fetchJsonWithTimeout(url, 4500, signal);
  const pagesObj = data?.query?.pages;
  if (!pagesObj || typeof pagesObj !== 'object') return null;

  const pages: any[] = Object.values(pagesObj);
  for (const p of pages) {
    const info = p.imageinfo?.[0];
    const thumbUrl: string = info?.thumburl || info?.url || '';
    const fullUrl: string = info?.url || thumbUrl;
    if (!isValidPhotoUrl(thumbUrl)) continue;

    const coord = p.coordinates?.[0];
    const lat = Number.isFinite(coord?.lat) ? coord.lat : spot.lat;
    const lon = Number.isFinite(coord?.lon) ? coord.lon : spot.lon;
    const rawTitle = String(p.title || spot.label)
      .replace(/^File:/i, '')
      .replace(/\.[a-z0-9]+$/i, '')
      .replace(/_/g, ' ');

    return {
      id: `cm-${p.pageid}`,
      lat,
      lon,
      routeKm: spot.routeKm,
      title: spot.isNamedSpot ? spot.label : rawTitle,
      thumbUrl,
      fullUrl,
      source: 'commons',
      attribution: 'Wikimedia Commons',
      sourceUrl: info?.descriptionurl,
    };
  }
  return null;
}

async function fetchPhotoForSpot(
  spot: PhotoSampleSpot,
  signal?: AbortSignal
): Promise<RoutePhoto | null> {
  const cacheKey = `${spot.lat.toFixed(3)},${spot.lon.toFixed(3)},${spot.isNamedSpot ? '1' : '0'}`;
  if (photoSpotCache.has(cacheKey)) {
    const cached = photoSpotCache.get(cacheKey) ?? null;
    return cached ? { ...cached, routeKm: spot.routeKm } : null;
  }

  const [px, wiki] = await Promise.all([
    queryPanoramax(spot, signal),
    queryWikipedia(spot, signal),
  ]);

  let chosen: RoutePhoto | null = null;
  if (spot.isNamedSpot && wiki && haversineKm(spot.lat, spot.lon, wiki.lat, wiki.lon) <= 0.45) {
    chosen = wiki;
  } else if (px) {
    chosen = px;
  } else if (wiki) {
    chosen = wiki;
  } else if (!signal?.aborted) {
    chosen = await queryCommons(spot, signal);
  }

  if (!signal?.aborted) {
    photoSpotCache.set(cacheKey, chosen);
  }
  return chosen;
}

export async function fetchRoutePhotos(
  coords: [number, number, number][],
  cumDistKm: number[],
  waypoints: Waypoint[],
  signal?: AbortSignal
): Promise<RoutePhoto[]> {
  const spots = selectPhotoSampleSpots(coords, cumDistKm, waypoints);
  if (spots.length === 0) return [];

  const results = await Promise.all(spots.map((s) => fetchPhotoForSpot(s, signal)));
  if (signal?.aborted) return [];

  const seenUrls = new Set<string>();
  const deduped: RoutePhoto[] = [];

  for (const photo of results) {
    if (!photo || seenUrls.has(photo.thumbUrl)) continue;
    seenUrls.add(photo.thumbUrl);
    deduped.push(photo);
  }

  deduped.sort((a, b) => a.routeKm - b.routeKm);
  return deduped.slice(0, MAX_ROUTE_PHOTOS);
}
