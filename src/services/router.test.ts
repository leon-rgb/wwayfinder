import { describe, expect, it, vi } from 'vitest';
import type { RouteRequestConfig, Waypoint, WeatherData } from '../types';
import {
  buildBrouterTerrainParams,
  buildGpx,
  buildTcx,
  buildUrbanSoftNogos,
  generateSmartRoute,
  routeFromWaypoints,
  selectBrouterProfile,
  selectFallbackBrouterProfile,
  trimResidualBacktracks,
} from './router';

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

  it('retries automatically on thread-priority-watchdog and falls back to nogo-free URL on final attempt', async () => {
    let attempt = 0;
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      attempt++;
      // Fail first 3 attempts with exact brouter.de watchdog error, succeed on 4th (nogo-free fallback)
      if (attempt < 4) {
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
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(String(fetchMock.mock.calls[0][0])).toContain('&nogos=');
    expect(String(fetchMock.mock.calls[3][0])).not.toContain('&nogos=');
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

  it('returns a clear user-friendly error when brouter.de stays overloaded across all retries', async () => {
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
      /temporarily busy \(BRouter load limit\)/i
    );
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});
