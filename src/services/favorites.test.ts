import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GeneratedRoute, SurfaceCategory } from '../types';
import {
  clearRouteHistory,
  deleteRouteFromHistory,
  HISTORY_STORAGE_KEY,
  loadRouteHistory,
  saveRouteToHistory,
} from './history';
import {
  clearFavoriteRoutes,
  computeRouteFingerprintForGenerated,
  decodeCoordsDelta,
  decodeSurfacesRle,
  deleteFavoriteRoute,
  encodeCoordsDelta,
  encodeSurfacesRle,
  estimateFavoritesStorageBytes,
  FAVORITES_STORAGE_KEY,
  loadFavoriteRoutes,
  MAX_FAVORITE_ROUTES,
  renameFavoriteRoute,
  restoreRouteFromFavorite,
  saveFavoriteFromHistoryEntry,
  saveFavoriteRoute,
  toggleFavoriteFromHistoryEntry,
  toggleFavoriteRoute,
} from './favorites';

function makeSampleRoute(seed = 1, distKm = 35): GeneratedRoute {
  const latOffset = seed * 0.01;
  const lonOffset = seed * 0.015;
  return {
    coords: [
      [9.1812345 + lonOffset, 48.8612345 + latOffset, 295.44],
      [9.1912345 + lonOffset, 48.8712345 + latOffset, 325.12],
      [9.2012345 + lonOffset, 48.8812345 + latOffset, 310.76],
    ],
    coordSurfaces: ['asphalt', 'asphalt', 'gravel'],
    cumDistKm: [0, distKm / 2, distKm],
    distKm,
    ascentM: 320 + seed * 5,
    descentM: 290 + seed * 5,
    estMinutes: 85 + seed,
    surfaces: {
      asphalt: 25000,
      paved: 0,
      gravel: 10000,
      unpaved: 0,
      cobbles: 0,
      other: 0,
    },
    gpx: '<gpx>bulky-xml-payload</gpx>',
    tcx: '<tcx>bulky-xml-payload</tcx>',
    waypoints: [
      { id: 'wp-start', lat: 48.86123 + latOffset, lon: 9.18123 + lonOffset, label: `Start ${seed}` },
      { id: 'wp-end', lat: 48.88123 + latOffset, lon: 9.20123 + lonOffset, label: `Finish ${seed}` },
    ],
    poisNearby: [
      {
        id: `poi-${seed}`,
        lat: 48.87 + latOffset,
        lon: 9.19 + lonOffset,
        name: `Viewpoint ${seed}`,
        category: 'viewpoint',
      },
    ],
  };
}

function makeLarge120KmRoute(seed: number, pointCount = 3600): GeneratedRoute {
  const coords: [number, number, number][] = [];
  const coordSurfaces: SurfaceCategory[] = [];
  const cumDistKm: number[] = [];
  let lon = 9.0 + seed * 0.02;
  let lat = 48.7 + seed * 0.01;
  let ele = 280;
  for (let i = 0; i < pointCount; i++) {
    lon += 0.00025 * Math.cos(i / 400);
    lat += 0.00022 * Math.sin(i / 350);
    ele += Math.sin(i / 80) * 1.4;
    coords.push([lon, lat, ele]);
    coordSurfaces.push(i % 900 < 750 ? 'asphalt' : 'gravel');
    cumDistKm.push((120 * i) / (pointCount - 1));
  }
  return {
    coords,
    coordSurfaces,
    cumDistKm,
    distKm: 120,
    ascentM: 1450,
    descentM: 1440,
    estMinutes: 270,
    surfaces: { asphalt: 100000, paved: 0, gravel: 20000, unpaved: 0, cobbles: 0, other: 0 },
    gpx: '<gpx/>',
    tcx: '<tcx/>',
    waypoints: [
      { id: 'wp-start', lat: coords[0][1], lon: coords[0][0], label: `Start ${seed}` },
      {
        id: 'wp-mid',
        lat: coords[Math.floor(pointCount / 2)][1],
        lon: coords[Math.floor(pointCount / 2)][0],
        label: `Climb ${seed}`,
        isPoi: true,
      },
      {
        id: 'wp-end',
        lat: coords[pointCount - 1][1],
        lon: coords[pointCount - 1][0],
        label: `End ${seed}`,
      },
    ],
    poisNearby: [
      {
        id: `p-${seed}`,
        lat: coords[100][1],
        lon: coords[100][0],
        name: `Peak ${seed}`,
        category: 'peak',
      },
    ],
  };
}

