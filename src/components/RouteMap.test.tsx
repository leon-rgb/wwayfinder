import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { RouteMap } from './RouteMap';
import type { Waypoint } from '../types';

const leafletMocks = vi.hoisted(() => {
  const mockBounds = { _mock: 'bounds' };
  const callOrder: string[] = [];
  const mapInstance = {
    invalidateSize: vi.fn(() => callOrder.push('invalidateSize')),
    fitBounds: vi.fn(() => callOrder.push('fitBounds')),
    setView: vi.fn(() => callOrder.push('setView')),
    on: vi.fn(),
    remove: vi.fn(),
    removeLayer: vi.fn(),
  };
  const polylineCalls: { latlngs: [number, number][]; opts: Record<string, unknown> }[] = [];
  const polyline = vi.fn((latlngs: [number, number][], opts: Record<string, unknown>) => {
    polylineCalls.push({ latlngs, opts });
    const line = {
      addTo: () => line,
      on: vi.fn(),
      getBounds: () => mockBounds,
    };
    return line;
  });
  const makeGroup = () => {
    const grp = {
      addTo: () => grp,
      clearLayers: vi.fn(),
    };
    return grp;
  };
  const makeMarker = () => {
    const m = {
      addTo: () => m,
      bindTooltip: vi.fn(),
      bindPopup: vi.fn(),
      on: vi.fn(),
      getLatLng: () => ({ lat: 48.86, lng: 9.18 }),
      setLatLng: vi.fn(),
      closePopup: vi.fn(),
    };
    return m;
  };
  return { mockBounds, callOrder, mapInstance, polyline, polylineCalls, makeGroup, makeMarker };
});

vi.mock('leaflet', () => ({
  default: {
    map: () => leafletMocks.mapInstance,
    control: { zoom: () => ({ addTo: vi.fn() }) },
    tileLayer: () => {
      const layer = { addTo: () => layer };
      return layer;
    },
    layerGroup: () => leafletMocks.makeGroup(),
    polyline: (...args: [latlngs: [number, number][], opts: Record<string, unknown>]) =>
      leafletMocks.polyline(...args),
    divIcon: () => ({}),
    marker: () => leafletMocks.makeMarker(),
    circleMarker: () => leafletMocks.makeMarker(),
  },
}));

const COORDS: [number, number, number][] = [
  [9.18, 48.86, 280],
  [9.21, 48.88, 305],
  [9.18, 48.86, 280],
];

const WAYPOINTS: Waypoint[] = [
  { id: 'wp-start', lat: 48.86, lon: 9.18, label: 'Start' },
  { id: 'wp-end', lat: 48.86, lon: 9.18, label: 'End' },
];

describe('RouteMap', () => {
  let resizeCallback: (() => void) | null = null;
  let mockWidth = 0;
  let mockHeight = 0;

  beforeEach(() => {
    leafletMocks.callOrder.length = 0;
    leafletMocks.polylineCalls.length = 0;
    leafletMocks.mapInstance.invalidateSize.mockClear();
    leafletMocks.mapInstance.fitBounds.mockClear();
    leafletMocks.mapInstance.setView.mockClear();
    resizeCallback = null;
    mockWidth = 0;
    mockHeight = 0;

    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get: () => mockWidth,
    });
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
      configurable: true,
      get: () => mockHeight,
    });

    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: ResizeObserverCallback) {
          resizeCallback = () => cb([], this as unknown as ResizeObserver);
        }
        observe = vi.fn();
        disconnect = vi.fn();
        unobserve = vi.fn();
      }
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('defers fitBounds while hidden and calls invalidateSize before fitBounds once visible', () => {
    const { rerender } = render(
      <RouteMap
        coords={COORDS}
        coordSurfaces={['asphalt', 'asphalt', 'asphalt']}
        selectedSurface={null}
        waypoints={WAYPOINTS}
        pois={[]}
        hoverIndex={null}
        onHoverIndex={vi.fn()}
        addMode={false}
        onToggleAddMode={vi.fn()}
        onMapClickAdd={vi.fn()}
        onMoveWaypoint={vi.fn()}
        onAddPoiWaypoint={vi.fn()}
        isVisible={false}
      />
    );

    expect(leafletMocks.mapInstance.fitBounds).not.toHaveBeenCalled();

    mockWidth = 400;
    mockHeight = 520;
    act(() => {
      resizeCallback?.();
    });

    expect(leafletMocks.mapInstance.invalidateSize).toHaveBeenCalled();
    expect(leafletMocks.mapInstance.fitBounds).toHaveBeenCalledWith(
      leafletMocks.mockBounds,
      expect.objectContaining({ padding: [36, 36], maxZoom: 14, animate: false })
    );
    expect(leafletMocks.callOrder.indexOf('invalidateSize')).toBeLessThan(
      leafletMocks.callOrder.indexOf('fitBounds')
    );

    rerender(
      <RouteMap
        coords={COORDS}
        coordSurfaces={['asphalt', 'asphalt', 'asphalt']}
        selectedSurface={null}
        waypoints={WAYPOINTS}
        pois={[]}
        hoverIndex={null}
        onHoverIndex={vi.fn()}
        addMode={false}
        onToggleAddMode={vi.fn()}
        onMapClickAdd={vi.fn()}
        onMoveWaypoint={vi.fn()}
        onAddPoiWaypoint={vi.fn()}
        isVisible={true}
      />
    );
    expect(leafletMocks.mapInstance.invalidateSize).toHaveBeenCalledTimes(1);
  });

  it('draws magenta route polyline and fits bounds immediately when mounted visible', () => {
    mockWidth = 800;
    mockHeight = 600;

    render(
      <RouteMap
        coords={COORDS}
        coordSurfaces={['asphalt', 'asphalt', 'asphalt']}
        selectedSurface={null}
        waypoints={WAYPOINTS}
        pois={[]}
        hoverIndex={null}
        onHoverIndex={vi.fn()}
        addMode={false}
        onToggleAddMode={vi.fn()}
        onMapClickAdd={vi.fn()}
        onMoveWaypoint={vi.fn()}
        onAddPoiWaypoint={vi.fn()}
        isVisible={true}
      />
    );

    expect(leafletMocks.mapInstance.invalidateSize).toHaveBeenCalled();
    expect(leafletMocks.mapInstance.fitBounds).toHaveBeenCalledWith(
      leafletMocks.mockBounds,
      expect.objectContaining({ padding: [36, 36], maxZoom: 14 })
    );
    expect(leafletMocks.polylineCalls.some((c) => c.opts.color === '#db2777')).toBe(true);
  });
});
