import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Waypoint } from '../types';
import {
  clearPhotoCache,
  fetchRoutePhotos,
  isValidPhotoUrl,
  selectPhotoSampleSpots,
} from './photos';

function buildLinearRoute(totalKm: number, numPts = 100): {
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

describe('isValidPhotoUrl', () => {
  it('filters out SVG icons and heraldry graphics while keeping JPEG/WebP photos', () => {
    expect(isValidPhotoUrl('https://example.org/photo.jpg')).toBe(true);
    expect(isValidPhotoUrl('https://panoramax.openstreetmap.fr/thumb.webp?v=1')).toBe(true);
    expect(isValidPhotoUrl('https://upload.wikimedia.org/Wappen_Kornwestheim.png')).toBe(false);
    expect(isValidPhotoUrl('https://upload.wikimedia.org/City.svg.png')).toBe(false);
    expect(isValidPhotoUrl('https://example.org/flag_of_bw.png')).toBe(false);
    expect(isValidPhotoUrl('')).toBe(false);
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

  it('fetches exact Panoramax path photos when available', async () => {
    const { coords, cumDistKm } = buildLinearRoute(14);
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
                    id: 'pic-1',
                    geometry: { coordinates: [9.28, 48.96] },
                    assets: {
                      thumb: { href: 'https://panoramax.openstreetmap.fr/thumb1.jpg' },
                      sd: { href: 'https://panoramax.openstreetmap.fr/sd1.jpg' },
                    },
                    providers: [{ name: 'CyclistCam' }],
                    properties: { datetime: '2026-05-01T10:00:00Z' },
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

    const photos = await fetchRoutePhotos(coords, cumDistKm, wps);
    expect(photos).toHaveLength(1);
    expect(photos[0].source).toBe('panoramax');
    expect(photos[0].thumbUrl).toBe('https://panoramax.openstreetmap.fr/thumb1.jpg');
    expect(photos[0].attribution).toContain('CyclistCam');
  });

  it('falls back to Wikipedia/Commons and ignores SVG images', async () => {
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
        if (url.includes('de.wikipedia.org')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                query: {
                  pages: {
                    1: {
                      pageid: 1,
                      title: 'Bad Coat',
                      thumbnail: { source: 'https://upload.wikimedia.org/Wappen_Test.svg.png' },
                      coordinates: [{ lat: 48.96, lon: 9.28 }],
                    },
                    2: {
                      pageid: 2,
                      title: 'Schloss Solitude',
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
    expect(photos[0].thumbUrl).toBe('https://upload.wikimedia.org/solitude.jpg');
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
