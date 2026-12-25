import { describe, expect, it } from 'vitest';
import type { POI, Waypoint } from '../types';
import {
  buildExportFilename,
  cleanHighlightLabel,
  extractPlaceName,
  generateRouteName,
} from './routeName';

describe('extractPlaceName & cleanHighlightLabel', () => {
  it('extracts concise town or landmark names from geocoder strings', () => {
    expect(extractPlaceName('Stuttgarter Straße 58, Kornwestheim, Germany')).toBe('Kornwestheim');
    expect(extractPlaceName('58, Stuttgarter Straße, Kornwestheim, Landkreis Ludwigsburg, Baden-Württemberg, 70806, Deutschland')).toBe('Kornwestheim');
    expect(extractPlaceName('Kornwestheim (Finish)')).toBe('Kornwestheim');
    expect(extractPlaceName('48.8612, 9.1855')).toBe('');
  });

  it('cleans redundant suffixes from highlight labels', () => {
    expect(cleanHighlightLabel('Schloss Solitude (Climb)')).toBe('Schloss Solitude');
    expect(cleanHighlightLabel('Birkenkopf (Summit)')).toBe('Birkenkopf');
    expect(cleanHighlightLabel('Rotenberg Grabkapelle')).toBe('Rotenberg Grabkapelle');
  });
});

