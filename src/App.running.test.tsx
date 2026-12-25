import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GeneratedRoute, Waypoint, WeatherData } from './types';
import { clearRouteHistory, saveRouteToHistory } from './services/history';
import { clearFavoriteRoutes } from './services/favorites';
import { generateRouteName } from './utils/routeName';
import App from './App';

const { mockRouteFromWaypoints, mockGenerateSmartRoute, mockFetchWeather } = vi.hoisted(() => ({
  mockRouteFromWaypoints: vi.fn(),
  mockGenerateSmartRoute: vi.fn(),
  mockFetchWeather: vi.fn(),
}));

vi.mock('./services/router', async () => {
  const actual = await vi.importActual<typeof import('./services/router')>('./services/router');
  return {
    ...actual,
    routeFromWaypoints: mockRouteFromWaypoints,
    generateSmartRoute: mockGenerateSmartRoute,
  };
});

vi.mock('./services/poi', async () => {
  const actual = await vi.importActual<typeof import('./services/poi')>('./services/poi');
  return {
    ...actual,
    fetchNearbyPois: vi.fn().mockResolvedValue([]),
  };
});

vi.mock('./components/RouteMap', () => ({
  RouteMap: () => <div data-testid="mock-route-map" />,
}));

vi.mock('./components/ElevationProfile', () => ({
  ElevationProfile: () => <div data-testid="mock-elevation-profile" />,
}));

vi.mock('./services/weather', () => ({
  fetchWeather: mockFetchWeather,
}));

vi.mock('./services/geocoder', () => ({
  reverseGeocode: vi.fn().mockResolvedValue('Kornwestheim'),
  searchAddress: vi.fn().mockResolvedValue([]),
}));

vi.mock('./services/photos', () => ({
  fetchRoutePhotos: vi.fn().mockResolvedValue([]),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false },
  registerPlugin: vi.fn(() => ({})),
}));

vi.mock('@capacitor/geolocation', () => ({
  Geolocation: {
    checkPermissions: vi.fn(),
    requestPermissions: vi.fn(),
    getCurrentPosition: vi.fn(),
  },
}));

vi.mock('@capacitor/filesystem', () => ({
  Directory: { Cache: 'CACHE', Documents: 'DOCUMENTS' },
  Encoding: { UTF8: 'utf8' },
  Filesystem: { writeFile: vi.fn() },
}));

vi.mock('@capacitor/share', () => ({
  Share: { share: vi.fn() },
}));

const WINDY_DAMP_WEATHER: WeatherData = {
  tempC: 4,
  windKmh: 28,
  windDirDeg: 240,
  windDirLabel: 'SW',
  tailwindDirLabel: 'NE',
  precipMm: 0.4,
  recentRainMm: 5.0,
  weatherCode: 61,
  summary: 'Cold & breezy 4°C, 28 km/h SW',
  advice: 'Avoid wet forest tracks due to damp surface.',
  isDampOrCold: true,
};

const MANUAL_WAYPOINTS: Waypoint[] = [
  { id: 'wp-start', lat: 48.8612, lon: 9.1855, label: 'Kornwestheim' },
  { id: 'wp-custom-manual', lat: 48.875, lon: 9.21, label: 'Favoritepark' },
  { id: 'wp-end', lat: 48.8612, lon: 9.1855, label: 'Kornwestheim (Finish)' },
];

function makeRoute(overrides: Partial<GeneratedRoute> = {}): GeneratedRoute {
  return {
    activityMode: 'cycling',
    coords: [
      [9.1855, 48.8612, 290],
      [9.21, 48.875, 295],
      [9.1855, 48.8612, 290],
    ],
    coordSurfaces: ['asphalt', 'gravel', 'asphalt'],
    cumDistKm: [0, 5, 10],
    distKm: 10,
    ascentM: 80,
    descentM: 80,
    estMinutes: 65,
    surfaces: { asphalt: 5000, paved: 0, gravel: 5000, unpaved: 0, cobbles: 0, other: 0 },
    gpx: '<gpx/>',
    tcx: '<tcx/>',
    waypoints: MANUAL_WAYPOINTS.map((w) => ({ ...w })),
    poisNearby: [],
    ...overrides,
  };
}

