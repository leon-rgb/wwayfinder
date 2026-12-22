import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RouteRequestConfig, Waypoint, WeatherData } from '../types';
import {
  buildBrouterSafetyParams,
  buildBrouterTerrainParams,
  buildGpx,
  buildTcx,
  buildUrbanSoftNogos,
  computeFlatSideOffsetFactor,
  DEFAULT_BROUTER_URL,
  fetchBrouterWithRetry,
  generateSmartRoute,
  getBrouterBaseUrl,
  getBrouterCooldownStatus,
  isBrouterError,
  MAX_SMART_ROUTE_BROUTER_CALLS,
  MAX_SMART_ROUTE_HTTP_REQUESTS,
  repairMisplacedRoadViaPoints,
  resetBrouterCooldown,
  routeFromWaypoints,
  selectBrouterProfile,
  selectFallbackBrouterProfile,
  setBrouterBaseUrlOverride,
  snapWaypointsOutOfSpurs,
  trimResidualBacktracks,
} from './router';
import { resolveBrouterUrl } from '../../scripts/benchmark-routes';

describe('selectBrouterProfile & buildBrouterTerrainParams', () => {
  it('maps each bike type to the expected BRouter profile and fallback profile', () => {
    expect(selectBrouterProfile('race', false)).toBe('fastbike-lowtraffic');
    expect(selectBrouterProfile('asphalt_tour', true)).toBe('fastbike-verylowtraffic');
    expect(selectBrouterProfile('gravel', false)).toBe('gravel');
    expect(selectBrouterProfile('mtb', false)).toBe('mtb');

    expect(selectFallbackBrouterProfile('race')).toBe('fastbike');
    expect(selectFallbackBrouterProfile('asphalt_tour')).toBe('fastbike-lowtraffic');
    expect(selectFallbackBrouterProfile('gravel')).toBe('mtb');
    expect(selectFallbackBrouterProfile('mtb')).toBeNull();
  });

  it('applies BRouter elevation cost overrides for flat and hilly modes except built-in gravel profile', () => {
    expect(buildBrouterTerrainParams('race', 'flat')).toContain('profile:uphillcost=450');
    expect(buildBrouterTerrainParams('asphalt_tour', 'flat')).toContain('profile:downhillcost=180');
    expect(buildBrouterTerrainParams('mtb', 'hilly')).toBe(
      '&profile:uphillcost=0&profile:downhillcost=0'
    );
    expect(buildBrouterTerrainParams('race', 'rolling')).toBe('');
    expect(buildBrouterTerrainParams('gravel', 'flat')).toBe('');
    expect(buildBrouterTerrainParams('gravel', 'hilly')).toBe('');
    expect(buildBrouterTerrainParams('gravel', 'flat', 'mtb')).toContain('profile:uphillcost=450');
  });
});

describe('buildGpx and buildTcx', () => {
  const sampleCoords: [number, number, number][] = [
    [9.1812346, 48.8612346, 295.44],
    [9.1912346, 48.8712346, 310.12],
  ];

  it('generates valid GPX 1.1 XML with escaped names and formatted coordinates', () => {
    const gpx = buildGpx(sampleCoords, 'Tour <W&W>');
    expect(gpx).toContain('<gpx version="1.1"');
    expect(gpx).toContain('<name>Tour &lt;W&amp;W&gt;</name>');
    expect(gpx).toContain('<trkpt lat="48.861235" lon="9.181235"><ele>295.4</ele></trkpt>');
    expect(gpx).toContain('<trkpt lat="48.871235" lon="9.191235"><ele>310.1</ele></trkpt>');
  });

  it('generates valid TCX v2 XML with 15-char course name and cumulative distances', () => {
    const tcx = buildTcx(sampleCoords, [0, 1.456], 'WWayfinder & Co Long Name');
    expect(tcx).toContain('<TrainingCenterDatabase');
    expect(tcx).toContain('<Name>WWayfinder &amp; Co</Name>');
    expect(tcx).toContain('<DistanceMeters>1456</DistanceMeters>');
  });
});

describe('trimResidualBacktracks', () => {
  function buildTrackWithSpur(): {
    coords: [number, number, number][];
    surfaces: ('asphalt' | 'gravel')[];
    cumDistKm: number[];
    spurTip: { lat: number; lon: number };
  } {
    const coords: [number, number, number][] = [];
    const stepLon = 0.001; // ~73 m at lat 48.86
    for (let k = 0; k < 14; k++) {
      coords.push([9.18 + k * stepLon, 48.86, 280]);
    }
    // Out-and-back spur (~440 m total detour returning within 11 m of index 13)
    const baseLon = 9.18 + 13 * stepLon;
    coords.push([baseLon, 48.861, 282]);
    coords.push([baseLon, 48.862, 284]);
    const spurTip = { lat: 48.862, lon: baseLon };
    coords.push([baseLon + 0.0001, 48.861, 282]);
    coords.push([baseLon + 0.00015, 48.86005, 280]);
    for (let k = 14; k < 28; k++) {
      coords.push([9.18 + k * stepLon, 48.86, 280]);
    }

    const cumDistKm: number[] = [0];
    for (let i = 1; i < coords.length; i++) {
      const dx = (coords[i][0] - coords[i - 1][0]) * 73.2;
      const dy = (coords[i][1] - coords[i - 1][1]) * 111.3;
      cumDistKm.push(cumDistKm[i - 1] + Math.hypot(dx, dy));
    }
    const surfaces = coords.map(() => 'asphalt' as const);
    return { coords, surfaces, cumDistKm, spurTip };
  }

  it('removes an unprotected short out-and-back spur', () => {
    const { coords, surfaces, cumDistKm } = buildTrackWithSpur();
    const wps: Waypoint[] = [
      { id: 'wp-start', lat: 48.86, lon: 9.18, label: 'Start' },
      { id: 'wp-end', lat: 48.86, lon: 9.207, label: 'End' },
    ];

    const res = trimResidualBacktracks(coords, surfaces, cumDistKm, wps);
    expect(res.trimmed).toBe(true);
    expect(res.coords.length).toBeLessThan(coords.length);
  });

  it('preserves a spur when a user-selected stop sits inside it', () => {
    const { coords, surfaces, cumDistKm, spurTip } = buildTrackWithSpur();
    const wps: Waypoint[] = [
      { id: 'wp-start', lat: 48.86, lon: 9.18, label: 'Start' },
      { id: 'wp-stop-water-1', lat: spurTip.lat, lon: spurTip.lon, label: 'Water Tap', isPoi: true },
      { id: 'wp-end', lat: 48.86, lon: 9.207, label: 'End' },
    ];

    const res = trimResidualBacktracks(coords, surfaces, cumDistKm, wps);
    expect(res.trimmed).toBe(false);
    expect(res.coords.length).toBe(coords.length);
  });
});

