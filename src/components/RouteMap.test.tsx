import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { RouteMap } from './RouteMap';
import type { StopCandidate } from '../services/poi';
import type { Waypoint } from '../types';

const leafletMocks = vi.hoisted(() => {
  const mockBounds = { _mock: 'bounds' };
  const callOrder: string[] = [];
  const mapInstance = {
    invalidateSize: vi.fn(() => callOrder.push('invalidateSize')),
    fitBounds: vi.fn(() => callOrder.push('fitBounds')),
    setView: vi.fn(() => callOrder.push('setView')),
    panTo: vi.fn(() => callOrder.push('panTo')),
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
  const createdGroups: { clearLayers: ReturnType<typeof vi.fn>; members: unknown[] }[] = [];
  const makeGroup = () => {
    const members: unknown[] = [];
    const clearLayers = vi.fn(() => {
      members.length = 0;
    });
    const grp = {
      addTo: () => grp,
      clearLayers,
      members,
    };
    createdGroups.push(grp);
    return grp;
  };
  let nextLatLng = { lat: 48.86, lng: 9.18 };
  const createdMarkers: {
    latlng: [number, number];
    options: Record<string, any>;
    handlers: Record<string, (...args: any[]) => void>;
    setLatLng: ReturnType<typeof vi.fn>;
    openPopup: ReturnType<typeof vi.fn>;
    closePopup: ReturnType<typeof vi.fn>;
    popupHtml: string | null;
  }[] = [];
  const makeMarker = (
    latlng: [number, number] = [0, 0],
    options: Record<string, any> = {}
  ) => {
    const handlers: Record<string, (...args: any[]) => void> = {};
    const setLatLng = vi.fn();
    const openPopup = vi.fn();
    const closePopup = vi.fn();
    const record = {
      latlng,
      options,
      handlers,
      setLatLng,
      openPopup,
      closePopup,
      popupHtml: null as string | null,
    };
    const m = {
      addTo: (grp: { members?: unknown[] }) => {
        grp?.members?.push(record);
        return m;
      },
      bindTooltip: vi.fn(),
      bindPopup: vi.fn((html: string) => {
        record.popupHtml = html;
        return m;
      }),
      on: vi.fn((ev: string, cb: (...args: any[]) => void) => {
        handlers[ev] = cb;
      }),
      getLatLng: () => nextLatLng,
      setLatLng,
      openPopup,
      closePopup,
    };
    createdMarkers.push(record);
    return m;
  };
  const stopPropagation = vi.fn();
  return {
    mockBounds,
    callOrder,
    mapInstance,
    polyline,
    polylineCalls,
    createdGroups,
    makeGroup,
    makeMarker,
    createdMarkers,
    stopPropagation,
    setNextDragLatLng: (lat: number, lng: number) => {
      nextLatLng = { lat, lng };
    },
  };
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
    divIcon: (opts: Record<string, unknown>) => ({ ...opts }),
    marker: (latlng: [number, number], opts?: Record<string, unknown>) =>
      leafletMocks.makeMarker(latlng, opts || {}),
    circleMarker: (latlng: [number, number], opts?: Record<string, unknown>) =>
      leafletMocks.makeMarker(latlng, opts || {}),
    DomEvent: {
      stopPropagation: (...args: unknown[]) => leafletMocks.stopPropagation(...args),
    },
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
    leafletMocks.createdMarkers.length = 0;
    leafletMocks.createdGroups.length = 0;
    leafletMocks.setNextDragLatLng(48.86, 9.18);
    leafletMocks.mapInstance.invalidateSize.mockClear();
    leafletMocks.mapInstance.fitBounds.mockClear();
    leafletMocks.mapInstance.setView.mockClear();
    leafletMocks.mapInstance.panTo.mockClear();
    leafletMocks.stopPropagation.mockClear();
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

  it('renders Undo button on map controls and triggers onUndo only when enabled', () => {
    mockWidth = 800;
    mockHeight = 600;
    const onUndo = vi.fn();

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
        canUndo={false}
        onUndo={onUndo}
        isVisible={true}
      />
    );

    const disabledBtn = screen.getByRole('button', { name: /undo/i });
    expect((disabledBtn as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(disabledBtn);
    expect(onUndo).not.toHaveBeenCalled();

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
        canUndo={true}
        undoLabel="Moved waypoint"
        onUndo={onUndo}
        isVisible={true}
      />
    );

    const enabledBtn = screen.getByRole('button', { name: /undo/i });
    expect((enabledBtn as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(enabledBtn);
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it('snaps back tiny accidental drags (< 8m) and forwards intentional waypoint drags (>= 8m)', () => {
    mockWidth = 800;
    mockHeight = 600;
    const onMoveWaypoint = vi.fn();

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
        onMoveWaypoint={onMoveWaypoint}
        onAddPoiWaypoint={vi.fn()}
        isVisible={true}
      />
    );

    const startMarker = leafletMocks.createdMarkers.find((m) => typeof m.handlers.dragend === 'function');
    expect(startMarker).toBeDefined();

    // 2m accidental nudge
    leafletMocks.setNextDragLatLng(48.86002, 9.18001);
    act(() => {
      startMarker!.handlers.dragend();
    });
    expect(onMoveWaypoint).not.toHaveBeenCalled();
    expect(startMarker!.setLatLng).toHaveBeenCalledWith([48.86, 9.18]);

    // ~150m intentional drag
    leafletMocks.setNextDragLatLng(48.8615, 9.181);
    act(() => {
      startMarker!.handlers.dragend();
    });
    expect(onMoveWaypoint).toHaveBeenCalledWith('wp-start', 48.8615, 9.181);
  });

  it('renders stop markers per category below waypoint z-index, supports toggle & category filters, popup actions, focus, and cleanup', () => {
    mockWidth = 800;
    mockHeight = 600;
    const onAddStopCandidate = vi.fn();

    const sampleStops: StopCandidate[] = [
      {
        poi: { id: 'w1', lat: 48.87, lon: 9.19, name: 'Dorfbrunnen', category: 'water' },
        category: 'water',
        detourKm: 0.2,
        distanceFromRouteM: 90,
        routeKm: 12.4,
        routePct: 35,
        insertIndex: 1,
        note: 'Free drinking water',
      },
      {
        poi: { id: 'b1', lat: 48.876, lon: 9.202, name: 'Bäckerei Holzofen', category: 'bakery' },
        category: 'bakery',
        detourKm: 0.4,
        distanceFromRouteM: 200,
        routeKm: 18.7,
        routePct: 55,
        insertIndex: 1,
        openingHours: 'Mo-Sa 06:30-18:00',
      },
      {
        poi: { id: 'c1', lat: 48.879, lon: 9.208, name: 'Kaffee Eck', category: 'cafe' },
        category: 'bakery',
        detourKm: 0.0,
        distanceFromRouteM: 15,
        routeKm: 22.1,
        routePct: 68,
        insertIndex: 1,
      },
      {
        poi: { id: 's1', lat: 48.86, lon: 9.18, name: 'REWE Start', category: 'supermarket' },
        category: 'supermarket',
        detourKm: 0.0,
        distanceFromRouteM: 5,
        routeKm: 0.1,
        routePct: 1,
        insertIndex: 1,
      },
    ];

    const { rerender } = render(
      <RouteMap
        coords={COORDS}
        coordSurfaces={['asphalt', 'asphalt', 'asphalt']}
        selectedSurface={null}
        waypoints={WAYPOINTS}
        pois={[]}
        stopCandidates={sampleStops}
        onAddStopCandidate={onAddStopCandidate}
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

    // Layer order in RouteMap init: 0=route, 1=highlight, 2=poi, 3=stop, 4=photo, 5=wp
    const stopLayer = leafletMocks.createdGroups[3];
    expect(stopLayer.members).toHaveLength(4);

    // Verify zIndex hierarchy: stops (200) < active waypoints (600)
    const wpMarker = leafletMocks.createdMarkers.find((m) => m.options?.draggable === true);
    const waterMarker = leafletMocks.createdMarkers.find((m) =>
      String(m.options?.icon?.html || '').includes('data-stop-id="w1"')
    );
    const bakeryMarker = leafletMocks.createdMarkers.find((m) =>
      String(m.options?.icon?.html || '').includes('data-stop-id="b1"')
    );
    const cafeMarker = leafletMocks.createdMarkers.find((m) =>
      String(m.options?.icon?.html || '').includes('data-stop-id="c1"')
    );
    const alreadyInRouteMarker = leafletMocks.createdMarkers.find((m) =>
      String(m.options?.icon?.html || '').includes('data-stop-id="s1"')
    );

    expect(wpMarker?.options.zIndexOffset).toBe(600);
    expect(waterMarker?.options.zIndexOffset).toBe(200);
    expect(bakeryMarker?.options.icon.html).toContain('#d97706');
    expect(cafeMarker?.options.icon.html).toContain('#b45309');

    // Popup shows distance from start, detour, opening hours, and Add button
    expect(bakeryMarker?.popupHtml).toContain('Bäckerei Holzofen');
    expect(bakeryMarker?.popupHtml).toContain('km 18.7');
    expect(bakeryMarker?.popupHtml).toContain('+0.4 km detour');
    expect(bakeryMarker?.popupHtml).toContain('Mo-Sa 06:30-18:00');
    expect(bakeryMarker?.popupHtml).toContain('id="add-stop-b1"');

    // Stop already matching a waypoint shows "Already in route" badge instead of duplicate Add button
    expect(alreadyInRouteMarker?.popupHtml).toContain('Already in route');
    expect(alreadyInRouteMarker?.popupHtml).not.toContain('id="add-stop-s1"');

    // Clicking popup "Add as Waypoint" invokes onAddStopCandidate with exact StopCandidate
    const fakePopupRoot = document.createElement('div');
    fakePopupRoot.innerHTML = bakeryMarker!.popupHtml!;
    document.body.appendChild(fakePopupRoot);
    act(() => {
      bakeryMarker!.handlers.popupopen();
    });
    const addBtn = document.getElementById('add-stop-b1')!;
    fireEvent.click(addBtn);
    expect(onAddStopCandidate).toHaveBeenCalledWith(sampleStops[1]);
    expect(bakeryMarker!.closePopup).toHaveBeenCalledTimes(1);
    document.body.removeChild(fakePopupRoot);

    // Marker click stops propagation so map addMode click isn't triggered accidentally
    act(() => {
      waterMarker!.handlers.click({ originalEvent: {} });
    });
    expect(leafletMocks.stopPropagation).toHaveBeenCalled();

    // Category filter chip hides Water stops while keeping Bakery & Supermarket
    fireEvent.click(screen.getByRole('button', { name: /water/i }));
    expect(stopLayer.members).toHaveLength(3);
    expect(screen.getByRole('button', { name: /hide stops on map/i }).textContent).toContain(
      'Stops (3/4)'
    );

    // Toggle Stops off clears the stop layer completely
    fireEvent.click(screen.getByRole('button', { name: /hide stops on map/i }));
    expect(stopLayer.members).toHaveLength(0);
    expect(screen.getByRole('button', { name: /show stops on map/i }).textContent).toContain(
      'Stops (0/4)'
    );

    // Toggle back on + focus stop centers map and opens its popup
    fireEvent.click(screen.getByRole('button', { name: /show stops on map/i }));
    rerender(
      <RouteMap
        coords={COORDS}
        coordSurfaces={['asphalt', 'asphalt', 'asphalt']}
        selectedSurface={null}
        waypoints={WAYPOINTS}
        pois={[]}
        stopCandidates={sampleStops}
        focusedStopId="b1"
        onAddStopCandidate={onAddStopCandidate}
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
    expect(leafletMocks.mapInstance.panTo).toHaveBeenCalledWith(
      [48.876, 9.202],
      expect.any(Object)
    );

    // Cleanup on route switch / empty stop list removes all stop markers
    rerender(
      <RouteMap
        coords={COORDS}
        coordSurfaces={['asphalt', 'asphalt', 'asphalt']}
        selectedSurface={null}
        waypoints={WAYPOINTS}
        pois={[]}
        stopCandidates={[]}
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
    expect(stopLayer.members).toHaveLength(0);
    expect(screen.queryByRole('button', { name: /stops on map/i })).toBeNull();
  });
});
