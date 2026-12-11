import { describe, expect, it, vi } from 'vitest';
import { degToCompass, fetchWeather } from './weather';

describe('degToCompass', () => {
  it('maps cardinal and intercardinal bearings correctly', () => {
    expect(degToCompass(0)).toBe('N');
    expect(degToCompass(45)).toBe('NE');
    expect(degToCompass(90)).toBe('E');
    expect(degToCompass(180)).toBe('S');
    expect(degToCompass(225)).toBe('SW');
    expect(degToCompass(270)).toBe('W');
    expect(degToCompass(315)).toBe('NW');
  });

  it('normalizes wrap-around and negative degrees', () => {
    expect(degToCompass(360)).toBe('N');
    expect(degToCompass(720)).toBe('N');
    expect(degToCompass(-90)).toBe('W');
    expect(degToCompass(-45)).toBe('NW');
  });
});

describe('fetchWeather', () => {
  it('flags cold and recently wet weather and gives plateau advice', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            current: {
              temperature_2m: 3.4,
              wind_speed_10m: 9,
              wind_direction_10m: 225,
              precipitation: 0,
              weather_code: 1,
            },
            daily: {
              precipitation_sum: [2.1, 0.8, 0],
            },
          }),
          { status: 200 }
        )
      )
    );

    const data = await fetchWeather(48.86, 9.18);
    expect(data.tempC).toBe(3.4);
    expect(data.windDirLabel).toBe('SW');
    expect(data.tailwindDirLabel).toBe('NE');
    expect(data.recentRainMm).toBe(2.9);
    expect(data.isDampOrCold).toBe(true);
    expect(data.summary).toContain('Partly Cloudy');
    expect(data.advice).toContain('sun-exposed open plateaus');
  });

  it('includes headwind/tailwind guidance when wind is >= 15 km/h', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            current: {
              temperature_2m: 16.0,
              wind_speed_10m: 22,
              wind_direction_10m: 270,
              precipitation: 0,
              weather_code: 0,
            },
            daily: {
              precipitation_sum: [0, 0, 0],
            },
          }),
          { status: 200 }
        )
      )
    );

    const data = await fetchWeather(48.86, 9.18);
    expect(data.isDampOrCold).toBe(false);
    expect(data.windDirLabel).toBe('W');
    expect(data.tailwindDirLabel).toBe('E');
    expect(data.advice).toContain('W headwind');
    expect(data.advice).toContain('E tailwind');
  });

  it('throws when weather service returns non-OK HTTP status', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('fail', { status: 503 })));
    await expect(fetchWeather(48.86, 9.18)).rejects.toThrow('Weather API unavailable');
  });
});