describe('favorites service', () => {
  beforeEach(() => {
    clearFavoriteRoutes();
    clearRouteHistory();
  });

  it('saves, loads, restores with fresh GPX/TCX, and omits bulky XML from storage', () => {
    const sample = makeSampleRoute(1, 42.5);
    const res = saveFavoriteRoute({
      name: 'Morning Climb',
      mode: 'roundtrip',
      bikeType: 'race',
      elevationPref: 'hilly',
      route: sample,
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.status).toBe('added');
    expect(res.favorites).toHaveLength(1);

    const raw = localStorage.getItem(FAVORITES_STORAGE_KEY) || '';
    expect(raw).not.toContain('bulky-xml-payload');
    expect(raw).not.toContain('"cumDistKm"');
    expect(raw).toContain('"coordsDelta"');
    expect(raw).toContain('"surfacesRle"');

    const loaded = loadFavoriteRoutes();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].name).toBe('Morning Climb');
    expect(loaded[0].coords).toEqual([
      [9.19623, 48.87123, 295.4],
      [9.20623, 48.88123, 325.1],
      [9.21623, 48.89123, 310.8],
    ]);
    expect(loaded[0].coordSurfaces).toEqual(['asphalt', 'asphalt', 'gravel']);

    const restored = restoreRouteFromFavorite(loaded[0]);
    expect(restored.name).toBe('Morning Climb');
    expect(restored.distKm).toBe(42.5);
    expect(restored.cumDistKm).toHaveLength(3);
    expect(restored.cumDistKm[0]).toBe(0);
    expect(restored.cumDistKm[2]).toBeGreaterThan(0);
    expect(restored.gpx).toContain('<gpx version="1.1"');
    expect(restored.gpx).toContain('<name>Morning Climb</name>');
    expect(restored.tcx).toContain('<TrainingCenterDatabase');
  });

  it('round-trips delta-encoded coords and RLE surfaces losslessly', () => {
    const coords: [number, number, number][] = [
      [9.12345, 48.54321, 312.4],
      [9.124, 48.5438, 315.9],
      [9.1231, 48.5441, 310.0],
      [9.12555, 48.54222, 299.5],
    ];
    const encoded = encodeCoordsDelta(coords);
    expect(decodeCoordsDelta(encoded)).toEqual(coords);

    const surfaces: SurfaceCategory[] = ['asphalt', 'asphalt', 'gravel', 'cobbles', 'cobbles', 'cobbles'];
    const rle = encodeSurfacesRle(surfaces);
    expect(rle).toEqual(['a', 2, 'g', 1, 'c', 3]);
    expect(decodeSurfacesRle(rle, surfaces.length)).toEqual(surfaces);
  });

  it('enforces an exact limit of 20 favorites and rejects the 21st without deleting any existing route', () => {
    for (let i = 1; i <= MAX_FAVORITE_ROUTES; i++) {
      const res = saveFavoriteRoute({
        name: `Favorite #${i}`,
        mode: 'roundtrip',
        bikeType: 'race',
        elevationPref: 'rolling',
        route: makeSampleRoute(i, 25 + i),
      });
      expect(res.ok).toBe(true);
    }

    const beforeAttempt = loadFavoriteRoutes();
    expect(beforeAttempt).toHaveLength(20);
    const idsBefore = beforeAttempt.map((f) => f.id);

    // Attempt to add a 21st distinct route
    const rejected = saveFavoriteRoute({
      name: 'Favorite #21 (Overflow)',
      mode: 'roundtrip',
      bikeType: 'gravel',
      elevationPref: 'hilly',
      route: makeSampleRoute(21, 95),
    });

    expect(rejected.ok).toBe(false);
    if (rejected.ok) return;
    expect(rejected.reason).toBe('limit_reached');
    expect(rejected.error).toContain('20 / 20');
    expect(rejected.favorites).toHaveLength(20);

    // Verify nothing was silently deleted or overwritten
    const afterAttempt = loadFavoriteRoutes();
    expect(afterAttempt.map((f) => f.id)).toEqual(idsBefore);
    expect(afterAttempt.some((f) => f.name.includes('Overflow'))).toBe(false);

    // Removing one favorite allows adding the 21st
    const removed = deleteFavoriteRoute(beforeAttempt[19].id);
    expect(removed.ok).toBe(true);
    expect(loadFavoriteRoutes()).toHaveLength(19);

    const addedAfterRemoval = saveFavoriteRoute({
      name: 'Favorite #21 (Now Fits)',
      mode: 'roundtrip',
      bikeType: 'gravel',
      elevationPref: 'hilly',
      route: makeSampleRoute(21, 95),
    });
    expect(addedAfterRemoval.ok).toBe(true);
    expect(loadFavoriteRoutes()).toHaveLength(20);
  });

  it('prevents duplicates by updating in-place on save and removing on toggle (even when 20/20 full)', () => {
    const routeOne = makeSampleRoute(1, 50);
    const first = saveFavoriteRoute({
      name: 'Original Name',
      mode: 'roundtrip',
      bikeType: 'race',
      elevationPref: 'rolling',
      route: routeOne,
    });
    expect(first.ok).toBe(true);

    // Fill remaining 19 slots
    for (let i = 2; i <= MAX_FAVORITE_ROUTES; i++) {
      const res = saveFavoriteRoute({
        name: `Fav ${i}`,
        mode: 'roundtrip',
        bikeType: 'race',
        elevationPref: 'rolling',
        route: makeSampleRoute(i, 30 + i),
      });
      expect(res.ok).toBe(true);
    }
    expect(loadFavoriteRoutes()).toHaveLength(20);

    // Saving the same route again (with a different custom name) updates in-place, not duplicate or rejected
    const updated = saveFavoriteRoute({
      name: 'Renamed Duplicate Route',
      mode: 'roundtrip',
      bikeType: 'race',
      elevationPref: 'rolling',
      route: routeOne,
    });
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.status).toBe('updated');
    expect(updated.favorites).toHaveLength(20);
    expect(
      updated.favorites.filter(
        (f) =>
          f.fingerprint ===
          computeRouteFingerprintForGenerated({
            mode: 'roundtrip',
            bikeType: 'race',
            elevationPref: 'rolling',
            route: routeOne,
          })
      )
    ).toHaveLength(1);
    expect(updated.entry.name).toBe('Renamed Duplicate Route');

    // Toggling the same route removes it cleanly
    const toggledOff = toggleFavoriteRoute({
      name: 'Renamed Duplicate Route',
      mode: 'roundtrip',
      bikeType: 'race',
      elevationPref: 'rolling',
      route: routeOne,
    });
    expect(toggledOff.ok).toBe(true);
    if (!toggledOff.ok) return;
    expect(toggledOff.action).toBe('removed');
    expect(toggledOff.favorites).toHaveLength(19);
  });

  it('supports renaming favorites and rejects empty names', () => {
    const saved = saveFavoriteRoute({
      name: 'Old Name',
      mode: 'roundtrip',
      bikeType: 'asphalt_tour',
      elevationPref: 'flat',
      route: makeSampleRoute(3, 60),
    });
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;

    const badRename = renameFavoriteRoute(saved.entry.id, '   ');
    expect(badRename.ok).toBe(false);
    if (!badRename.ok) expect(badRename.reason).toBe('invalid_name');

    const renamed = renameFavoriteRoute(saved.entry.id, 'TourDeWW Sunday Special');
    expect(renamed.ok).toBe(true);
    expect(loadFavoriteRoutes()[0].name).toBe('TourDeWW Sunday Special');
  });

  it('keeps favorites completely independent of History rotation, deletion, and Clear All', () => {
    const histEntry = saveRouteToHistory({
      name: 'Pinned Ride',
      mode: 'roundtrip',
      bikeType: 'race',
      elevationPref: 'hilly',
      route: makeSampleRoute(1, 55),
    }).entry;

    const favRes = saveFavoriteFromHistoryEntry(histEntry);
    expect(favRes.ok).toBe(true);
    expect(loadFavoriteRoutes()).toHaveLength(1);

    // Rotate history with 15 new routes so 'Pinned Ride' is pushed out of the last 10
    for (let i = 2; i <= 16; i++) {
      saveRouteToHistory({
        name: `New Ride #${i}`,
        mode: 'roundtrip',
        bikeType: 'gravel',
        elevationPref: 'rolling',
        route: makeSampleRoute(i, 20 + i),
      });
    }

    const historyAfterRotation = loadRouteHistory();
    expect(historyAfterRotation).toHaveLength(10);
    expect(historyAfterRotation.some((h) => h.id === histEntry.id)).toBe(false);

    // Favorite is still safely preserved
    expect(loadFavoriteRoutes()).toHaveLength(1);
    expect(loadFavoriteRoutes()[0].name).toBe('Pinned Ride');

    // Deleting a history item or clearing all history never deletes favorites
    deleteRouteFromHistory(historyAfterRotation[0].id);
    clearRouteHistory();
    expect(loadRouteHistory()).toEqual([]);
    expect(loadFavoriteRoutes()).toHaveLength(1);
    expect(loadFavoriteRoutes()[0].name).toBe('Pinned Ride');

    // Toggling the same history entry again removes it from favorites
    const toggledOff = toggleFavoriteFromHistoryEntry(histEntry);
    expect(toggledOff.ok).toBe(true);
    if (toggledOff.ok) expect(toggledOff.action).toBe('removed');
    expect(loadFavoriteRoutes()).toEqual([]);
  });

  it('handles QuotaExceededError gracefully without deleting existing favorites', () => {
    const first = saveFavoriteRoute({
      name: 'Pre-existing Favorite',
      mode: 'roundtrip',
      bikeType: 'race',
      elevationPref: 'rolling',
      route: makeSampleRoute(1, 40),
    });
    expect(first.ok).toBe(true);

    const quotaErr = new DOMException('Quota exceeded', 'QuotaExceededError');
    const setItemSpy = vi.spyOn(localStorage, 'setItem').mockImplementationOnce(() => {
      throw quotaErr;
    });

    const failed = saveFavoriteRoute({
      name: 'Too Big For Quota',
      mode: 'roundtrip',
      bikeType: 'mtb',
      elevationPref: 'hilly',
      route: makeSampleRoute(2, 110),
    });

    expect(setItemSpy).toHaveBeenCalledTimes(1);
    expect(failed.ok).toBe(false);
    if (!failed.ok) {
      expect(failed.reason).toBe('quota_exceeded');
      expect(failed.error.toLowerCase()).toContain('quota');
      expect(failed.favorites).toHaveLength(1);
    }

    // Generic storage-blocked failure also preserves existing favorites
    setItemSpy.mockImplementationOnce(() => {
      throw new Error('SecurityError: storage disabled');
    });
    const blocked = saveFavoriteRoute({
      name: 'Storage Blocked Ride',
      mode: 'roundtrip',
      bikeType: 'mtb',
      elevationPref: 'hilly',
      route: makeSampleRoute(3, 80),
    });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.reason).toBe('storage_error');
      expect(blocked.favorites).toHaveLength(1);
    }

    // Existing favorite must remain completely intact in storage
    const loaded = loadFavoriteRoutes();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].name).toBe('Pre-existing Favorite');
  });

  it('stores 20 full 120 km routes compactly well below the 5 MB localStorage limit', () => {
    for (let i = 1; i <= MAX_FAVORITE_ROUTES; i++) {
      const res = saveFavoriteRoute({
        name: `Long Ride ${i} (120 km)`,
        mode: 'roundtrip',
        bikeType: 'race',
        elevationPref: 'hilly',
        route: makeLarge120KmRoute(i, 3600),
      });
      expect(res.ok).toBe(true);
    }

    expect(loadFavoriteRoutes()).toHaveLength(20);
    const bytes = estimateFavoritesStorageBytes();
    // Even counting 2 bytes per UTF-16 char, 20 x 120km routes should be well under 2.5 MB
    expect(bytes).toBeGreaterThan(0);
    expect(bytes).toBeLessThan(2.5 * 1024 * 1024);
  });

  it('migrates/loads legacy uncompressed favorite objects, legacy history entries, and recovers from corrupt JSON', () => {
    // 1. Legacy favorite format (plain coords, createdAt instead of savedAt, missing fingerprint & optional fields)
    const legacyFavoritePayload = [
      {
        id: 'legacy-fav-1',
        createdAt: '2025-05-01T08:00:00.000Z',
        name: 'Legacy Solitude Loop',
        mode: 'roundtrip',
        bikeType: 'race',
        elevationPref: 'hilly',
        distKm: 44.2,
        ascentM: 510,
        descentM: 505,
        estMinutes: 115,
        waypoints: [
          { id: 'wp-start', lat: 48.86, lon: 9.18, label: 'Kornwestheim' },
          { id: 'wp-end', lat: 48.86, lon: 9.18, label: 'Kornwestheim (Finish)' },
        ],
        coords: [
          [9.18, 48.86, 290],
          [9.08, 48.79, 494],
        ],
      },
      // Malformed entry that should be ignored without crashing
      { id: '', name: 'Broken', coords: [] },
    ];
    localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(legacyFavoritePayload));

    const loadedFavs = loadFavoriteRoutes();
    expect(loadedFavs).toHaveLength(1);
    expect(loadedFavs[0].id).toBe('legacy-fav-1');
    expect(loadedFavs[0].name).toBe('Legacy Solitude Loop');
    expect(loadedFavs[0].savedAt).toBe('2025-05-01T08:00:00.000Z');
    expect(loadedFavs[0].fingerprint).toBeTruthy();
    expect(loadedFavs[0].coordSurfaces).toEqual(['other', 'other']);
    expect(loadedFavs[0].cumDistKm).toHaveLength(2);
    expect(loadedFavs[0].poisNearby).toEqual([]);

    // 2. Existing legacy history entries (no favorite fields) remain 100% compatible
    const legacyHistory = [
      {
        id: 'hist-legacy-1',
        createdAt: '2025-04-10T09:30:00.000Z',
        name: 'Older History Ride',
        mode: 'point_to_point',
        bikeType: 'gravel',
        elevationPref: 'rolling',
        distKm: 31.4,
        ascentM: 280,
        descentM: 250,
        estMinutes: 88,
        surfaces: { asphalt: 15000, paved: 0, gravel: 16400, unpaved: 0, cobbles: 0, other: 0 },
        waypoints: [
          { id: 'wp-start', lat: 48.86, lon: 9.18, label: 'Start' },
          { id: 'wp-end', lat: 48.95, lon: 9.25, label: 'End' },
        ],
        poisNearby: [],
        coords: [
          [9.18, 48.86, 290],
          [9.25, 48.95, 320],
        ],
        coordSurfaces: ['asphalt', 'gravel'],
        cumDistKm: [0, 31.4],
      },
    ];
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(legacyHistory));

    const loadedHist = loadRouteHistory();
    expect(loadedHist).toHaveLength(1);
    const promoted = saveFavoriteFromHistoryEntry(loadedHist[0]);
    expect(promoted.ok).toBe(true);
    expect(loadFavoriteRoutes()).toHaveLength(2);

    // 3. Corrupted JSON in favorites storage returns empty array safely
    localStorage.setItem(FAVORITES_STORAGE_KEY, '{corrupt-json');
    expect(loadFavoriteRoutes()).toEqual([]);

    // 4. Legacy entries without activityMode default to 'cycling'; running entries persist & restore as Running
    expect(loadedFavs[0].activityMode).toBe('cycling');
    expect(loadedHist[0].activityMode).toBe('cycling');

    const runSave = saveFavoriteRoute({
      name: 'Kornwestheim Park Run',
      activityMode: 'running',
      mode: 'roundtrip',
      bikeType: 'race',
      elevationPref: 'flat',
      route: { ...makeSampleRoute(9, 10), activityMode: 'running' },
    });
    expect(runSave.ok).toBe(true);
    if (runSave.ok) {
      expect(runSave.entry.activityMode).toBe('running');
      expect(runSave.entry.fingerprint.startsWith('run|')).toBe(true);
      const reloaded = loadFavoriteRoutes().find((f) => f.id === runSave.entry.id);
      expect(reloaded?.activityMode).toBe('running');
      const restored = restoreRouteFromFavorite(reloaded!);
      expect(restored.activityMode).toBe('running');
      expect(restored.gpx).toContain('<type>Running</type>');
      expect(restored.tcx).toContain('<Course Sport="Running">');
    }
  });
});
