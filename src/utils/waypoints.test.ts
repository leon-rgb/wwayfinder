import { describe, expect, it } from 'vitest';
import type { Waypoint } from '../types';
import {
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
