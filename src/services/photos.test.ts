import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SurfaceCategory, Waypoint } from '../types';
import {
  clearPhotoCache,
  distanceToRoutePolylineM,
  fetchRoutePhotos,
  isGoodLandscapeDimensions,
  isNonCyclingSubject,
  isValidPhotoUrl,
  scoreCyclingScenicText,
  selectPhotoSampleSpots,
} from './photos';

function buildLinearRoute(
  totalKm: number,
  numPts = 100
): {
  coords: [number, number, number][];
  cumDistKm: number[];
} {
  const coords: [number, number, number][] = [];
  const cumDistKm: number[] = [];
  for (let i = 0; i < numPts; i++) {
    const frac = i / (numPts - 1);
    coords.push([9.18 + frac * 0.2, 48.86 + frac * 0.2, 290]);
    cumDistKm.push(frac * totalKm);
  }
  return { coords, cumDistKm };
}

describe('isValidPhotoUrl & dimension filters', () => {
  it('filters out SVG icons, heraldry, and DOP orthophotos while keeping JPEG/WebP photos', () => {
    expect(isValidPhotoUrl('https://example.org/photo.jpg')).toBe(true);
    expect(isValidPhotoUrl('https://panoramax.openstreetmap.fr/thumb.webp?v=1')).toBe(true);
    expect(isValidPhotoUrl('https://upload.wikimedia.org/Wappen_Kornwestheim.png')).toBe(false);
    expect(isValidPhotoUrl('https://upload.wikimedia.org/City.svg.png')).toBe(false);
    expect(isValidPhotoUrl('https://example.org/flag_of_bw.png')).toBe(false);
    expect(isValidPhotoUrl('https://upload.wikimedia.org/LGL-BW_dop20_516.png')).toBe(false);
    expect(isValidPhotoUrl('')).toBe(false);
  });

  it('keeps landscape framing and rejects square aerials, vertical facades, and slivers', () => {
    expect(isGoodLandscapeDimensions(1600, 1000)).toBe(true);
    expect(isGoodLandscapeDimensions(5000, 5000)).toBe(false);
    expect(isGoodLandscapeDimensions(1000, 1600)).toBe(false);
    expect(isGoodLandscapeDimensions(6000, 800)).toBe(false);
    expect(isGoodLandscapeDimensions(undefined, undefined)).toBe(true);
  });
});

describe('distanceToRoutePolylineM', () => {
  it('projects points onto route segments rather than only discrete vertices', () => {
    const coords: [number, number, number][] = [
      [9.18, 48.86, 290],
      [9.22, 48.86, 290],
    ];
    const cumDistKm = [0, 2.93];
    const proj = distanceToRoutePolylineM(48.86, 9.2, coords, cumDistKm);
    expect(proj.distM).toBeLessThan(2);
    expect(proj.routeKm).toBeCloseTo(1.465, 1);

    const offProj = distanceToRoutePolylineM(48.865, 9.2, coords, cumDistKm);
    expect(offProj.distM).toBeGreaterThan(500);
  });
});

describe('cycling & nature subject classification', () => {
  it('blocks train stations, civic/urban buildings, sports, and orthophotos', () => {
    expect(isNonCyclingSubject('Bahnhof Kornwestheim')).toBe(true);
    expect(isNonCyclingSubject('Stadtbahnhaltestelle Brückenstraße')).toBe(true);
    expect(isNonCyclingSubject('S-Bahn-Station Favoritepark')).toBe(true);
    expect(isNonCyclingSubject('Amtsgericht Ludwigsburg')).toBe(true);
    expect(isNonCyclingSubject('LGL-BW - DOP - 516000')).toBe(true);
    expect(isNonCyclingSubject('Handball TVB Stuttgart - Eulen Ludwigshafen')).toBe(true);
    expect(isNonCyclingSubject('Marbach am Neckar, Strohgasse 33')).toBe(true);
    expect(isNonCyclingSubject('Solitudeallee 2011')).toBe(false);
  });

  it('scores cycling roads and scenic nature views positively while ignoring bare panoramio uploads', () => {
    expect(scoreCyclingScenicText('Neckarradweg bei Remseck')).toBeGreaterThanOrEqual(10);
    expect(scoreCyclingScenicText('Solitudeallee')).toBeGreaterThan(0);
    expect(scoreCyclingScenicText('Glemssträßchen')).toBeGreaterThan(0);
    expect(scoreCyclingScenicText('Rotwildpark bei Stuttgart')).toBeGreaterThan(0);
    expect(scoreCyclingScenicText('Bärensee im Wald')).toBeGreaterThan(0);
    expect(scoreCyclingScenicText('Weinberg Panorama am Neckar')).toBeGreaterThan(0);
    expect(scoreCyclingScenicText('Marbach - panoramio')).toBe(0);
    expect(scoreCyclingScenicText('Ludwigsburg - panoramio')).toBe(0);
    expect(scoreCyclingScenicText('Leonberg - panoramio')).toBe(0);
  });
});

