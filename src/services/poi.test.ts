import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Waypoint } from '../types';
import { clearStopCache, findTopStopsAlongRoute, isStopInWaypoints } from './poi';

const ROUTE_COORDS: [number, number, number][] = Array.from({ length: 12 }, (_, i) => [
  9.18 + i * 0.005,
  48.86 + i * 0.003,
  290,
]);

const WAYPOINTS: Waypoint[] = [
  { id: 'wp-start', lat: 48.86, lon: 9.18, label: 'Start' },
  { id: 'wp-end', lat: 48.893, lon: 9.235, label: 'End' },
];

describe('findTopStopsAlongRoute', () => {
  beforeEach(() => {
    clearStopCache();
  });

  it('returns empty array when route has fewer than 2 coordinates', async () => {
    const res = await findTopStopsAlongRoute([[9.18, 48.86, 280]], WAYPOINTS, 'water');
    expect(res).toEqual([]);
  });

  it('prefers major supermarkets over closer small corner shops', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            elements: [
              {
                id: 101,
                lat: 48.875,
                lon: 9.205,
                tags: { name: 'Mini Markt' },
              },
              {
                id: 102,
                lat: 48.879,
                lon: 9.210,
                tags: { name: 'REWE Center' },
              },
            ],
          }),
          { status: 200 }
        )
      )
    );

    const stops = await findTopStopsAlongRoute(ROUTE_COORDS, WAYPOINTS, 'supermarket', 5);
    expect(stops.length).toBe(2);
    expect(stops[0].poi.name).toBe('REWE Center');
  });

  it('fails over across Overpass mirrors when the first mirror fails', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            elements: [
              {
                id: 201,
                lat: 48.876,
                lon: 9.206,
                tags: { name: 'Trinkwasserbrunnen' },
              },
            ],
          }),
          { status: 200 }
        )
      );
    vi.stubGlobal('fetch', fetchMock);

    const stops = await findTopStopsAlongRoute(ROUTE_COORDS, WAYPOINTS, 'water', 5);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(stops).toHaveLength(1);
    expect(stops[0].poi.name).toBe('Trinkwasserbrunnen');
  });

  it('falls back to Nominatim when all Overpass mirrors fail', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('nominatim.openstreetmap.org')) {
        return Promise.resolve(
          new Response(
            JSON.stringify([
              {
                osm_id: 301,
                type: 'bakery',
                lat: '48.8755',
                lon: '9.2065',
                name: 'Bäckerei Binder',
                display_name: 'Bäckerei Binder, Ludwigsburg, Germany',
              },
            ]),
            { status: 200 }
          )
        );
      }
      return Promise.resolve(new Response('gateway timeout', { status: 504 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    const stops = await findTopStopsAlongRoute(ROUTE_COORDS, WAYPOINTS, 'bakery', 5);
    expect(stops).toHaveLength(1);
    expect(stops[0].poi.name).toBe('Bäckerei Binder');
  });

  it('throws friendly error when both Overpass and Nominatim fail', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(findTopStopsAlongRoute(ROUTE_COORDS, WAYPOINTS, 'water', 5)).rejects.toThrow(
      'Stop search servers are temporarily unreachable'
    );
  });

  it('filters out stops already close to existing waypoints and deduplicates nearby hits', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            elements: [
              { id: 1, lat: 48.86, lon: 9.18, tags: { name: 'Start Tap' } }, // on start wp
              { id: 2, lat: 48.875, lon: 9.205, tags: { name: 'Mid Tap A' } },
              { id: 3, lat: 48.8752, lon: 9.2052, tags: { name: 'Mid Tap B' } }, // duplicate < 180m
            ],
          }),
          { status: 200 }
        )
      )
    );

    const stops = await findTopStopsAlongRoute(ROUTE_COORDS, WAYPOINTS, 'water', 5);
    expect(stops).toHaveLength(1);
    expect(stops[0].poi.name).toBe('Mid Tap A');
  });

  it('populates routeKm, distanceFromRouteM, openingHours, cafe subcategory, and detects existing waypoints', async () => {
    const cumDistKm = ROUTE_COORDS.map((_, i) => i * 2.0);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            elements: [
              {
                id: 501,
                lat: 48.875,
                lon: 9.205,
                tags: {
                  name: 'Café Sonnenschein',
                  amenity: 'cafe',
                  opening_hours: 'Mo-Su 08:00-18:00',
                },
              },
              {
                id: 502,
                lat: 48.884,
                lon: 9.22,
                tags: {
                  name: 'Holzofenbäckerei',
                  shop: 'bakery',
                },
              },
            ],
          }),
          { status: 200 }
        )
      )
    );

    const stops = await findTopStopsAlongRoute(ROUTE_COORDS, WAYPOINTS, 'bakery', 5, cumDistKm);
    expect(stops).toHaveLength(2);

    const cafe = stops.find((s) => s.poi.id === '501')!;
    const bakery = stops.find((s) => s.poi.id === '502')!;
    expect(cafe.category).toBe('bakery');
    expect(cafe.poi.category).toBe('cafe');
    expect(cafe.openingHours).toBe('Mo-Su 08:00-18:00');
    expect(cafe.routeKm).toBeGreaterThan(0);
    expect(cafe.distanceFromRouteM).toBeGreaterThanOrEqual(0);

    expect(bakery.poi.category).toBe('bakery');
    expect(isStopInWaypoints(cafe, WAYPOINTS)).toBe(false);
    expect(
      isStopInWaypoints(cafe, [
        ...WAYPOINTS,
        { id: 'wp-stop-501-123', lat: cafe.poi.lat, lon: cafe.poi.lon, label: cafe.poi.name },
      ])
    ).toBe(true);
  });
});
