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

interface RegionalAnchor {
  id: string;
  lat: number;
  lon: number;
  name: string;
}

// Curated through-road cycling corridor anchors around Stuttgart, Kornwestheim & Ludwigsburg
// (Neckartal-Radweg, Glemstal-Radweg, Remstal-Radweg, Solitudeallee, Strohgäu & Bottwartal edge)
const REGIONAL_CYCLING_ANCHORS: RegionalAnchor[] = [
  { id: 'anchor-aldingen', lat: 48.8712, lon: 9.2555, name: 'Neckartal-Radweg · Remseck-Aldingen' },
  { id: 'anchor-zugwiesen', lat: 48.8878, lon: 9.2665, name: 'Neckarbiotop Zugwiesen' },
  { id: 'anchor-hochdorf', lat: 48.9020, lon: 9.2990, name: 'Hochdorf Panorama Ridge' },
  { id: 'anchor-affalterbach', lat: 48.9205, lon: 9.3190, name: 'Affalterbach Plateau' },
  { id: 'anchor-marbach', lat: 48.9425, lon: 9.2485, name: 'Marbach–Benningen Neckar Bridge' },
  { id: 'anchor-hoheneck', lat: 48.9125, lon: 9.2115, name: 'Ludwigsburg-Hoheneck Neckar' },
  { id: 'anchor-freiberg', lat: 48.9345, lon: 9.1930, name: 'Freiberg am Neckar' },
  { id: 'anchor-hohenasperg', lat: 48.9100, lon: 9.1380, name: 'Hohenasperg Ridge' },
  { id: 'anchor-markgroeningen', lat: 48.9045, lon: 9.0805, name: 'Glemstal-Radweg · Markgröningen' },
  { id: 'anchor-nippenburg', lat: 48.8750, lon: 9.0550, name: 'Schwieberdingen · Nippenburg' },
  { id: 'anchor-unterriexingen', lat: 48.9365, lon: 9.0525, name: 'Enztal · Unterriexingen' },
  { id: 'anchor-solitudeallee', lat: 48.8475, lon: 9.1670, name: 'Solitudeallee Cycleway' },
  { id: 'anchor-solitude', lat: 48.7868, lon: 9.0842, name: 'Schloss Solitude Road' },
  { id: 'anchor-krummbachtal', lat: 48.7650, lon: 9.0760, name: 'Krummbachtal Road' },
  { id: 'anchor-baerensee', lat: 48.7585, lon: 9.0970, name: 'Rotwildpark · Bärensee Road' },
  { id: 'anchor-neckarrems', lat: 48.8675, lon: 9.2775, name: 'Remstal-Radweg · Neckarrems' },
  { id: 'anchor-waiblingen', lat: 48.8330, lon: 9.3175, name: 'Waiblingen Talaue · Rems' },
  { id: 'anchor-muehlhausen', lat: 48.8415, lon: 9.2285, name: 'Neckartal-Radweg · Mühlhausen' },
  { id: 'anchor-poppenweiler', lat: 48.9065, lon: 9.2610, name: 'Poppenweiler Neckar Slope' },
  { id: 'anchor-ditzingen', lat: 48.8265, lon: 9.0675, name: 'Glemstal · Ditzingen' },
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
  const rawCoords: [number, number, number][] = feature.geometry.coordinates;
  const rawMetrics = computeCumDist(rawCoords);

  const { surfaces, coordSurfaces: rawCoordSurfaces } = parseSurfaces(
    props.messages || [],
    rawMetrics.cumDistKm
  );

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
    gpx,
    tcx,
    waypoints,
    poisNearby,
  };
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

  if (config.elevationPref === 'flat') {
    const valleyBearings = new Set([15, 45, 75, 305, 335]);
    candidates.sort((a, b) => Number(valleyBearings.has(b)) - Number(valleyBearings.has(a)));
  } else if (config.elevationPref === 'hilly') {
    const hillOrder = [250, 105, 45, 215];
    candidates.sort((a, b) => {
      const ia = hillOrder.indexOf(a);
      const ib = hillOrder.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
  }

  const idx = loopVariationCounter % candidates.length;
  const clockwise = Math.floor(loopVariationCounter / candidates.length) % 2 === 0;
  loopVariationCounter++;
  return { theta: candidates[idx], clockwise };
}

function pickBestAnchorOrPoi(
  startLat: number,
  startLon: number,
  vertexLat: number,
  vertexLon: number,
  pois: POI[],
  usedIds: Set<string>,
  radKm: number
): { id: string; lat: number; lon: number; label: string; isPoi: boolean } | null {
  const maxAnchorDist = Math.min(2.0, radKm * 0.48);
  let bestAnchor: RegionalAnchor | null = null;
  let bestAnchorDist = Infinity;

  for (const anchor of REGIONAL_CYCLING_ANCHORS) {
    if (usedIds.has(anchor.id)) continue;
    const distFromStart = haversineKm(startLat, startLon, anchor.lat, anchor.lon);
    const distFromVertex = haversineKm(vertexLat, vertexLon, anchor.lat, anchor.lon);
    if (distFromStart <= 2.0 || distFromVertex > maxAnchorDist) continue;
    if (distFromVertex < bestAnchorDist) {
      bestAnchorDist = distFromVertex;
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

  const maxPoiDist = Math.min(1.8, radKm * 0.42);
  let bestPoi: POI | null = null;
  let bestScore = Infinity;

  for (const poi of pois) {
    if (usedIds.has(poi.id)) continue;
    const distFromStart = haversineKm(startLat, startLon, poi.lat, poi.lon);
    const distFromVertex = haversineKm(vertexLat, vertexLon, poi.lat, poi.lon);
    if (distFromStart <= 2.0 || distFromVertex > maxPoiDist) continue;
    const bonus = poi.category === 'viewpoint' || poi.category === 'castle' ? 0.8 : 1.0;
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

export function snapWaypointsOutOfSpurs(
  waypoints: Waypoint[],
  coords: [number, number, number][],
  cumDistKm: number[]
): { waypoints: Waypoint[]; changed: boolean; removedKm: number } {
  const newWps = waypoints.map((w) => ({ ...w }));
  let changed = false;
  let removedKm = 0;
  const n = coords.length;
  if (n < 10) return { waypoints: newWps, changed: false, removedKm: 0 };

  for (let idx = 1; idx < newWps.length - 1; idx++) {
    const wp = newWps[idx];
    let p = 0;
    let minWpDist = Infinity;
    for (let k = 0; k < n; k++) {
      const d = haversineKm(wp.lat, wp.lon, coords[k][1], coords[k][0]);
      if (d < minWpDist) {
        minWpDist = d;
        p = k;
      }
    }

    let bestNeck: { i: number; j: number; d: number; span: number } | null = null;
    const iStart = Math.max(0, p - 240);
    const jEnd = Math.min(n - 1, p + 240);

    for (let i = iStart; i < p; i++) {
      if (cumDistKm[p] - cumDistKm[i] > 6.5) continue;
      for (let j = p + 1; j <= jEnd; j++) {
        const span = cumDistKm[j] - cumDistKm[i];
        if (span < 0.08 || span > 11.0) continue;
        const d = haversineKm(coords[i][1], coords[i][0], coords[j][1], coords[j][0]);
        if ((d < 0.032 && span > 0.08) || (d < 0.075 && span > Math.max(0.22, d * 10.0))) {
          if (!bestNeck || span > bestNeck.span) {
            bestNeck = { i, j, d, span };
          }
        }
      }
    }

    if (bestNeck) {
      const pick = Math.min(n - 1, bestNeck.j + 1);
      newWps[idx] = {
        ...wp,
        lat: coords[pick][1],
        lon: coords[pick][0],
      };
      changed = true;
      removedKm += Math.max(0, bestNeck.span - bestNeck.d);
    }
  }

  return { waypoints: newWps, changed, removedKm };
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

  const { theta, clockwise } = chooseLoopBearing(config, weather);
  let radiusKm = Math.max(1.5, config.targetDistKm / (5.878 * 1.28));

  const buildLoopWaypoints = (rad: number): Waypoint[] => {
    const center = destinationPoint(config.start.lat, config.start.lon, theta, rad);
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
    const usedIds = new Set<string>();

    const viaWps: Waypoint[] = angles.map((angle, idx) => {
      const vertex = destinationPoint(center.lat, center.lon, angle, rad);
      if (config.includePois) {
        const picked = pickBestAnchorOrPoi(
          config.start.lat,
          config.start.lon,
          vertex.lat,
          vertex.lon,
          pois,
          usedIds,
          rad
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

  const routeName = `WWayfinder ${config.targetDistKm}km Loop`;
  let waypoints = buildLoopWaypoints(radiusKm);
  let route = await routeFromWaypoints(waypoints, config.bikeType, isDampOrCold, pois, routeName);

  let snap = snapWaypointsOutOfSpurs(waypoints, route.coords, route.cumDistKm);
  const estCleanKm = Math.max(2.0, route.distKm - snap.removedKm);
  const ratio = config.targetDistKm / estCleanKm;

  if (ratio < 0.87 || ratio > 1.13) {
    radiusKm = Math.max(1.5, radiusKm * Math.pow(ratio, 0.9));
    waypoints = buildLoopWaypoints(radiusKm);
    route = await routeFromWaypoints(waypoints, config.bikeType, isDampOrCold, pois, routeName);
    snap = snapWaypointsOutOfSpurs(waypoints, route.coords, route.cumDistKm);
  }

  if (snap.changed) {
    waypoints = snap.waypoints;
    route = await routeFromWaypoints(waypoints, config.bikeType, isDampOrCold, pois, routeName);
    const snap2 = snapWaypointsOutOfSpurs(waypoints, route.coords, route.cumDistKm);
    if (snap2.changed) {
      waypoints = snap2.waypoints;
      route = await routeFromWaypoints(waypoints, config.bikeType, isDampOrCold, pois, routeName);
    }
  }

  return route;
}
