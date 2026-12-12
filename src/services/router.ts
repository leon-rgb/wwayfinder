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

type AnchorTerrain = 'flat' | 'rolling' | 'hilly';

interface RegionalAnchor {
  id: string;
  lat: number;
  lon: number;
  name: string;
  terrain: AnchorTerrain;
  eleM: number;
}

// Curated through-road cycling corridor anchors around Stuttgart, Kornwestheim & Ludwigsburg
const REGIONAL_CYCLING_ANCHORS: RegionalAnchor[] = [
  // Hills & climbs (verified elevations & through-roads around Kornwestheim / Stuttgart / Remstal)
  { id: 'anchor-solitude', lat: 48.7868, lon: 9.0842, name: 'Schloss Solitude Climb', terrain: 'hilly', eleM: 494 },
  { id: 'anchor-schillerhoehe', lat: 48.7885, lon: 9.0685, name: 'Gerlingen Schillerhöhe', terrain: 'hilly', eleM: 489 },
  { id: 'anchor-birkenkopf', lat: 48.7658, lon: 9.1325, name: 'Birkenkopf · Rotenwald Climb', terrain: 'hilly', eleM: 486 },
  { id: 'anchor-frauenkopf', lat: 48.7645, lon: 9.2135, name: 'Stuttgart Frauenkopf Climb', terrain: 'hilly', eleM: 442 },
  { id: 'anchor-korber-kopf', lat: 48.8548, lon: 9.3685, name: 'Korber Kopf Climb', terrain: 'hilly', eleM: 436 },
  { id: 'anchor-jaegerhaus', lat: 48.7860, lon: 9.3180, name: 'Kernen · Stetten Jägerhaus', terrain: 'hilly', eleM: 418 },
  { id: 'anchor-killesberg', lat: 48.7928, lon: 9.1605, name: 'Killesberg · Bismarckturm', terrain: 'hilly', eleM: 404 },
  { id: 'anchor-kleinheppach', lat: 48.8365, lon: 9.3800, name: 'Kleinheppacher Kopf', terrain: 'hilly', eleM: 393 },
  { id: 'anchor-grabkapelle', lat: 48.7820, lon: 9.2706, name: 'Rotenberg · Grabkapelle', terrain: 'hilly', eleM: 384 },
  { id: 'anchor-hohenasperg', lat: 48.9102, lon: 9.1388, name: 'Hohenasperg Ridge', terrain: 'hilly', eleM: 348 },
  { id: 'anchor-hochdorf', lat: 48.9020, lon: 9.2990, name: 'Hochdorf Panorama Ridge', terrain: 'hilly', eleM: 325 },
  { id: 'anchor-affalterbach', lat: 48.9205, lon: 9.3190, name: 'Affalterbach Plateau', terrain: 'hilly', eleM: 315 },

  // Rolling corridors & scenic mixed terrain
  { id: 'anchor-baerensee', lat: 48.7585, lon: 9.0970, name: 'Rotwildpark · Bärensee Road', terrain: 'rolling', eleM: 435 },
  { id: 'anchor-krummbachtal', lat: 48.7650, lon: 9.0760, name: 'Krummbachtal Road', terrain: 'rolling', eleM: 390 },
  { id: 'anchor-solitudeallee', lat: 48.8475, lon: 9.1670, name: 'Solitudeallee Cycleway', terrain: 'rolling', eleM: 295 },
  { id: 'anchor-poppenweiler', lat: 48.9065, lon: 9.2610, name: 'Poppenweiler Neckar Slope', terrain: 'rolling', eleM: 280 },
  { id: 'anchor-markgroeningen', lat: 48.9045, lon: 9.0805, name: 'Glemstal-Radweg · Markgröningen', terrain: 'rolling', eleM: 255 },
  { id: 'anchor-unterriexingen', lat: 48.9365, lon: 9.0525, name: 'Enztal · Unterriexingen', terrain: 'rolling', eleM: 215 },

  // Flat valley floors & level Strohgäu farm plains
  { id: 'anchor-moeglingen', lat: 48.8880, lon: 9.1450, name: 'Strohgäu Plain · Möglingen', terrain: 'flat', eleM: 295 },
  { id: 'anchor-muenchingen', lat: 48.8550, lon: 9.0910, name: 'Strohgäu · Münchingen Flat', terrain: 'flat', eleM: 300 },
  { id: 'anchor-tamm', lat: 48.9200, lon: 9.1220, name: 'Tamm · Bietigheim Plain', terrain: 'flat', eleM: 270 },
  { id: 'anchor-nippenburg', lat: 48.8750, lon: 9.0550, name: 'Schwieberdingen · Nippenburg', terrain: 'flat', eleM: 275 },
  { id: 'anchor-ditzingen', lat: 48.8265, lon: 9.0675, name: 'Glemstal · Ditzingen', terrain: 'flat', eleM: 300 },
  { id: 'anchor-aldingen', lat: 48.8712, lon: 9.2555, name: 'Neckartal-Radweg · Remseck-Aldingen', terrain: 'flat', eleM: 205 },
  { id: 'anchor-zugwiesen', lat: 48.8878, lon: 9.2665, name: 'Neckarbiotop Zugwiesen', terrain: 'flat', eleM: 205 },
  { id: 'anchor-hoheneck', lat: 48.9125, lon: 9.2115, name: 'Ludwigsburg-Hoheneck Neckar', terrain: 'flat', eleM: 200 },
  { id: 'anchor-freiberg', lat: 48.9345, lon: 9.1930, name: 'Freiberg am Neckar', terrain: 'flat', eleM: 210 },
  { id: 'anchor-marbach', lat: 48.9425, lon: 9.2485, name: 'Marbach–Benningen Neckar Bridge', terrain: 'flat', eleM: 200 },
  { id: 'anchor-neckarrems', lat: 48.8675, lon: 9.2775, name: 'Remstal-Radweg · Neckarrems', terrain: 'flat', eleM: 210 },
  { id: 'anchor-waiblingen', lat: 48.8330, lon: 9.3175, name: 'Waiblingen Talaue · Rems', terrain: 'flat', eleM: 225 },
  { id: 'anchor-muehlhausen', lat: 48.8415, lon: 9.2285, name: 'Neckartal-Radweg · Mühlhausen', terrain: 'flat', eleM: 215 },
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
  if (config.elevationPref === 'rolling') {
    return { bearings: [chooseLoopBearing(config, weather)], startEle: null };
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
  const radialMults = config.elevationPref === 'hilly' ? [0.9, 1.6, 2.25] : [0.7, 1.2, 1.7];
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
      const e1 = elevations[1 + bi * 3];
      const e2 = elevations[2 + bi * 3];
      const e3 = elevations[3 + bi * 3];
      const minEle = Math.min(startEle!, e1, e2, e3);
      const maxEle = Math.max(startEle!, e1, e2, e3);
      const avgEle = (e1 + e2 + e3) / 3;

      if (config.elevationPref === 'hilly') {
        const relief = maxEle - minEle + Math.max(0, maxEle - startEle!) * 1.4;
        const centerPenalty =
          nearStuttgartSuburbs && angularDiff(b, bearingToStuttgart) < 12 ? 30 : 0;
        return { bearing: b, score: relief - centerPenalty };
      }

      const flatRelief = maxEle - minEle + Math.abs(avgEle - startEle!) * 0.6;
      const centerPenalty =
        nearStuttgartSuburbs && angularDiff(b, bearingToStuttgart) < 35 ? 120 : 0;
      return { bearing: b, score: -(flatRelief + centerPenalty) };
    });

    scored.sort((a, b) => b.score - a.score);
    rankedBearings = scored.map((s) => s.bearing);
  } else {
    rankedBearings =
      config.elevationPref === 'hilly'
        ? [205, 150, 225, 125, 45, 250]
        : [305, 335, 15, 45, 280];
  }

  // Always keep top terrain candidates; use wind only to order secondary/tie-break options
  const topTerrain = rankedBearings.slice(0, 3);
  const windSorted = useWind
    ? [...rankedBearings.slice(0, 4)].sort((a, b) => angularDiff(a, windFrom) - angularDiff(b, windFrom))
    : rankedBearings.slice(0, 4);
  const pool = Array.from(new Set([topTerrain[0], windSorted[0], topTerrain[1], topTerrain[2]]));

  const firstIdx = loopVariationCounter % Math.min(2, pool.length);
  const secondIdx = (firstIdx + 1) % pool.length;
  const baseCw = loopVariationCounter % 2 === 0;
  loopVariationCounter++;

  const pickCw = (theta: number, fallbackCw: boolean) => {
    if (!useWind) return fallbackCw;
    const cwHead = angularDiff((theta - 54 + 360) % 360, windFrom);
    const ccwHead = angularDiff((theta + 54) % 360, windFrom);
    return cwHead <= ccwHead;
  };

  return {
    bearings: [
      { theta: pool[firstIdx], clockwise: pickCw(pool[firstIdx], baseCw) },
      { theta: pool[secondIdx], clockwise: pickCw(pool[secondIdx], !baseCw) },
    ],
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
  elevationPref: ElevationPreference
): { id: string; lat: number; lon: number; label: string; isPoi: boolean } | null {
  const maxAnchorDist =
    elevationPref === 'hilly'
      ? Math.min(5.2, radKm * 1.1)
      : elevationPref === 'flat'
        ? Math.min(2.2, radKm * 0.52)
        : Math.min(2.0, radKm * 0.48);

  let bestAnchor: RegionalAnchor | null = null;
  let bestAnchorScore = Infinity;

  for (const anchor of REGIONAL_CYCLING_ANCHORS) {
    if (usedIds.has(anchor.id)) continue;
    if (elevationPref === 'flat' && anchor.terrain !== 'flat') continue;
    if (elevationPref === 'hilly' && anchor.terrain === 'flat') continue;
    if (elevationPref === 'rolling' && anchor.terrain === 'hilly') continue;

    const distFromStart = haversineKm(startLat, startLon, anchor.lat, anchor.lon);
    const distFromVertex = haversineKm(vertexLat, vertexLon, anchor.lat, anchor.lon);
    if (distFromStart <= 2.0 || distFromStart > radKm * 2.85 || distFromVertex > maxAnchorDist)
      continue;

    let score = distFromVertex;
    if (elevationPref === 'hilly') {
      const terrainBonus = anchor.terrain === 'hilly' ? -1.4 : 0;
      const climbBonus = -Math.max(0, anchor.eleM - 300) * 0.014;
      score += terrainBonus + climbBonus;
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

  const stepKm = Math.min(0.95, Math.max(0.45, radiusKm * 0.16));
  const stencilPerIdx = 5;
  const queryPts: { lat: number; lon: number }[] = [];

  for (const idx of editableIndices) {
    const wp = waypoints[idx];
    queryPts.push({ lat: wp.lat, lon: wp.lon });
    for (const brng of [0, 90, 180, 270]) {
      queryPts.push(destinationPoint(wp.lat, wp.lon, brng, stepKm));
    }
  }

  const elevations = await fetchElevations(queryPts);
  if (!elevations) return waypoints;

  const updated = waypoints.map((w) => ({ ...w }));
  const refEle = startEle ?? elevations[0];

  editableIndices.forEach((wpIdx, slot) => {
    const base = slot * stencilPerIdx;
    let bestOffset = 0;

    if (elevationPref === 'hilly') {
      const wantPeak = wpIdx % 2 === 1;
      let bestEle = wantPeak ? -Infinity : Infinity;
      for (let k = 0; k < stencilPerIdx; k++) {
        const ele = elevations[base + k];
        if ((wantPeak && ele > bestEle) || (!wantPeak && ele < bestEle)) {
          bestEle = ele;
          bestOffset = k;
        }
      }
    } else {
      let bestDiff = Infinity;
      for (let k = 0; k < stencilPerIdx; k++) {
        const diff = Math.abs(elevations[base + k] - refEle);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestOffset = k;
        }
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

  let radiusKm = Math.max(1.5, config.targetDistKm / (5.878 * 1.28));
  const { bearings, startEle } = await selectTerrainBearings(config, weather, radiusKm);

  const buildLoopWaypoints = async (
    theta: number,
    clockwise: boolean,
    rad: number
  ): Promise<Waypoint[]> => {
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
          rad,
          config.elevationPref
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
    const settled = await Promise.allSettled(
      candidateWps.map((wps) =>
        routeFromWaypoints(wps, config.bikeType, isDampOrCold, pois, routeName)
      )
    );

    const successes: { idx: number; route: GeneratedRoute; wps: Waypoint[] }[] = [];
    settled.forEach((res, idx) => {
      if (res.status === 'fulfilled') {
        successes.push({ idx, route: res.value, wps: candidateWps[idx] });
      }
    });

    if (successes.length === 0) {
      const firstErr = settled.find((s) => s.status === 'rejected');
      throw firstErr?.status === 'rejected' ? firstErr.reason : new Error('Routing failed.');
    }

    successes.sort((a, b) => {
      const aGain = a.route.ascentM / Math.max(a.route.distKm, 1);
      const bGain = b.route.ascentM / Math.max(b.route.distKm, 1);
      return config.elevationPref === 'hilly' ? bGain - aGain : aGain - bGain;
    });

    winningBearing = bearings[successes[0].idx];
    waypoints = successes[0].wps;
    route = successes[0].route;
  } else {
    waypoints = await buildLoopWaypoints(winningBearing.theta, winningBearing.clockwise, radiusKm);
    route = await routeFromWaypoints(waypoints, config.bikeType, isDampOrCold, pois, routeName);
  }

  let snap = snapWaypointsOutOfSpurs(waypoints, route.coords, route.cumDistKm);
  const estCleanKm = Math.max(2.0, route.distKm - snap.removedKm);
  const ratio = config.targetDistKm / estCleanKm;

  if (ratio < 0.90 || ratio > 1.10) {
    radiusKm = Math.max(1.5, radiusKm * Math.pow(ratio, 0.9));
    waypoints = await buildLoopWaypoints(winningBearing.theta, winningBearing.clockwise, radiusKm);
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
