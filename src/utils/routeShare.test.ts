import { describe, expect, it } from 'vitest';
import {
  buildShareMessage,
  buildShareUrl,
  decodeSharedRoute,
  encodeSharedRoute,
  extractSharedRouteFromLocation,
  SHARE_CODE_PREFIX,
  type SharedRoutePayload,
} from './routeShare';

const samplePayload: SharedRoutePayload = {
  name: 'Kornwestheim → Remstal · 64 km · ↑336 m',
  mode: 'roundtrip',
  bikeType: 'race',
  elevationPref: 'flat',
  waypoints: [
    { id: 'wp-start', lat: 48.861234, lon: 9.185512, label: 'Kornwestheim' },
    { id: 'wp-poi-1', lat: 48.833011, lon: 9.317509, label: 'Waiblingen Talaue · Rems', isPoi: true },
    { id: 'wp-end', lat: 48.861234, lon: 9.185512, label: 'Kornwestheim (Finish)' },
  ],
};

describe('routeShare', () => {
  it('round-trips a route payload with UTF-8 umlauts and symbols cleanly', () => {
    const code = encodeSharedRoute(samplePayload);
    expect(code.startsWith(SHARE_CODE_PREFIX)).toBe(true);

    const decoded = decodeSharedRoute(code);
    expect(decoded).not.toBeNull();
    expect(decoded!.name).toBe(samplePayload.name);
    expect(decoded!.mode).toBe('roundtrip');
    expect(decoded!.bikeType).toBe('race');
    expect(decoded!.elevationPref).toBe('flat');
    expect(decoded!.waypoints).toHaveLength(3);
    expect(decoded!.waypoints[0].lat).toBeCloseTo(48.86123, 5);
    expect(decoded!.waypoints[1].label).toBe('Waiblingen Talaue · Rems');
    expect(decoded!.waypoints[1].isPoi).toBe(true);
  });

  it('extracts a shared route from a full WhatsApp message or web/deep-link URL', () => {
    const msg = buildShareMessage(
      samplePayload,
      { distKm: 63.7, ascentM: 336 },
      'https://leon-rgb.github.io/wwayfinder/'
    );
    expect(msg.url).toContain('https://leon-rgb.github.io/wwayfinder/?route=WWF1.');
    expect(msg.text).toContain('63.7 km');

    const fromFullMessage = decodeSharedRoute(msg.text);
    expect(fromFullMessage?.name).toBe(samplePayload.name);
    expect(fromFullMessage?.waypoints).toHaveLength(3);

    const deepLink = buildShareUrl(msg.code, 'https://localhost/');
    expect(deepLink).toContain('wwayfinder://route?data=WWF1.');
    expect(decodeSharedRoute(deepLink)?.bikeType).toBe('race');
  });

  it('extracts shared route from URL search or hash parameters', () => {
    const code = encodeSharedRoute(samplePayload);
    const fromSearch = extractSharedRouteFromLocation(`?route=${encodeURIComponent(code)}`, '');
    expect(fromSearch?.name).toBe(samplePayload.name);

    const fromHash = extractSharedRouteFromLocation('', `#route=${code}`);
    expect(fromHash?.waypoints).toHaveLength(3);
  });

  it('rejects invalid or tampered share strings gracefully', () => {
    expect(decodeSharedRoute('')).toBeNull();
    expect(decodeSharedRoute('hello world')).toBeNull();
    expect(decodeSharedRoute('WWF1.not-valid-json-base64!!!')).toBeNull();
    expect(() =>
      encodeSharedRoute({ ...samplePayload, waypoints: [samplePayload.waypoints[0]] })
    ).toThrow();
  });
});