describe('App optional Running mode', () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearRouteHistory();
    clearFavoriteRoutes();
    mockRouteFromWaypoints.mockReset();
    mockGenerateSmartRoute.mockReset();
    mockFetchWeather.mockReset().mockResolvedValue(WINDY_DAMP_WEATHER);
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (ok: PositionCallback) =>
          ok({
            coords: {
              latitude: 48.8612,
              longitude: 9.1855,
              accuracy: 10,
              altitude: null,
              altitudeAccuracy: null,
              heading: null,
              speed: null,
              toJSON: () => ({}),
            },
            timestamp: Date.now(),
          } as GeolocationPosition),
      },
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('defaults to Cycling and hides bike/surface, avoid-cities, weather, and wind hints in Running mode', async () => {
    render(<App />);

    const cyclingBtn = screen.getByTestId('activity-mode-cycling');
    const runningBtn = screen.getByTestId('activity-mode-running');
    expect(cyclingBtn.getAttribute('aria-pressed')).toBe('true');
    expect(runningBtn.getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: /race \(fast asphalt\)/i })).toBeTruthy();

    // Wait for mocked windy/damp weather to arrive
    await waitFor(() => expect(mockFetchWeather).toHaveBeenCalled());

    // Open Advanced Settings while in Cycling to confirm wind/weather controls exist there first
    fireEvent.click(screen.getByRole('button', { name: /advanced settings/i }));
    expect(screen.getByText(/Weather & Road Conditions/i)).toBeTruthy();
    expect(screen.getByText(/Optimize for Wind/i)).toBeTruthy();
    expect(screen.getByText(/Avoid wet forest tracks/i)).toBeTruthy();

    // Explicitly switch to Running
    fireEvent.click(runningBtn);
    expect(runningBtn.getAttribute('aria-pressed')).toBe('true');
    expect(cyclingBtn.getAttribute('aria-pressed')).toBe('false');

    // Cycling-only controls & hints are hidden
    expect(screen.queryByRole('button', { name: /race \(fast asphalt\)/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /gravel \/ all-road/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /mtb \/ trail/i })).toBeNull();
    expect(screen.queryByText(/Avoid Cities & Traffic Lights/i)).toBeNull();
    expect(screen.queryByText(/Weather & Road Conditions/i)).toBeNull();
    expect(screen.queryByText(/Optimize for Wind/i)).toBeNull();
    expect(screen.queryByText(/Avoid wet forest tracks/i)).toBeNull();
    expect(screen.getByTestId('compass-status-label').textContent).toBe('Auto (best terrain)');

    // Minimalist Running controls stay visible
    expect(screen.getByRole('button', { name: /^flat$/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^rolling$/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^hilly$/i })).toBeTruthy();
    expect(screen.getByLabelText(/avoid ferries/i)).toBeTruthy();
  });

  it('keeps separate target distance memory for Cycling (15-120 km) and Running (5-50 km)', () => {
    render(<App />);

    let slider = screen.getByRole('slider') as HTMLInputElement;
    expect(slider.min).toBe('15');
    expect(slider.max).toBe('120');
    expect(slider.step).toBe('5');
    expect(slider.value).toBe('35');

    fireEvent.change(slider, { target: { value: '65' } });
    expect((screen.getByRole('slider') as HTMLInputElement).value).toBe('65');

    // Switch to Running -> defaults to 10 km, 5..50 step 1
    fireEvent.click(screen.getByTestId('activity-mode-running'));
    slider = screen.getByRole('slider') as HTMLInputElement;
    expect(slider.min).toBe('5');
    expect(slider.max).toBe('50');
    expect(slider.step).toBe('1');
    expect(slider.value).toBe('10');

    fireEvent.change(slider, { target: { value: '14' } });
    expect((screen.getByRole('slider') as HTMLInputElement).value).toBe('14');

    // Switch back to Cycling -> restores 65 km
    fireEvent.click(screen.getByTestId('activity-mode-cycling'));
    slider = screen.getByRole('slider') as HTMLInputElement;
    expect(slider.min).toBe('15');
    expect(slider.max).toBe('120');
    expect(slider.value).toBe('65');

    // Switch back to Running -> restores 14 km
    fireEvent.click(screen.getByTestId('activity-mode-running'));
    expect((screen.getByRole('slider') as HTMLInputElement).value).toBe('14');
  });

  it('preserves manual waypoints when switching Cycling -> Running on a loaded route and supports Undo', async () => {
    const initialRoute = makeRoute({
      activityMode: 'cycling',
      distKm: 12,
      ascentM: 90,
      estMinutes: 35,
    });
    const initialName = generateRouteName({
      activityMode: 'cycling',
      mode: 'roundtrip',
      waypoints: initialRoute.waypoints,
      poisNearby: [],
      coords: initialRoute.coords,
      distKm: initialRoute.distKm,
      ascentM: initialRoute.ascentM,
      bikeType: 'race',
      elevationPref: 'rolling',
    });

    saveRouteToHistory({
      activityMode: 'cycling',
      name: initialName,
      mode: 'roundtrip',
      bikeType: 'race',
      elevationPref: 'rolling',
      route: initialRoute,
    });

    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /history \(1\)/i }));
    fireEvent.click(screen.getByText(initialName));

    const runRoute = makeRoute({
      activityMode: 'running',
      distKm: 10.2,
      ascentM: 75,
      estMinutes: 66,
    });
    mockRouteFromWaypoints.mockResolvedValueOnce(runRoute);

    fireEvent.click(screen.getByTestId('activity-mode-running'));

    await waitFor(() => expect(mockRouteFromWaypoints).toHaveBeenCalledTimes(1));
    const call = mockRouteFromWaypoints.mock.calls[0];
    expect(call[0]).toEqual(MANUAL_WAYPOINTS);
    expect(call[2]).toBe(false); // isDampOrCold ignored in Running mode
    expect(call[11]).toBe('running');

    await waitFor(() => {
      expect(screen.getByTitle('Click to rename route').textContent).toMatch(
        /Favoritepark Run · 10\.2 km · ↑75m/i
      );
    });

    // Undo restores Cycling mode, original route name, and controls
    const undoButtons = screen.getAllByRole('button', { name: /undo/i });
    fireEvent.click(undoButtons[0]);

    await waitFor(() => {
      expect(screen.getByTestId('activity-mode-cycling').getAttribute('aria-pressed')).toBe('true');
      expect(screen.getByTitle('Click to rename route').textContent).toBe(initialName);
    });
  });
});
