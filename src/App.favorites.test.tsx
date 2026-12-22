import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GeneratedRoute } from './types';
import { clearRouteHistory, saveRouteToHistory } from './services/history';
import {
  clearFavoriteRoutes,
  loadFavoriteRoutes,
  MAX_FAVORITE_ROUTES,
  saveFavoriteRoute,
} from './services/favorites';
import App from './App';

vi.mock('./components/RouteMap', () => ({
  RouteMap: () => <div data-testid="mock-route-map" />,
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

function makeRoute(seed = 1): GeneratedRoute {
  const off = seed * 0.01;
  return {
    coords: [
      [9.18 + off, 48.86 + off, 290],
      [9.19 + off, 48.87 + off, 360],
      [9.20 + off, 48.86 + off, 295],
    ],
    coordSurfaces: ['asphalt', 'asphalt', 'asphalt'],
    cumDistKm: [0, 15, 32],
    distKm: 32,
    ascentM: 380,
    descentM: 375,
    estMinutes: 82,
    surfaces: { asphalt: 32000, paved: 0, gravel: 0, unpaved: 0, cobbles: 0, other: 0 },
    gpx: '<gpx/>',
    tcx: '<tcx/>',
    waypoints: [
      { id: 'wp-start', lat: 48.86 + off, lon: 9.18 + off, label: `Start ${seed}` },
      { id: 'wp-end', lat: 48.86 + off, lon: 9.20 + off, label: `Finish ${seed}` },
    ],
    poisNearby: [],
  };
}

describe('App favorites integration', () => {
  beforeEach(() => {
    clearFavoriteRoutes();
    clearRouteHistory();
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: undefined,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('favorites active route, syncs custom rename, survives Clear History, and exports via ExportModal', () => {
    saveRouteToHistory({
      name: 'Kornwestheim Solitude Loop',
      mode: 'roundtrip',
      bikeType: 'race',
      elevationPref: 'hilly',
      route: makeRoute(1),
    });

    render(<App />);

    // Open History tab and load the saved history route
    fireEvent.click(screen.getByRole('button', { name: /history \(1\)/i }));
    fireEvent.click(screen.getByText('Kornwestheim Solitude Loop'));

    // Toggle favorite in top header
    const headerFavBtn = screen.getByRole('button', {
      name: /save current route to favorites/i,
    });
    expect(headerFavBtn.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(headerFavBtn);

    const activeFavBtn = screen.getByRole('button', {
      name: /remove current route from favorites/i,
    });
    expect(activeFavBtn.getAttribute('aria-pressed')).toBe('true');
    expect(loadFavoriteRoutes()).toHaveLength(1);

    // Rename the active route -> favorite name must update in sync
    fireEvent.click(screen.getByRole('button', { name: /rename/i }));
    const routeNameInput = screen.getByLabelText(/^route name$/i) as HTMLInputElement;
    fireEvent.change(routeNameInput, { target: { value: 'TourDeWW Custom Sunset Ride' } });
    fireEvent.click(screen.getByRole('button', { name: /save route name/i }));

    expect(loadFavoriteRoutes()[0].name).toBe('TourDeWW Custom Sunset Ride');

    // Clear all History -> favorite must remain untouched
    fireEvent.click(screen.getByRole('button', { name: /history \(1\)/i }));
    fireEvent.click(screen.getByRole('button', { name: /clear all/i }));
    expect(loadFavoriteRoutes()).toHaveLength(1);
    expect(loadFavoriteRoutes()[0].name).toBe('TourDeWW Custom Sunset Ride');

    // Open Favorites tab & trigger Share / Export reusing ExportModal
    fireEvent.click(screen.getByRole('button', { name: /favorites \(1\/20\)/i }));
    fireEvent.click(
      screen.getByRole('button', { name: /export or share tourdeww custom sunset ride/i })
    );

    const exportInput = screen.getByLabelText(/route and export name/i) as HTMLInputElement;
    expect(exportInput.value).toBe('TourDeWW Custom Sunset Ride');
    expect(screen.getByText(/Export file: TourDeWW-Custom-Sunset-Ride\.gpx/i)).toBeTruthy();
  });

  it('shows clear 20 / 20 limit warning when trying to favorite a 21st route from History', () => {
    for (let i = 1; i <= MAX_FAVORITE_ROUTES; i++) {
      saveFavoriteRoute({
        name: `Fav Route ${i}`,
        mode: 'roundtrip',
        bikeType: 'race',
        elevationPref: 'rolling',
        route: makeRoute(i),
      });
    }
    saveRouteToHistory({
      name: 'Route 21 Candidate',
      mode: 'roundtrip',
      bikeType: 'gravel',
      elevationPref: 'hilly',
      route: makeRoute(21),
    });

    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: /history \(1\)/i }));
    fireEvent.click(
      screen.getByRole('button', { name: /add route 21 candidate to favorites/i })
    );

    const alerts = screen.getAllByRole('alert');
    expect(alerts.some((el) => el.textContent?.includes('20 / 20'))).toBe(true);
    expect(loadFavoriteRoutes()).toHaveLength(20);
    expect(loadFavoriteRoutes().some((f) => f.name === 'Route 21 Candidate')).toBe(false);
  });
});
