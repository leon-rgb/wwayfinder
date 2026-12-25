import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GeneratedRoute } from '../types';
import {
  clearRouteHistory,
  deleteRouteFromHistory,
  HISTORY_STORAGE_KEY,
  loadRouteHistory,
  MAX_HISTORY_ITEMS,
  restoreRouteFromHistory,
  saveRouteToHistory,
} from './history';

function makeSampleRoute(distKm = 35): GeneratedRoute {
  return {
    coords: [
      [9.1812345, 48.8612345, 295.44],
      [9.1912345, 48.8712345, 325.12],
    ],
    coordSurfaces: ['asphalt', 'gravel'],
    cumDistKm: [0, distKm],
    distKm,
    ascentM: 320,
    descentM: 290,
    estMinutes: 85,
    surfaces: {
      asphalt: 25000,
      paved: 0,
      gravel: 10000,
      unpaved: 0,
      cobbles: 0,
      other: 0,
    },
    gpx: '<gpx>bulky</gpx>',
    tcx: '<tcx>bulky</tcx>',
    waypoints: [
      { id: 'wp-start', lat: 48.86123, lon: 9.18123, label: 'Kornwestheim' },
      { id: 'wp-end', lat: 48.87123, lon: 9.19123, label: 'Kornwestheim (Finish)' },
    ],
    poisNearby: [{ id: 'p1', lat: 48.87, lon: 9.19, name: 'Viewpoint', category: 'viewpoint' }],
  };
}

describe('route history service', () => {
  beforeEach(() => {
    clearRouteHistory();
  });

  it('saves routes and restores them with freshly regenerated GPX and TCX', () => {
    const saved = saveRouteToHistory({
      name: 'Morning Climb',
      mode: 'roundtrip',
      bikeType: 'race',
      elevationPref: 'hilly',
      route: makeSampleRoute(42),
    });

    expect(saved.history).toHaveLength(1);
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY) || '';
    expect(raw).not.toContain('bulky');

    const loaded = loadRouteHistory();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].name).toBe('Morning Climb');

    const restored = restoreRouteFromHistory(loaded[0]);
    expect(restored.distKm).toBe(42);
    expect(restored.gpx).toContain('<gpx version="1.1"');
    expect(restored.gpx).toContain('<name>Morning Climb</name>');
    expect(restored.tcx).toContain('<TrainingCenterDatabase');
  });

  it('enforces a strict FIFO limit of 10 routes and updates matching id in-place', () => {
    let firstId = '';
    for (let i = 1; i <= 12; i++) {
      const res = saveRouteToHistory({
        name: `Ride #${i}`,
        mode: 'roundtrip',
        bikeType: 'race',
        elevationPref: 'rolling',
        route: makeSampleRoute(20 + i),
      });
      if (i === 1) firstId = res.entry.id;
      if (i === 5) {
        saveRouteToHistory({
          id: res.entry.id,
          name: 'Ride #5 Edited',
          mode: 'roundtrip',
          bikeType: 'gravel',
          elevationPref: 'hilly',
          route: makeSampleRoute(48),
        });
      }
    }

    const all = loadRouteHistory();
    expect(all).toHaveLength(MAX_HISTORY_ITEMS);
    expect(all[0].name).toBe('Ride #12');
    expect(all.some((e) => e.id === firstId)).toBe(false);
    expect(all.filter((e) => e.name.startsWith('Ride #5'))).toHaveLength(1);
    expect(all.find((e) => e.name === 'Ride #5 Edited')?.distKm).toBe(48);
  });

  it('supports deleting single entries, clearing all, and recovering from corrupted JSON', () => {
    const a = saveRouteToHistory({
      name: 'Route A',
      mode: 'roundtrip',
      bikeType: 'race',
      elevationPref: 'flat',
      route: makeSampleRoute(25),
    }).entry;
    const b = saveRouteToHistory({
      name: 'Route B',
      mode: 'point_to_point',
      bikeType: 'mtb',
      elevationPref: 'hilly',
      route: makeSampleRoute(30),
    }).entry;

    const afterDelete = deleteRouteFromHistory(a.id);
    expect(afterDelete.map((x) => x.id)).toEqual([b.id]);

    clearRouteHistory();
    expect(loadRouteHistory()).toEqual([]);

    vi.spyOn(Storage.prototype, 'getItem').mockReturnValueOnce('{bad json');
    expect(loadRouteHistory()).toEqual([]);
  });

  it('defaults legacy history entries without activityMode to cycling and restores running entries properly', () => {
    const legacy = [
      {
        id: 'hist-legacy',
        createdAt: '2025-01-01T00:00:00.000Z',
        name: 'Legacy Ride',
        mode: 'roundtrip',
        bikeType: 'race',
        elevationPref: 'rolling',
        distKm: 30,
        ascentM: 200,
        descentM: 200,
        estMinutes: 75,
        surfaces: { asphalt: 30000, paved: 0, gravel: 0, unpaved: 0, cobbles: 0, other: 0 },
        waypoints: [
          { id: 'wp-start', lat: 48.86, lon: 9.18, label: 'Start' },
          { id: 'wp-end', lat: 48.86, lon: 9.18, label: 'Finish' },
        ],
        poisNearby: [],
        coords: [
          [9.18, 48.86, 290],
          [9.19, 48.87, 300],
        ],
        coordSurfaces: ['asphalt', 'asphalt'],
        cumDistKm: [0, 30],
      },
    ];
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(legacy));
    const loadedLegacy = loadRouteHistory();
    expect(loadedLegacy[0].activityMode).toBe('cycling');

    const savedRun = saveRouteToHistory({
      name: 'Morning 10k Run',
      activityMode: 'running',
      mode: 'roundtrip',
      bikeType: 'race',
      elevationPref: 'flat',
      route: { ...makeSampleRoute(10), activityMode: 'running' },
    });
    expect(savedRun.entry.activityMode).toBe('running');
    const restoredRun = restoreRouteFromHistory(loadRouteHistory()[0]);
    expect(restoredRun.activityMode).toBe('running');
    expect(restoredRun.gpx).toContain('<type>Running</type>');
    expect(restoredRun.tcx).toContain('<Course Sport="Running">');
  });
});
