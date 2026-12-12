import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SurfaceCategory, Waypoint } from '../types';
import {
  clearPhotoCache,
  distanceToRoutePolylineM,
  fetchRoutePhotos,
  isGoodLandscapeDimensions,
  isNonCyclingSubject,
  isValidPhotoUrl,
  isVisibleLandmarkText,
  KM_PER_PHOTO,
  MAX_ROUTE_PHOTOS,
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

  it('keeps landscape photos and portrait towers while rejecting giant square DOP tiles and slivers', () => {
    expect(isGoodLandscapeDimensions(1600, 1000)).toBe(true);
    expect(isGoodLandscapeDimensions(5000, 5000)).toBe(false);
    expect(isGoodLandscapeDimensions(1000, 1600, false)).toBe(false);
    expect(isGoodLandscapeDimensions(1000, 1300, true)).toBe(true);
    expect(isGoodLandscapeDimensions(640, 1345, true)).toBe(false);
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
  it('blocks train stations, libraries, prisons, car shots, street signs, hospitals, and orthophotos while allowing scenic landmarks', () => {
    expect(isNonCyclingSubject('Bahnhof Kornwestheim', 'Bahnhof in Deutschland')).toBe(true);
    expect(isNonCyclingSubject('Bahnhof Asperg', 'Bahnhof in Deutschland')).toBe(true);
    expect(isNonCyclingSubject('Stadtbahnhaltestelle Brückenstraße')).toBe(true);
    expect(isNonCyclingSubject('S-Bahn-Station Favoritepark')).toBe(true);
    expect(isNonCyclingSubject('Amtsgericht Ludwigsburg')).toBe(true);
    expect(isNonCyclingSubject('LGL-BW - DOP - 516000')).toBe(true);
    expect(isNonCyclingSubject('Handball TVB Stuttgart - Eulen Ludwigshafen')).toBe(true);
    expect(isNonCyclingSubject('Marbach am Neckar, Strohgasse 33')).toBe(true);
    expect(isNonCyclingSubject('Asperg', 'Stadt in Deutschland')).toBe(true);
    expect(isNonCyclingSubject('Justizvollzugskrankenhaus Hohenasperg', 'Krankenhaus zur Versorgung')).toBe(true);
    expect(isNonCyclingSubject('Stadtbibliothek Freiberg am Neckar')).toBe(true);
    expect(isNonCyclingSubject('JVA Stuttgart Stammheim 2')).toBe(true);
    expect(isNonCyclingSubject('Mastschild 28042013 1')).toBe(true);
    expect(isNonCyclingSubject('MG HS PHEV IMG 5522')).toBe(true);

    // Scenic castles, fortresses & historic fountains stay allowed even when descriptions mention Stadtteil/Landkreis
    expect(isNonCyclingSubject('Festung Hohenasperg', 'Festung und Gefängnis in Baden-Württemberg')).toBe(false);
    expect(isNonCyclingSubject('Schloss Remseck', 'Schloss im Stadtteil Neckarrems im Landkreis Ludwigsburg')).toBe(false);
    expect(isNonCyclingSubject('Staustufe Aldingen', 'Schleuse am Neckar mit Stauwehr')).toBe(false);
    expect(isNonCyclingSubject('Wettebrunnen Markgröningen Web')).toBe(false);
    expect(isNonCyclingSubject('Solitudeallee 2011')).toBe(false);
  });

  it('scores cycling roads, castles, fortresses, streams, and nature positively while ignoring bare panoramio town uploads', () => {
    expect(scoreCyclingScenicText('Neckarradweg bei Remseck')).toBeGreaterThanOrEqual(10);
    expect(scoreCyclingScenicText('Metter (Fluss)')).toBeGreaterThan(0);
    expect(scoreCyclingScenicText('Festung Hohenasperg')).toBeGreaterThan(0);
    expect(scoreCyclingScenicText('Schloss Remseck')).toBeGreaterThan(0);
    expect(scoreCyclingScenicText('Solitudeallee')).toBeGreaterThan(0);
    expect(scoreCyclingScenicText('Glemssträßchen')).toBeGreaterThan(0);
    expect(scoreCyclingScenicText('Rotwildpark bei Stuttgart')).toBeGreaterThan(0);
    expect(scoreCyclingScenicText('Bärensee im Wald')).toBeGreaterThan(0);
    expect(scoreCyclingScenicText('Weinberg Panorama am Neckar')).toBeGreaterThan(0);
    expect(isVisibleLandmarkText('Festung Hohenasperg')).toBe(true);
    expect(isVisibleLandmarkText('Schloss Solitude')).toBe(true);
    expect(scoreCyclingScenicText('Marbach - panoramio')).toBe(0);
    expect(scoreCyclingScenicText('Ludwigsburg - panoramio')).toBe(0);
    expect(scoreCyclingScenicText('Leonberg - panoramio')).toBe(0);
  });
});

describe('selectPhotoSampleSpots', () => {
  it('enforces max 10 spots and at most 1 spot per 5 km across route lengths', () => {
    expect(MAX_ROUTE_PHOTOS).toBe(10);
    expect(KM_PER_PHOTO).toBe(5);

    const wps: Waypoint[] = [
      { id: 'wp-start', lat: 48.86, lon: 9.18, label: 'Start' },
      { id: 'wp-end', lat: 49.06, lon: 9.38, label: 'End' },
    ];

    const r8 = buildLinearRoute(8);
    expect(selectPhotoSampleSpots(r8.coords, r8.cumDistKm, wps)).toHaveLength(1);

    const r15 = buildLinearRoute(15);
    const spots15 = selectPhotoSampleSpots(r15.coords, r15.cumDistKm, wps);
    expect(spots15).toHaveLength(3);
    for (let i = 1; i < spots15.length; i++) {
      expect(spots15[i].routeKm - spots15[i - 1].routeKm).toBeGreaterThanOrEqual(5);
    }

    const r25 = buildLinearRoute(25);
    const spots25 = selectPhotoSampleSpots(r25.coords, r25.cumDistKm, wps);
    expect(spots25).toHaveLength(5);
    for (let i = 1; i < spots25.length; i++) {
      expect(spots25[i].routeKm - spots25[i - 1].routeKm).toBeGreaterThanOrEqual(5);
    }

    const r35 = buildLinearRoute(35);
    const spots35 = selectPhotoSampleSpots(r35.coords, r35.cumDistKm, wps);
    expect(spots35).toHaveLength(7);
    for (let i = 1; i < spots35.length; i++) {
      expect(spots35[i].routeKm - spots35[i - 1].routeKm).toBeGreaterThanOrEqual(5);
    }

    const r55 = buildLinearRoute(55);
    const spots55 = selectPhotoSampleSpots(r55.coords, r55.cumDistKm, wps);
    expect(spots55).toHaveLength(10);
    for (let i = 1; i < spots55.length; i++) {
      expect(spots55[i].routeKm - spots55[i - 1].routeKm).toBeGreaterThanOrEqual(5);
    }

    const r110 = buildLinearRoute(110);
    const spots110 = selectPhotoSampleSpots(r110.coords, r110.cumDistKm, wps);
    expect(spots110).toHaveLength(10);
    for (let i = 1; i < spots110.length; i++) {
      expect(spots110[i].routeKm - spots110[i - 1].routeKm).toBeGreaterThanOrEqual(5);
    }
  });
});

describe('fetchRoutePhotos', () => {
  beforeEach(() => {
    clearPhotoCache();
  });

  it('prefers on-path Panoramax views (<= 60m) and rejects far off-route shots', async () => {
    const { coords, cumDistKm } = buildLinearRoute(8);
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

  it('shows visible nearby landmarks like Festung Hohenasperg while blocking Bahnhof Asperg and hospitals', async () => {
    const { coords, cumDistKm } = buildLinearRoute(8);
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
                      title: 'Bahnhof Asperg',
                      description: 'Bahnhof in Deutschland',
                      thumbnail: { source: 'https://upload.wikimedia.org/bahnhof_asperg.jpg', width: 640, height: 480 },
                      coordinates: [{ lat: 48.96, lon: 9.28 }],
                    },
                    2: {
                      pageid: 2,
                      title: 'Justizvollzugskrankenhaus Hohenasperg',
                      description: 'Krankenhaus zur ärztlichen Versorgung',
                      thumbnail: { source: 'https://upload.wikimedia.org/hospital.jpg', width: 640, height: 469 },
                      coordinates: [{ lat: 48.96, lon: 9.28 }],
                    },
                    3: {
                      pageid: 3,
                      title: 'Festung Hohenasperg',
                      description: 'Festung und Gefängnis in Baden-Württemberg',
                      fullurl: 'https://de.wikipedia.org/wiki/Festung_Hohenasperg',
                      thumbnail: { source: 'https://upload.wikimedia.org/hohenasperg.jpg', width: 640, height: 413 },
                      // ~550 m orthogonal off the diagonal route (visible from the bike path!)
                      coordinates: [{ lat: 48.9635, lon: 9.275 }],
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
    expect(photos[0].title).toBe('Festung Hohenasperg');
    expect(photos[0].categoryLabel).toBe('Visible Landmark Nearby');
    expect(photos[0].distanceFromRouteM).toBeGreaterThan(250);
    expect(photos[0].distanceFromRouteM).toBeLessThanOrEqual(750);
  });

  it('rejects train stations, DOP tiles, and unrelated Commons items while keeping scenic Commons views', async () => {
    const { coords, cumDistKm } = buildLinearRoute(8);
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
                        { thumburl: 'https://upload.wikimedia.org/bahnhof.jpg', width: 1200, height: 800 },
                      ],
                      coordinates: [{ lat: 48.96, lon: 9.28 }],
                    },
                    2: {
                      pageid: 2,
                      title: 'File:LGL-BW - DOP - 516000.png',
                      imageinfo: [
                        { thumburl: 'https://upload.wikimedia.org/dop.png', width: 5000, height: 5000 },
                      ],
                      coordinates: [{ lat: 48.96, lon: 9.28 }],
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
        return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
      })
    );

    const photos = await fetchRoutePhotos(coords, cumDistKm, wps);
    expect(photos).toHaveLength(1);
    expect(photos[0].source).toBe('commons');
    expect(photos[0].title).toBe('Neckarradweg Wald Allee');
    expect(photos[0].categoryLabel).toBe('Cycling & Nature');
  });

  it('collects up to 10 photos spaced >= 5 km apart mixing dense Panoramax views and scenic landmarks', async () => {
    const { coords, cumDistKm } = buildLinearRoute(60, 121);
    const wps: Waypoint[] = [
      { id: 'wp-start', lat: 48.86, lon: 9.18, label: 'Start' },
      { id: 'wp-end', lat: 49.06, lon: 9.38, label: 'End' },
    ];

    // Return 7 on-track Panoramax features + 4 scenic Wikipedia landmarks spread every 5+ km
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (url.includes('api.panoramax.xyz')) {
          const features = [0.05, 0.14, 0.23, 0.32, 0.42, 0.52, 0.62].map((frac, idx) => ({
            id: `px-${idx}`,
            geometry: { coordinates: [9.18 + frac * 0.2, 48.86 + frac * 0.2] },
            assets: { thumb: { href: `https://panoramax.openstreetmap.fr/p-${idx}.jpg` } },
          }));
          return Promise.resolve(new Response(JSON.stringify({ features }), { status: 200 }));
        }
        if (url.includes('de.wikipedia.org')) {
          const landmarks = [
            { pageid: 1, title: 'Schloss Solitude', frac: 0.72 },
            { pageid: 2, title: 'Bärensee', frac: 0.81 },
            { pageid: 3, title: 'Festung Hohenasperg', frac: 0.90 },
            { pageid: 4, title: 'Wunnenstein Gipfel', frac: 0.98 },
          ];
          const pages: Record<string, unknown> = {};
          for (const lm of landmarks) {
            pages[String(lm.pageid)] = {
              pageid: lm.pageid,
              title: lm.title,
              description: 'Sehenswürdigkeit',
              thumbnail: {
                source: `https://upload.wikimedia.org/${lm.pageid}.jpg`,
                width: 640,
                height: 420,
              },
              coordinates: [{ lat: 48.86 + lm.frac * 0.2, lon: 9.18 + lm.frac * 0.2 }],
            };
          }
          return Promise.resolve(new Response(JSON.stringify({ query: { pages } }), { status: 200 }));
        }
        return Promise.resolve(new Response(JSON.stringify({ query: { pages: {} } }), { status: 200 }));
      })
    );

    const photos = await fetchRoutePhotos(coords, cumDistKm, wps);
    expect(photos).toHaveLength(10);
    expect(photos.some((p) => p.source === 'panoramax')).toBe(true);
    expect(photos.some((p) => p.source === 'wikipedia')).toBe(true);
    for (let i = 1; i < photos.length; i++) {
      expect(photos[i].routeKm - photos[i - 1].routeKm).toBeGreaterThanOrEqual(5);
    }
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
