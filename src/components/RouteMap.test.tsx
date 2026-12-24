import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { RouteMap } from './RouteMap';
import { computeDirectionArrows, MAX_DIRECTION_ARROWS } from '../utils/directionArrows';
import type { StopCandidate } from '../services/poi';
import type { Waypoint } from '../types';

const leafletMocks = vi.hoisted(() => {
  const mockBounds = { _mock: 'bounds' };
  const callOrder: string[] = [];
  let currentZoom = 12;
  const mapHandlers: Record<string, ((...args: any[]) => void)[]> = {};
  const mapInstance = {
    invalidateSize: vi.fn(() => callOrder.push('invalidateSize')),
    fitBounds: vi.fn(() => callOrder.push('fitBounds')),
    setView: vi.fn(() => callOrder.push('setView')),
    panTo: vi.fn(() => callOrder.push('panTo')),
    getZoom: vi.fn(() => currentZoom),
    on: vi.fn((ev: string, cb: (...args: any[]) => void) => {
      mapHandlers[ev] = mapHandlers[ev] || [];
      mapHandlers[ev].push(cb);
    }),
    remove: vi.fn(),
    removeLayer: vi.fn(),
  };
  const polylineCalls: { latlngs: [number, number][]; opts: Record<string, unknown> }[] = [];
  const polyline = vi.fn((latlngs: [number, number][], opts: Record<string, unknown>) => {
    const rec = { latlngs, opts };
    polylineCalls.push(rec);
    const line = {
      addTo: (grp?: { members?: unknown[] }) => {
        grp?.members?.push({ type: 'polyline', ...rec });
        return line;
      },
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
    popupContent: string | HTMLElement | null;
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
      popupContent: null as string | HTMLElement | null,
    };
    const m = {
      addTo: (grp: { members?: unknown[] }) => {
        grp?.members?.push(record);
        return m;
      },
      bindTooltip: vi.fn(),
      bindPopup: vi.fn((content: string | HTMLElement) => {
        record.popupContent = content;
        record.popupHtml = typeof content === 'string' ? content : content.outerHTML;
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
  const disableClickPropagation = vi.fn();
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
    disableClickPropagation,
    setNextDragLatLng: (lat: number, lng: number) => {
      nextLatLng = { lat, lng };
    },
    setZoom: (z: number) => {
      currentZoom = z;
    },
    emitMapEvent: (ev: string, payload?: unknown) => {
      for (const cb of mapHandlers[ev] || []) {
        cb(payload);
      }
    },
    resetMapHandlers: () => {
      for (const key of Object.keys(mapHandlers)) delete mapHandlers[key];
      currentZoom = 12;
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
      disableClickPropagation: (...args: unknown[]) =>
        leafletMocks.disableClickPropagation(...args),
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
    leafletMocks.resetMapHandlers();
    leafletMocks.mapInstance.invalidateSize.mockClear();
    leafletMocks.mapInstance.fitBounds.mockClear();
    leafletMocks.mapInstance.setView.mockClear();
    leafletMocks.mapInstance.panTo.mockClear();
    leafletMocks.mapInstance.getZoom.mockClear();
    leafletMocks.stopPropagation.mockClear();
    leafletMocks.disableClickPropagation.mockClear();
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
    expect(disabledBtn.className).toContain('bg-slate-900/90');
    expect(disabledBtn.className).not.toContain('disabled:opacity-45');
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
    expect(enabledBtn.className).toContain('bg-slate-900/95');
    expect(enabledBtn.className).toContain('border-amber-400/70');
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

    // Layer order in RouteMap init: 0=route, 1=direction, 2=highlight, 3=poi, 4=stop, 5=photo, 6=wp
    const stopLayer = leafletMocks.createdGroups[4];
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

  it('renders subtle non-interactive direction arrows below waypoints, flips ~180° on reverse, adapts to zoom with cap, and cleans up on empty route', () => {
    mockWidth = 800;
    mockHeight = 600;
    leafletMocks.setZoom(13);

    // 10 km straight eastward track (plenty of pixel length at zoom 13)
    const eastTrack: [number, number, number][] = [];
    for (let i = 0; i <= 40; i++) {
      eastTrack.push([9.0 + i * 0.0035, 48.86, 250]);
    }
    const westTrack: [number, number, number][] = [...eastTrack].reverse();
    const trackWps: Waypoint[] = [
      { id: 'wp-start', lat: 48.86, lon: 9.0, label: 'Start' },
      { id: 'wp-end', lat: 48.86, lon: 9.14, label: 'End' },
    ];

    const { rerender } = render(
      <RouteMap
        coords={eastTrack}
        coordSurfaces={eastTrack.map(() => 'asphalt')}
        selectedSurface={null}
        waypoints={trackWps}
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

    const directionLayer = leafletMocks.createdGroups[1];
    expect(directionLayer.members.length).toBeGreaterThan(0);

    const extractAngle = (markerRec: any): number => {
      const m = String(markerRec.options?.icon?.html || '').match(/data-direction-angle="([^"]+)"/);
      return m ? Number(m[1]) : Number.NaN;
    };

    // Every arrow is non-interactive, pointer-events:none, and strictly below stops/waypoints
    for (const m of directionLayer.members as any[]) {
      expect(m.options.interactive).toBe(false);
      expect(m.options.keyboard).toBe(false);
      expect(m.options.zIndexOffset).toBeLessThan(0);
      expect(String(m.options.icon?.html || '')).toContain('pointer-events:none');
    }

    // Eastbound track should point ~0° (East)
    const eastAngle = extractAngle(directionLayer.members[0]);
    expect(eastAngle <= 5 || eastAngle >= 355).toBe(true);

    // Reversing track order flips direction angle by ~180° (West)
    rerender(
      <RouteMap
        coords={westTrack}
        coordSurfaces={westTrack.map(() => 'asphalt')}
        selectedSurface={null}
        waypoints={[...trackWps].reverse()}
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
    expect(directionLayer.members.length).toBeGreaterThan(0);
    const westAngle = extractAngle(directionLayer.members[0]);
    const angleDiff = Math.abs(westAngle - eastAngle) % 360;
    const normalizedDiff = angleDiff > 180 ? 360 - angleDiff : angleDiff;
    expect(normalizedDiff).toBeGreaterThanOrEqual(175);
    expect(normalizedDiff).toBeLessThanOrEqual(185);

    // Zooming out reduces arrow count; zooming far in increases density while respecting hard cap
    act(() => {
      leafletMocks.setZoom(9);
      leafletMocks.emitMapEvent('zoomend');
    });
    const zoomedOutCount = directionLayer.members.length;

    act(() => {
      leafletMocks.setZoom(16);
      leafletMocks.emitMapEvent('zoomend');
    });
    const zoomedInCount = directionLayer.members.length;
    expect(zoomedInCount).toBeGreaterThan(zoomedOutCount);
    expect(zoomedInCount).toBeLessThanOrEqual(MAX_DIRECTION_ARROWS);

    // Long 120 km track at high zoom still strictly obeys MAX_DIRECTION_ARROWS cap
    const longTrack: [number, number, number][] = [];
    for (let i = 0; i <= 200; i++) {
      longTrack.push([9.0 + i * 0.008, 48.86 + Math.sin(i / 25) * 0.05, 250]);
    }
    const cappedArrows = computeDirectionArrows(longTrack, 16);
    expect(cappedArrows.length).toBeLessThanOrEqual(MAX_DIRECTION_ARROWS);
    expect(cappedArrows.length).toBeGreaterThan(10);

    // Cleanup on empty / <2 points route removes all direction markers immediately
    rerender(
      <RouteMap
        coords={[]}
        coordSurfaces={[]}
        selectedSurface={null}
        waypoints={[]}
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
    expect(directionLayer.members).toHaveLength(0);
  });

  it('renders a Reverse button on the map toolbar when a route is active and invokes onReverseRoute', () => {
    mockWidth = 800;
    mockHeight = 600;
    const onReverseRoute = vi.fn();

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
        onReverseRoute={onReverseRoute}
        reverseDisabled={false}
        isVisible={true}
      />
    );

    const reverseBtn = screen.getByRole('button', { name: /reverse route direction/i });
    expect((reverseBtn as HTMLButtonElement).disabled).toBe(false);
    expect(reverseBtn.className).toContain('bg-slate-900/95');
    expect(reverseBtn.className).toContain('border-sky-400/70');
    expect(reverseBtn.className).not.toContain('bg-sky-500/15');
    fireEvent.click(reverseBtn);
    expect(onReverseRoute).toHaveBeenCalledTimes(1);

    // Hidden when no route is present
    rerender(
      <RouteMap
        coords={[]}
        coordSurfaces={[]}
        selectedSurface={null}
        waypoints={[]}
        pois={[]}
        hoverIndex={null}
        onHoverIndex={vi.fn()}
        addMode={false}
        onToggleAddMode={vi.fn()}
        onMapClickAdd={vi.fn()}
        onMoveWaypoint={vi.fn()}
        onAddPoiWaypoint={vi.fn()}
        onReverseRoute={onReverseRoute}
        isVisible={true}
      />
    );
    expect(screen.queryByRole('button', { name: /reverse route direction/i })).toBeNull();
  });

  it('opens an XSS-safe waypoint delete popup on click, prevents drag/map-click leaks, and enforces minimum/roundtrip guards', () => {
    mockWidth = 800;
    mockHeight = 600;
    const onRemoveWaypoint = vi.fn();
    const onMapClickAdd = vi.fn();
    const onMoveWaypoint = vi.fn();

    const xssName = '<img src=x onerror="alert(1)"> & "Café"';
    const loopCoords: [number, number, number][] = [
      [9.18, 48.86, 280],
      [9.20, 48.88, 305],
      [9.22, 48.87, 295],
      [9.18, 48.86, 280],
    ];
    const loopCumDist = [0, 5.2, 10.4, 15.8];
    const fourWps: Waypoint[] = [
      { id: 'wp-start', lat: 48.86, lon: 9.18, label: 'Start' },
      { id: 'wp-via-1', lat: 48.88, lon: 9.20, label: xssName, isPoi: true },
      { id: 'wp-via-2', lat: 48.87, lon: 9.22, label: 'Ridge View' },
      { id: 'wp-end', lat: 48.86, lon: 9.18, label: 'Finish' },
    ];

    const { rerender } = render(
      <RouteMap
        coords={loopCoords}
        coordSurfaces={['asphalt', 'asphalt', 'asphalt', 'asphalt']}
        cumDistKm={loopCumDist}
        routeMode="roundtrip"
        selectedSurface={null}
        waypoints={fourWps}
        pois={[]}
        hoverIndex={null}
        onHoverIndex={vi.fn()}
        addMode={true}
        onToggleAddMode={vi.fn()}
        onMapClickAdd={onMapClickAdd}
        onMoveWaypoint={onMoveWaypoint}
        onRemoveWaypoint={onRemoveWaypoint}
        onAddPoiWaypoint={vi.fn()}
        isVisible={true}
      />
    );

    const wpLayer = leafletMocks.createdGroups[6];
    const via1Marker = (wpLayer.members as any[]).find((m) =>
      String(m.options?.icon?.html || '').includes('data-waypoint-id="wp-via-1"')
    );
    expect(via1Marker).toBeDefined();

    // XSS protection: popup built as DOM element with textContent, ZERO injected <img> elements!
    const popupEl = via1Marker.popupContent as HTMLElement;
    expect(popupEl).toBeInstanceOf(HTMLElement);
    expect(popupEl.querySelector('img')).toBeNull();
    expect(popupEl.querySelector('[data-waypoint-popup-title]')?.textContent).toBe(xssName);
    expect(popupEl.textContent).toContain('km 5.2');
    expect(leafletMocks.disableClickPropagation).toHaveBeenCalledWith(popupEl);

    // Clicking marker opens popup and stops propagation (does NOT fire map addMode click)
    act(() => {
      via1Marker.handlers.click({ originalEvent: {} });
    });
    expect(via1Marker.openPopup).toHaveBeenCalledTimes(1);
    expect(leafletMocks.stopPropagation).toHaveBeenCalled();
    expect(onMapClickAdd).not.toHaveBeenCalled();

    // Clicking Remove button calls onRemoveWaypoint exactly once, closes popup, and stops propagation
    const removeBtn = popupEl.querySelector(
      'button[data-remove-waypoint-id="wp-via-1"]'
    ) as HTMLButtonElement;
    expect(removeBtn).toBeTruthy();
    expect(removeBtn.disabled).toBe(false);
    document.body.appendChild(popupEl);
    fireEvent.click(removeBtn);
    document.body.removeChild(popupEl);

    expect(onRemoveWaypoint).toHaveBeenCalledTimes(1);
    expect(onRemoveWaypoint).toHaveBeenCalledWith('wp-via-1');
    expect(via1Marker.closePopup).toHaveBeenCalled();
    expect(onMapClickAdd).not.toHaveBeenCalled();

    // Dragging (even an accidental tiny drag < 8m) closes popup, suppresses post-drag click, and NEVER triggers delete
    onRemoveWaypoint.mockClear();
    via1Marker.openPopup.mockClear();
    via1Marker.closePopup.mockClear();
    leafletMocks.setNextDragLatLng(48.88001, 9.20001);
    act(() => {
      via1Marker.handlers.dragstart();
      via1Marker.handlers.dragend();
      via1Marker.handlers.click({ originalEvent: {} });
    });
    expect(via1Marker.openPopup).not.toHaveBeenCalled();
    expect(via1Marker.closePopup).toHaveBeenCalled();
    expect(onRemoveWaypoint).not.toHaveBeenCalled();

    // Protection on 3-waypoint round-trip: deleting the sole via point is disabled with clear hint
    const roundtrip3: Waypoint[] = [fourWps[0], fourWps[2], fourWps[3]];
    rerender(
      <RouteMap
        coords={loopCoords}
        coordSurfaces={['asphalt', 'asphalt', 'asphalt', 'asphalt']}
        cumDistKm={loopCumDist}
        routeMode="roundtrip"
        selectedSurface={null}
        waypoints={roundtrip3}
        pois={[]}
        hoverIndex={null}
        onHoverIndex={vi.fn()}
        addMode={false}
        onToggleAddMode={vi.fn()}
        onMapClickAdd={onMapClickAdd}
        onMoveWaypoint={onMoveWaypoint}
        onRemoveWaypoint={onRemoveWaypoint}
        onAddPoiWaypoint={vi.fn()}
        isVisible={true}
      />
    );
    const soleViaMarker = (wpLayer.members as any[]).find((m) =>
      String(m.options?.icon?.html || '').includes('data-waypoint-id="wp-via-2"')
    );
    const soleViaPopup = soleViaMarker.popupContent as HTMLElement;
    const soleViaBtn = soleViaPopup.querySelector(
      'button[data-remove-waypoint-id="wp-via-2"]'
    ) as HTMLButtonElement;
    expect(soleViaBtn.disabled).toBe(true);
    expect(soleViaPopup.textContent).toContain('Round-trip needs at least 1 via point');
    fireEvent.click(soleViaBtn);
    expect(onRemoveWaypoint).not.toHaveBeenCalled();

    // Protection on <= 2 waypoints: delete disabled with "At least 2 waypoints required"
    rerender(
      <RouteMap
        coords={COORDS}
        coordSurfaces={['asphalt', 'asphalt', 'asphalt']}
        routeMode="point_to_point"
        selectedSurface={null}
        waypoints={WAYPOINTS}
        pois={[]}
        hoverIndex={null}
        onHoverIndex={vi.fn()}
        addMode={false}
        onToggleAddMode={vi.fn()}
        onMapClickAdd={onMapClickAdd}
        onMoveWaypoint={onMoveWaypoint}
        onRemoveWaypoint={onRemoveWaypoint}
        onAddPoiWaypoint={vi.fn()}
        isVisible={true}
      />
    );
    const startOnlyPopup = (wpLayer.members as any[])[0].popupContent as HTMLElement;
    const startBtn = startOnlyPopup.querySelector(
      'button[data-remove-waypoint-id="wp-start"]'
    ) as HTMLButtonElement;
    expect(startBtn.disabled).toBe(true);
    expect(startOnlyPopup.textContent).toContain('At least 2 waypoints required');
    fireEvent.click(startBtn);
    expect(onRemoveWaypoint).not.toHaveBeenCalled();
  });

  it('renders non-interactive zoom highlight overlay only when zoomed AND toggle is enabled, and cleans up on toggle/reset/route change', () => {
    mockWidth = 800;
    mockHeight = 600;

    const track: [number, number, number][] = [
      [9.18, 48.86, 200],
      [9.19, 48.87, 230],
      [9.20, 48.88, 270],
      [9.21, 48.89, 250],
    ];
    const trackCumDist = [0, 1.5, 3.0, 4.5];

    const baseProps = {
      coords: track,
      coordSurfaces: ['asphalt', 'asphalt', 'asphalt', 'asphalt'] as any,
      cumDistKm: trackCumDist,
      selectedSurface: null,
      waypoints: WAYPOINTS,
      pois: [],
      hoverIndex: null,
      onHoverIndex: vi.fn(),
      addMode: false,
      onToggleAddMode: vi.fn(),
      onMapClickAdd: vi.fn(),
      onMoveWaypoint: vi.fn(),
      onAddPoiWaypoint: vi.fn(),
      isVisible: true,
    };

    // 1. Zoom range present, but toggle OFF -> highlight layer stays empty
    const { rerender } = render(
      <RouteMap
        {...baseProps}
        highlightedRange={{ startKm: 1.0, endKm: 3.2, climbId: 'climb-1' }}
        showZoomHighlight={false}
      />
    );
    // Layer order: 0=route, 1=direction, 2=highlight, 3=poi, 4=stop, 5=photo, 6=wp, 7=zoomHighlight
    const zoomHighlightLayer = leafletMocks.createdGroups[7];
    expect(zoomHighlightLayer.members).toHaveLength(0);

    // 2. Toggle ON + active zoom range -> draws 2 non-interactive polylines + 2 non-interactive endpoint markers
    rerender(
      <RouteMap
        {...baseProps}
        highlightedRange={{ startKm: 1.0, endKm: 3.2, climbId: 'climb-1' }}
        showZoomHighlight={true}
      />
    );
    expect(zoomHighlightLayer.members).toHaveLength(4);
    const polyMembers = (zoomHighlightLayer.members as any[]).filter((m) => m.type === 'polyline');
    const markerMembers = (zoomHighlightLayer.members as any[]).filter((m) => m.type !== 'polyline');
    expect(polyMembers).toHaveLength(2);
    expect(markerMembers).toHaveLength(2);
    for (const p of polyMembers) {
      expect(p.opts.interactive).toBe(false);
    }
    for (const m of markerMembers) {
      expect(m.options.interactive).toBe(false);
      expect(m.options.keyboard).toBe(false);
      expect(m.options.zIndexOffset).toBeLessThan(200);
    }

    // 3. Toggle OFF clears layer completely
    rerender(
      <RouteMap
        {...baseProps}
        highlightedRange={{ startKm: 1.0, endKm: 3.2, climbId: 'climb-1' }}
        showZoomHighlight={false}
      />
    );
    expect(zoomHighlightLayer.members).toHaveLength(0);

    // 4. Reset zoom (highlightedRange=null) with toggle ON also keeps layer empty
    rerender(
      <RouteMap {...baseProps} highlightedRange={null} showZoomHighlight={true} />
    );
    expect(zoomHighlightLayer.members).toHaveLength(0);

    // 5. Route clear (coords=[]) clears highlight cleanly
    rerender(
      <RouteMap
        {...baseProps}
        coords={[]}
        cumDistKm={[]}
        highlightedRange={{ startKm: 1.0, endKm: 3.2 }}
        showZoomHighlight={true}
      />
    );
    expect(zoomHighlightLayer.members).toHaveLength(0);
  });
});
