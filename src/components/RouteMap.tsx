import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import type { POI, RoutePhoto, SurfaceCategory, Waypoint } from '../types';
import {
  isStopInWaypoints,
  type StopCandidate,
  type StopCategory,
} from '../services/poi';
import type { SurfaceFilter } from './ElevationProfile';
import { computeDirectionArrows } from '../utils/directionArrows';
import {
  ArrowLeftRight,
  Coffee,
  Droplets,
  Eye,
  EyeOff,
  Layers,
  MapPin,
  Plus,
  ShoppingCart,
  Undo2,
} from 'lucide-react';

const MIN_DRAG_DISTANCE_M = 8;

function dragDistanceM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.asin(Math.sqrt(a));
}

const ALL_STOP_CATEGORIES: StopCategory[] = ['water', 'supermarket', 'bakery'];

function escHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function getStopVisualStyle(poiCategory: POI['category'], stopCategory: StopCategory): {
  bg: string;
  label: string;
  svgPath: string;
} {
  if (stopCategory === 'water' || poiCategory === 'water') {
    return {
      bg: '#0891b2',
      label: 'Water Refill',
      // Lucide droplet path
      svgPath:
        '<path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
    };
  }
  if (stopCategory === 'supermarket' || poiCategory === 'supermarket') {
    return {
      bg: '#059669',
      label: 'Supermarket',
      // Lucide shopping-cart path
      svgPath:
        '<circle cx="8" cy="21" r="1" fill="currentColor"/><circle cx="19" cy="21" r="1" fill="currentColor"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>',
    };
  }
  if (poiCategory === 'cafe') {
    return {
      bg: '#b45309',
      label: 'Café',
      // Lucide coffee cup path
      svgPath:
        '<path d="M10 2v2M14 2v2M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>',
    };
  }
  return {
    bg: '#d97706',
    label: 'Bakery',
    // Lucide croissant path
    svgPath:
      '<path d="M4.6 13.11 5.79 11.92a4 4 0 0 1 5.66 0l.64.64a4 4 0 0 1 0 5.66l-1.19 1.19a2 2 0 0 1-2.83 0l-3.47-3.47a2 2 0 0 1 0-2.83Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="m10.5 7.5 1.22-1.22a2 2 0 0 1 2.83 0l3.17 3.17a2 2 0 0 1 0 2.83L16.5 13.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M18 14.5 21 17a2 2 0 0 1-2.83 2.83L15.5 17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  };
}

interface RouteMapProps {
  coords: [number, number, number][];
  coordSurfaces: SurfaceCategory[];
  selectedSurface: SurfaceFilter | null;
  waypoints: Waypoint[];
  pois: POI[];
  stopCandidates?: StopCandidate[];
  showStops?: boolean;
  onToggleShowStops?: () => void;
  visibleStopCategories?: StopCategory[];
  onToggleStopCategory?: (category: StopCategory) => void;
  focusedStopId?: string | null;
  onSelectStopCandidate?: (candidate: StopCandidate) => void;
  onAddStopCandidate?: (candidate: StopCandidate) => void;
  photos?: RoutePhoto[];
  showPhotos?: boolean;
  onSelectPhoto?: (photo: RoutePhoto) => void;
  hoverIndex: number | null;
  onHoverIndex: (idx: number | null) => void;
  addMode: boolean;
  onToggleAddMode: () => void;
  onMapClickAdd: (lat: number, lon: number) => void;
  onMoveWaypoint: (id: string, lat: number, lon: number) => void;
  onAddPoiWaypoint: (poi: POI) => void;
  canUndo?: boolean;
  undoLabel?: string;
  onUndo?: () => void;
  onReverseRoute?: () => void;
  reverseDisabled?: boolean;
  isVisible?: boolean;
}

type TileLayerKey = 'cyclosm' | 'osm' | 'topo';

const TILE_LAYERS: Record<TileLayerKey, { name: string; url: string; attr: string }> = {
  cyclosm: {
    name: 'CyclOSM (Cycling)',
    url: 'https://{s}.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png',
    attr: '© OpenStreetMap, CyclOSM',
  },
  osm: {
    name: 'OpenStreetMap',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attr: '© OpenStreetMap contributors',
  },
  topo: {
    name: 'OpenTopoMap',
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    attr: '© OpenTopoMap, OSM',
  },
};

export const RouteMap: React.FC<RouteMapProps> = ({
  coords,
  coordSurfaces,
  selectedSurface,
  waypoints,
  pois,
  stopCandidates = [],
  showStops,
  onToggleShowStops,
  visibleStopCategories,
  onToggleStopCategory,
  focusedStopId = null,
  onSelectStopCandidate,
  onAddStopCandidate,
  photos = [],
  showPhotos = true,
  onSelectPhoto,
  hoverIndex,
  onHoverIndex,
  addMode,
  onToggleAddMode,
  onMapClickAdd,
  onMoveWaypoint,
  onAddPoiWaypoint,
  canUndo = false,
  undoLabel,
  onUndo,
  onReverseRoute,
  reverseDisabled = false,
  isVisible = true,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const directionLayerRef = useRef<L.LayerGroup | null>(null);
  const highlightLayerRef = useRef<L.LayerGroup | null>(null);
  const wpLayerRef = useRef<L.LayerGroup | null>(null);
  const poiLayerRef = useRef<L.LayerGroup | null>(null);
  const stopLayerRef = useRef<L.LayerGroup | null>(null);
  const stopMarkerMapRef = useRef<Map<string, L.Marker>>(new Map());
  const photoLayerRef = useRef<L.LayerGroup | null>(null);
  const hoverMarkerRef = useRef<L.CircleMarker | null>(null);
  const routeBoundsRef = useRef<L.LatLngBounds | null>(null);
  const needsFitRef = useRef<boolean>(false);
  const lastSizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });
  const waypointsRef = useRef<Waypoint[]>(waypoints);

  const [layerKey, setLayerKey] = useState<TileLayerKey>('cyclosm');
  const [mapZoom, setMapZoom] = useState<number>(12);
  const [internalShowStops, setInternalShowStops] = useState(true);
  const [internalStopCategories, setInternalStopCategories] =
    useState<StopCategory[]>(ALL_STOP_CATEGORIES);

  const effectiveShowStops = showStops ?? internalShowStops;
  const effectiveStopCategories = visibleStopCategories ?? internalStopCategories;

  const handleToggleShowStops = () => {
    if (onToggleShowStops) {
      onToggleShowStops();
    } else {
      setInternalShowStops((v) => !v);
    }
  };

  const handleToggleStopCategory = (cat: StopCategory) => {
    if (onToggleStopCategory) {
      onToggleStopCategory(cat);
    } else {
      setInternalStopCategories((prev) =>
        prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
      );
    }
  };

  const addModeRef = useRef(addMode);
  const onMapClickRef = useRef(onMapClickAdd);
  const onHoverIndexRef = useRef(onHoverIndex);
  const onSelectPhotoRef = useRef(onSelectPhoto);
  const onAddStopCandidateRef = useRef(onAddStopCandidate);
  const onSelectStopCandidateRef = useRef(onSelectStopCandidate);
  const onAddPoiWaypointRef = useRef(onAddPoiWaypoint);

  useEffect(() => {
    addModeRef.current = addMode;
    onMapClickRef.current = onMapClickAdd;
    onHoverIndexRef.current = onHoverIndex;
    onSelectPhotoRef.current = onSelectPhoto;
    onAddStopCandidateRef.current = onAddStopCandidate;
    onSelectStopCandidateRef.current = onSelectStopCandidate;
    onAddPoiWaypointRef.current = onAddPoiWaypoint;
    waypointsRef.current = waypoints;
  }, [
    addMode,
    onMapClickAdd,
    onHoverIndex,
    onSelectPhoto,
    onAddStopCandidate,
    onSelectStopCandidate,
    onAddPoiWaypoint,
    waypoints,
  ]);

  const stopCountsByCategory = useMemo(() => {
    const counts: Record<StopCategory, number> = { water: 0, supermarket: 0, bakery: 0 };
    for (const c of stopCandidates) {
      counts[c.category] = (counts[c.category] || 0) + 1;
    }
    return counts;
  }, [stopCandidates]);

  const filteredStopCandidates = useMemo(() => {
    if (!effectiveShowStops || stopCandidates.length === 0) return [];
    const allowed = new Set(effectiveStopCategories);
    return stopCandidates.filter((c) => allowed.has(c.category));
  }, [effectiveShowStops, stopCandidates, effectiveStopCategories]);

  const syncMapViewport = useCallback((forceFit: boolean): boolean => {
    const container = containerRef.current;
    const map = mapRef.current;
    if (!container || !map) return false;

    const width = container.clientWidth;
    const height = container.clientHeight;
    if (width <= 0 || height <= 0) {
      lastSizeRef.current = { width: 0, height: 0 };
      return false;
    }

    const wasHidden = lastSizeRef.current.width === 0 || lastSizeRef.current.height === 0;
    lastSizeRef.current = { width, height };
    map.invalidateSize({ animate: false, pan: false });

    if (forceFit || wasHidden || needsFitRef.current) {
      if (routeBoundsRef.current) {
        map.fitBounds(routeBoundsRef.current, {
          padding: [36, 36],
          maxZoom: 14,
          animate: false,
        });
        if (typeof map.getZoom === 'function') {
          setMapZoom(map.getZoom());
        }
        needsFitRef.current = false;
      } else if (waypointsRef.current.length > 0) {
        map.setView([waypointsRef.current[0].lat, waypointsRef.current[0].lon], 13, {
          animate: false,
        });
        needsFitRef.current = false;
      }
    }
    return true;
  }, []);

  // Init map once
  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    const map = L.map(container, {
      center: [48.8612, 9.1855],
      zoom: 12,
      zoomControl: false,
    });

    L.control.zoom({ position: 'topright' }).addTo(map);

    const tile = L.tileLayer(TILE_LAYERS.cyclosm.url, {
      attribution: TILE_LAYERS.cyclosm.attr,
      maxZoom: 19,
    }).addTo(map);

    const routeLayer = L.layerGroup().addTo(map);
    const directionLayer = L.layerGroup().addTo(map);
    const highlightLayer = L.layerGroup().addTo(map);
    const poiLayer = L.layerGroup().addTo(map);
    const stopLayer = L.layerGroup().addTo(map);
    const photoLayer = L.layerGroup().addTo(map);
    const wpLayer = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (addModeRef.current) {
        onMapClickRef.current(e.latlng.lat, e.latlng.lng);
      }
    });

    map.on('zoomend', () => {
      if (typeof map.getZoom === 'function') {
        setMapZoom(map.getZoom());
      }
    });

    mapRef.current = map;
    tileRef.current = tile;
    routeLayerRef.current = routeLayer;
    directionLayerRef.current = directionLayer;
    highlightLayerRef.current = highlightLayer;
    poiLayerRef.current = poiLayer;
    stopLayerRef.current = stopLayer;
    photoLayerRef.current = photoLayer;
    wpLayerRef.current = wpLayer;

    syncMapViewport(false);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        syncMapViewport(false);
      });
      observer.observe(container);
    }

    const stopMarkers = stopMarkerMapRef.current;

    return () => {
      observer?.disconnect();
      stopMarkers.clear();
      map.remove();
      mapRef.current = null;
    };
  }, [syncMapViewport]);

  // Re-sync Leaflet container & pending fitBounds when map tab becomes visible on mobile
  useEffect(() => {
    if (!isVisible) return;
    const rafId = requestAnimationFrame(() => {
      syncMapViewport(false);
    });
    const timerId = window.setTimeout(() => {
      syncMapViewport(false);
    }, 150);
    return () => {
      cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
    };
  }, [isVisible, syncMapViewport]);

  // Highlight selected surface segments on map
  useEffect(() => {
    const layer = highlightLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    if (!selectedSurface || coords.length < 2) return;

    const matches = (cat: SurfaceCategory) =>
      selectedSurface === 'asphalt' ? cat === 'asphalt' || cat === 'paved' : cat === selectedSurface;

    let run: [number, number][] = [];
    const flush = () => {
      if (run.length >= 2) {
        L.polyline(run, {
          color: '#000000',
          weight: 10,
          opacity: 0.65,
        }).addTo(layer);
        L.polyline(run, {
          color: '#facc15',
          weight: 6,
          opacity: 1,
        }).addTo(layer);
      }
      run = [];
    };

    for (let i = 0; i < coords.length; i++) {
      const cat = coordSurfaces[i] || 'other';
      if (matches(cat)) {
        run.push([coords[i][1], coords[i][0]]);
      } else {
        flush();
      }
    }
    flush();
  }, [selectedSurface, coords, coordSurfaces]);

  // Switch tile layer
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileRef.current) {
      map.removeLayer(tileRef.current);
    }
    tileRef.current = L.tileLayer(TILE_LAYERS[layerKey].url, {
      attribution: TILE_LAYERS[layerKey].attr,
      maxZoom: 19,
    }).addTo(map);
  }, [layerKey]);

  // Update cursor style when addMode changes
  useEffect(() => {
    if (!containerRef.current) return;
    containerRef.current.style.cursor = addMode ? 'crosshair' : '';
  }, [addMode]);

  // Render route polyline
  useEffect(() => {
    const map = mapRef.current;
    const layer = routeLayerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    waypointsRef.current = waypoints;

    if (coords.length > 1) {
      const latlngs: [number, number][] = coords.map(([lon, lat]) => [lat, lon]);
      // Crisp white outer casing for maximum contrast against CyclOSM, OSM, and Topo maps
      L.polyline(latlngs, {
        color: '#ffffff',
        weight: 8.5,
        opacity: 0.92,
      }).addTo(layer);

      // High-contrast vivid magenta/crimson route line
      const mainLine = L.polyline(latlngs, {
        color: '#db2777',
        weight: 4.5,
        opacity: 1,
      }).addTo(layer);

      // Transparent wider hit polyline for easy route hovering
      const hitLine = L.polyline(latlngs, {
        color: '#000000',
        weight: 18,
        opacity: 0,
      }).addTo(layer);

      hitLine.on('mousemove', (e: L.LeafletMouseEvent) => {
        if (addModeRef.current) return;
        const { lat, lng } = e.latlng;
        let bestIdx = 0;
        let bestDist = Infinity;
        for (let i = 0; i < coords.length; i++) {
          const dLat = coords[i][1] - lat;
          const dLon = coords[i][0] - lng;
          const d2 = dLat * dLat + dLon * dLon;
          if (d2 < bestDist) {
            bestDist = d2;
            bestIdx = i;
          }
        }
        onHoverIndexRef.current(bestIdx);
      });

      hitLine.on('mouseout', () => {
        onHoverIndexRef.current(null);
      });

      routeBoundsRef.current = mainLine.getBounds();
      needsFitRef.current = true;
      syncMapViewport(true);
    } else {
      routeBoundsRef.current = null;
      if (waypoints.length > 0) {
        needsFitRef.current = true;
        syncMapViewport(true);
      }
    }
  }, [coords, waypoints, syncMapViewport]);

  // Render subtle, non-interactive zoom-adaptive direction chevrons along the route
  useEffect(() => {
    const layer = directionLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    if (coords.length < 2) return;

    const arrows = computeDirectionArrows(coords, mapZoom, { waypoints });
    arrows.forEach((arrow) => {
      const icon = L.divIcon({
        className: 'ww-direction-arrow',
        html: `<div style="width:14px;height:14px;display:flex;align-items:center;justify-content:center;pointer-events:none;transform:rotate(${arrow.angleDeg}deg);opacity:0.86;" data-direction-angle="${arrow.angleDeg}"><svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" style="display:block;pointer-events:none;"><path d="M4 2.2L8.2 6L4 9.8" fill="none" stroke="#ffffff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" opacity="0.92"/><path d="M4 2.2L8.2 6L4 9.8" fill="none" stroke="#9d174d" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></div>`,
        iconSize: [14, 14],
        iconAnchor: [7, 7],
      });

      L.marker([arrow.lat, arrow.lon], {
        icon,
        interactive: false,
        keyboard: false,
        zIndexOffset: -50,
      }).addTo(layer);
    });
  }, [coords, waypoints, mapZoom]);

  // Render draggable waypoints
  useEffect(() => {
    const layer = wpLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    waypoints.forEach((wp, idx) => {
      const isStart = idx === 0;
      const isEnd = idx === waypoints.length - 1 && waypoints.length > 1;
      const bg = isStart ? '#22c55e' : isEnd ? '#f97316' : wp.isPoi ? '#a855f7' : '#0ea5e9';
      const labelText = isStart ? 'S' : isEnd ? 'E' : String(idx);

      const icon = L.divIcon({
        className: 'custom-wp-icon',
        html: `<div style="width:26px;height:26px;border-radius:9999px;background:${bg};color:#fff;font-weight:700;font-size:12px;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.45);cursor:grab;">${labelText}</div>`,
        iconSize: [26, 26],
        iconAnchor: [13, 13],
      });

      const marker = L.marker([wp.lat, wp.lon], {
        icon,
        draggable: true,
        zIndexOffset: 600,
      }).addTo(layer);

      marker.bindTooltip(wp.label, { direction: 'top', offset: [0, -10] });
      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        if (dragDistanceM(wp.lat, wp.lon, pos.lat, pos.lng) < MIN_DRAG_DISTANCE_M) {
          marker.setLatLng([wp.lat, wp.lon]);
          return;
        }
        onMoveWaypoint(wp.id, pos.lat, pos.lng);
      });
    });
  }, [waypoints, onMoveWaypoint]);

  // Render POIs (skip those already shown as potential stop markers)
  useEffect(() => {
    const layer = poiLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    const stopPoiIds = new Set(filteredStopCandidates.map((c) => c.poi.id));

    pois
      .filter((poi) => !stopPoiIds.has(poi.id))
      .slice(0, 25)
      .forEach((poi) => {
        const color =
          poi.category === 'water'
            ? '#06b6d4'
            : poi.category === 'supermarket'
              ? '#10b981'
              : poi.category === 'cafe' || poi.category === 'bakery'
                ? '#f59e0b'
                : poi.category === 'castle'
                  ? '#ec4899'
                  : '#a855f7';

        const marker = L.circleMarker([poi.lat, poi.lon], {
          radius: 5,
          color: '#fff',
          weight: 1.5,
          fillColor: color,
          fillOpacity: 0.9,
        }).addTo(layer);

        marker.bindPopup(
          `<div style="color:#0f172a;font-size:12px;min-width:130px;">
          <div style="font-weight:700;margin-bottom:2px;">${escHtml(poi.name)}</div>
          <div style="color:#64748b;text-transform:capitalize;margin-bottom:6px;">${escHtml(poi.category)}</div>
          <button id="add-poi-${escHtml(poi.id)}" style="background:#0284c7;color:#fff;border:none;border-radius:4px;padding:4px 8px;font-size:11px;cursor:pointer;width:100%;">+ Add to Route</button>
        </div>`
        );

        marker.on('popupopen', () => {
          const btn = document.getElementById(`add-poi-${poi.id}`);
          if (btn) {
            btn.onclick = (ev) => {
              ev.stopPropagation();
              onAddPoiWaypointRef.current(poi);
              marker.closePopup();
            };
          }
        });
      });
  }, [pois, filteredStopCandidates]);

  // Render potential stop markers along route (shared data source with stop panel, lower z-index than waypoints)
  useEffect(() => {
    const layer = stopLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    stopMarkerMapRef.current.clear();

    if (filteredStopCandidates.length === 0) return;

    filteredStopCandidates.forEach((cand) => {
      const style = getStopVisualStyle(cand.poi.category, cand.category);
      const alreadyInRoute = isStopInWaypoints(cand, waypoints);
      const isFocused = focusedStopId === cand.poi.id;
      const badgeSize = isFocused ? 26 : 22;
      const iconSvgSize = isFocused ? 14 : 12;
      const ringShadow = isFocused
        ? '0 0 0 3px rgba(56,189,248,0.9), 0 3px 10px rgba(15,23,42,0.65)'
        : '0 2px 6px rgba(15,23,42,0.55)';
      const checkBadge = alreadyInRoute
        ? `<span style="position:absolute;top:2px;right:2px;width:13px;height:13px;border-radius:9999px;background:#10b981;border:1.5px solid #fff;color:#fff;font-size:8px;font-weight:800;display:flex;align-items:center;justify-content:center;line-height:1;">✓</span>`
        : '';

      const icon = L.divIcon({
        className: `ww-stop-pin ww-stop-${cand.category}${isFocused ? ' ww-stop-focused' : ''}`,
        html: `<div style="width:36px;height:36px;display:flex;align-items:center;justify-content:center;position:relative;cursor:pointer;" data-stop-id="${escHtml(cand.poi.id)}" data-stop-category="${escHtml(cand.category)}">
          <div style="width:${badgeSize}px;height:${badgeSize}px;border-radius:8px;background:${style.bg};color:#fff;border:2px solid #ffffff;box-shadow:${ringShadow};display:flex;align-items:center;justify-content:center;opacity:${alreadyInRoute && !isFocused ? '0.88' : '1'};">
            <svg xmlns="http://www.w3.org/2000/svg" width="${iconSvgSize}" height="${iconSvgSize}" viewBox="0 0 24 24" aria-hidden="true">${style.svgPath}</svg>
          </div>
          ${checkBadge}
        </div>`,
        iconSize: [36, 36],
        iconAnchor: [18, 18],
      });

      const marker = L.marker([cand.poi.lat, cand.poi.lon], {
        icon,
        zIndexOffset: isFocused ? 500 : 200,
      }).addTo(layer);

      stopMarkerMapRef.current.set(cand.poi.id, marker);

      const displayName = cand.poi.name.trim() || style.label;
      const detourText =
        cand.distanceFromRouteM <= 30
          ? 'Directly on route'
          : `+${cand.detourKm.toFixed(1)} km detour · ${cand.distanceFromRouteM} m off route`;
      const hoursHtml = cand.openingHours
        ? `<div style="color:#475569;font-size:11px;margin-top:3px;">Hours: ${escHtml(cand.openingHours)}</div>`
        : '';
      const noteHtml = cand.note
        ? `<div style="color:#475569;font-size:11px;margin-top:2px;">${escHtml(cand.note)}</div>`
        : '';
      const actionHtml = alreadyInRoute
        ? `<div style="margin-top:8px;padding:5px 8px;border-radius:6px;background:#ecfdf5;color:#047857;border:1px solid #a7f3d0;font-size:11px;font-weight:600;text-align:center;">✓ Already in route</div>`
        : `<button id="add-stop-${escHtml(cand.poi.id)}" type="button" style="margin-top:8px;background:#0284c7;color:#fff;border:none;border-radius:6px;padding:6px 10px;font-size:11px;font-weight:600;cursor:pointer;width:100%;">+ Add as Waypoint</button>`;

      marker.bindPopup(
        `<div style="color:#0f172a;font-size:12px;min-width:175px;max-width:230px;line-height:1.35;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:3px;">
            <span style="font-weight:700;color:#0f172a;word-break:break-word;">${escHtml(displayName)}</span>
          </div>
          <div style="display:inline-block;padding:1px 6px;border-radius:9999px;background:${style.bg};color:#fff;font-size:10px;font-weight:600;margin-bottom:5px;">${escHtml(style.label)}</div>
          <div style="color:#334155;font-size:11px;font-weight:600;">km ${cand.routeKm.toFixed(1)} <span style="color:#64748b;font-weight:400;">(~${cand.routePct}%)</span></div>
          <div style="color:#475569;font-size:11px;">${escHtml(detourText)}</div>
          ${hoursHtml}
          ${noteHtml}
          ${actionHtml}
        </div>`,
        { closeButton: true }
      );

      marker.on('click', (e: L.LeafletMouseEvent) => {
        if (typeof L.DomEvent?.stopPropagation === 'function' && e) {
          L.DomEvent.stopPropagation(e);
        }
        onSelectStopCandidateRef.current?.(cand);
      });

      marker.on('popupopen', () => {
        const btn = document.getElementById(`add-stop-${cand.poi.id}`);
        if (btn) {
          btn.onclick = (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            if (onAddStopCandidateRef.current) {
              onAddStopCandidateRef.current(cand);
            } else {
              onAddPoiWaypointRef.current(cand.poi);
            }
            marker.closePopup();
          };
        }
      });
    });
  }, [filteredStopCandidates, waypoints, focusedStopId]);

  // Center map and open popup when a stop is focused from the stop panel
  useEffect(() => {
    if (!focusedStopId || !effectiveShowStops) return;
    const map = mapRef.current;
    const marker = stopMarkerMapRef.current.get(focusedStopId);
    if (!map || !marker) return;

    const target = filteredStopCandidates.find((c) => c.poi.id === focusedStopId);
    if (target) {
      if (typeof map.panTo === 'function') {
        map.panTo([target.poi.lat, target.poi.lon], { animate: true });
      } else {
        map.setView([target.poi.lat, target.poi.lon], 14, { animate: false });
      }
    }
    if (typeof marker.openPopup === 'function') {
      marker.openPopup();
    }
  }, [focusedStopId, effectiveShowStops, filteredStopCandidates]);

  // Render route spot photo pins
  useEffect(() => {
    const layer = photoLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    if (!showPhotos || photos.length === 0) return;

    const escAttr = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    photos.forEach((photo) => {
      const icon = L.divIcon({
        className: 'ww-photo-pin',
        html: `<div style="width:34px;height:34px;border-radius:10px;border:2px solid #facc15;overflow:hidden;background:#0f172a;box-shadow:0 3px 10px rgba(0,0,0,0.65);cursor:pointer;position:relative;">
          <img src="${escAttr(photo.thumbUrl)}" alt="${escAttr(photo.title)}" style="width:100%;height:100%;object-fit:cover;display:block;" />
          <span style="position:absolute;right:0;bottom:0;background:rgba(15,23,42,0.88);color:#fde047;font-size:8px;font-weight:700;padding:0 3px;line-height:11px;">${Math.round(photo.routeKm)}k</span>
        </div>`,
        iconSize: [34, 34],
        iconAnchor: [17, 17],
      });

      const marker = L.marker([photo.lat, photo.lon], { icon, zIndexOffset: 400 }).addTo(layer);
      const distHint =
        photo.distanceFromRouteM !== undefined
          ? photo.distanceFromRouteM <= 25
            ? ' · on path'
            : photo.distanceFromRouteM <= 150
              ? ` · ${photo.distanceFromRouteM}m from path`
              : ` · ${photo.distanceFromRouteM}m nearby`
          : '';
      marker.bindTooltip(`${photo.title} (${photo.routeKm.toFixed(1)} km${distHint})`, {
        direction: 'top',
        offset: [0, -14],
      });
      marker.on('click', () => {
        onSelectPhotoRef.current?.(photo);
      });
    });
  }, [photos, showPhotos]);

  // Hover point synced with elevation profile
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (hoverIndex === null || !coords[hoverIndex]) {
      if (hoverMarkerRef.current) {
        map.removeLayer(hoverMarkerRef.current);
        hoverMarkerRef.current = null;
      }
      return;
    }
    const [lon, lat] = coords[hoverIndex];
    if (!hoverMarkerRef.current) {
      hoverMarkerRef.current = L.circleMarker([lat, lon], {
        radius: 6.5,
        color: '#fff',
        weight: 2,
        fillColor: '#facc15',
        fillOpacity: 1,
      }).addTo(map);
    } else {
      hoverMarkerRef.current.setLatLng([lat, lon]);
    }
  }, [hoverIndex, coords]);

  const cycleLayer = () => {
    const order: TileLayerKey[] = ['cyclosm', 'osm', 'topo'];
    setLayerKey(order[(order.indexOf(layerKey) + 1) % order.length]);
  };

  return (
    <div className="relative w-full h-full">
      <div ref={containerRef} className="w-full h-full z-0" />

      {/* Map Floating Controls */}
      <div className="absolute top-3 left-3 right-14 z-[400] flex flex-wrap gap-1.5 sm:gap-2 pointer-events-none">
        <button
          onClick={onToggleAddMode}
          className={`pointer-events-auto flex items-center gap-1.5 sm:gap-2 px-2.5 py-1.5 sm:px-3.5 sm:py-2 rounded-xl text-xs sm:text-sm font-medium shadow-lg border transition ${
            addMode
              ? 'bg-sky-500 text-slate-950 border-sky-400'
              : 'bg-slate-900/90 text-slate-100 border-slate-700 hover:bg-slate-800'
          }`}
        >
          <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          {addMode ? 'Tap Map or Search' : 'Add Waypoint'}
        </button>

        <button
          onClick={cycleLayer}
          className="pointer-events-auto flex items-center gap-1.5 sm:gap-2 px-2.5 py-1.5 sm:px-3.5 sm:py-2 rounded-xl text-xs sm:text-sm font-medium bg-slate-900/90 text-slate-100 border border-slate-700 hover:bg-slate-800 shadow-lg"
          title="Switch Map Layer"
        >
          <Layers className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-sky-400" />
          <span>{TILE_LAYERS[layerKey].name}</span>
        </button>

        {stopCandidates.length > 0 && (
          <button
            type="button"
            onClick={handleToggleShowStops}
            aria-pressed={effectiveShowStops}
            aria-label={effectiveShowStops ? 'Hide stops on map' : 'Show stops on map'}
            title={
              effectiveShowStops
                ? 'Hide potential stops on map'
                : 'Show potential stops on map'
            }
            className={`pointer-events-auto flex items-center gap-1.5 px-2.5 py-1.5 sm:px-3 sm:py-2 rounded-xl text-xs sm:text-sm font-medium shadow-lg border transition ${
              effectiveShowStops
                ? 'bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border-cyan-400/50'
                : 'bg-slate-900/90 hover:bg-slate-800 text-slate-400 border-slate-700'
            }`}
          >
            {effectiveShowStops ? (
              <Eye className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-cyan-300" />
            ) : (
              <EyeOff className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            )}
            <MapPin className="w-3.5 h-3.5 sm:w-4 sm:h-4 hidden sm:inline" />
            <span>
              Stops ({effectiveShowStops ? filteredStopCandidates.length : 0}/{stopCandidates.length})
            </span>
          </button>
        )}

        {onReverseRoute && coords.length > 1 && (
          <button
            type="button"
            disabled={reverseDisabled}
            onClick={onReverseRoute}
            title="Reverse route direction"
            aria-label="Reverse route direction"
            className="pointer-events-auto flex items-center gap-1.5 sm:gap-2 px-2.5 py-1.5 sm:px-3 sm:py-2 rounded-xl text-xs sm:text-sm font-medium bg-sky-500/15 hover:bg-sky-500/25 text-sky-200 border border-sky-400/45 shadow-lg transition disabled:opacity-45 disabled:pointer-events-none"
          >
            <ArrowLeftRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-sky-300" />
            <span>Reverse</span>
          </button>
        )}

        {onUndo && coords.length > 1 && (
          <button
            type="button"
            disabled={!canUndo}
            onClick={onUndo}
            title={canUndo && undoLabel ? `Undo: ${undoLabel} (Ctrl+Z)` : 'Nothing to undo'}
            className={`pointer-events-auto flex items-center gap-1.5 sm:gap-2 px-2.5 py-1.5 sm:px-3.5 sm:py-2 rounded-xl text-xs sm:text-sm font-medium shadow-lg border transition disabled:opacity-45 disabled:pointer-events-none ${
              canUndo
                ? 'bg-amber-500/25 hover:bg-amber-500/35 text-amber-200 border-amber-400/50'
                : 'bg-slate-900/80 text-slate-500 border-slate-800'
            }`}
          >
            <Undo2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            <span>Undo</span>
          </button>
        )}

        {/* Compact Stop Category Filter Chips (only shown when Stops overlay is active) */}
        {effectiveShowStops && stopCandidates.length > 0 && (
          <div
            role="group"
            aria-label="Filter stops on map"
            className="w-full flex flex-wrap gap-1.5 pointer-events-none"
          >
            {(
              [
                {
                  id: 'water' as StopCategory,
                  label: 'Water',
                  icon: Droplets,
                  activeClass: 'bg-cyan-500/25 border-cyan-400/60 text-cyan-100',
                },
                {
                  id: 'supermarket' as StopCategory,
                  label: 'Market',
                  icon: ShoppingCart,
                  activeClass: 'bg-emerald-500/25 border-emerald-400/60 text-emerald-100',
                },
                {
                  id: 'bakery' as StopCategory,
                  label: 'Bakery / Café',
                  icon: Coffee,
                  activeClass: 'bg-amber-500/25 border-amber-400/60 text-amber-100',
                },
              ] as const
            )
              .filter((cat) => stopCountsByCategory[cat.id] > 0)
              .map((cat) => {
                const Icon = cat.icon;
                const active = effectiveStopCategories.includes(cat.id);
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => handleToggleStopCategory(cat.id)}
                    aria-pressed={active}
                    className={`pointer-events-auto flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium border shadow backdrop-blur-sm transition ${
                      active
                        ? cat.activeClass
                        : 'bg-slate-900/85 border-slate-700 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Icon className="w-3 h-3 shrink-0" />
                    <span>{cat.label}</span>
                    <span className="font-mono opacity-85">({stopCountsByCategory[cat.id]})</span>
                  </button>
                );
              })}
          </div>
        )}
      </div>
    </div>
  );
};
