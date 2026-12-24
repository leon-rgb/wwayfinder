import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GeneratedRoute, Waypoint } from './types';
import { clearRouteHistory, saveRouteToHistory } from './services/history';
import { clearFavoriteRoutes } from './services/favorites';
import { generateRouteName } from './utils/routeName';
import App from './App';

const { mockRouteFromWaypoints, mockGenerateSmartRoute, mockFetchNearbyPois } = vi.hoisted(() => ({
  mockRouteFromWaypoints: vi.fn(),
  mockGenerateSmartRoute: vi.fn(),
  mockFetchNearbyPois: vi.fn(),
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
    fetchNearbyPois: mockFetchNearbyPois,
  };
});

vi.mock('./components/RouteMap', () => ({
  RouteMap: (props: any) => (
    <div data-testid="mock-route-map">
      {props.onRemoveWaypoint && (
        <button
          type="button"
          data-testid="mock-map-remove-wp"
          onClick={() => props.onRemoveWaypoint('wp-custom-manual')}
        >
          Mock Map Delete Waypoint
        </button>
      )}
    </div>
  ),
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

const CUSTOM_WAYPOINTS: Waypoint[] = [
  { id: 'wp-start', lat: 48.8612, lon: 9.1855, label: 'Kornwestheim' },
  { id: 'wp-custom-manual', lat: 48.7868, lon: 9.0842, label: 'Schloss Solitude' },
  { id: 'wp-stop-bakery-1', lat: 48.8123, lon: 9.1122, label: 'Trail Bakery', isPoi: true },
  { id: 'wp-end', lat: 48.8612, lon: 9.1855, label: 'Kornwestheim (Finish)' },
];

function makeRouteResult(
  waypoints: Waypoint[],
  overrides: Partial<GeneratedRoute> = {}
): GeneratedRoute {
  return {
    coords: [
      [9.1855, 48.8612, 290],
      [9.0842, 48.7868, 494],
      [9.1855, 48.8612, 290],
    ],
    coordSurfaces: ['asphalt', 'asphalt', 'asphalt'],
    cumDistKm: [0, 20, 40],
    distKm: 40,
    ascentM: 420,
    descentM: 420,
    estMinutes: 105,
    surfaces: { asphalt: 40000, paved: 0, gravel: 0, unpaved: 0, cobbles: 0, other: 0 },
    gpx: '<gpx/>',
    tcx: '<tcx/>',
    waypoints: waypoints.map((w) => ({ ...w })),
    poisNearby: [],
    ...overrides,
  };
}

function seedAndLoadExistingRoute(options?: { customName?: string }) {
  const initialRoute = makeRouteResult(CUSTOM_WAYPOINTS, { distKm: 40, ascentM: 420 });
  const initialName =
    options?.customName ??
    generateRouteName({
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
    name: initialName,
    mode: 'roundtrip',
    bikeType: 'race',
    elevationPref: 'rolling',
    route: initialRoute,
  });

  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: /history \(1\)/i }));
  fireEvent.click(screen.getByText(initialName));
  return { initialRoute, initialName };
}

