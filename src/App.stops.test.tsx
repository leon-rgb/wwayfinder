import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GeneratedRoute } from './types';
import type { StopCandidate } from './services/poi';
import { clearRouteHistory, saveRouteToHistory } from './services/history';
import { clearFavoriteRoutes } from './services/favorites';
import App from './App';

const {
  mockFindTopStopsAlongRoute,
  mockRouteFromWaypoints,
  capturedRouteMapProps,
} = vi.hoisted(() => ({
  mockFindTopStopsAlongRoute: vi.fn(),
  mockRouteFromWaypoints: vi.fn(),
  capturedRouteMapProps: { current: null as any },
}));

vi.mock('./services/poi', async () => {
  const actual = await vi.importActual<typeof import('./services/poi')>('./services/poi');
  return {
    ...actual,
    findTopStopsAlongRoute: mockFindTopStopsAlongRoute,
  };
});

vi.mock('./services/router', async () => {
  const actual = await vi.importActual<typeof import('./services/router')>('./services/router');
  return {
    ...actual,
    routeFromWaypoints: mockRouteFromWaypoints,
  };
});

vi.mock('./components/RouteMap', () => ({
  RouteMap: (props: any) => {
    capturedRouteMapProps.current = props;
    return (
      <div data-testid="mock-route-map">
        <span data-testid="map-stop-count">{props.stopCandidates?.length ?? 0}</span>
        <span data-testid="map-focused-stop">{props.focusedStopId ?? ''}</span>
      </div>
    );
  },
}));

vi.mock('./components/ElevationProfile', () => ({
  ElevationProfile: () => <div data-testid="mock-elevation-profile" />,
}));

vi.mock('./services/weather', () => ({
  fetchWeather: vi.fn().mockResolvedValue(null),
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

function makeRoute(): GeneratedRoute {
  return {
    coords: [
      [9.18, 48.86, 290],
      [9.2, 48.88, 340],
      [9.18, 48.86, 290],
    ],
    coordSurfaces: ['asphalt', 'asphalt', 'asphalt'],
    cumDistKm: [0, 18, 36],
    distKm: 36,
    ascentM: 380,
    descentM: 380,
    estMinutes: 95,
    surfaces: { asphalt: 36000, paved: 0, gravel: 0, unpaved: 0, cobbles: 0, other: 0 },
    gpx: '<gpx/>',
    tcx: '<tcx/>',
    waypoints: [
      { id: 'wp-start', lat: 48.86, lon: 9.18, label: 'Kornwestheim' },
      { id: 'wp-end', lat: 48.86, lon: 9.18, label: 'Kornwestheim (Finish)' },
    ],
    poisNearby: [],
  };
}

describe('App shared stops between stop modal and RouteMap', () => {
  beforeEach(() => {
    clearRouteHistory();
    clearFavoriteRoutes();
    mockFindTopStopsAlongRoute.mockReset();
    mockRouteFromWaypoints.mockReset();
    capturedRouteMapProps.current = null;
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: undefined,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('reuses fetched stops without duplicate API calls, syncs focus from modal to map, and adds waypoint with Undo', async () => {
    const baseRoute = makeRoute();
    saveRouteToHistory({
      name: 'Test Loop',
      mode: 'roundtrip',
      bikeType: 'race',
      elevationPref: 'rolling',
      route: baseRoute,
    });

    const waterStops: StopCandidate[] = [
      {
        poi: { id: 'water-99', lat: 48.875, lon: 9.195, name: 'Marktplatz Brunnen', category: 'water' },
        category: 'water',
        detourKm: 0.2,
        distanceFromRouteM: 80,
        routeKm: 14.5,
        routePct: 40,
        insertIndex: 1,
      },
    ];
    mockFindTopStopsAlongRoute.mockResolvedValueOnce(waterStops);

    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /history \(1\)/i }));
    fireEvent.click(screen.getByText('Test Loop'));

    // Click "+ Water Refill" once -> fetches stops & passes them to BOTH modal and RouteMap
    fireEvent.click(screen.getByRole('button', { name: /\+ water refill/i }));

    await waitFor(() => {
      expect(screen.getByText('Select Water Refill Stop')).toBeTruthy();
    });
    expect(mockFindTopStopsAlongRoute).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('map-stop-count').textContent).toBe('1');
    expect(capturedRouteMapProps.current.stopCandidates).toEqual(waterStops);

    // Click "Show on map" button inside modal -> closes modal and focuses marker on RouteMap
    fireEvent.click(screen.getByRole('button', { name: /show marktplatz brunnen on map/i }));
    expect(screen.queryByText('Select Water Refill Stop')).toBeNull();
    expect(screen.getByTestId('map-focused-stop').textContent).toBe('water-99');

    // Re-opening "+ Water Refill" reuses the exact same data without a 2nd API call
    fireEvent.click(screen.getByRole('button', { name: /\+ water refill/i }));
    expect(screen.getByText('Select Water Refill Stop')).toBeTruthy();
    expect(mockFindTopStopsAlongRoute).toHaveBeenCalledTimes(1);

    // Adding the stop from map popup callback inserts waypoint & supports Undo
    mockRouteFromWaypoints.mockResolvedValueOnce({
      ...baseRoute,
      distKm: 36.2,
      waypoints: [
        baseRoute.waypoints[0],
        {
          id: 'wp-stop-water-99-1',
          lat: 48.875,
          lon: 9.195,
          label: 'Marktplatz Brunnen',
          isPoi: true,
        },
        baseRoute.waypoints[1],
      ],
    });

    await capturedRouteMapProps.current.onAddStopCandidate(waterStops[0]);

    await waitFor(() => {
      expect(mockRouteFromWaypoints).toHaveBeenCalledTimes(1);
    });
    expect(mockRouteFromWaypoints.mock.calls[0][0]).toHaveLength(3);
    expect(mockRouteFromWaypoints.mock.calls[0][0][1].label).toBe('Marktplatz Brunnen');

    // Undo clears loaded stops and restores original 2-waypoint route
    fireEvent.click(screen.getAllByRole('button', { name: /^undo$/i })[0]);
    expect(screen.getByTestId('map-stop-count').textContent).toBe('0');
  });
});