describe('routeFromWaypoints and generateSmartRoute', () => {
  beforeEach(() => {
    resetBrouterCooldown();
    setBrouterBaseUrlOverride(null);
  });

  afterEach(() => {
    resetBrouterCooldown();
    setBrouterBaseUrlOverride(null);
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  function makeMockBrouterResponse(lengthMeters = 35000, gravelMeters = 15000) {
    const asphaltMeters = Math.max(0, lengthMeters - gravelMeters);
    const rows = [
      ['Longitude', 'Latitude', 'Distance', 'WayTags'],
      ['9200000', '48870000', String(asphaltMeters), 'highway=cycleway surface=asphalt'],
    ];
    if (gravelMeters > 0) {
      rows.push(['9220000', '48880000', String(gravelMeters), 'highway=track surface=gravel']);
    }
    return new Response(
      JSON.stringify({
        features: [
          {
            geometry: {
              coordinates: [
                [9.18, 48.86, 280],
                [9.20, 48.87, 305],
                [9.22, 48.88, 290],
                [9.18, 48.86, 280],
              ],
            },
            properties: {
              'track-length': String(lengthMeters),
              'filtered ascend': '240',
              'total-time': '5400',
              messages: rows,
            },
          },
        ],
      }),
      { status: 200 }
    );
  }

  it('requires at least two waypoints', async () => {
    await expect(
      routeFromWaypoints([{ id: 'only', lat: 48.86, lon: 9.18, label: 'Start' }], 'race', false)
    ).rejects.toThrow('At least 2 waypoints are required.');
  });

  it('parses BRouter GeoJSON route, surface breakdown, elevation, and exports', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(makeMockBrouterResponse(35000)));
    const wps: Waypoint[] = [
      { id: 'wp-start', lat: 48.86, lon: 9.18, label: 'Start' },
      { id: 'wp-end', lat: 48.88, lon: 9.22, label: 'End' },
    ];

    const route = await routeFromWaypoints(wps, 'race', false);
    expect(route.distKm).toBe(35);
    expect(route.ascentM).toBe(240);
    expect(route.descentM).toBe(25);
    expect(route.estMinutes).toBe(90);
    expect(route.surfaces.asphalt).toBe(20000);
    expect(route.surfaces.gravel).toBe(15000);
    expect(route.gpx).toContain('<trkpt');
    expect(route.tcx).toContain('<Course>');
  });

  it('builds point-to-point route directly from start and end', async () => {
    const fetchMock = vi.fn().mockResolvedValue(makeMockBrouterResponse(18500, 0));
    vi.stubGlobal('fetch', fetchMock);

    const cfg: RouteRequestConfig = {
      mode: 'point_to_point',
      start: { lat: 48.86, lon: 9.18, label: 'Kornwestheim' },
      end: { lat: 48.89, lon: 9.20, label: 'Ludwigsburg' },
      targetDistKm: 20,
      elevationPref: 'flat',
      bikeType: 'asphalt_tour',
      weatherMode: 'auto',
      includePois: false,
      windAware: false,
    };

    const route = await generateSmartRoute(cfg, null, []);
    expect(route.waypoints).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const calledUrl = String(fetchMock.mock.calls[0][0]);
    expect(calledUrl).toContain('profile=fastbike-verylowtraffic');
    expect(calledUrl).toContain('profile:uphillcost=450');
  });

  it('builds a 6-waypoint Pentagon-on-Perimeter roundtrip loop with wind-aware bearing', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(makeMockBrouterResponse(35000)));
    vi.stubGlobal('fetch', fetchMock);

    const weather: WeatherData = {
      tempC: 14,
      windKmh: 22,
      windDirDeg: 270,
      windDirLabel: 'W',
      tailwindDirLabel: 'E',
      precipMm: 0,
      recentRainMm: 0,
      weatherCode: 0,
      summary: 'Clear',
      advice: 'Breezy',
      isDampOrCold: false,
    };

    const cfg: RouteRequestConfig = {
      mode: 'roundtrip',
      start: { lat: 48.86, lon: 9.18, label: 'Kornwestheim' },
      targetDistKm: 35,
      elevationPref: 'rolling',
      bikeType: 'race',
      weatherMode: 'auto',
      includePois: true,
      windAware: true,
    };

    const route = await generateSmartRoute(cfg, weather, []);
    expect(route.waypoints).toHaveLength(6);
    expect(route.waypoints[0].id).toBe('wp-start');
    expect(route.waypoints[5].id).toBe('wp-end');
    // Headwind out (~West -> lower lon)
    expect(route.waypoints[1].lon).toBeLessThan(cfg.start.lon + 0.05);
  });

  function makeCandidateRouteResponse(lengthMeters: number, ascentM: number) {
    return new Response(
      JSON.stringify({
        features: [
          {
            geometry: {
              coordinates: [
                [9.18, 48.86, 280],
                [9.19, 48.87, 280 + ascentM],
                [9.18, 48.86, 280],
              ],
            },
            properties: {
              'track-length': String(lengthMeters),
              'filtered ascend': String(ascentM),
              'total-time': '5400',
              messages: [
                ['Longitude', 'Latitude', 'Distance', 'WayTags'],
                ['9190000', '48870000', String(lengthMeters), 'highway=secondary surface=asphalt'],
              ],
            },
          },
        ],
      }),
      { status: 200 }
    );
  }

  it('selects hilliest candidate route for hilly mode even when windAware is true', async () => {
    let brouterCall = 0;
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('api.open-meteo.com/v1/elevation')) {
        const latParam = new URL(url).searchParams.get('latitude') || '';
        const count = latParam.split(',').length;
        // Make bearing indices 6..7 (~180..210 deg S/SW) much higher than flat valleys
        const elevations = Array.from({ length: count }, (_, idx) => {
          if (count === 49 && idx >= 1 + 6 * 4 && idx <= 4 + 7 * 4) return 495;
          return 290 + (idx % 5) * 20;
        });
        return Promise.resolve(new Response(JSON.stringify({ elevation: elevations }), { status: 200 }));
      }
      brouterCall++;
      // Candidate 2 gives significantly hillier ascent out of 3 candidates
      const asc = brouterCall === 2 ? 610 : 260;
      return Promise.resolve(makeCandidateRouteResponse(35000, asc));
    });
    vi.stubGlobal('fetch', fetchMock);

    const weather: WeatherData = {
      tempC: 12,
      windKmh: 20,
      windDirDeg: 45, // Flat NE wind direction should not override hilly preference
      windDirLabel: 'NE',
      tailwindDirLabel: 'SW',
      precipMm: 0,
      recentRainMm: 0,
      weatherCode: 0,
      summary: 'Clear',
      advice: 'Breezy',
      isDampOrCold: false,
    };

    const route = await generateSmartRoute(
      {
        mode: 'roundtrip',
        start: { lat: 48.8612, lon: 9.1855, label: 'Kornwestheim' },
        targetDistKm: 35,
        elevationPref: 'hilly',
        bikeType: 'race',
        weatherMode: 'auto',
        includePois: true,
        windAware: true,
      },
      weather,
      []
    );

    expect(route.ascentM).toBe(610);
    expect(route.waypoints).toHaveLength(6);
    expect(
      fetchMock.mock.calls.some(([u]) => String(u).includes('profile:uphillcost=0&profile:downhillcost=0'))
    ).toBe(true);
  });

  it('selects flattest candidate route for flat mode, passes uphillcost=450, and skips hill POIs', async () => {
    let brouterCall = 0;
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('api.open-meteo.com/v1/elevation')) {
        const latParam = new URL(url).searchParams.get('latitude') || '';
        const count = latParam.split(',').length;
        const elevations = Array.from({ length: count }, (_, idx) => {
          // Make NW/NNW bearings (~300/330 deg, idx 41..48) very flat around 295m
          if (count === 49 && idx >= 41) return 295;
          return idx === 0 ? 295 : 300 + (idx % 3) * 45;
        });
        return Promise.resolve(new Response(JSON.stringify({ elevation: elevations }), { status: 200 }));
      }
      brouterCall++;
      const asc = brouterCall === 2 ? 185 : 390;
      return Promise.resolve(makeCandidateRouteResponse(35000, asc));
    });
    vi.stubGlobal('fetch', fetchMock);

    const route = await generateSmartRoute(
      {
        mode: 'roundtrip',
        start: { lat: 48.8612, lon: 9.1855, label: 'Kornwestheim' },
        targetDistKm: 35,
        elevationPref: 'flat',
        bikeType: 'race',
        weatherMode: 'auto',
        includePois: true,
        windAware: false,
      },
      null,
      [{ id: 'poi-peak', lat: 48.9102, lon: 9.1388, name: 'Steep Peak', category: 'peak' }]
    );

    expect(route.ascentM).toBe(185);
    expect(route.waypoints.some((w) => w.label.includes('Solitude Climb'))).toBe(false);
    expect(route.waypoints.some((w) => w.label.includes('Steep Peak'))).toBe(false);
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('profile:uphillcost=450'))).toBe(true);
  });

  it('falls back gracefully when elevation DEM API fails', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('api.open-meteo.com/v1/elevation')) {
        return Promise.resolve(new Response('error', { status: 503 }));
      }
      return Promise.resolve(makeCandidateRouteResponse(35000, 480));
    });
    vi.stubGlobal('fetch', fetchMock);

    const route = await generateSmartRoute(
      {
        mode: 'roundtrip',
        start: { lat: 48.8612, lon: 9.1855, label: 'Kornwestheim' },
        targetDistKm: 35,
        elevationPref: 'hilly',
        bikeType: 'race',
        weatherMode: 'auto',
        includePois: false,
        windAware: false,
      },
      null,
      []
    );

    expect(route.distKm).toBe(35);
    expect(route.ascentM).toBe(480);
  });

  it('automatically falls back to fastbike when a race route exceeds 2.5% gravel', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      const isFallback = url.includes('profile=fastbike&');
      const messages = isFallback
        ? [
            ['Longitude', 'Latitude', 'Elevation', 'Distance', 'WayTags'],
            ['9.18', '48.86', '295', '35000', 'highway=secondary surface=asphalt'],
          ]
        : [
            ['Longitude', 'Latitude', 'Elevation', 'Distance', 'WayTags'],
            ['9.18', '48.86', '295', '31850', 'highway=secondary surface=asphalt'],
            ['9.19', '48.87', '300', '3150', 'highway=track surface=gravel'],
          ];
      return Promise.resolve(
        new Response(
          JSON.stringify({
            features: [
              {
                properties: {
                  'track-length': '35000',
                  'filtered ascend': '220',
                  'total-time': '4800',
                  messages,
                },
                geometry: {
                  coordinates: [
                    [9.18, 48.86, 295],
                    [9.19, 48.87, 300],
                    [9.18, 48.86, 295],
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const route = await generateSmartRoute(
      {
        mode: 'roundtrip',
        start: { lat: 48.8612, lon: 9.1855, label: 'Kornwestheim' },
        targetDistKm: 35,
        elevationPref: 'rolling',
        bikeType: 'race',
        weatherMode: 'auto',
        includePois: false,
        windAware: false,
      },
      null,
      []
    );

    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('profile=fastbike-lowtraffic'))).toBe(
      true
    );
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('profile=fastbike&'))).toBe(true);
    expect(route.quality?.passed).toBe(true);
    expect(route.quality?.metrics.gravelPct).toBe(0);
    expect(route.quality?.metrics.asphaltPct).toBe(100);
  });

  it('generates soft urban nogos only when avoidCities is enabled and skips user custom stops', () => {
    const wps: Waypoint[] = [
      { id: 'wp-start', lat: 48.8612, lon: 9.1855, label: 'Kornwestheim' },
      { id: 'wp-end', lat: 48.9425, lon: 9.2485, label: 'Marbach' },
    ];
    expect(buildUrbanSoftNogos(wps, false)).toBe('');
    const nogos = buildUrbanSoftNogos(wps, true);
    expect(nogos).toContain('&nogos=');
    // Ludwigsburg center should be included as a soft nogo
    expect(nogos).toContain('9.1918,48.8973');

    // If user explicitly places a custom stop in Ludwigsburg center, skip Ludwigsburg nogo
    const withCustomStop: Waypoint[] = [
      wps[0],
      { id: 'wp-custom-1', lat: 48.8973, lon: 9.1918, label: 'Ludwigsburg Café' },
      wps[1],
    ];
    const filteredNogos = buildUrbanSoftNogos(withCustomStop, true);
    expect(filteredNogos).not.toContain('9.1918,48.8973');
  });

  it('prefers the scenic countryside candidate with fewer traffic lights when avoidCities is true', async () => {
    let callNum = 0;
    const fetchMock = vi.fn().mockImplementation(() => {
      callNum++;
      // Candidate 2 is open countryside (0 signals), Candidates 1 & 3 are city commuter streets
      const isScenic = callNum === 2;
      const messages = isScenic
        ? [
            ['Longitude', 'Latitude', 'Elevation', 'Distance', 'WayTags', 'NodeTags'],
            ['9.18', '48.86', '295', '35000', 'highway=unclassified surface=asphalt route_bicycle_rcn=yes', ''],
          ]
        : [
            ['Longitude', 'Latitude', 'Elevation', 'Distance', 'WayTags', 'NodeTags'],
            ['9.18', '48.86', '295', '25000', 'highway=residential surface=asphalt maxspeed=30', 'highway=traffic_signals'],
            ['9.19', '48.87', '300', '10000', 'highway=primary surface=asphalt estimated_traffic_class=6', 'highway=traffic_signals'],
          ];
      return Promise.resolve(
        new Response(
          JSON.stringify({
            features: [
              {
                properties: {
                  'track-length': '35000',
                  'filtered ascend': '220',
                  'total-time': '4800',
                  messages,
                },
                geometry: {
                  coordinates: [
                    [9.18, 48.86, 295],
                    [9.22, 48.92, 305],
                    [9.18, 48.86, 295],
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const route = await generateSmartRoute(
      {
        mode: 'roundtrip',
        start: { lat: 48.8612, lon: 9.1855, label: 'Kornwestheim' },
        targetDistKm: 35,
        elevationPref: 'rolling',
        bikeType: 'race',
        weatherMode: 'auto',
        includePois: false,
        windAware: false,
        avoidCities: true,
      },
      null,
      []
    );

    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('&nogos='))).toBe(true);
    expect(route.quality?.civilization?.trafficSignals).toBe(0);
    expect(route.quality?.civilization?.scenicScore).toBeGreaterThanOrEqual(90);
  });

  it('retries once on thread-priority-watchdog and falls back to nogo-free URL on retry attempt', async () => {
    let attempt = 0;
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      attempt++;
      // Fail 1st attempt with exact brouter.de watchdog error, succeed on 2nd (nogo-free fallback)
      if (attempt < 2) {
        return Promise.resolve(
          new Response('operation killed by thread-priority-watchdog after 0 seconds', {
            status: 400,
          })
        );
      }
      expect(url).not.toContain('&nogos=');
      return Promise.resolve(makeMockBrouterResponse(35000, 0));
    });
    vi.stubGlobal('fetch', fetchMock);

    const wps: Waypoint[] = [
      { id: 'wp-start', lat: 48.8612, lon: 9.1855, label: 'Kornwestheim' },
      { id: 'wp-end', lat: 48.9425, lon: 9.2485, label: 'Marbach' },
    ];
    const route = await routeFromWaypoints(wps, 'race', false, [], 'Test', 'rolling', undefined, true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).toContain('&nogos=');
    expect(String(fetchMock.mock.calls[1][0])).not.toContain('&nogos=');
    expect(route.distKm).toBe(35);
  });

  it('serializes concurrent routeFromWaypoints calls so brouter.de never sees overlapping requests', async () => {
    let inFlight = 0;
    let maxInFlight = 0;

    const fetchMock = vi.fn().mockImplementation(async () => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 15));
      inFlight--;
      return makeMockBrouterResponse(20000, 0);
    });
    vi.stubGlobal('fetch', fetchMock);

    const wps: Waypoint[] = [
      { id: 'wp-start', lat: 48.8612, lon: 9.1855, label: 'Kornwestheim' },
      { id: 'wp-end', lat: 48.9425, lon: 9.2485, label: 'Marbach' },
    ];

    const results = await Promise.all([
      routeFromWaypoints(wps, 'race', false),
      routeFromWaypoints(wps, 'race', false),
      routeFromWaypoints(wps, 'race', false),
    ]);

    expect(results).toHaveLength(3);
    expect(maxInFlight).toBe(1);
  });

  it('fails fast after at most 1 retry with cooldown when brouter.de stays overloaded', async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response('operation killed by thread-priority-watchdog after 0 seconds', {
          status: 400,
        })
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const wps: Waypoint[] = [
      { id: 'wp-start', lat: 48.8612, lon: 9.1855, label: 'Kornwestheim' },
      { id: 'wp-end', lat: 48.9425, lon: 9.2485, label: 'Marbach' },
    ];

    await expect(routeFromWaypoints(wps, 'race', false)).rejects.toThrow(
      /rate limit \/ load limit reached/i
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(getBrouterCooldownStatus().active).toBe(true);
    expect(getBrouterCooldownStatus().kind).toBe('rate_limit');
  });

  it('aborts immediately with 0 retries + 60s cooldown on HTTP 403 and stops subsequent sectors', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('api.open-meteo.com/v1/elevation')) {
        const count = (new URL(url).searchParams.get('latitude') || '').split(',').length;
        return Promise.resolve(
          new Response(JSON.stringify({ elevation: new Array(count).fill(300) }), { status: 200 })
        );
      }
      return Promise.resolve(new Response('Forbidden - retry later', { status: 403 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    let caught: unknown = null;
    try {
      await generateSmartRoute(
        {
          mode: 'roundtrip',
          start: { lat: 48.8612, lon: 9.1855, label: 'Kornwestheim' },
          targetDistKm: 40,
          elevationPref: 'hilly',
          bikeType: 'race',
          weatherMode: 'sunny_dry',
          includePois: false,
          windAware: false,
          avoidCities: true,
        },
        null,
        []
      );
    } catch (err) {
      caught = err;
    }

    expect(isBrouterError(caught)).toBe(true);
    if (isBrouterError(caught)) {
      expect(caught.kind).toBe('forbidden');
      expect(caught.status).toBe(403);
      expect(caught.message).toMatch(/HTTP 403/i);
      expect(caught.message).not.toMatch(/in a few seconds/i);
    }

    // Exactly 1 BRouter HTTP request (0 retries, no Sector #2/#3 hammering)
    const brouterReqs = fetchMock.mock.calls.filter(([u]) => String(u).includes('brouter'));
    expect(brouterReqs).toHaveLength(1);
    expect(getBrouterCooldownStatus().active).toBe(true);
    expect(getBrouterCooldownStatus().kind).toBe('forbidden');

    // Immediate subsequent call is blocked locally without hitting fetch
    await expect(
      fetchBrouterWithRetry('https://brouter.de/brouter?lonlats=9.1,48.8|9.2,48.9')
    ).rejects.toThrow(/cooldown after HTTP 403/i);
    expect(
      fetchMock.mock.calls.filter(([u]) => String(u).includes('brouter'))
    ).toHaveLength(1);
  });

  it('limits HTTP 429 to max 1 retry + cooldown, HTTP 503 to max 2 retries, and network errors to max 1 retry', async () => {
    const mock429 = vi
      .fn()
      .mockImplementation(() => Promise.resolve(new Response('Too Many Requests', { status: 429 })));
    vi.stubGlobal('fetch', mock429);
    await expect(fetchBrouterWithRetry('https://brouter.de/brouter?test=429')).rejects.toThrow(
      /rate limit/i
    );
    expect(mock429).toHaveBeenCalledTimes(2);
    expect(getBrouterCooldownStatus().kind).toBe('rate_limit');

    resetBrouterCooldown();
    const mock503 = vi
      .fn()
      .mockImplementation(() => Promise.resolve(new Response('Service Unavailable', { status: 503 })));
    vi.stubGlobal('fetch', mock503);
    await expect(fetchBrouterWithRetry('https://brouter.de/brouter?test=503')).rejects.toThrow(
      /temporarily unavailable \(HTTP 503\)/i
    );
    expect(mock503).toHaveBeenCalledTimes(3);

    resetBrouterCooldown();
    const mockNet = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', mockNet);
    await expect(fetchBrouterWithRetry('https://brouter.de/brouter?test=net')).rejects.toThrow(
      /Network error or timeout/i
    );
    expect(mockNet).toHaveBeenCalledTimes(2);
  });

  it('enforces hard total HTTP request budget (<= 10 requests including retries) in generateSmartRoute', async () => {
    let brouterHttpCount = 0;
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('api.open-meteo.com/v1/elevation')) {
        const count = (new URL(url).searchParams.get('latitude') || '').split(',').length;
        return Promise.resolve(
          new Response(JSON.stringify({ elevation: new Array(count).fill(300) }), { status: 200 })
        );
      }
      brouterHttpCount++;
      return Promise.resolve(new Response('Service Unavailable', { status: 503 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      generateSmartRoute(
        {
          mode: 'roundtrip',
          start: { lat: 48.8612, lon: 9.1855, label: 'Kornwestheim' },
          targetDistKm: 40,
          elevationPref: 'hilly',
          bikeType: 'race',
          weatherMode: 'sunny_dry',
          includePois: false,
          windAware: false,
          avoidCities: true,
        },
        null,
        []
      )
    ).rejects.toThrow(/HTTP 503/i);

    expect(brouterHttpCount).toBeLessThanOrEqual(MAX_SMART_ROUTE_HTTP_REQUESTS);
    expect(brouterHttpCount).toBeGreaterThan(0);
  });

  it('supports configurable BRouter endpoint via VITE_BROUTER_URL and runtime override', async () => {
    expect(getBrouterBaseUrl()).toBe(DEFAULT_BROUTER_URL);

    vi.stubEnv('VITE_BROUTER_URL', 'http://localhost:17777/brouter/');
    expect(getBrouterBaseUrl()).toBe('http://localhost:17777/brouter');

    const fetchMock = vi.fn().mockResolvedValue(makeMockBrouterResponse(20000, 0));
    vi.stubGlobal('fetch', fetchMock);
    const wps: Waypoint[] = [
      { id: 'wp-start', lat: 48.86, lon: 9.18, label: 'Start' },
      { id: 'wp-end', lat: 48.89, lon: 9.21, label: 'End' },
    ];
    await routeFromWaypoints(wps, 'race', false);
    expect(String(fetchMock.mock.calls[0][0])).toMatch(
      /^http:\/\/localhost:17777\/brouter\?lonlats=/
    );

    // Explicit runtime override takes precedence over env var
    setBrouterBaseUrlOverride('http://127.0.0.1:17777/brouter/');
    expect(getBrouterBaseUrl()).toBe('http://127.0.0.1:17777/brouter');
  });

  it('damps flat loop sideOffset proportionally to lateral DEM relief', () => {
    expect(computeFlatSideOffsetFactor(0)).toBe(0.8);
    expect(computeFlatSideOffsetFactor(45)).toBe(0.8);
    expect(computeFlatSideOffsetFactor(100)).toBe(0.61);
    expect(computeFlatSideOffsetFactor(140)).toBe(0.48);
    expect(computeFlatSideOffsetFactor(200)).toBe(0.41);
    expect(computeFlatSideOffsetFactor(260)).toBe(0.34);
    expect(computeFlatSideOffsetFactor(500)).toBe(0.34);
  });

  it('resolves --brouter-url CLI flag and BROUTER_URL env var in benchmark script', () => {
    expect(resolveBrouterUrl([], {})).toBeNull();
    expect(resolveBrouterUrl([], { BROUTER_URL: 'http://localhost:17777/brouter/' })).toBe(
      'http://localhost:17777/brouter'
    );
    expect(
      resolveBrouterUrl(
        ['--city=stuttgart', '--brouter-url=http://127.0.0.1:17777/brouter/'],
        { BROUTER_URL: 'http://localhost:17777/brouter' }
      )
    ).toBe('http://127.0.0.1:17777/brouter');
    expect(
      resolveBrouterUrl(['--brouter-url', 'http://localhost:17777/brouter'], {})
    ).toBe('http://localhost:17777/brouter');
  });

  it('never collapses an elongated flat valley loop onto the start point in snapWaypointsOutOfSpurs', () => {
    // Outbound 5 km north along a valley road and 5 km south back along the exact same road (10 km total)
    const coords: [number, number, number][] = [];
    const cumDistKm: number[] = [];
    for (let i = 0; i <= 50; i++) {
      coords.push([9.25, 48.86 + i * 0.0009, 205]);
      cumDistKm.push(i * 0.1);
    }
    for (let i = 1; i <= 50; i++) {
      coords.push([9.25005, 48.905 - i * 0.0009, 205]);
      cumDistKm.push(5.0 + i * 0.1);
    }
    const wps: Waypoint[] = [
      { id: 'wp-start', lat: 48.86, lon: 9.25, label: 'Start' },
      { id: 'wp-1', lat: 48.882, lon: 9.25, label: 'Via Point 1' },
      { id: 'wp-2', lat: 48.905, lon: 9.25, label: 'Via Point 2' },
      { id: 'wp-3', lat: 48.882, lon: 9.25005, label: 'Via Point 3' },
      { id: 'wp-end', lat: 48.86, lon: 9.25, label: 'Finish' },
    ];

    const res = snapWaypointsOutOfSpurs(wps, coords, cumDistKm);
    expect(res.waypoints).toHaveLength(5);
    // Midpoint turnaround must stay ~5 km north, NOT collapse onto start (48.86)
    expect(res.waypoints[2].lat).toBeGreaterThan(48.90);
  });

  it('prunes a redundant geometric via point that causes a river-bridge-and-back bulge detour', () => {
    // Main river path goes north along lon=9.25; around lat=48.88 it crosses east to lon=9.258 (~600 m),
    // rides 200 m north, and crosses right back to lon=9.25 (~1.4 km bulge for ~200 m forward progress)
    const coords: [number, number, number][] = [];
    const cumDistKm: number[] = [];
    const pushPt = (lon: number, lat: number) => {
      if (coords.length === 0) {
        coords.push([lon, lat, 205]);
        cumDistKm.push(0);
        return;
      }
      const prev = coords[coords.length - 1];
      const dLat = (lat - prev[1]) * 111.32;
      const dLon = (lon - prev[0]) * 111.32 * Math.cos((lat * Math.PI) / 180);
      const step = Math.hypot(dLat, dLon);
      coords.push([lon, lat, 205]);
      cumDistKm.push(cumDistKm[cumDistKm.length - 1] + step);
    };

    // 3 km north on west bank
    for (let i = 0; i <= 30; i++) pushPt(9.25, 48.86 + i * 0.0009);
    // Bridge east 600 m -> north 200 m -> bridge west 600 m (1.4 km bulge)
    for (let i = 1; i <= 6; i++) pushPt(9.25 + i * 0.0014, 48.887);
    for (let i = 1; i <= 2; i++) pushPt(9.2584, 48.887 + i * 0.0009);
    for (let i = 1; i <= 6; i++) pushPt(9.2584 - i * 0.0014, 48.8888);
    // Continue 4 km north on west bank, then loop back
    for (let i = 1; i <= 40; i++) pushPt(9.25, 48.8888 + i * 0.0009);
    for (let i = 1; i <= 30; i++) pushPt(9.25 - i * 0.002, 48.9248 - i * 0.0021);

    const wps: Waypoint[] = [
      { id: 'wp-start', lat: 48.86, lon: 9.25, label: 'Start' },
      { id: 'wp-1', lat: 48.872, lon: 9.25, label: 'Via Point 1' },
      { id: 'wp-2', lat: 48.8879, lon: 9.2584, label: 'Via Point 2' }, // Offending far-bank pin!
      { id: 'wp-3', lat: 48.918, lon: 9.25, label: 'Via Point 3' },
      { id: 'wp-4', lat: 48.895, lon: 9.21, label: 'Via Point 4' },
      { id: 'wp-end', lat: 48.86, lon: 9.25, label: 'Finish' },
    ];

    const res = snapWaypointsOutOfSpurs(wps, coords, cumDistKm);
    expect(res.changed).toBe(true);
    expect(res.waypoints.some((w) => w.id === 'wp-2')).toBe(false);
    expect(res.waypoints).toHaveLength(5);
  });

  it('converges onto a 30km target across calibration passes instead of returning 58km or 10km', async () => {
    let call = 0;
    const fetchMock = vi.fn().mockImplementation(() => {
      call++;
      // Initial route is wildly too long (58 km); Pass 1 scales to 39 km; Pass 2 converges to 30.4 km
      const lenM = call === 1 ? 58000 : call === 2 ? 39000 : 30400;
      return Promise.resolve(makeMockBrouterResponse(lenM, 0));
    });
    vi.stubGlobal('fetch', fetchMock);

    const route = await generateSmartRoute(
      {
        mode: 'roundtrip',
        start: { lat: 48.8612, lon: 9.1855, label: 'Kornwestheim' },
        targetDistKm: 30,
        elevationPref: 'rolling',
        bikeType: 'race',
        weatherMode: 'auto',
        includePois: true,
        windAware: false,
        avoidCities: false,
      },
      null,
      []
    );

    expect(route.distKm).toBeGreaterThanOrEqual(26);
    expect(route.distKm).toBeLessThanOrEqual(34);
  });

  it('aborts routeFromWaypoints immediately when AbortSignal is aborted without retrying', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const preAborted = new AbortController();
    preAborted.abort();

    const wps: Waypoint[] = [
      { id: 'wp-start', lat: 48.86, lon: 9.18, label: 'Start' },
      { id: 'wp-end', lat: 48.9, lon: 9.22, label: 'End' },
    ];

    await expect(
      routeFromWaypoints(wps, 'gravel', false, [], 'Ride', 'rolling', undefined, false, preAborted.signal)
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock).not.toHaveBeenCalled();

    const inFlightController = new AbortController();
    fetchMock.mockImplementationOnce((_url: string, init?: RequestInit) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'));
        });
        inFlightController.abort();
      });
    });

    const promise = routeFromWaypoints(
      wps,
      'mtb',
      false,
      [],
      'Ride',
      'hilly',
      undefined,
      false,
      inFlightController.signal
    );

    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('builds verified BRouter safety params conservatively for supported profiles only', () => {
    expect(buildBrouterSafetyParams('race', 'fastbike-lowtraffic', false, true)).toBe(
      '&profile:avoid_unsafe=1'
    );
    expect(buildBrouterSafetyParams('race', 'fastbike-lowtraffic', true, false)).toBe(
      '&profile:avoid_unsafe=1'
    );
    expect(buildBrouterSafetyParams('asphalt_tour', 'fastbike-verylowtraffic', false, false)).toBe(
      '&profile:avoid_unsafe=1'
    );
    expect(buildBrouterSafetyParams('race', 'fastbike-lowtraffic', false, false)).toBe('');
    expect(buildBrouterSafetyParams('race', 'fastbike', true, true)).toBe('');
    expect(buildBrouterSafetyParams('mtb', 'mtb', true, true)).toBe('');
  });

  it('never deletes or modifies manual waypoints and never collapses a loop below 5 total waypoints in snapWaypointsOutOfSpurs', () => {
    // Track with TWO separate side-bulges — one on a manual waypoint, one on a geometric waypoint
    const coords: [number, number, number][] = [];
    const cumDistKm: number[] = [];
    let acc = 0;
    const pushPt = (lon: number, lat: number) => {
      if (coords.length > 0) {
        const prev = coords[coords.length - 1];
        acc += Math.hypot((lon - prev[0]) * 73.2, (lat - prev[1]) * 111.3);
      }
      coords.push([lon, lat, 280]);
      cumDistKm.push(acc);
    };

    for (let i = 0; i <= 25; i++) pushPt(9.25, 48.86 + i * 0.001);
    // Bulge 1 around wp-custom-1
    for (let i = 1; i <= 6; i++) pushPt(9.25 + i * 0.0015, 48.885);
    for (let i = 1; i <= 2; i++) pushPt(9.259, 48.885 + i * 0.001);
    for (let i = 1; i <= 6; i++) pushPt(9.259 - i * 0.0015, 48.887);
    for (let i = 1; i <= 20; i++) pushPt(9.25, 48.887 + i * 0.001);
    // Bulge 2 around geometric wp-2
    for (let i = 1; i <= 6; i++) pushPt(9.25 + i * 0.0015, 48.907);
    for (let i = 1; i <= 2; i++) pushPt(9.259, 48.907 + i * 0.001);
    for (let i = 1; i <= 6; i++) pushPt(9.259 - i * 0.0015, 48.909);
    for (let i = 1; i <= 25; i++) pushPt(9.25, 48.909 + i * 0.001);

    const wps: Waypoint[] = [
      { id: 'wp-start', lat: 48.86, lon: 9.25, label: 'Start' },
      { id: 'wp-custom-1', lat: 48.886, lon: 9.259, label: 'Manual Pin' },
      { id: 'wp-2', lat: 48.908, lon: 9.259, label: 'Via Point 2' },
      { id: 'wp-3', lat: 48.934, lon: 9.25, label: 'Via Point 3' },
      { id: 'wp-end', lat: 48.86, lon: 9.25, label: 'Finish' },
    ];

    const res = snapWaypointsOutOfSpurs(wps, coords, cumDistKm);
    // Manual pin is 100% preserved untouched
    const manual = res.waypoints.find((w) => w.id === 'wp-custom-1');
    expect(manual).toEqual(wps[1]);
    // Loop NEVER collapses below 5 total waypoints
    expect(res.waypoints.length).toBeGreaterThanOrEqual(5);
  });

  it('repairs misplaced offroad auto-generated via points for race bikes while protecting manual waypoints', () => {
    const coords: [number, number, number][] = [];
    const surfaces: ('asphalt' | 'gravel')[] = [];
    const cumDistKm: number[] = [];
    for (let i = 0; i <= 40; i++) {
      coords.push([9.18 + i * 0.0015, 48.86 + Math.sin(i / 10) * 0.015, 300]);
      cumDistKm.push(i * 0.15);
      // Local gravel patch around indices 18..22 (auto via-point landed on dirt)
      surfaces.push(i >= 18 && i <= 22 ? 'gravel' : 'asphalt');
    }

    const autoWps: Waypoint[] = [
      { id: 'wp-start', lat: coords[0][1], lon: coords[0][0], label: 'Start' },
      { id: 'wp-1', lat: coords[20][1], lon: coords[20][0], label: 'Via Point 1' },
      { id: 'wp-2', lat: coords[32][1], lon: coords[32][0], label: 'Via Point 2' },
      { id: 'wp-end', lat: coords[40][1], lon: coords[40][0], label: 'Finish' },
    ];

    const repaired = repairMisplacedRoadViaPoints(autoWps, coords, surfaces, cumDistKm, 'race');
    expect(repaired.changed).toBe(true);
    expect(repaired.waypoints[1].lat).not.toBe(autoWps[1].lat);

    // Does NOT modify manual waypoints
    const manualWps = autoWps.map((w) =>
      w.id === 'wp-1' ? { ...w, id: 'wp-custom-user-dirt' } : w
    );
    const untouchedManual = repairMisplacedRoadViaPoints(
      manualWps,
      coords,
      surfaces,
      cumDistKm,
      'race'
    );
    expect(untouchedManual.changed).toBe(false);

    // Does NOT alter gravel bike routes
    const untouchedGravel = repairMisplacedRoadViaPoints(
      autoWps,
      coords,
      surfaces,
      cumDistKm,
      'gravel'
    );
    expect(untouchedGravel.changed).toBe(false);
  });

  it('uses a 5-via-point Hexagon (7 waypoints) for >= 70 km routes, respects disableRegionalAnchors, and enforces hard BRouter call cap', async () => {
    let brouterCalls = 0;
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('api.open-meteo.com/v1/elevation')) {
        const count = (new URL(url).searchParams.get('latitude') || '').split(',').length;
        return Promise.resolve(
          new Response(JSON.stringify({ elevation: new Array(count).fill(300) }), { status: 200 })
        );
      }
      brouterCalls++;
      // Deliberately return off-target, failing gravel route to stress-test the hard call cap
      return Promise.resolve(makeMockBrouterResponse(52000, 12000));
    });
    vi.stubGlobal('fetch', fetchMock);

    const route = await generateSmartRoute(
      {
        mode: 'roundtrip',
        start: { lat: 48.8612, lon: 9.1855, label: 'Kornwestheim' },
        targetDistKm: 80,
        elevationPref: 'hilly',
        bikeType: 'race',
        weatherMode: 'sunny_dry',
        includePois: true,
        windAware: false,
        avoidCities: true,
        disableRegionalAnchors: true,
      },
      null,
      []
    );

    // 5 via points + Start + End = 7 waypoints
    expect(route.waypoints).toHaveLength(7);
    // No DE regional anchors used when disableRegionalAnchors is true
    expect(route.waypoints.some((w) => w.id.includes('anchor-'))).toBe(false);
    // Hard BRouter call cap strictly enforced
    expect(brouterCalls).toBeLessThanOrEqual(MAX_SMART_ROUTE_BROUTER_CALLS);
  });
});