describe('App option-change re-routing with preserved waypoints', () => {
  beforeEach(() => {
    clearRouteHistory();
    clearFavoriteRoutes();
    mockRouteFromWaypoints.mockReset();
    mockGenerateSmartRoute.mockReset();
    mockFetchNearbyPois.mockReset().mockResolvedValue([]);
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: undefined,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('does not trigger routing when changing options before any route exists', () => {
    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: /gravel \/ all-road/i }));
    fireEvent.click(screen.getByRole('button', { name: /^hilly$/i }));
    fireEvent.click(screen.getByLabelText(/avoid cities/i));
    fireEvent.click(screen.getByRole('button', { name: /start → end/i }));

    expect(mockRouteFromWaypoints).not.toHaveBeenCalled();
    expect(mockGenerateSmartRoute).not.toHaveBeenCalled();
    expect(
      screen.getByRole('button', { name: /gravel \/ all-road/i }).getAttribute('aria-pressed')
    ).toBe('true');
    expect(screen.getByRole('button', { name: /^hilly$/i }).getAttribute('aria-pressed')).toBe(
      'true'
    );
  });

  it('re-routes with exact existing waypoints on bike profile change without regenerating, and updates auto-generated name', async () => {
    seedAndLoadExistingRoute();

    const gravelRoute = makeRouteResult(CUSTOM_WAYPOINTS, {
      distKm: 43.2,
      ascentM: 510,
      coordSurfaces: ['gravel', 'gravel', 'asphalt'],
    });
    mockRouteFromWaypoints.mockResolvedValueOnce(gravelRoute);

    fireEvent.click(screen.getByRole('button', { name: /gravel \/ all-road/i }));

    await waitFor(() => expect(mockRouteFromWaypoints).toHaveBeenCalledTimes(1));
    expect(mockGenerateSmartRoute).not.toHaveBeenCalled();
    expect(mockFetchNearbyPois).not.toHaveBeenCalled();

    const [passedWaypoints, passedBike, , , , passedEle] = mockRouteFromWaypoints.mock.calls[0];
    expect(passedWaypoints).toEqual(CUSTOM_WAYPOINTS);
    expect(passedBike).toBe('gravel');
    expect(passedEle).toBe('rolling');

    // Auto-generated name updates with Gravel tag, new distance, and new ascent
    await waitFor(() => {
      expect(screen.getByTitle('Click to rename route').textContent).toMatch(
        /Gravel Loop · 43\.2 km · ↑510m/i
      );
    });
  });

  it('preserves user custom route name and exact waypoints when changing elevation profile', async () => {
    seedAndLoadExistingRoute({ customName: 'My Favorite Club Ride' });

    const hillyRoute = makeRouteResult(CUSTOM_WAYPOINTS, {
      distKm: 41.8,
      ascentM: 690,
    });
    mockRouteFromWaypoints.mockResolvedValueOnce(hillyRoute);

    fireEvent.click(screen.getByRole('button', { name: /^hilly$/i }));

    await waitFor(() => expect(mockRouteFromWaypoints).toHaveBeenCalledTimes(1));
    expect(mockGenerateSmartRoute).not.toHaveBeenCalled();

    const [passedWaypoints, passedBike, , , , passedEle] = mockRouteFromWaypoints.mock.calls[0];
    expect(passedWaypoints).toEqual(CUSTOM_WAYPOINTS);
    expect(passedBike).toBe('race');
    expect(passedEle).toBe('hilly');

    await waitFor(() => {
      expect(screen.getAllByText('41.8 km').length).toBeGreaterThan(0);
    });
    // Custom name stays untouched
    expect(screen.getByTitle('Click to rename route').textContent).toBe('My Favorite Club Ride');
  });

  it('still generates a completely new route when explicitly clicking Generate Ideal Route', async () => {
    seedAndLoadExistingRoute();

    const brandNewWaypoints: Waypoint[] = [
      { id: 'wp-start', lat: 48.8612, lon: 9.1855, label: 'Kornwestheim' },
      { id: 'wp-new-anchor', lat: 48.95, lon: 9.28, label: 'Bottwartal' },
      { id: 'wp-end', lat: 48.8612, lon: 9.1855, label: 'Kornwestheim (Finish)' },
    ];
    mockGenerateSmartRoute.mockResolvedValueOnce(
      makeRouteResult(brandNewWaypoints, { distKm: 52.4, ascentM: 480 })
    );

    fireEvent.click(screen.getByRole('button', { name: /generate ideal route/i }));

    await waitFor(() => expect(mockGenerateSmartRoute).toHaveBeenCalledTimes(1));
    expect(mockRouteFromWaypoints).not.toHaveBeenCalled();

    await waitFor(() => {
      expect(screen.getByText('Bottwartal')).toBeTruthy();
      expect(screen.queryByText('Trail Bakery')).toBeNull();
    });
  });

  it('keeps waypoints intact and shows hint when changing target distance or loop mode on an existing route', () => {
    seedAndLoadExistingRoute();

    const slider = screen.getByRole('slider') as HTMLInputElement;
    fireEvent.change(slider, { target: { value: '75' } });

    expect(mockRouteFromWaypoints).not.toHaveBeenCalled();
    expect(mockGenerateSmartRoute).not.toHaveBeenCalled();
    expect(screen.getByText(/applies on next "Generate Ideal Route"/i)).toBeTruthy();
    expect(screen.getByText('Trail Bakery')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /start → end/i }));
    expect(mockRouteFromWaypoints).not.toHaveBeenCalled();
    expect(screen.getByText('Trail Bakery')).toBeTruthy();
  });

  it('supports Undo after an option change, restoring previous route, name, and option selection', async () => {
    seedAndLoadExistingRoute();

    const gravelRoute = makeRouteResult(CUSTOM_WAYPOINTS, { distKm: 44.5, ascentM: 530 });
    mockRouteFromWaypoints.mockResolvedValueOnce(gravelRoute);

    fireEvent.click(screen.getByRole('button', { name: /gravel \/ all-road/i }));

    await waitFor(() => {
      expect(screen.getAllByText('44.5 km').length).toBeGreaterThan(0);
    });
    expect(
      screen.getByRole('button', { name: /gravel \/ all-road/i }).getAttribute('aria-pressed')
    ).toBe('true');

    // Click Undo (header or toast button)
    fireEvent.click(screen.getAllByRole('button', { name: /^undo$/i })[0]);

    await waitFor(() => {
      expect(screen.getAllByText('40 km').length).toBeGreaterThan(0);
    });
    expect(
      screen.getByRole('button', { name: /race \(fast asphalt\)/i }).getAttribute('aria-pressed')
    ).toBe('true');
    expect(
      screen.getByRole('button', { name: /gravel \/ all-road/i }).getAttribute('aria-pressed')
    ).toBe('false');
  });

  it('prevents race conditions on rapid option switching by aborting and ignoring stale responses', async () => {
    seedAndLoadExistingRoute();

    let resolveGravel!: (val: GeneratedRoute) => void;
    let resolveMtb!: (val: GeneratedRoute) => void;
    const signals: (AbortSignal | undefined)[] = [];

    mockRouteFromWaypoints
      .mockImplementationOnce((...args: any[]) => {
        signals.push(args[8]);
        return new Promise<GeneratedRoute>((resolve) => {
          resolveGravel = resolve;
        });
      })
      .mockImplementationOnce((...args: any[]) => {
        signals.push(args[8]);
        return new Promise<GeneratedRoute>((resolve) => {
          resolveMtb = resolve;
        });
      });

    // Click Gravel, then immediately click MTB before Gravel resolves
    fireEvent.click(screen.getByRole('button', { name: /gravel \/ all-road/i }));
    // Non-destructive loading state visible while existing waypoints remain rendered
    expect(screen.getAllByText(/re-routing/i).length).toBeGreaterThan(0);
    expect(screen.getByText('Trail Bakery')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /mtb \/ trail/i }));

    expect(mockRouteFromWaypoints).toHaveBeenCalledTimes(2);
    // First request's AbortSignal was aborted when second request started
    expect(signals[0]?.aborted).toBe(true);
    expect(signals[1]?.aborted).toBe(false);

    // Resolve MTB first, then resolve stale Gravel afterwards
    await act(async () => {
      resolveMtb(makeRouteResult(CUSTOM_WAYPOINTS, { distKm: 46.1, ascentM: 640 }));
    });
    await waitFor(() => {
      expect(screen.getAllByText('46.1 km').length).toBeGreaterThan(0);
    });

    await act(async () => {
      resolveGravel(makeRouteResult(CUSTOM_WAYPOINTS, { distKm: 99.9, ascentM: 999 }));
    });

    // Stale Gravel result must NOT overwrite MTB result
    expect(screen.getAllByText('46.1 km').length).toBeGreaterThan(0);
    expect(screen.queryByText('99.9 km')).toBeNull();
    expect(
      screen.getByRole('button', { name: /mtb \/ trail/i }).getAttribute('aria-pressed')
    ).toBe('true');

    // Undo jumps cleanly back to initial Race route (skipping unsettled Gravel)
    fireEvent.click(screen.getAllByRole('button', { name: /^undo$/i })[0]);
    await waitFor(() => {
      expect(screen.getAllByText('40 km').length).toBeGreaterThan(0);
    });
    expect(
      screen.getByRole('button', { name: /race \(fast asphalt\)/i }).getAttribute('aria-pressed')
    ).toBe('true');
  });

  it('preserves existing route and waypoints on re-routing error, rolls back options, and allows Retry', async () => {
    seedAndLoadExistingRoute();

    mockRouteFromWaypoints.mockRejectedValueOnce(new Error('BRouter temporary outage'));

    fireEvent.click(screen.getByRole('button', { name: /gravel \/ all-road/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('BRouter temporary outage');
    });

    // Existing route and all manual waypoints stay completely intact
    expect(screen.getAllByText('40 km').length).toBeGreaterThan(0);
    expect(screen.getByText('Trail Bakery')).toBeTruthy();
    expect(screen.getByText('Schloss Solitude')).toBeTruthy();

    // Option selection rolled back consistently to Race
    expect(
      screen.getByRole('button', { name: /race \(fast asphalt\)/i }).getAttribute('aria-pressed')
    ).toBe('true');

    // Retry button re-attempts Gravel with exact same waypoints
    const retryRoute = makeRouteResult(CUSTOM_WAYPOINTS, { distKm: 42.7, ascentM: 495 });
    mockRouteFromWaypoints.mockResolvedValueOnce(retryRoute);

    fireEvent.click(screen.getByRole('button', { name: /^retry$/i }));

    await waitFor(() => {
      expect(screen.getAllByText('42.7 km').length).toBeGreaterThan(0);
    });
    expect(mockRouteFromWaypoints.mock.calls[1][0]).toEqual(CUSTOM_WAYPOINTS);
    expect(mockRouteFromWaypoints.mock.calls[1][1]).toBe('gravel');
  });

  it('deletes a waypoint from the map, re-routes remaining waypoints, supports Undo, and preserves state on failure', async () => {
    seedAndLoadExistingRoute();

    const remainingWps = CUSTOM_WAYPOINTS.filter((w) => w.id !== 'wp-custom-manual');

    // 1. Failure case: re-routing error preserves the waypoint & working route without corrupting Undo
    mockRouteFromWaypoints.mockRejectedValueOnce(
      new Error('Routing server temporarily rejected requests (HTTP 403)')
    );
    fireEvent.click(screen.getByTestId('mock-map-remove-wp'));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('HTTP 403');
    });
    expect(screen.getByText('Schloss Solitude')).toBeTruthy();
    expect(screen.getAllByText('40 km').length).toBeGreaterThan(0);

    // 2. Success case: removes waypoint, re-routes with remaining waypoints in order, updates metrics
    mockRouteFromWaypoints.mockResolvedValueOnce(
      makeRouteResult(remainingWps, { distKm: 31.4, ascentM: 290 })
    );
    fireEvent.click(screen.getByTestId('mock-map-remove-wp'));

    await waitFor(() => {
      expect(screen.getAllByText('31.4 km').length).toBeGreaterThan(0);
    });
    expect(mockGenerateSmartRoute).not.toHaveBeenCalled();
    expect(mockRouteFromWaypoints.mock.calls[1][0]).toEqual(remainingWps);
    expect(screen.queryByText('Schloss Solitude')).toBeNull();
    expect(screen.getByText('Trail Bakery')).toBeTruthy();

    // 3. Undo restores the deleted waypoint and previous 40 km route
    fireEvent.click(screen.getAllByRole('button', { name: /^undo$/i })[0]);
    await waitFor(() => {
      expect(screen.getAllByText('40 km').length).toBeGreaterThan(0);
    });
    expect(screen.getByText('Schloss Solitude')).toBeTruthy();
  });

  it('keeps existing waypoints intact when changing Preferred Direction in Advanced Settings and displays badge when collapsed', () => {
    seedAndLoadExistingRoute();

    // Open Advanced Settings and pick NE on the 8-way compass
    const advBtn = screen.getByRole('button', { name: /advanced settings/i });
    fireEvent.click(advBtn);
    fireEvent.click(screen.getByRole('radio', { name: /north-east \(45°\)/i }));

    // Does NOT trigger re-routing or discard manual waypoints; shows subtle hint
    expect(mockRouteFromWaypoints).not.toHaveBeenCalled();
    expect(mockGenerateSmartRoute).not.toHaveBeenCalled();
    expect(screen.getByText('Schloss Solitude')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(/preferred direction applies on next/i);

    // Collapse Advanced Settings -> compact NE badge stays visible on trigger
    fireEvent.click(advBtn);
    expect(screen.getByTestId('advanced-direction-badge').textContent).toContain('NE');
  });

  it('re-routes with preserved waypoints when toggling Avoid ferries, supports Undo, shows ferry warning banner, and surfaces island errors cleanly', async () => {
    seedAndLoadExistingRoute();

    const advBtn = screen.getByRole('button', { name: /advanced settings/i });
    fireEvent.click(advBtn);

    const avoidFerriesToggle = screen.getByLabelText(/^avoid ferries$/i) as HTMLInputElement;
    expect(avoidFerriesToggle.checked).toBe(true);

    // Disable Avoid ferries -> re-routes existing waypoints with avoidFerries=false and displays ferry warning banner if route contains a ferry
    const ferryRoute = makeRouteResult(CUSTOM_WAYPOINTS, {
      distKm: 38.4,
      ascentM: 310,
      quality: {
        bikeType: 'race',
        passed: true,
        score: 90,
        grade: 'A',
        metrics: {
          totalM: 38400,
          asphaltPct: 100,
          pavedPct: 100,
          smoothPct: 100,
          gravelPct: 0,
          unpavedPct: 0,
          offroadPct: 0,
          cobblesPct: 0,
          otherPct: 0,
          unknownSurfacePct: 0,
        },
        ferry: {
          hasFerry: true,
          ferryCount: 1,
          ferryDistanceKm: 1.2,
        },
        violations: [],
        summary: '100% paved',
      },
    });
    mockRouteFromWaypoints.mockResolvedValueOnce(ferryRoute);

    fireEvent.click(avoidFerriesToggle);

    await waitFor(() => expect(mockRouteFromWaypoints).toHaveBeenCalledTimes(1));
    expect(mockGenerateSmartRoute).not.toHaveBeenCalled();
    expect(mockRouteFromWaypoints.mock.calls[0][0]).toEqual(CUSTOM_WAYPOINTS);
    expect(mockRouteFromWaypoints.mock.calls[0][10]).toBe(false);

    await waitFor(() => {
      const banner = screen.getByTestId('ferry-warning-banner');
      expect(banner.textContent).toContain('Contains ferry crossing (1.2 km)');
    });
    expect(avoidFerriesToggle.checked).toBe(false);

    // Re-enabling Avoid ferries fails on island disconnect -> shows helpful error, preserves route, rolls back checkbox
    mockRouteFromWaypoints.mockRejectedValueOnce(
      new Error(
        "No land route found while 'Avoid ferries' is enabled (e.g. island or ferry-only crossing). Try disabling 'Avoid ferries' in Advanced Settings or moving a waypoint."
      )
    );
    fireEvent.click(avoidFerriesToggle);

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toMatch(/avoid ferries/i);
      expect(screen.getByRole('alert').textContent).not.toMatch(/load limit/i);
    });
    expect(avoidFerriesToggle.checked).toBe(false);
    expect(screen.getAllByText('38.4 km').length).toBeGreaterThan(0);

    // Undo restores original ferry-free route and Avoid ferries=true
    fireEvent.click(screen.getAllByRole('button', { name: /^undo$/i })[0]);
    await waitFor(() => {
      expect(screen.getAllByText('40 km').length).toBeGreaterThan(0);
    });
    expect(avoidFerriesToggle.checked).toBe(true);
    expect(screen.queryByTestId('ferry-warning-banner')).toBeNull();
  });
});
