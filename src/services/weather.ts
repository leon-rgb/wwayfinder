import type { WeatherData } from '../types';

function describeWmoCode(code: number): string {
  if (code === 0) return 'Clear & Sunny';
  if (code <= 3) return 'Partly Cloudy';
  if (code <= 48) return 'Fog / Mist';
  if (code <= 67) return 'Rain';
  if (code <= 77) return 'Snow';
  if (code <= 82) return 'Rain Showers';
  if (code <= 86) return 'Snow Showers';
  return 'Stormy';
}

const COMPASS_POINTS = [
  'N',
  'NNE',
  'NE',
  'ENE',
  'E',
  'ESE',
  'SE',
  'SSE',
  'S',
  'SSW',
  'SW',
  'WSW',
  'W',
  'WNW',
  'NW',
  'NNW',
];

export function degToCompass(deg: number): string {
  const norm = ((deg % 360) + 360) % 360;
  const idx = Math.round(norm / 22.5) % 16;
  return COMPASS_POINTS[idx];
}

export async function fetchWeather(lat: number, lon: number): Promise<WeatherData> {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
    `&current=temperature_2m,precipitation,weather_code,wind_speed_10m,wind_direction_10m` +
    `&daily=precipitation_sum&past_days=2&forecast_days=1&timezone=auto`;

  const res = await fetch(url);
  if (!res.ok) throw new Error('Weather API unavailable');
  const data = await res.json();

  const cur = data.current || {};
  const tempC = Math.round((cur.temperature_2m ?? 10) * 10) / 10;
  const windKmh = Math.round(cur.wind_speed_10m ?? 8);
  const windDirDeg = Math.round(cur.wind_direction_10m ?? 225);
  const windDirLabel = degToCompass(windDirDeg);
  const tailwindDirLabel = degToCompass((windDirDeg + 180) % 360);
  const precipMm = cur.precipitation ?? 0;
  const weatherCode = cur.weather_code ?? 0;

  const dailyPrecip: number[] = data.daily?.precipitation_sum ?? [];
  const recentRainMm =
    Math.round(dailyPrecip.slice(0, 2).reduce((a, b) => a + (b || 0), 0) * 10) / 10;

  const summary = `${describeWmoCode(weatherCode)}, ${tempC}°C · Wind ${windKmh} km/h from ${windDirLabel}`;
  const isDampOrCold = tempC <= 7 || recentRainMm >= 1.5 || precipMm > 0;

  let advice = 'Great riding conditions—open roads and scenic climbs are clear.';
  if (precipMm > 0.2) {
    advice = 'Active precipitation: stick to wide, paved roads and lower tire pressure slightly.';
  } else if (tempC <= 6 && recentRainMm >= 1) {
    advice =
      'Cold after recent rain/snow: prefer sun-exposed open plateaus & main asphalt; avoid shaded forest roads.';
  } else if (tempC <= 5) {
    advice = 'Cold air: avoid long shaded descents and watch for damp patches on bridges.';
  } else if (windKmh >= 15) {
    advice = `Breezy (${windKmh} km/h from ${windDirLabel}): start into the ${windDirLabel} headwind for a ${tailwindDirLabel} tailwind return.`;
  }

  if (windKmh >= 15 && !advice.toLowerCase().includes('headwind')) {
    advice += ` Start into the ${windDirLabel} headwind for a ${tailwindDirLabel} tailwind back.`;
  }

  return {
    tempC,
    windKmh,
    windDirDeg,
    windDirLabel,
    tailwindDirLabel,
    precipMm,
    recentRainMm,
    weatherCode,
    summary,
    advice,
    isDampOrCold,
  };
}
