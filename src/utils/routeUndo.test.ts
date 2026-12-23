import { describe, expect, it } from 'vitest';
import type { GeneratedRoute } from '../types';
import {
  cloneRouteSnapshot,
  MAX_UNDO_STEPS,
  popUndoSnapshot,
  pushUndoSnapshot,
  type RouteUndoEntry,
} from './routeUndo';

function makeRoute(label: string, distKm = 35): GeneratedRoute {
  return {
    coords: [
      [9.18, 48.86, 290],
      [9.22, 48.88, 310],
    ],
    coordSurfaces: ['asphalt', 'asphalt'],
    cumDistKm: [0, distKm],
    distKm,
    ascentM: 220,
    descentM: 220,
    estMinutes: 90,
    surfaces: { asphalt: 90, paved: 10, gravel: 0, unpaved: 0, cobbles: 0, other: 0 },
    gpx: '<gpx/>',
    tcx: '<tcx/>',
    waypoints: [
      { id: 'wp-start', lat: 48.86, lon: 9.18, label: `${label} Start` },
      { id: 'wp-end', lat: 48.88, lon: 9.22, label: `${label} End` },
    ],
    poisNearby: [{ id: 'p1', lat: 48.87, lon: 9.2, name: 'Fountain', category: 'water' }],
  };
}

describe('routeUndo utilities', () => {
  it('clones snapshots cleanly so mutating route arrays does not corrupt stored entries', () => {
    const route = makeRoute('Original');
    const stack = pushUndoSnapshot([], route, 'Moved waypoint', undefined, {
      routeName: 'Original Name',
      isCustomName: true,
      options: {
        bikeType: 'race',
        elevationPref: 'rolling',
        avoidCities: true,
        weatherMode: 'auto',
      },
    });

    route.waypoints[0].label = 'Mutated Live';
    route.waypoints.push({ id: 'extra', lat: 48.9, lon: 9.2, label: 'Extra' });
    route.poisNearby[0].name = 'Mutated POI';

    const { entry, nextStack } = popUndoSnapshot(stack);
    expect(nextStack).toEqual([]);
    expect(entry?.actionLabel).toBe('Moved waypoint');
    expect(entry?.route.waypoints).toHaveLength(2);
    expect(entry?.route.waypoints[0].label).toBe('Original Start');
    expect(entry?.route.poisNearby[0].name).toBe('Fountain');
    expect(entry?.options).toEqual({
      bikeType: 'race',
      elevationPref: 'rolling',
      avoidCities: true,
      weatherMode: 'auto',
    });

    const isolated = cloneRouteSnapshot(entry!.route);
    isolated.waypoints[0].label = 'Changed Clone';
    expect(entry?.route.waypoints[0].label).toBe('Original Start');
  });

  it('pops in LIFO order and returns null safely on empty stack', () => {
    let stack: RouteUndoEntry[] = [];
    stack = pushUndoSnapshot(stack, makeRoute('Step 1', 20), 'Added waypoint');
    stack = pushUndoSnapshot(stack, makeRoute('Step 2', 30), 'Moved waypoint');

    const firstPop = popUndoSnapshot(stack);
    expect(firstPop.entry?.actionLabel).toBe('Moved waypoint');
    expect(firstPop.entry?.route.distKm).toBe(30);

    const secondPop = popUndoSnapshot(firstPop.nextStack);
    expect(secondPop.entry?.actionLabel).toBe('Added waypoint');
    expect(secondPop.entry?.route.distKm).toBe(20);

    const emptyPop = popUndoSnapshot(secondPop.nextStack);
    expect(emptyPop.entry).toBeNull();
    expect(emptyPop.nextStack).toEqual([]);
  });

  it('caps the undo history to MAX_UNDO_STEPS keeping the newest edits', () => {
    let stack: RouteUndoEntry[] = [];
    for (let i = 1; i <= MAX_UNDO_STEPS + 5; i++) {
      stack = pushUndoSnapshot(stack, makeRoute(`R${i}`, i), `Edit ${i}`);
    }
    expect(stack).toHaveLength(MAX_UNDO_STEPS);
    expect(stack[0].actionLabel).toBe('Edit 6');
    expect(stack[stack.length - 1].actionLabel).toBe(`Edit ${MAX_UNDO_STEPS + 5}`);
  });
});
