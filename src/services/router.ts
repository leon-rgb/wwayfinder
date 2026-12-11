import type {
  BikeType,
  GeneratedRoute,
  POI,
  RouteRequestConfig,
  SurfaceBreakdown,
  SurfaceCategory,
  Waypoint,
  WeatherData,
} from '../types';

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
  bearingDeg: number,
  distKm: number
): { lat: number; lon: number } {
  const R = 6371.0;
  const brng = (bearingDeg * Math.PI) / 180;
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

export function selectBrouterProfile(
  bikeType: BikeType,
  isDampOrCold: boolean
): string {
  switch (bikeType) {
    case 'race':
      return isDampOrCold ? 'fastbike' : 'fastbike-lowtraffic';
    case 'asphalt_tour':
      return 'fastbike-lowtraffic';
    case 'gravel':
      return 'trekking';
    case 'mtb':
      return 'mtb-zossebart';
    default:
      return 'fastbike-lowtraffic';
  }
}

function classifySurfaceTag(tagStr: string): SurfaceCategory {
  const match = tagStr.match(/surface=([^\s]+)/);
  const s = match ? match[1] : 'unknown';
  if (s === 'asphalt') return 'asphalt';
  if (s === 'paved' || s === 'concrete' || s === 'paving_stones') return 'paved';
  if (s === 'gravel' || s === 'fine_gravel' || s === 'compacted') return 'gravel';
  if (s === 'dirt' || s === 'ground' || s === 'grass' || s === 'mud' || s === 'unpaved')
    return 'unpaved';
  if (s === 'sett' || s === 'cobblestone') return 'cobbles';
  return 'other';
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

export async function routeFromWaypoints(
  waypoints: Waypoint[],
  bikeType: BikeType,
  isDampOrCold: boolean,
  poisNearby: POI[] = [],
  routeName = 'WWayfinder Ride'
): Promise<GeneratedRoute> {
  if (waypoints.length < 2) {
    throw new Error('At least 2 waypoints are required.');
  }
  const profile = selectBrouterProfile(bikeType, isDampOrCold);
  const lonlats = waypoints.map((w) => `${w.lon.toFixed(6)},${w.lat.toFixed(6)}`).join('|');
  const url = `https://brouter.de/brouter?lonlats=${lonlats}&profile=${profile}&alternativeidx=0&format=geojson`;

  const res = await fetch(url);
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Routing failed (${res.status}): ${errText || 'Check waypoint placement'}`);
  }
  const data = await res.json();
  const feature = data.features?.[0];
  if (!feature) throw new Error('No route found between selected waypoints.');

  const props = feature.properties || {};
  const coords: [number, number, number][] = feature.geometry.coordinates;

  const cumDistKm: number[] = [0];
  let descentM = 0;
  for (let i = 1; i < coords.length; i++) {
    cumDistKm.push(
      cumDistKm[i - 1] + haversineKm(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0])
    );
    const diff = coords[i][2] - coords[i - 1][2];
    if (diff < 0) descentM += Math.abs(diff);
  }

  const distKm = Math.round((Number(props['track-length']) / 1000) * 10) / 10;
  const ascentM = Math.round(Number(props['filtered ascend']) || 0);
  const estMinutes = Math.round((Number(props['total-time']) || 0) / 60);
  const { surfaces, coordSurfaces } = parseSurfaces(props.messages || [], cumDistKm);

  const gpx = buildGpx(coords, routeName);
  const tcx = buildTcx(coords, cumDistKm, routeName);

  return {
    coords,
    coordSurfaces,
    cumDistKm,
    distKm,
    ascentM,
    descentM: Math.round(descentM),
    estMinutes,
    surfaces,
    gpx,
    tcx,
    waypoints,
    poisNearby,
  };
}

function pickBestPoiInSector(
  startLat: number,
  startLon: number,
  targetLat: number,
  targetLon: number,
  pois: POI[],
  usedIds: Set<string>,
  maxRadiusKm: number
): POI | null {
  let best: POI | null = null;
  let bestScore = Infinity;

  for (const poi of pois) {
    if (usedIds.has(poi.id)) continue;
    const distFromTarget = haversineKm(targetLat, targetLon, poi.lat, poi.lon);
    const distFromStart = haversineKm(startLat, startLon, poi.lat, poi.lon);
    if (distFromStart < 2.0 || distFromTarget > maxRadiusKm * 0.65) continue;

    // Prefer viewpoints & castles slightly over cafes
    const bonus = poi.category === 'viewpoint' || poi.category === 'castle' ? 0.75 : 1.0;
    const score = distFromTarget * bonus;
    if (score < bestScore) {
      bestScore = score;
      best = poi;
    }
  }
  return best;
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

function findUturnSpikes(
  coords: [number, number, number][],
  cumDistKm: number[]
): [number, number][] {
  const spikes: [number, number][] = [];
  for (let i = 0; i < coords.length - 6; i += 2) {
    for (let j = i + 4; j < Math.min(coords.length, i + 220); j += 2) {
      const pathDist = cumDistKm[j] - cumDistKm[i];
      if (pathDist < 0.14 || pathDist > 10.0) continue;
      const straight = haversineKm(coords[i][1], coords[i][0], coords[j][1], coords[j][0]);
      if (straight < 0.065) {
        const mid = Math.floor((i + j) / 2);
        spikes.push([coords[mid][1], coords[mid][0]]);
        i = j;
        break;
      }
    }
  }
  return spikes;
}

async function snapToThroughRoad(lat: number, lon: number): Promise<{ lat: number; lon: number }> {
  const query = `[out:json][timeout:5];way["highway"~"^(secondary|tertiary|unclassified)$"](around:900,${lat.toFixed(5)},${lon.toFixed(5)});node(w);out qt 1;`;
  try {
    const res = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `data=${encodeURIComponent(query)}`,
    });
    if (!res.ok) return { lat, lon };
    const data = await res.json();
    const el = data.elements?.[0];
    if (el?.lat && el?.lon) return { lat: el.lat, lon: el.lon };
  } catch {
    // fallback to original coordinate
  }
  return { lat, lon };
}

export async function generateSmartRoute(
  config: RouteRequestConfig,
  weather: WeatherData | null,
  pois: POI[]
): Promise<GeneratedRoute> {
  const isDampOrCold =
    config.weatherMode === 'cold_damp' ||
    config.weatherMode === 'rainy' ||
    (config.weatherMode === 'auto' && Boolean(weather?.isDampOrCold));

  if (config.mode === 'point_to_point' && config.end) {
    const waypoints: Waypoint[] = [
      { id: 'start', lat: config.start.lat, lon: config.start.lon, label: config.start.label },
      { id: 'end', lat: config.end.lat, lon: config.end.lon, label: config.end.label },
    ];
    return routeFromWaypoints(
      waypoints,
      config.bikeType,
      isDampOrCold,
      pois,
      `${config.start.label} → ${config.end.label}`
    );
  }

  let radiusKm = Math.max(2.0, config.targetDistKm / (2 * Math.PI * 1.35));

  let baseBearing = 65;
  if (config.weatherMode === 'windy' || (weather && weather.windKmh >= 15)) {
    baseBearing = weather ? weather.windDirDeg : 240;
  } else if (isDampOrCold) {
    baseBearing = 55;
  } else {
    baseBearing = Math.floor(Math.random() * 360);
  }

  const excludedPoiIds = new Set<string>();

  const buildLoopWaypoints = async (rad: number): Promise<Waypoint[]> => {
    const bearings = [
      baseBearing,
      (baseBearing + 85) % 360,
      (baseBearing + 175) % 360,
      (baseBearing + 265) % 360,
    ];
    const usedIds = new Set<string>(excludedPoiIds);

    const viaWps = await Promise.all(
      bearings.map(async (b, idx): Promise<Waypoint> => {
        const target = destinationPoint(config.start.lat, config.start.lon, b, rad);
        if (config.includePois && pois.length > 0) {
          const poi = pickBestPoiInSector(
            config.start.lat,
            config.start.lon,
            target.lat,
            target.lon,
            pois,
            usedIds,
            rad
          );
          if (poi) {
            usedIds.add(poi.id);
            return {
              id: `wp-poi-${poi.id}`,
              lat: poi.lat,
              lon: poi.lon,
              label: poi.name,
              isPoi: true,
            };
          }
        }
        const snapped = await snapToThroughRoad(target.lat, target.lon);
        return {
          id: `wp-${idx + 1}`,
          lat: snapped.lat,
          lon: snapped.lon,
          label: `Via Point ${idx + 1}`,
        };
      })
    );

    // Sort intermediate waypoints monotonically around baseBearing so the loop never crosses itself
    viaWps.sort((a, b) => {
      const ba = (bearingDeg(config.start.lat, config.start.lon, a.lat, a.lon) - baseBearing + 360) % 360;
      const bb = (bearingDeg(config.start.lat, config.start.lon, b.lat, b.lon) - baseBearing + 360) % 360;
      return ba - bb;
    });

    return [
      { id: 'wp-start', lat: config.start.lat, lon: config.start.lon, label: config.start.label },
      ...viaWps,
      {
        id: 'wp-end',
        lat: config.start.lat,
        lon: config.start.lon,
        label: `${config.start.label} (Finish)`,
      },
    ];
  };

  const cleanSpikes = async (
    wps: Waypoint[],
    currentRoute: GeneratedRoute
  ): Promise<{ waypoints: Waypoint[]; route: GeneratedRoute }> => {
    const spikes = findUturnSpikes(currentRoute.coords, currentRoute.cumDistKm);
    if (spikes.length === 0 || wps.length <= 4) {
      return { waypoints: wps, route: currentRoute };
    }
    const cleaned = wps.filter((wp, idx) => {
      if (idx === 0 || idx === wps.length - 1) return true;
      const nearSpike = spikes.some(([sLat, sLon]) => haversineKm(wp.lat, wp.lon, sLat, sLon) < 0.75);
      if (nearSpike) {
        if (wp.isPoi) excludedPoiIds.add(wp.id.replace('wp-poi-', ''));
        return false;
      }
      return true;
    });
    if (cleaned.length !== wps.length && cleaned.length >= 4) {
      const rerouted = await routeFromWaypoints(
        cleaned,
        config.bikeType,
        isDampOrCold,
        pois,
        `WWayfinder ${config.targetDistKm}km Loop`
      );
      return { waypoints: cleaned, route: rerouted };
    }
    return { waypoints: wps, route: currentRoute };
  };

  let waypoints = await buildLoopWaypoints(radiusKm);
  let route = await routeFromWaypoints(
    waypoints,
    config.bikeType,
    isDampOrCold,
    pois,
    `WWayfinder ${config.targetDistKm}km Loop`
  );
  ({ waypoints, route } = await cleanSpikes(waypoints, route));

  // Calibrate radius up to 2 passes so final route stays close to targetDistKm
  for (let pass = 0; pass < 2; pass++) {
    const ratio = config.targetDistKm / Math.max(route.distKm, 1);
    if (ratio >= 0.85 && ratio <= 1.15) break;
    radiusKm = Math.max(1.5, radiusKm * ratio);
    waypoints = await buildLoopWaypoints(radiusKm);
    route = await routeFromWaypoints(
      waypoints,
      config.bikeType,
      isDampOrCold,
      pois,
      `WWayfinder ${config.targetDistKm}km Loop`
    );
    ({ waypoints, route } = await cleanSpikes(waypoints, route));
  }

  return route;
}
