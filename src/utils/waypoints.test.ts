import { describe, expect, it } from 'vitest';
import type { Waypoint } from '../types';
import {
  canRemoveWaypoint,
  findOptimalWaypointInsertIndex,
  insertWaypointAtPlacement,
  moveWaypointByIndex,
} from './waypoints';

const SAMPLE_WPS: Waypoint[] = [
  { id: 'wp-start', lat: 48.86, lon: 9.18, label: 'Start' },
  { id: 'wp-mid', lat: 48.88, lon: 9.22, label: 'Mid' },
  { id: 'wp-end', lat: 48.90, lon: 9.18, label: 'End' },
];

describe('findOptimalWaypointInsertIndex', () => {
  it('handles empty and single-element waypoint arrays', () => {
    expect(findOptimalWaypointInsertIndex([], 48.86, 9.18)).toBe(0);
    expect(findOptimalWaypointInsertIndex([SAMPLE_WPS[0]], 48.87, 9.19)).toBe(1);
  });

  it('inserts into the segment with minimal added distance', () => {
    // Point directly between wp-start (48.86, 9.18) and wp-mid (48.88, 9.22)
    expect(findOptimalWaypointInsertIndex(SAMPLE_WPS, 48.87, 9.20)).toBe(1);
    // Point directly between wp-mid (48.88, 9.22) and wp-end (48.90, 9.18)
    expect(findOptimalWaypointInsertIndex(SAMPLE_WPS, 48.89, 9.20)).toBe(2);
  });
});

describe('insertWaypointAtPlacement', () => {
  const newWp: Waypoint = { id: 'wp-new', lat: 48.89, lon: 9.20, label: 'Scenic Spot' };

  it('inserts at start, end, or optimal position', () => {
    expect(insertWaypointAtPlacement(SAMPLE_WPS, newWp, 'start').map((w) => w.id)).toEqual([
      'wp-new',
      'wp-start',
      'wp-mid',
      'wp-end',
    ]);
    expect(insertWaypointAtPlacement(SAMPLE_WPS, newWp, 'end').map((w) => w.id)).toEqual([
      'wp-start',
      'wp-mid',
      'wp-end',
      'wp-new',
    ]);
    expect(insertWaypointAtPlacement(SAMPLE_WPS, newWp, 'optimal').map((w) => w.id)).toEqual([
      'wp-start',
      'wp-mid',
      'wp-new',
      'wp-end',
    ]);
  });
});

describe('moveWaypointByIndex', () => {
  it('moves waypoints up and down and ignores out-of-bounds moves', () => {
    expect(moveWaypointByIndex(SAMPLE_WPS, 2, 0).map((w) => w.id)).toEqual([
      'wp-end',
      'wp-start',
      'wp-mid',
    ]);
    expect(moveWaypointByIndex(SAMPLE_WPS, 0, 1).map((w) => w.id)).toEqual([
      'wp-mid',
      'wp-start',
      'wp-end',
    ]);
    expect(moveWaypointByIndex(SAMPLE_WPS, -1, 1)).toBe(SAMPLE_WPS);
    expect(moveWaypointByIndex(SAMPLE_WPS, 1, 5)).toBe(SAMPLE_WPS);
    expect(moveWaypointByIndex(SAMPLE_WPS, 1, 1)).toBe(SAMPLE_WPS);
  });
});

describe('canRemoveWaypoint', () => {
  it('blocks deletion when <= 2 waypoints remain', () => {
    const twoWps = SAMPLE_WPS.slice(0, 2);
    expect(canRemoveWaypoint(twoWps, 0, 'point_to_point')).toEqual({
      allowed: false,
      reason: 'At least 2 waypoints required',
    });
    expect(canRemoveWaypoint(twoWps, 1, 'roundtrip')).toEqual({
      allowed: false,
      reason: 'At least 2 waypoints required',
    });
  });

  it('prevents collapsing a 3-waypoint round-trip down to identical Start/Finish points', () => {
    const roundtrip3: Waypoint[] = [
      { id: 'wp-start', lat: 48.86, lon: 9.18, label: 'Start' },
      { id: 'wp-via-1', lat: 48.90, lon: 9.22, label: 'Via 1' },
      { id: 'wp-end', lat: 48.86, lon: 9.18, label: 'Finish' },
    ];
    expect(canRemoveWaypoint(roundtrip3, 1, 'roundtrip')).toEqual({
      allowed: false,
      reason: 'Round-trip needs at least 1 via point',
    });
    // Removing Start or Finish leaves 2 distinct points (valid route)
    expect(canRemoveWaypoint(roundtrip3, 0, 'roundtrip').allowed).toBe(true);
    expect(canRemoveWaypoint(roundtrip3, 2, 'roundtrip').allowed).toBe(true);

    // 4-waypoint round-trip allows deleting any intermediate via point
    const roundtrip4: Waypoint[] = [
      roundtrip3[0],
      roundtrip3[1],
      { id: 'wp-via-2', lat: 48.89, lon: 9.14, label: 'Via 2' },
      roundtrip3[2],
    ];
    expect(canRemoveWaypoint(roundtrip4, 1, 'roundtrip').allowed).toBe(true);

    // 3-waypoint point-to-point with distinct Start & End allows removing the middle point
    expect(canRemoveWaypoint(SAMPLE_WPS, 1, 'point_to_point').allowed).toBe(true);
  });
});
