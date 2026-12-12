import { describe, expect, it, vi } from 'vitest';
import { reverseGeocode, searchAddress } from './geocoder';

describe('searchAddress', () => {
  it('returns empty list for blank queries without fetching', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await searchAddress('   ')).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('parses Photon results cleanly', async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            features: [
              {
                geometry: { coordinates: [9.185, 48.861] },
                properties: {
                  street: 'Stuttgarter Str.',
                  housenumber: '58',
                  city: 'Kornwestheim',
                  country: 'Germany',
                },
              },
            ],
          }),
          { status: 200 }
        )
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const results = await searchAddress('Stuttgarter Str 58 Kornwestheim');
    expect(results).toEqual([
      {
        lat: 48.861,
        lon: 9.185,
        label: 'Stuttgarter Str. 58, Kornwestheim, Germany',
      },
    ]);
    expect(String(fetchMock.mock.calls[0][0])).not.toContain('&lat=');

    await searchAddress('Schloss Solitude', { lat: 48.8612, lon: 9.1855 });
    expect(String(fetchMock.mock.calls[1][0])).toContain('&lat=48.8612&lon=9.1855');
  });

  it('falls back to Nominatim when Photon returns an error', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('Photon offline'))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              lat: '48.8973',
              lon: '9.1916',
              display_name: 'Ludwigsburg, Germany',
            },
          ]),
          { status: 200 }
        )
      );
    vi.stubGlobal('fetch', fetchMock);

    const results = await searchAddress('Ludwigsburg');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(results).toEqual([
      {
        lat: 48.8973,
        lon: 9.1916,
        label: 'Ludwigsburg, Germany',
      },
    ]);
  });
});

describe('reverseGeocode', () => {
  it('returns formatted place label from Photon', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            features: [
              {
                properties: {
                  street: 'Bahnhofplatz',
                  city: 'Kornwestheim',
                },
              },
            ],
          }),
          { status: 200 }
        )
      )
    );

    expect(await reverseGeocode(48.8612, 9.1855)).toBe('Bahnhofplatz, Kornwestheim');
  });

  it('falls back to formatted coordinates when reverse geocoding fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    expect(await reverseGeocode(48.86123, 9.18554)).toBe('48.8612, 9.1855');
  });
});