describe('selectPhotoSampleSpots', () => {
  it('enforces max 5 spots and at most 1 spot per 10 km across route lengths', () => {
    const wps: Waypoint[] = [
      { id: 'wp-start', lat: 48.86, lon: 9.18, label: 'Start' },
      { id: 'wp-end', lat: 49.06, lon: 9.38, label: 'End' },
    ];

    const r8 = buildLinearRoute(8);
    expect(selectPhotoSampleSpots(r8.coords, r8.cumDistKm, wps)).toHaveLength(1);

    const r15 = buildLinearRoute(15);
    expect(selectPhotoSampleSpots(r15.coords, r15.cumDistKm, wps)).toHaveLength(1);

    const r25 = buildLinearRoute(25);
    const spots25 = selectPhotoSampleSpots(r25.coords, r25.cumDistKm, wps);
    expect(spots25).toHaveLength(2);
    expect(spots25[1].routeKm - spots25[0].routeKm).toBeGreaterThanOrEqual(10);

    const r35 = buildLinearRoute(35);
    const spots35 = selectPhotoSampleSpots(r35.coords, r35.cumDistKm, wps);
    expect(spots35).toHaveLength(3);
    expect(spots35[1].routeKm - spots35[0].routeKm).toBeGreaterThanOrEqual(10);
    expect(spots35[2].routeKm - spots35[1].routeKm).toBeGreaterThanOrEqual(10);

    const r55 = buildLinearRoute(55);
    expect(selectPhotoSampleSpots(r55.coords, r55.cumDistKm, wps)).toHaveLength(5);

    const r110 = buildLinearRoute(110);
    const spots110 = selectPhotoSampleSpots(r110.coords, r110.cumDistKm, wps);
    expect(spots110).toHaveLength(5);
    for (let i = 1; i < spots110.length; i++) {
      expect(spots110[i].routeKm - spots110[i - 1].routeKm).toBeGreaterThanOrEqual(10);
    }
  });
});