describe('generateRouteName', () => {
  const baseCoords: [number, number, number][] = [
    [9.185, 48.861, 290],
    [9.14, 48.82, 360],
    [9.084, 48.787, 494],
    [9.185, 48.861, 290],
  ];

  it('builds a descriptive round-trip name preferring scenic highlights over supermarket stops', () => {
    const waypoints: Waypoint[] = [
      { id: 'wp-start', lat: 48.861, lon: 9.185, label: 'Stuttgarter Straße 58, Kornwestheim, Germany' },
      { id: 'wp-stop', lat: 48.84, lon: 9.16, label: 'REWE Markt', isPoi: true },
      { id: 'wp-hi', lat: 48.787, lon: 9.084, label: 'Schloss Solitude (Climb)', isPoi: true },
      { id: 'wp-end', lat: 48.861, lon: 9.185, label: 'Stuttgarter Straße 58, Kornwestheim, Germany (Finish)' },
    ];

    const name = generateRouteName({
      mode: 'roundtrip',
      waypoints,
      poisNearby: [],
      coords: baseCoords,
      distKm: 39.9,
      ascentM: 458,
      bikeType: 'race',
      elevationPref: 'hilly',
    });

    expect(name).toBe('Kornwestheim – Schloss Solitude Loop · 39.9 km · ↑458m');
  });

  it('picks nearby scenic POIs when route only has generic Via Points', () => {
    const waypoints: Waypoint[] = [
      { id: 'wp-start', lat: 48.861, lon: 9.185, label: 'Kornwestheim' },
      { id: 'wp-1', lat: 48.82, lon: 9.14, label: 'Via Point 1' },
      { id: 'wp-2', lat: 48.787, lon: 9.084, label: 'Via Point 2' },
      { id: 'wp-end', lat: 48.861, lon: 9.185, label: 'Kornwestheim (Finish)' },
    ];
    const poisNearby: POI[] = [
      { id: 'p-far', lat: 48.99, lon: 9.35, name: 'Far Peak', category: 'peak' },
      { id: 'p-near', lat: 48.7875, lon: 9.0842, name: 'Birkenkopf', category: 'peak' },
    ];

    const name = generateRouteName({
      mode: 'roundtrip',
      waypoints,
      poisNearby,
      coords: baseCoords,
      distKm: 35.2,
      ascentM: 410,
      bikeType: 'race',
      elevationPref: 'hilly',
    });

    expect(name).toBe('Kornwestheim – Birkenkopf Loop · 35.2 km · ↑410m');
  });

  it('falls back to terrain & bike flavor when no highlight is found', () => {
    const waypoints: Waypoint[] = [
      { id: 'wp-start', lat: 48.861, lon: 9.185, label: 'Kornwestheim' },
      { id: 'wp-1', lat: 48.88, lon: 9.21, label: 'Via Point 1' },
      { id: 'wp-end', lat: 48.861, lon: 9.185, label: 'Kornwestheim (Finish)' },
    ];

    const name = generateRouteName({
      mode: 'roundtrip',
      waypoints,
      poisNearby: [],
      coords: baseCoords,
      distKm: 42,
      ascentM: 520,
      bikeType: 'gravel',
      elevationPref: 'hilly',
    });

    expect(name).toBe('Kornwestheim Gravel Hilly Loop · 42 km · ↑520m');
  });

  it('formats point-to-point routes with arrows and optional highlights', () => {
    const waypoints: Waypoint[] = [
      { id: 'wp-start', lat: 48.861, lon: 9.185, label: 'Kornwestheim' },
      { id: 'wp-mid', lat: 48.875, lon: 9.24, label: 'Neckarradweg' },
      { id: 'wp-end', lat: 48.897, lon: 9.192, label: 'Ludwigsburg' },
    ];

    const name = generateRouteName({
      mode: 'point_to_point',
      waypoints,
      poisNearby: [],
      coords: baseCoords,
      distKm: 22.5,
      ascentM: 180,
      bikeType: 'asphalt_tour',
      elevationPref: 'rolling',
    });

    expect(name).toBe('Kornwestheim → Ludwigsburg via Neckarradweg · 22.5 km · ↑180m');
  });

  it('formats Running names cleanly without cycling bike tags', () => {
    const waypoints: Waypoint[] = [
      { id: 'wp-start', lat: 48.861, lon: 9.185, label: 'Kornwestheim' },
      { id: 'wp-1', lat: 48.88, lon: 9.21, label: 'Via Point 1' },
      { id: 'wp-end', lat: 48.861, lon: 9.185, label: 'Kornwestheim (Finish)' },
    ];
    expect(
      generateRouteName({
        activityMode: 'running',
        mode: 'roundtrip',
        waypoints,
        poisNearby: [],
        coords: baseCoords,
        distKm: 10,
        ascentM: 50,
        bikeType: 'gravel',
        elevationPref: 'flat',
      })
    ).toBe('Kornwestheim Flat Run · 10 km · ↑50m');

    expect(
      generateRouteName({
        activityMode: 'running',
        mode: 'roundtrip',
        waypoints: [
          { id: 'wp-start', lat: 48.861, lon: 9.185, label: 'Kornwestheim' },
          { id: 'wp-hi', lat: 48.875, lon: 9.22, label: 'Favoritepark', isPoi: true },
          { id: 'wp-end', lat: 48.861, lon: 9.185, label: 'Kornwestheim (Finish)' },
        ],
        poisNearby: [],
        coords: baseCoords,
        distKm: 8.5,
        ascentM: 65,
        bikeType: 'mtb',
        elevationPref: 'rolling',
      })
    ).toBe('Kornwestheim – Favoritepark Run · 8.5 km · ↑65m');
  });
});

describe('buildExportFilename', () => {
  it('transliterates German umlauts, converts arrows cleanly, and falls back safely', () => {
    expect(buildExportFilename('Kornwestheim – Bärensee & Schloß Solitude · 40 km · ↑450m', 'gpx')).toBe(
      'Kornwestheim-Baerensee-Schloss-Solitude-40-km-450m.gpx'
    );
    expect(buildExportFilename('Kornwestheim → Ludwigsburg · 22.5 km', 'tcx')).toBe(
      'Kornwestheim-to-Ludwigsburg-22.5-km.tcx'
    );
    expect(buildExportFilename('   ', 'gpx')).toBe('wwayfinder-route.gpx');
    expect(buildExportFilename('A'.repeat(120), 'gpx').length).toBeLessThanOrEqual(76);
  });
});
