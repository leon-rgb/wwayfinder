import React, { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import type { POI, RoutePhoto, SurfaceCategory, Waypoint } from '../types';
import type { SurfaceFilter } from './ElevationProfile';
import { Layers, Plus, Undo2 } from 'lucide-react';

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

interface RouteMapProps {
  coords: [number, number, number][];
  coordSurfaces: SurfaceCategory[];
  selectedSurface: SurfaceFilter | null;
  waypoints: Waypoint[];
  pois: POI[];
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
  isVisible = true,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const highlightLayerRef = useRef<L.LayerGroup | null>(null);
  const wpLayerRef = useRef<L.LayerGroup | null>(null);
  const poiLayerRef = useRef<L.LayerGroup | null>(null);
  const photoLayerRef = useRef<L.LayerGroup | null>(null);
  const hoverMarkerRef = useRef<L.CircleMarker | null>(null);
  const routeBoundsRef = useRef<L.LatLngBounds | null>(null);
  const needsFitRef = useRef<boolean>(false);
  const lastSizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });
  const waypointsRef = useRef<Waypoint[]>(waypoints);

  const [layerKey, setLayerKey] = useState<TileLayerKey>('cyclosm');
  const addModeRef = useRef(addMode);
  const onMapClickRef = useRef(onMapClickAdd);
  const onHoverIndexRef = useRef(onHoverIndex);
  const onSelectPhotoRef = useRef(onSelectPhoto);

  useEffect(() => {
    addModeRef.current = addMode;
    onMapClickRef.current = onMapClickAdd;
    onHoverIndexRef.current = onHoverIndex;
    onSelectPhotoRef.current = onSelectPhoto;
    waypointsRef.current = waypoints;
  }, [addMode, onMapClickAdd, onHoverIndex, onSelectPhoto, waypoints]);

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
    const highlightLayer = L.layerGroup().addTo(map);
    const poiLayer = L.layerGroup().addTo(map);
    const photoLayer = L.layerGroup().addTo(map);
    const wpLayer = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (addModeRef.current) {
        onMapClickRef.current(e.latlng.lat, e.latlng.lng);
      }
    });

    mapRef.current = map;
    tileRef.current = tile;
    routeLayerRef.current = routeLayer;
    highlightLayerRef.current = highlightLayer;
    poiLayerRef.current = poiLayer;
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

    return () => {
      observer?.disconnect();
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

  // Render POIs
  useEffect(() => {
    const layer = poiLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    pois.slice(0, 25).forEach((poi) => {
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
          <div style="font-weight:700;margin-bottom:2px;">${poi.name}</div>
          <div style="color:#64748b;text-transform:capitalize;margin-bottom:6px;">${poi.category}</div>
          <button id="add-poi-${poi.id}" style="background:#0284c7;color:#fff;border:none;border-radius:4px;padding:4px 8px;font-size:11px;cursor:pointer;width:100%;">+ Add to Route</button>
        </div>`
      );

      marker.on('popupopen', () => {
        const btn = document.getElementById(`add-poi-${poi.id}`);
        if (btn) {
          btn.onclick = () => {
            onAddPoiWaypoint(poi);
            marker.closePopup();
          };
        }
      });
    });
  }, [pois, onAddPoiWaypoint]);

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

      const marker = L.marker([photo.lat, photo.lon], { icon }).addTo(layer);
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
          {addMode ? 'Click map to add point (Active)' : 'Add Waypoint on Map'}
        </button>

        <button
          onClick={cycleLayer}
          className="pointer-events-auto flex items-center gap-1.5 sm:gap-2 px-2.5 py-1.5 sm:px-3.5 sm:py-2 rounded-xl text-xs sm:text-sm font-medium bg-slate-900/90 text-slate-100 border border-slate-700 hover:bg-slate-800 shadow-lg"
          title="Switch Map Layer"
        >
          <Layers className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-sky-400" />
          <span>{TILE_LAYERS[layerKey].name}</span>
        </button>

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
      </div>
    </div>
  );
};