describe('fetchRoutePhotos', () => {
  beforeEach(() => {
    clearPhotoCache();
  });

  it('prefers strictly on-path Panoramax views (<= 40m) and rejects off-route shots', async () => {
    const { coords, cumDistKm } = buildLinearRoute(14);
    const surfaces: SurfaceCategory[] = coords.map(() => 'asphalt');
    const wps: Waypoint[] = [
      { id: 'wp-start', lat: 48.86, lon: 9.18, label: 'Start' },
      { id: 'wp-end', lat: 49.06, lon: 9.38, label: 'End' },
    ];

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (url.includes('api.panoramax.xyz')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                features: [
                  {
                    id: 'off-route-px',
                    // ~220 m perpendicular off the diagonal route
                    geometry: { coordinates: [9.284, 48.958] },
                    assets: {
                      thumb: { href: 'https://panoramax.openstreetmap.fr/offroute.jpg' },
                    },
                  },
                  {
                    id: 'on-route-px',
                    // directly on the route polyline
                    geometry: { coordinates: [9.28, 48.96] },
                    assets: {
                      thumb: { href: 'https://panoramax.openstreetmap.fr/thumb1.jpg' },
                      sd: { href: 'https://panoramax.openstreetmap.fr/sd1.jpg' },
                    },
                    providers: [{ name: 'CyclistCam' }],
                    properties: {
                      datetime: '2026-05-01T10:00:00Z',
                      'pers:interior_orientation': { field_of_view: 75 },
                    },
                  },
                ],
              }),
              { status: 200 }
            )
          );
        }
        return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
      })
    );

    const photos = await fetchRoutePhotos(coords, cumDistKm, wps, undefined, surfaces);
    expect(photos).toHaveLength(1);
    expect(photos[0].source).toBe('panoramax');
    expect(photos[0].title).toContain('Smooth Asphalt Path');
    expect(photos[0].categoryLabel).toBe('On-Path Cycling View');
    expect(photos[0].distanceFromRouteM).toBe(0);
    expect(photos[0].thumbUrl).toBe('https://panoramax.openstreetmap.fr/thumb1.jpg');
  });

  it('rejects train stations, courts, DOP orthophotos, and off-route Wikimedia items while selecting scenic cycling/nature spots', async () => {
    const { coords, cumDistKm } = buildLinearRoute(14);
    const wps: Waypoint[] = [
      { id: 'wp-start', lat: 48.86, lon: 9.18, label: 'Start' },
      { id: 'wp-end', lat: 49.06, lon: 9.38, label: 'End' },
    ];

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (url.includes('api.panoramax.xyz')) {
          return Promise.resolve(new Response(JSON.stringify({ features: [] }), { status: 200 }));
        }
        if (url.includes('commons.wikimedia.org')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                query: {
                  pages: {
                    1: {
                      pageid: 1,
                      title: 'File:Bahnhof Kornwestheim.jpg',
                      imageinfo: [
                        {
                          thumburl: 'https://upload.wikimedia.org/bahnhof.jpg',
                          width: 1200,
                          height: 800,
                        },
                      ],
                      coordinates: [{ lat: 48.96, lon: 9.28 }],
                    },
                    2: {
                      pageid: 2,
                      title: 'File:LGL-BW - DOP - 516000.png',
                      imageinfo: [
                        {
                          thumburl: 'https://upload.wikimedia.org/dop.png',
                          width: 5000,
                          height: 5000,
                        },
                      ],
                      coordinates: [{ lat: 48.96, lon: 9.28 }],
                    },
                    3: {
                      pageid: 3,
                      title: 'File:Neckarradweg Weinbergview.jpg',
                      imageinfo: [
                        {
                          thumburl: 'https://upload.wikimedia.org/far_away.jpg',
                          width: 1200,
                          height: 800,
                        },
                      ],
                      // > 120m off the route polyline
                      coordinates: [{ lat: 48.965, lon: 9.275 }],
                    },
                    4: {
                      pageid: 4,
                      title: 'File:Neckarradweg_Wald_Allee.jpg',
                      imageinfo: [
                        {
                          thumburl: 'https://upload.wikimedia.org/neckarradweg.jpg',
                          url: 'https://upload.wikimedia.org/neckarradweg_full.jpg',
                          width: 1600,
                          height: 900,
                        },
                      ],
                      coordinates: [{ lat: 48.96, lon: 9.28 }],
                    },
                  },
                },
              }),
              { status: 200 }
            )
          );
        }
        if (url.includes('de.wikipedia.org')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                query: {
                  pages: {
                    10: {
                      pageid: 10,
                      title: 'Amtsgericht Ludwigsburg',
                      thumbnail: {
                        source: 'https://upload.wikimedia.org/court.jpg',
                        width: 640,
                        height: 400,
                      },
                      coordinates: [{ lat: 48.96, lon: 9.28 }],
                    },
                  },
                },
              }),
              { status: 200 }
            )
          );
        }
        return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
      })
    );

    const photos = await fetchRoutePhotos(coords, cumDistKm, wps);
    expect(photos).toHaveLength(1);
    expect(photos[0].source).toBe('commons');
    expect(photos[0].title).toBe('Neckarradweg Wald Allee');
    expect(photos[0].categoryLabel).toBe('Cycling & Nature');
    expect(photos[0].distanceFromRouteM).toBe(0);
    expect(photos[0].thumbUrl).toBe('https://upload.wikimedia.org/neckarradweg.jpg');
  });

  it('falls back to scenic Wikipedia spots only when on-path Commons returns nothing and rejects train stations', async () => {
    const { coords, cumDistKm } = buildLinearRoute(14);
    const wps: Waypoint[] = [
      { id: 'wp-start', lat: 48.86, lon: 9.18, label: 'Start' },
      { id: 'wp-end', lat: 49.06, lon: 9.38, label: 'End' },
    ];

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (url.includes('api.panoramax.xyz')) {
          return Promise.resolve(new Response(JSON.stringify({ features: [] }), { status: 200 }));
        }
        if (url.includes('commons.wikimedia.org')) {
          return Promise.resolve(new Response(JSON.stringify({ query: { pages: {} } }), { status: 200 }));
        }
        if (url.includes('de.wikipedia.org')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                query: {
                  pages: {
                    1: {
                      pageid: 1,
                      title: 'Bahnhof Ludwigsburg',
                      description: 'Bahnhof in Deutschland',
                      thumbnail: { source: 'https://upload.wikimedia.org/bahnhof_wp.jpg' },
                      coordinates: [{ lat: 48.96, lon: 9.28 }],
                    },
                    2: {
                      pageid: 2,
                      title: 'Schloss Solitude',
                      description: 'Schloss und Waldlandschaft',
                      fullurl: 'https://de.wikipedia.org/wiki/Schloss_Solitude',
                      thumbnail: { source: 'https://upload.wikimedia.org/solitude.jpg' },
                      coordinates: [{ lat: 48.96, lon: 9.28 }],
                    },
                  },
                },
              }),
              { status: 200 }
            )
          );
        }
        return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
      })
    );

    const photos = await fetchRoutePhotos(coords, cumDistKm, wps);
    expect(photos).toHaveLength(1);
    expect(photos[0].source).toBe('wikipedia');
    expect(photos[0].title).toBe('Schloss Solitude');
    expect(photos[0].categoryLabel).toBe('Scenic Nature Spot');
  });

  it('returns empty array cleanly when all photo APIs fail', async () => {
    const { coords, cumDistKm } = buildLinearRoute(25);
    const wps: Waypoint[] = [
      { id: 'wp-start', lat: 48.86, lon: 9.18, label: 'Start' },
      { id: 'wp-end', lat: 49.06, lon: 9.38, label: 'End' },
    ];
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network error')));
    const photos = await fetchRoutePhotos(coords, cumDistKm, wps);
    expect(photos).toEqual([]);
  });
});
