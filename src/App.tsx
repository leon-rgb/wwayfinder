import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import {
  ArrowLeftRight,
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CloudRain,
  CloudSun,
  Coffee,
  Compass,
  Download,
  Droplets,
  ExternalLink,
  Eye,
  EyeOff,
  GripVertical,
  History,
  Link2,
  Loader2,
  MapPin,
  Mountain,
  Navigation,
  Pencil,
  RotateCcw,
  Route as RouteIcon,
  Search,
  Settings,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
  Trees,
  Undo2,
  Wind,
  X,
} from 'lucide-react';
import type {
  BikeType,
  ElevationPreference,
  GeneratedRoute,
  GeoPoint,
  POI,
  RouteMode,
  RoutePhoto,
  Waypoint,
  WeatherData,
  WeatherMode,
} from './types';
import { reverseGeocode, searchAddress } from './services/geocoder';
import { fetchWeather } from './services/weather';
import {
  fetchNearbyPois,
  findTopStopsAlongRoute,
  type StopCandidate,
  type StopCategory,
} from './services/poi';
import { fetchRoutePhotos } from './services/photos';
import {
  clearRouteHistory,
  deleteRouteFromHistory,
  loadRouteHistory,
  restoreRouteFromHistory,
  saveRouteToHistory,
  type RouteHistoryEntry,
} from './services/history';
import {
  loadAppSettings,
  resetAppSettings,
  saveAppSettings,
  type AppSettings,
} from './services/settings';
import { generateSmartRoute, routeFromWaypoints } from './services/router';
import { generateRouteName } from './utils/routeName';
import {
  extractSharedRouteFromLocation,
  type SharedRoutePayload,
} from './utils/routeShare';
import {
  cloneRouteSnapshot,
  popUndoSnapshot,
  pushUndoSnapshot,
  type RouteUndoEntry,
} from './utils/routeUndo';
import {
  findOptimalWaypointInsertIndex,
  insertWaypointAtPlacement,
  moveWaypointByIndex,
  type WaypointPlacement,
} from './utils/waypoints';
import { RouteMap } from './components/RouteMap';
import { AddWaypointSearch } from './components/AddWaypointSearch';
import { ElevationProfile, type SurfaceFilter } from './components/ElevationProfile';
import { ExportModal } from './components/ExportModal';
import { ImportSharedRouteModal } from './components/ImportSharedRouteModal';
import { SettingsModal } from './components/SettingsModal';

const FALLBACK_CENTER: GeoPoint = {
  lat: 51.1657,
  lon: 10.4515,
  label: '',
};

async function getCurrentCoords(
  requestPermission: boolean
): Promise<{ latitude: number; longitude: number } | null> {
  if (Capacitor.isNativePlatform()) {
    try {
      let perms = await Geolocation.checkPermissions();
      const isGranted = (p: typeof perms) =>
        p.location === 'granted' || p.coarseLocation === 'granted';
      if (!isGranted(perms) && requestPermission) {
        perms = await Geolocation.requestPermissions();
      }
      if (!isGranted(perms)) return null;
      const pos = await Geolocation.getCurrentPosition({
        enableHighAccuracy: true,
        timeout: 10000,
      });
      return {
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
      };
    } catch {
      return null;
    }
  }

  if (!navigator.geolocation) return null;
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
        }),
      () => resolve(null),
      { timeout: 8000 }
    );
  });
}

export default function App() {
  // Persisted app & default routing settings
  const [appSettings, setAppSettings] = useState<AppSettings>(() => loadAppSettings());
  const [showSettings, setShowSettings] = useState(false);
  const [showAdvancedRouting, setShowAdvancedRouting] = useState(false);
  const [defaultsNotice, setDefaultsNotice] = useState<string | null>(null);

  // Form state (initialized from user's saved default routing settings)
  const [mode, setMode] = useState<RouteMode>(() => appSettings.defaultMode);
  const [startQuery, setStartQuery] = useState('');
  const [startPoint, setStartPoint] = useState<GeoPoint>(FALLBACK_CENTER);
  const [hasStart, setHasStart] = useState(false);
  const [startResults, setStartResults] = useState<GeoPoint[]>([]);

  const [endQuery, setEndQuery] = useState('');
  const [endPoint, setEndPoint] = useState<GeoPoint | undefined>(undefined);
  const [endResults, setEndResults] = useState<GeoPoint[]>([]);

  const [targetDistKm, setTargetDistKm] = useState(() => appSettings.defaultTargetDistKm);
  const [elevationPref, setElevationPref] = useState<ElevationPreference>(
    () => appSettings.defaultElevationPref
  );
  const [bikeType, setBikeType] = useState<BikeType>(() => appSettings.defaultBikeType);
  const [weatherMode, setWeatherMode] = useState<WeatherMode>(() => appSettings.defaultWeatherMode);
  const [includePois, setIncludePois] = useState(() => appSettings.defaultIncludePois);
  const [windAware, setWindAware] = useState(() => appSettings.defaultWindAware);
  const [avoidCities, setAvoidCities] = useState(() => appSettings.defaultAvoidCities);

  // Live data & route state
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [route, setRoute] = useState<GeneratedRoute | null>(null);
  const [pois, setPois] = useState<POI[]>([]);
  const [loading, setLoading] = useState(false);
  const [stopLoading, setStopLoading] = useState<StopCategory | null>(null);
  const [stopCandidates, setStopCandidates] = useState<{
    category: StopCategory;
    items: StopCandidate[];
  } | null>(null);
  const [stopStatus, setStopStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Waypoint placement & reorder state
  const [pendingWaypoint, setPendingWaypoint] = useState<{
    wp: Waypoint;
    optimalIndex: number;
  } | null>(null);
  const [dragWpIndex, setDragWpIndex] = useState<number | null>(null);
  const [dragOverWpIndex, setDragOverWpIndex] = useState<number | null>(null);
  const reorderTimerRef = useRef<number | null>(null);
  const recalcSeqRef = useRef(0);

  // Map & UI state
  const [addMode, setAddMode] = useState(false);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [selectedSurface, setSelectedSurface] = useState<SurfaceFilter | null>(null);
  const [showExport, setShowExport] = useState(false);
  const [showImportShared, setShowImportShared] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<'plan' | 'history'>('plan');
  const [mobileTab, setMobileTab] = useState<'plan' | 'waypoints' | 'map' | 'history'>('plan');

  // Editable route name state
  const [routeName, setRouteName] = useState('');
  const [isCustomRouteName, setIsCustomRouteName] = useState(false);
  const [editingRouteName, setEditingRouteName] = useState(false);

  // Saved route history state (last 10 routes)
  const [history, setHistory] = useState<RouteHistoryEntry[]>(() => loadRouteHistory());
  const [activeHistoryId, setActiveHistoryId] = useState<string | null>(null);

  // Route Undo stack state
  const [undoStack, setUndoStack] = useState<RouteUndoEntry[]>([]);
  const [undoToast, setUndoToast] = useState<string | null>(null);
  const undoToastTimerRef = useRef<number | null>(null);
  const reorderUndoCapturedRef = useRef<boolean>(false);

  // Route spot photos state
  const [photoState, setPhotoState] = useState<{
    key: [number, number, number][] | null;
    loading: boolean;
    items: RoutePhoto[];
  }>({ key: null, loading: false, items: [] });
  const [showPhotos, setShowPhotos] = useState(true);
  const [activePhotoIndex, setActivePhotoIndex] = useState<number | null>(null);

  const routePhotos =
    appSettings.photosEnabled && route && photoState.key === route.coords ? photoState.items : [];
  const photosLoading = Boolean(
    appSettings.photosEnabled && route && photoState.key === route.coords && photoState.loading
  );

  const handleUpdateSettings = (next: AppSettings) => {
    const saved = saveAppSettings(next);
    setAppSettings(saved);
    if (!saved.photosEnabled) {
      setActivePhotoIndex(null);
    }
  };

  const applyDefaultsToPlanner = (source: AppSettings) => {
    setMode(source.defaultMode);
    setTargetDistKm(source.defaultTargetDistKm);
    setBikeType(source.defaultBikeType);
    setElevationPref(source.defaultElevationPref);
    setWeatherMode(source.defaultWeatherMode);
    setIncludePois(source.defaultIncludePois);
    setWindAware(source.defaultWindAware);
    setAvoidCities(source.defaultAvoidCities);
  };

  const handleApplyDefaultsFromModal = (source: AppSettings) => {
    applyDefaultsToPlanner(source);
    setShowSettings(false);
    setDefaultsNotice('Applied default routing settings.');
    window.setTimeout(() => setDefaultsNotice(null), 2500);
  };

  const handleResetFactoryDefaults = () => {
    const fresh = resetAppSettings();
    setAppSettings(fresh);
    applyDefaultsToPlanner(fresh);
  };

  const handleSaveCurrentAsDefaults = () => {
    const saved = saveAppSettings({
      ...appSettings,
      defaultMode: mode,
      defaultTargetDistKm: targetDistKm,
      defaultBikeType: bikeType,
      defaultElevationPref: elevationPref,
      defaultWeatherMode: weatherMode,
      defaultIncludePois: includePois,
      defaultWindAware: windAware,
      defaultAvoidCities: avoidCities,
    });
    setAppSettings(saved);
    setDefaultsNotice('Saved current selections as defaults.');
    window.setTimeout(() => setDefaultsNotice(null), 2500);
  };

  useEffect(() => {
    return () => {
      if (reorderTimerRef.current !== null) {
        window.clearTimeout(reorderTimerRef.current);
      }
      if (undoToastTimerRef.current !== null) {
        window.clearTimeout(undoToastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!route || !appSettings.photosEnabled) return;
    const coordsKey = route.coords;
    const controller = new AbortController();
    Promise.resolve()
      .then(() => {
        if (!controller.signal.aborted) {
          setPhotoState({ key: coordsKey, loading: true, items: [] });
        }
        return fetchRoutePhotos(
          coordsKey,
          route.cumDistKm,
          route.waypoints,
          controller.signal,
          route.coordSurfaces,
          route.poisNearby
        );
      })
      .then((found) => {
        if (!controller.signal.aborted) {
          setPhotoState({ key: coordsKey, loading: false, items: found });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setPhotoState({ key: coordsKey, loading: false, items: [] });
        }
      });
    return () => {
      controller.abort();
    };
  }, [route, appSettings.photosEnabled]);

  // Auto-detect user's GPS location on first load
  useEffect(() => {
    let active = true;
    getCurrentCoords(true).then(async (coords) => {
      if (!active || !coords) return;
      const label = await reverseGeocode(coords.latitude, coords.longitude);
      if (!active) return;
      setStartPoint({ lat: coords.latitude, lon: coords.longitude, label });
      setStartQuery(label);
      setHasStart(true);
    });
    return () => {
      active = false;
    };
  }, []);

  // Fetch live weather whenever startPoint is set
  useEffect(() => {
    if (!hasStart) return;
    let active = true;
    fetchWeather(startPoint.lat, startPoint.lon)
      .then((w) => {
        if (active) setWeather(w);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [startPoint, hasStart]);

  const handleSearchStart = async () => {
    const res = await searchAddress(startQuery);
    setStartResults(res);
    if (res.length === 1) {
      setStartPoint(res[0]);
      setStartQuery(res[0].label);
      setHasStart(true);
      setStartResults([]);
    }
  };

  const handleSearchEnd = async () => {
    const res = await searchAddress(endQuery);
    setEndResults(res);
    if (res.length === 1) {
      setEndPoint(res[0]);
      setEndQuery(res[0].label);
      setEndResults([]);
    }
  };

  const handleUseGps = async () => {
    const coords = await getCurrentCoords(true);
    if (!coords) {
      setError('Could not access GPS location. Please enable location permissions or enter a starting address.');
      return;
    }
    const label = await reverseGeocode(coords.latitude, coords.longitude);
    setStartPoint({ lat: coords.latitude, lon: coords.longitude, label });
    setStartQuery(label);
    setHasStart(true);
    setError(null);
  };

  const computeAutoRouteName = useCallback(
    (
      targetRoute: GeneratedRoute,
      overrideMode?: RouteMode,
      overrideBike?: BikeType,
      overrideEle?: ElevationPreference
    ) =>
      generateRouteName({
        mode: overrideMode ?? mode,
        waypoints: targetRoute.waypoints,
        poisNearby: targetRoute.poisNearby,
        coords: targetRoute.coords,
        distKm: targetRoute.distKm,
        ascentM: targetRoute.ascentM,
        bikeType: overrideBike ?? bikeType,
        elevationPref: overrideEle ?? elevationPref,
        fallbackStartLabel: startPoint.label,
      }),
    [mode, bikeType, elevationPref, startPoint.label]
  );

  const suggestedRouteName = route ? computeAutoRouteName(route) : '';

  const recordUndoPoint = useCallback(
    (snapshotRoute: GeneratedRoute | null, actionLabel: string, showToast = false) => {
      if (!snapshotRoute) return;
      setUndoStack((prev) =>
        pushUndoSnapshot(prev, snapshotRoute, actionLabel, undefined, {
          routeName,
          isCustomName: isCustomRouteName,
        })
      );
      if (showToast) {
        setUndoToast(actionLabel);
        if (undoToastTimerRef.current !== null) {
          window.clearTimeout(undoToastTimerRef.current);
        }
        undoToastTimerRef.current = window.setTimeout(() => {
          undoToastTimerRef.current = null;
          setUndoToast(null);
        }, 6000);
      }
    },
    [routeName, isCustomRouteName]
  );

  const handleGenerate = async () => {
    if (!hasStart) {
      setError('Please allow GPS or search and select a starting address first.');
      return;
    }
    if (mode === 'point_to_point' && !endPoint) {
      setError('Please search and select a destination first.');
      return;
    }
    const prevRoute = route;
    setLoading(true);
    setError(null);
    setStopStatus(null);
    try {
      const searchRadiusM =
        mode === 'roundtrip' ? Math.round((targetDistKm / 4) * 1000) : 12000;
      const nearby = includePois
        ? await fetchNearbyPois(startPoint.lat, startPoint.lon, searchRadiusM)
        : [];
      setPois(nearby);

      const generated = await generateSmartRoute(
        {
          mode,
          start: startPoint,
          end: endPoint,
          targetDistKm,
          elevationPref,
          bikeType,
          weatherMode,
          includePois,
          windAware,
          avoidCities,
        },
        weather,
        nearby
      );
      const autoName = computeAutoRouteName(generated);
      const namedGenerated: GeneratedRoute = { ...generated, name: autoName };
      if (prevRoute) {
        recordUndoPoint(prevRoute, 'Generated new route', false);
      }
      setRoute(namedGenerated);
      setRouteName(autoName);
      setIsCustomRouteName(false);
      setEditingRouteName(false);
      const saved = saveRouteToHistory({
        name: autoName,
        mode,
        bikeType,
        elevationPref,
        route: namedGenerated,
      });
      setActiveHistoryId(saved.entry.id);
      setHistory(saved.history);
      setMobileTab('map');
    } catch (e: any) {
      setError(e?.message || 'Failed to generate route.');
    } finally {
      setLoading(false);
    }
  };

  const recalculate = useCallback(
    async (newWaypoints: Waypoint[]) => {
      if (newWaypoints.length < 2) return;
      if (reorderTimerRef.current !== null) {
        window.clearTimeout(reorderTimerRef.current);
        reorderTimerRef.current = null;
      }
      reorderUndoCapturedRef.current = false;
      const seq = ++recalcSeqRef.current;
      setLoading(true);
      setError(null);
      try {
        const isDampOrCold =
          weatherMode === 'cold_damp' ||
          weatherMode === 'rainy' ||
          (weatherMode === 'auto' && Boolean(weather?.isDampOrCold));
        const updated = await routeFromWaypoints(
          newWaypoints,
          bikeType,
          isDampOrCold,
          pois,
          routeName || 'WWayfinder Ride',
          elevationPref,
          undefined,
          avoidCities
        );
        if (seq === recalcSeqRef.current) {
          const nextName =
            isCustomRouteName && routeName.trim()
              ? routeName.trim()
              : computeAutoRouteName(updated);
          if (!isCustomRouteName || !routeName.trim()) {
            setRouteName(nextName);
            setIsCustomRouteName(false);
          }
          const namedUpdated: GeneratedRoute = { ...updated, name: nextName };
          setRoute(namedUpdated);
          const saved = saveRouteToHistory({
            id: activeHistoryId ?? undefined,
            name: nextName,
            mode,
            bikeType,
            elevationPref,
            route: namedUpdated,
          });
          setActiveHistoryId(saved.entry.id);
          setHistory(saved.history);
        }
      } catch (e: any) {
        if (seq === recalcSeqRef.current) {
          setError(e?.message || 'Failed to recalculate route.');
        }
      } finally {
        if (seq === recalcSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [
      bikeType,
      weatherMode,
      weather,
      pois,
      activeHistoryId,
      mode,
      elevationPref,
      avoidCities,
      isCustomRouteName,
      routeName,
      computeAutoRouteName,
    ]
  );

  const handleRestoreHistory = (entry: RouteHistoryEntry) => {
    if (route) {
      recordUndoPoint(route, 'Loaded route from history', false);
    }
    const restored = restoreRouteFromHistory(entry);
    setRoute(restored);
    setRouteName(entry.name);
    setIsCustomRouteName(true);
    setEditingRouteName(false);
    setPois(entry.poisNearby);
    setMode(entry.mode);
    setBikeType(entry.bikeType);
    setElevationPref(entry.elevationPref);
    if (entry.waypoints[0]) {
      const s = entry.waypoints[0];
      setStartPoint({ lat: s.lat, lon: s.lon, label: s.label });
      setStartQuery(s.label);
      setHasStart(true);
    }
    if (entry.mode === 'point_to_point' && entry.waypoints.length >= 2) {
      const e = entry.waypoints[entry.waypoints.length - 1];
      setEndPoint({ lat: e.lat, lon: e.lon, label: e.label });
      setEndQuery(e.label);
    } else {
      setEndPoint(undefined);
      setEndQuery('');
    }
    setActiveHistoryId(entry.id);
    setStopStatus(null);
    setError(null);
    setSidebarTab('plan');
    setMobileTab('map');
  };

  const handleLoadSharedRoute = useCallback(
    async (payload: SharedRoutePayload) => {
      setShowImportShared(false);
      setLoading(true);
      setError(null);
      setStopStatus(null);
      setStopCandidates(null);
      setPendingWaypoint(null);
      setSelectedSurface(null);

      try {
        setMode(payload.mode);
        setBikeType(payload.bikeType);
        setElevationPref(payload.elevationPref);
        setRouteName(payload.name);
        setIsCustomRouteName(true);
        setEditingRouteName(false);

        const firstWp = payload.waypoints[0];
        if (firstWp) {
          setStartPoint({ lat: firstWp.lat, lon: firstWp.lon, label: firstWp.label });
          setStartQuery(firstWp.label);
          setHasStart(true);
        }
        if (payload.mode === 'point_to_point' && payload.waypoints.length >= 2) {
          const lastWp = payload.waypoints[payload.waypoints.length - 1];
          setEndPoint({ lat: lastWp.lat, lon: lastWp.lon, label: lastWp.label });
          setEndQuery(lastWp.label);
        } else {
          setEndPoint(undefined);
          setEndQuery('');
        }

        const rebuilt = await routeFromWaypoints(
          payload.waypoints,
          payload.bikeType,
          false,
          [],
          payload.name,
          payload.elevationPref
        );
        const named: GeneratedRoute = { ...rebuilt, name: payload.name };
        setRoute(named);
        setPois([]);

        const saved = saveRouteToHistory({
          name: payload.name,
          mode: payload.mode,
          bikeType: payload.bikeType,
          elevationPref: payload.elevationPref,
          route: named,
        });
        setActiveHistoryId(saved.entry.id);
        setHistory(saved.history);
        setSidebarTab('plan');
        setMobileTab('map');
        setStopStatus(`Loaded shared route: ${payload.name}`);
      } catch (e: any) {
        setError(e?.message || 'Failed to load shared route.');
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    const shared = extractSharedRouteFromLocation(window.location.search, window.location.hash);
    if (!shared) return;
    if (window.history?.replaceState) {
      window.history.replaceState({}, '', window.location.pathname);
    }
    void Promise.resolve().then(() => handleLoadSharedRoute(shared));
  }, [handleLoadSharedRoute]);

  const handleDeleteHistoryEntry = (id: string) => {
    const next = deleteRouteFromHistory(id);
    setHistory(next);
    if (activeHistoryId === id) {
      setActiveHistoryId(null);
    }
  };

  const handleClearHistory = () => {
    clearRouteHistory();
    setHistory([]);
    setActiveHistoryId(null);
  };

  const handleUndo = useCallback(() => {
    const { entry, nextStack } = popUndoSnapshot(undoStack);
    if (!entry) return;
    if (reorderTimerRef.current !== null) {
      window.clearTimeout(reorderTimerRef.current);
      reorderTimerRef.current = null;
    }
    reorderUndoCapturedRef.current = false;
    recalcSeqRef.current += 1;
    if (undoToastTimerRef.current !== null) {
      window.clearTimeout(undoToastTimerRef.current);
      undoToastTimerRef.current = null;
    }
    setUndoToast(null);
    setLoading(false);
    setError(null);
    setUndoStack(nextStack);

    const restored = cloneRouteSnapshot(entry.route);
    const restoredName =
      entry.routeName || restored.name || computeAutoRouteName(restored);
    const restoredCustom = entry.isCustomName ?? false;
    setRoute(restored);
    setRouteName(restoredName);
    setIsCustomRouteName(restoredCustom);
    setEditingRouteName(false);

    if (activeHistoryId) {
      const saved = saveRouteToHistory({
        id: activeHistoryId,
        name: restoredName,
        mode,
        bikeType,
        elevationPref,
        route: restored,
      });
      setActiveHistoryId(saved.entry.id);
      setHistory(saved.history);
    }
    setStopStatus(`Undid: ${entry.actionLabel}`);
  }, [undoStack, activeHistoryId, mode, bikeType, elevationPref, computeAutoRouteName]);

  const handleChangeRouteName = useCallback(
    (nextName: string) => {
      setRouteName(nextName);
      setIsCustomRouteName(true);
      const trimmed = nextName.trim();
      if (route && activeHistoryId && trimmed) {
        const saved = saveRouteToHistory({
          id: activeHistoryId,
          name: trimmed,
          mode,
          bikeType,
          elevationPref,
          route,
        });
        setHistory(saved.history);
      }
    },
    [route, activeHistoryId, mode, bikeType, elevationPref]
  );

  const handleResetRouteName = useCallback(() => {
    if (!route) return;
    const autoName = computeAutoRouteName(route);
    setRouteName(autoName);
    setIsCustomRouteName(false);
    if (activeHistoryId) {
      const saved = saveRouteToHistory({
        id: activeHistoryId,
        name: autoName,
        mode,
        bikeType,
        elevationPref,
        route,
      });
      setHistory(saved.history);
    }
  }, [route, computeAutoRouteName, activeHistoryId, mode, bikeType, elevationPref]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== 'z') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (undoStack.length > 0) {
        e.preventDefault();
        handleUndo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, undoStack.length]);

  const handleMoveWaypoint = useCallback(
    (id: string, lat: number, lon: number) => {
      if (!route) return;
      recordUndoPoint(route, 'Moved waypoint', true);
      const updated = route.waypoints.map((w) =>
        w.id === id ? { ...w, lat, lon } : w
      );
      setRoute((prev) => (prev ? { ...prev, waypoints: updated } : prev));
      recalculate(updated);
    },
    [route, recordUndoPoint, recalculate]
  );

  const handleMapClickAdd = useCallback(
    async (lat: number, lon: number) => {
      setAddMode(false);
      const label = await reverseGeocode(lat, lon);
      const newWp: Waypoint = {
        id: `wp-custom-${Date.now()}`,
        lat,
        lon,
        label,
      };
      if (!route) {
        const wps: Waypoint[] = [
          { id: 'wp-start', lat: startPoint.lat, lon: startPoint.lon, label: startPoint.label },
          newWp,
        ];
        if (mode === 'roundtrip') {
          wps.push({
            id: 'wp-end',
            lat: startPoint.lat,
            lon: startPoint.lon,
            label: `${startPoint.label} (Finish)`,
          });
        }
        recalculate(wps);
      } else {
        setPendingWaypoint({
          wp: newWp,
          optimalIndex: findOptimalWaypointInsertIndex(route.waypoints, newWp.lat, newWp.lon),
        });
      }
    },
    [route, startPoint, mode, recalculate]
  );

  const handleAddPoiWaypoint = useCallback(
    (poi: POI) => {
      const newWp: Waypoint = {
        id: `wp-poi-${poi.id}-${Date.now()}`,
        lat: poi.lat,
        lon: poi.lon,
        label: poi.name,
        isPoi: true,
      };
      if (!route) {
        recalculate([
          { id: 'wp-start', lat: startPoint.lat, lon: startPoint.lon, label: startPoint.label },
          newWp,
          { id: 'wp-end', lat: startPoint.lat, lon: startPoint.lon, label: `${startPoint.label} (Finish)` },
        ]);
      } else {
        setPendingWaypoint({
          wp: newWp,
          optimalIndex: findOptimalWaypointInsertIndex(route.waypoints, newWp.lat, newWp.lon),
        });
      }
    },
    [route, startPoint, recalculate]
  );

  const waypointSearchBias =
    route && route.coords.length > 0
      ? {
          lat: route.coords[Math.floor(route.coords.length / 2)][1],
          lon: route.coords[Math.floor(route.coords.length / 2)][0],
        }
      : hasStart
        ? { lat: startPoint.lat, lon: startPoint.lon }
        : undefined;

  const handleSelectSearchedWaypoint = useCallback(
    (place: GeoPoint) => {
      setAddMode(false);
      if (!route && !hasStart) {
        setStartPoint(place);
        setStartQuery(place.label);
        setHasStart(true);
        return;
      }
      const newWp: Waypoint = {
        id: `wp-search-${Date.now()}`,
        lat: place.lat,
        lon: place.lon,
        label: place.label,
      };
      if (!route) {
        const wps: Waypoint[] = [
          { id: 'wp-start', lat: startPoint.lat, lon: startPoint.lon, label: startPoint.label },
          newWp,
        ];
        if (mode === 'roundtrip') {
          wps.push({
            id: 'wp-end',
            lat: startPoint.lat,
            lon: startPoint.lon,
            label: `${startPoint.label} (Finish)`,
          });
        }
        recalculate(wps);
      } else {
        setPendingWaypoint({
          wp: newWp,
          optimalIndex: findOptimalWaypointInsertIndex(route.waypoints, newWp.lat, newWp.lon),
        });
      }
    },
    [route, hasStart, startPoint, mode, recalculate]
  );

  const handleConfirmWaypointPlacement = (placement: WaypointPlacement) => {
    if (!route || !pendingWaypoint) return;
    recordUndoPoint(route, 'Added waypoint', true);
    const nextWps = insertWaypointAtPlacement(route.waypoints, pendingWaypoint.wp, placement);
    setPendingWaypoint(null);
    recalculate(nextWps);
  };

  const handleReorderWaypoints = (fromIdx: number, toIdx: number) => {
    if (!route) return;
    const nextWps = moveWaypointByIndex(route.waypoints, fromIdx, toIdx);
    if (nextWps === route.waypoints) return;
    if (!reorderUndoCapturedRef.current) {
      recordUndoPoint(route, 'Reordered waypoints', true);
      reorderUndoCapturedRef.current = true;
    }
    setRoute((prev) => (prev ? { ...prev, waypoints: nextWps } : prev));
    if (reorderTimerRef.current !== null) {
      window.clearTimeout(reorderTimerRef.current);
    }
    reorderTimerRef.current = window.setTimeout(() => {
      reorderTimerRef.current = null;
      reorderUndoCapturedRef.current = false;
      recalculate(nextWps);
    }, 600);
  };

  const handleRemoveWaypoint = (id: string) => {
    if (!route || route.waypoints.length <= 2) return;
    recordUndoPoint(route, 'Removed waypoint', true);
    const filtered = route.waypoints.filter((w) => w.id !== id);
    recalculate(filtered);
  };

  const handleReverseRoute = () => {
    if (!route) return;
    recordUndoPoint(route, 'Reversed route', true);
    const reversed = [...route.waypoints].reverse();
    recalculate(reversed);
  };

  const handleAddStopAlongRoute = async (category: StopCategory) => {
    if (!route || stopLoading) return;
    setStopLoading(category);
    setStopStatus(null);
    setError(null);
    try {
      const items = await findTopStopsAlongRoute(route.coords, route.waypoints, category, 5);
      if (items.length === 0) {
        const label =
          category === 'water'
            ? 'water refill'
            : category === 'supermarket'
              ? 'supermarket'
              : 'bakery / café';
        setStopStatus(`No ${label} found within 2.5 km of this route.`);
        return;
      }
      setStopCandidates({ category, items });
    } catch (e: any) {
      setError(e?.message || 'Failed to find stops along route.');
    } finally {
      setStopLoading(null);
    }
  };

  const handleConfirmStop = async (cand: StopCandidate) => {
    if (!route) return;
    recordUndoPoint(route, `Added ${cand.poi.name}`, true);
    setStopCandidates(null);
    const wps = [...route.waypoints];
    wps.splice(cand.insertIndex, 0, {
      id: `wp-stop-${cand.poi.id}-${Date.now()}`,
      lat: cand.poi.lat,
      lon: cand.poi.lon,
      label: cand.poi.name,
      isPoi: true,
    });
    setPois((prev) =>
      prev.some((p) => p.id === cand.poi.id) ? prev : [...prev, cand.poi]
    );
    await recalculate(wps);
    setStopStatus(`Added: ${cand.poi.name} (~${cand.detourKm} km detour)`);
  };

  return (
    <div className="h-full w-full flex flex-col bg-slate-950 text-slate-100 overflow-hidden">
      {/* Top Bar */}
      <header className="min-h-14 sm:h-16 shrink-0 bg-slate-900/95 border-b border-slate-800 px-3 sm:px-4 flex items-center justify-between gap-2 sm:gap-3">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <img
            src="/icon.svg"
            alt="WWayfinder"
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg shadow shrink-0"
          />
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-bold tracking-tight leading-none flex items-center gap-1.5 sm:gap-2">
              <span className="truncate">WWayfinder</span>
              <span className="hidden sm:inline-block text-[11px] font-semibold px-2 py-0.5 rounded bg-yellow-400/15 text-yellow-300 border border-yellow-400/30 shrink-0">
                TourDeWW
              </span>
            </h1>
            <p className="text-xs text-slate-400 leading-tight hidden sm:block mt-0.5">
              Smart Route Planner &amp; Suggestor · PC &amp; Android
            </p>
          </div>
        </div>

        {/* Route Summary Pills (Desktop / Tablet) */}
        {route && (
          <div className="hidden md:flex items-center gap-2 text-sm font-mono shrink-0">
            <span className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-sky-300 font-semibold">
              {route.distKm} km
            </span>
            <span className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-emerald-300">
              ↑ {route.ascentM} m
            </span>
            <span className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-300">
              ~{Math.floor(route.estMinutes / 60)}h {route.estMinutes % 60}m
            </span>
            {route.quality && (
              <span
                title={
                  route.quality.violations.length > 0
                    ? `${route.quality.summary}\n${route.quality.violations.join('\n')}`
                    : route.quality.summary
                }
                className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold ${
                  route.quality.passed
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                }`}
              >
                {route.quality.passed ? '✓' : '⚠'} {route.quality.grade}
              </span>
            )}
          </div>
        )}

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowSettings(true)}
            title="App & default routing settings"
            aria-label="Open app settings"
            className="flex items-center gap-1.5 px-2 py-1.5 sm:px-3 sm:py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs sm:text-sm font-medium transition shrink-0"
          >
            <Settings className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span className="hidden xl:inline">Settings</span>
          </button>
          <button
            type="button"
            onClick={() => setShowImportShared(true)}
            title="Open a shared WWayfinder route link or code"
            className="flex items-center gap-1.5 px-2 py-1.5 sm:px-3 sm:py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-sky-300 border border-slate-700 text-xs sm:text-sm font-medium transition shrink-0"
          >
            <Link2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span className="hidden sm:inline">Open Shared</span>
          </button>
          <button
            type="button"
            disabled={undoStack.length === 0}
            onClick={handleUndo}
            title={
              undoStack.length > 0
                ? `Undo: ${undoStack[undoStack.length - 1].actionLabel} (Ctrl+Z)`
                : 'Nothing to undo'
            }
            className="flex items-center gap-1.5 px-2 py-1.5 sm:px-3 sm:py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-35 disabled:pointer-events-none text-amber-200 border border-slate-700 text-xs sm:text-sm font-medium transition shrink-0"
          >
            <Undo2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span className="hidden sm:inline">Undo</span>
          </button>
          <button
            disabled={!route}
            onClick={() => setShowExport(true)}
            className="flex items-center gap-1.5 sm:gap-2 px-2.5 py-1.5 sm:px-4 sm:py-2 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-40 disabled:pointer-events-none text-slate-950 font-bold text-xs sm:text-sm whitespace-nowrap shrink-0 shadow-lg shadow-sky-500/20 transition"
          >
            <Download className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span>
              <span className="hidden sm:inline">Share / </span>Export
            </span>
          </button>
        </div>
      </header>

      {/* Mobile Route Summary Strip */}
      {route && (
        <div className="md:hidden shrink-0 bg-slate-900/90 border-b border-slate-800 px-3 py-1.5 flex items-center justify-center gap-2 text-xs font-mono">
          <span className="px-2.5 py-0.5 rounded-md bg-slate-800 border border-slate-700 text-sky-300 font-semibold">
            {route.distKm} km
          </span>
          <span className="px-2.5 py-0.5 rounded-md bg-slate-800 border border-slate-700 text-emerald-300">
            ↑ {route.ascentM} m
          </span>
          <span className="px-2.5 py-0.5 rounded-md bg-slate-800 border border-slate-700 text-slate-300">
            ~{Math.floor(route.estMinutes / 60)}h {route.estMinutes % 60}m
          </span>
          {route.quality && (
            <span
              title={
                route.quality.violations.length > 0
                  ? `${route.quality.summary}\n${route.quality.violations.join('\n')}`
                  : route.quality.summary
              }
              className={`px-2 py-0.5 rounded-md border font-semibold ${
                route.quality.passed
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
              }`}
            >
              {route.quality.passed ? '✓' : '⚠'} {route.quality.grade}
            </span>
          )}
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 relative">
        {/* Left Sidebar (Desktop) / Tab Panel (Mobile) */}
        <aside
          className={`w-full lg:w-[390px] shrink-0 bg-slate-900 border-r border-slate-800 flex flex-col min-h-0 ${
            mobileTab === 'map' ? 'hidden lg:flex' : 'flex flex-1 lg:flex-none'
          }`}
        >
          {/* Desktop Sidebar Sub-tabs */}
          <div className="hidden lg:grid grid-cols-2 border-b border-slate-800 bg-slate-900/95 shrink-0 text-xs font-medium">
            <button
              type="button"
              onClick={() => setSidebarTab('plan')}
              className={`py-2.5 flex items-center justify-center gap-1.5 border-b-2 transition ${
                sidebarTab === 'plan'
                  ? 'border-sky-400 text-sky-400 bg-slate-800/40'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <RouteIcon className="w-3.5 h-3.5" />
              <span>Route Plan</span>
            </button>
            <button
              type="button"
              onClick={() => setSidebarTab('history')}
              className={`py-2.5 flex items-center justify-center gap-1.5 border-b-2 transition ${
                sidebarTab === 'history'
                  ? 'border-sky-400 text-sky-400 bg-slate-800/40'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>History ({history.length})</span>
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {/* PLAN SECTION */}
            <div
              className={
                sidebarTab === 'history'
                  ? mobileTab === 'plan'
                    ? 'space-y-4 lg:hidden'
                    : 'hidden'
                  : mobileTab === 'plan'
                    ? 'space-y-4'
                    : 'hidden lg:block space-y-4'
              }
            >
              {/* Mode Toggle */}
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-950 rounded-xl border border-slate-800">
                <button
                  onClick={() => setMode('roundtrip')}
                  className={`py-1.5 rounded-lg text-xs font-medium transition ${
                    mode === 'roundtrip'
                      ? 'bg-sky-500 text-slate-950 font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Round-Trip Loop
                </button>
                <button
                  onClick={() => setMode('point_to_point')}
                  className={`py-1.5 rounded-lg text-xs font-medium transition ${
                    mode === 'point_to_point'
                      ? 'bg-sky-500 text-slate-950 font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Start → End
                </button>
              </div>

              {/* Start Address */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300 flex items-center justify-between">
                  <span>Starting Point</span>
                  <button
                    onClick={handleUseGps}
                    className="text-[11px] text-sky-400 hover:text-sky-300 flex items-center gap-1"
                  >
                    <Navigation className="w-3 h-3" /> Use GPS
                  </button>
                </label>
                <div className="flex gap-1.5">
                  <input
                    value={startQuery}
                    onChange={(e) => setStartQuery(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleSearchStart()}
                    placeholder="Address or city..."
                    className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                  />
                  <button
                    onClick={handleSearchStart}
                    className="px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
                    title="Search Address"
                  >
                    <Search className="w-3.5 h-3.5" />
                  </button>
                </div>
                {startResults.length > 0 && (
                  <div className="bg-slate-950 border border-slate-700 rounded-lg divide-y divide-slate-800 max-h-36 overflow-y-auto">
                    {startResults.map((r, i) => (
                      <button
                        key={i}
                        onClick={() => {
                          setStartPoint(r);
                          setStartQuery(r.label);
                          setStartResults([]);
                        }}
                        className="w-full text-left px-3 py-2 text-xs hover:bg-slate-800 text-slate-200"
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* End Address (Point-to-Point) */}
              {mode === 'point_to_point' && (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">Destination</label>
                  <div className="flex gap-1.5">
                    <input
                      value={endQuery}
                      onChange={(e) => setEndQuery(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleSearchEnd()}
                      placeholder="Destination address..."
                      className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                    />
                    <button
                      onClick={handleSearchEnd}
                      className="px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
                    >
                      <Search className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {endResults.length > 0 && (
                    <div className="bg-slate-950 border border-slate-700 rounded-lg divide-y divide-slate-800 max-h-36 overflow-y-auto">
                      {endResults.map((r, i) => (
                        <button
                          key={i}
                          onClick={() => {
                            setEndPoint(r);
                            setEndQuery(r.label);
                            setEndResults([]);
                          }}
                          className="w-full text-left px-3 py-2 text-xs hover:bg-slate-800 text-slate-200"
                        >
                          {r.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Distance Slider */}
              {mode === 'roundtrip' && (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-300 font-medium">Target Distance</span>
                    <span className="font-mono text-sky-400 font-semibold">{targetDistKm} km</span>
                  </div>
                  <input
                    type="range"
                    min={15}
                    max={120}
                    step={5}
                    value={targetDistKm}
                    onChange={(e) => setTargetDistKm(Number(e.target.value))}
                    className="w-full accent-sky-500"
                  />
                </div>
              )}

              {/* Path / Bike Type */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">Bike & Surface Type</label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: 'race', label: 'Race (Fast Asphalt)' },
                      { id: 'asphalt_tour', label: 'Asphalt (Low Traffic)' },
                      { id: 'gravel', label: 'Gravel / All-Road' },
                      { id: 'mtb', label: 'MTB / Trail' },
                    ] as { id: BikeType; label: string }[]
                  ).map((b) => (
                    <button
                      key={b.id}
                      onClick={() => setBikeType(b.id)}
                      className={`py-2 px-2.5 rounded-lg text-xs border text-left transition ${
                        bikeType === b.id
                          ? 'bg-sky-500/15 border-sky-400 text-sky-300 font-semibold'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {b.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Elevation Preference */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300 flex items-center gap-1.5">
                  <Mountain className="w-3.5 h-3.5 text-slate-400" />
                  Elevation Profile
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['flat', 'rolling', 'hilly'] as ElevationPreference[]).map((ev) => (
                    <button
                      key={ev}
                      onClick={() => setElevationPref(ev)}
                      className={`py-1.5 rounded-lg text-xs capitalize border transition ${
                        elevationPref === ev
                          ? 'bg-sky-500/15 border-sky-400 text-sky-300 font-semibold'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {ev}
                    </button>
                  ))}
                </div>
              </div>

              {/* Avoid Cities & Traffic Lights Toggle */}
              <label className="flex items-start justify-between gap-2 bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-2 cursor-pointer">
                <div className="space-y-0.5">
                  <span className="text-xs text-slate-200 flex items-center gap-1.5 font-medium">
                    <Trees className="w-3.5 h-3.5 text-emerald-400" />
                    Avoid Cities &amp; Traffic Lights
                  </span>
                  <div className="text-[11px] text-slate-400 leading-snug">
                    {avoidCities
                      ? 'Routes around urban centers onto scenic countryside & cycling roads'
                      : 'Off — direct routing including city & commuter roads'}
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={avoidCities}
                  onChange={(e) => setAvoidCities(e.target.checked)}
                  className="accent-sky-500 w-4 h-4 mt-0.5 shrink-0"
                />
              </label>

              {/* Collapsible Advanced Settings */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowAdvancedRouting((v) => !v)}
                  aria-expanded={showAdvancedRouting}
                  className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-900/70 transition"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-200 flex items-center gap-1.5">
                      <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                      <span>Advanced Settings</span>
                    </div>
                    <div className="text-[11px] text-slate-400 truncate mt-0.5">
                      Weather: {weatherMode.replace('_', ' ')}
                      {includePois ? ' · POIs' : ''}
                      {mode === 'roundtrip' && windAware ? ' · Wind' : ''}
                      {weather ? ` · ${Math.round(weather.tempC)}°C` : ''}
                    </div>
                  </div>
                  {showAdvancedRouting ? (
                    <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                  )}
                </button>

                {showAdvancedRouting && (
                  <div className="px-3 pb-3 pt-2 border-t border-slate-800/90 space-y-3">
                    {/* Weather Condition & Live Card */}
                    <div className="space-y-2">
                      <label className="text-xs font-medium text-slate-300">
                        Weather &amp; Road Conditions
                      </label>
                      <div className="grid grid-cols-5 gap-1">
                        {(
                          [
                            { id: 'auto', label: 'Auto', icon: Sparkles },
                            { id: 'sunny_dry', label: 'Dry', icon: Sun },
                            { id: 'cold_damp', label: 'Damp', icon: CloudSun },
                            { id: 'windy', label: 'Wind', icon: Wind },
                            { id: 'rainy', label: 'Rain', icon: CloudRain },
                          ] as { id: WeatherMode; label: string; icon: any }[]
                        ).map((w) => {
                          const Icon = w.icon;
                          return (
                            <button
                              key={w.id}
                              type="button"
                              onClick={() => setWeatherMode(w.id)}
                              className={`py-1.5 px-1 rounded-lg text-[11px] border flex flex-col items-center gap-0.5 transition ${
                                weatherMode === w.id
                                  ? 'bg-sky-500/15 border-sky-400 text-sky-300 font-semibold'
                                  : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              <Icon className="w-3.5 h-3.5" />
                              <span>{w.label}</span>
                            </button>
                          );
                        })}
                      </div>

                      {weather && (
                        <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-2.5 text-xs space-y-1">
                          <div className="font-medium text-slate-200">{weather.summary}</div>
                          <div className="text-[11px] text-slate-400 leading-relaxed">
                            {weather.advice}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* POI Toggle */}
                    <label className="flex items-center justify-between bg-slate-900/70 border border-slate-800 rounded-xl px-3 py-2 cursor-pointer">
                      <span className="text-xs text-slate-300 flex items-center gap-1.5">
                        <Compass className="w-3.5 h-3.5 text-purple-400" />
                        Route via Popular POIs &amp; Highlights
                      </span>
                      <input
                        type="checkbox"
                        checked={includePois}
                        onChange={(e) => setIncludePois(e.target.checked)}
                        className="accent-sky-500 w-4 h-4"
                      />
                    </label>

                    {/* Optional Wind-Aware Routing Toggle */}
                    {mode === 'roundtrip' && (
                      <label className="flex items-start justify-between gap-2 bg-slate-900/70 border border-slate-800 rounded-xl px-3 py-2 cursor-pointer">
                        <div className="space-y-0.5">
                          <span className="text-xs text-slate-300 flex items-center gap-1.5 font-medium">
                            <Wind className="w-3.5 h-3.5 text-sky-400" />
                            Optimize for Wind (Headwind Out)
                          </span>
                          <div className="text-[11px] text-slate-400 leading-snug">
                            {weather && windAware && (weather.windKmh >= 12 || weatherMode === 'windy')
                              ? `Headwind out (${weather.windDirLabel}, ${weather.windKmh} km/h) → Tailwind home (${weather.tailwindDirLabel})`
                              : weather && windAware
                                ? `Active when wind ≥ 12 km/h (currently ${weather.windKmh} km/h ${weather.windDirLabel})`
                                : windAware
                                  ? 'Starts into headwind for a tailwind return when breezy'
                                  : 'Off — loop direction ignores wind'}
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={windAware}
                          onChange={(e) => setWindAware(e.target.checked)}
                          className="accent-sky-500 w-4 h-4 mt-0.5 shrink-0"
                        />
                      </label>
                    )}

                    {/* Defaults bar */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/80 text-[11px]">
                      <button
                        type="button"
                        onClick={handleSaveCurrentAsDefaults}
                        className="text-sky-400 hover:text-sky-300 font-medium"
                      >
                        Save as Defaults
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          applyDefaultsToPlanner(appSettings);
                          setDefaultsNotice('Reset to your saved defaults.');
                          window.setTimeout(() => setDefaultsNotice(null), 2200);
                        }}
                        className="text-slate-400 hover:text-slate-200 flex items-center gap-1"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Reset to Defaults</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowSettings(true)}
                        className="text-slate-400 hover:text-sky-300 flex items-center gap-1"
                      >
                        <Settings className="w-3 h-3" />
                        <span>All Settings</span>
                      </button>
                    </div>
                    {defaultsNotice && (
                      <p className="text-[11px] text-emerald-300">{defaultsNotice}</p>
                    )}
                  </div>
                )}
              </div>

              {/* Generate Button */}
              <button
                onClick={handleGenerate}
                disabled={loading}
                className="w-full py-2.5 px-4 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-sky-500/20 transition"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Generating Route...
                  </>
                ) : (
                  <>
                    <RouteIcon className="w-4 h-4" />
                    Generate Ideal Route
                  </>
                )}
              </button>

              {error && (
                <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-300">
                  {error}
                </div>
              )}
            </div>

            {/* WAYPOINTS & QUICK STOPS SECTION */}
            {route && (
              <div
                className={`pt-3 border-t border-slate-800 space-y-2.5 ${
                  sidebarTab === 'history'
                    ? mobileTab === 'waypoints'
                      ? 'block lg:hidden'
                      : 'hidden'
                    : mobileTab === 'waypoints'
                      ? 'block'
                      : 'hidden lg:block'
                }`}
              >
                {/* Editable Route & Export Name */}
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                      Route Name
                    </span>
                    <div className="flex items-center gap-2">
                      {suggestedRouteName &&
                        (routeName || suggestedRouteName).trim() !== suggestedRouteName.trim() && (
                          <button
                            type="button"
                            onClick={handleResetRouteName}
                            className="text-[11px] text-sky-400 hover:text-sky-300 flex items-center gap-1"
                            title="Reset to auto-generated name"
                          >
                            <RotateCcw className="w-3 h-3" /> Auto
                          </button>
                        )}
                      {!editingRouteName && (
                        <button
                          type="button"
                          onClick={() => setEditingRouteName(true)}
                          className="text-[11px] text-slate-300 hover:text-sky-300 flex items-center gap-1"
                          title="Edit route & export name"
                        >
                          <Pencil className="w-3 h-3" /> Rename
                        </button>
                      )}
                    </div>
                  </div>
                  {editingRouteName ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={routeName}
                        onChange={(e) => handleChangeRouteName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === 'Escape') {
                            e.preventDefault();
                            setEditingRouteName(false);
                          }
                        }}
                        maxLength={120}
                        placeholder={suggestedRouteName}
                        aria-label="Route name"
                        autoFocus
                        className="flex-1 min-w-0 rounded-lg bg-slate-900 border border-sky-500/60 px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setEditingRouteName(false)}
                        aria-label="Save route name"
                        className="p-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 transition shrink-0"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setEditingRouteName(true)}
                      className="w-full text-left text-xs font-semibold text-slate-100 hover:text-sky-300 transition leading-snug break-words"
                      title="Click to rename route"
                    >
                      {routeName || suggestedRouteName}
                    </button>
                  )}
                </div>

                <div className="space-y-1.5">
                  <span className="text-xs font-semibold text-slate-200 block">
                    Add Stop Along Route
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      onClick={() => handleAddStopAlongRoute('water')}
                      disabled={Boolean(stopLoading) || loading}
                      className="flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg text-[11px] font-medium bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/30 disabled:opacity-50 transition"
                    >
                      {stopLoading === 'water' ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Droplets className="w-3 h-3" />
                      )}
                      <span>Water</span>
                    </button>
                    <button
                      onClick={() => handleAddStopAlongRoute('supermarket')}
                      disabled={Boolean(stopLoading) || loading}
                      className="flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg text-[11px] font-medium bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 disabled:opacity-50 transition"
                    >
                      {stopLoading === 'supermarket' ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <ShoppingCart className="w-3 h-3" />
                      )}
                      <span>Market</span>
                    </button>
                    <button
                      onClick={() => handleAddStopAlongRoute('bakery')}
                      disabled={Boolean(stopLoading) || loading}
                      className="flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg text-[11px] font-medium bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 disabled:opacity-50 transition"
                    >
                      {stopLoading === 'bakery' ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Coffee className="w-3 h-3" />
                      )}
                      <span>Bakery</span>
                    </button>
                  </div>
                  {stopStatus && (
                    <p className="text-[11px] text-cyan-300 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5">
                      {stopStatus}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5 pt-1">
                  <span className="text-xs font-semibold text-slate-200 block">
                    Add Waypoint by Address / Spot
                  </span>
                  <AddWaypointSearch
                    near={waypointSearchBias}
                    onSelectPlace={handleSelectSearchedWaypoint}
                    placeholder="Type address, town, or spot..."
                    compact
                  />
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-xs font-semibold text-slate-200">
                    Waypoints ({route.waypoints.length})
                  </span>
                  <div className="flex items-center gap-2.5">
                    {undoStack.length > 0 && (
                      <button
                        type="button"
                        onClick={handleUndo}
                        title={`Undo: ${undoStack[undoStack.length - 1].actionLabel} (Ctrl+Z)`}
                        className="text-[11px] text-amber-300 hover:text-amber-200 flex items-center gap-1"
                      >
                        <Undo2 className="w-3 h-3" /> Undo
                      </button>
                    )}
                    <button
                      onClick={handleReverseRoute}
                      className="text-[11px] text-sky-400 hover:text-sky-300 flex items-center gap-1"
                    >
                      <ArrowLeftRight className="w-3 h-3" /> Reverse
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  {route.waypoints.map((wp, idx) => (
                    <div
                      key={wp.id}
                      draggable
                      onDragStart={(e) => {
                        setDragWpIndex(idx);
                        e.dataTransfer.effectAllowed = 'move';
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (dragOverWpIndex !== idx) setDragOverWpIndex(idx);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (dragWpIndex !== null && dragWpIndex !== idx) {
                          handleReorderWaypoints(dragWpIndex, idx);
                        }
                        setDragWpIndex(null);
                        setDragOverWpIndex(null);
                      }}
                      onDragEnd={() => {
                        setDragWpIndex(null);
                        setDragOverWpIndex(null);
                      }}
                      className={`flex items-center justify-between gap-1.5 bg-slate-950 border rounded-lg px-2 py-1.5 text-xs transition ${
                        dragOverWpIndex === idx && dragWpIndex !== idx
                          ? 'border-sky-400 bg-sky-500/10'
                          : 'border-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <GripVertical className="w-3.5 h-3.5 text-slate-600 hidden sm:block shrink-0 cursor-grab" />
                        <span
                          className={`w-5 h-5 rounded-full shrink-0 flex items-center justify-center text-[10px] font-bold text-white ${
                            idx === 0
                              ? 'bg-emerald-500'
                              : idx === route.waypoints.length - 1
                                ? 'bg-orange-500'
                                : wp.isPoi
                                  ? 'bg-purple-500'
                                  : 'bg-sky-500'
                          }`}
                        >
                          {idx === 0 ? 'S' : idx === route.waypoints.length - 1 ? 'E' : idx}
                        </span>
                        <span className="truncate text-slate-200">{wp.label}</span>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          onClick={() => handleReorderWaypoints(idx, idx - 1)}
                          disabled={idx === 0}
                          className="p-1 text-slate-400 hover:text-sky-300 disabled:opacity-25 disabled:pointer-events-none"
                          title="Move waypoint earlier"
                          aria-label={`Move ${wp.label} earlier`}
                        >
                          <ChevronUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleReorderWaypoints(idx, idx + 1)}
                          disabled={idx === route.waypoints.length - 1}
                          className="p-1 text-slate-400 hover:text-sky-300 disabled:opacity-25 disabled:pointer-events-none"
                          title="Move waypoint later"
                          aria-label={`Move ${wp.label} later`}
                        >
                          <ChevronDown className="w-3.5 h-3.5" />
                        </button>
                        {route.waypoints.length > 2 && (
                          <button
                            onClick={() => handleRemoveWaypoint(wp.id)}
                            className="p-1 text-slate-500 hover:text-rose-400 shrink-0"
                            title="Remove waypoint & recalculate"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                <p className="text-[11px] text-slate-500">
                  Tip: Use arrows (or drag on PC) to reorder waypoints, drag markers on the map, or click &ldquo;Add Waypoint on Map&rdquo;.
                </p>
              </div>
            )}

            {/* HISTORY SECTION */}
            <div
              className={`space-y-3 ${mobileTab === 'history' ? 'block' : 'hidden'} ${
                sidebarTab === 'history' ? 'lg:block' : 'lg:hidden'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-1.5">
                    <History className="w-4 h-4 text-sky-400" />
                    Saved Routes (Last 10)
                  </h2>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Automatically saved locally after generation or editing.
                  </p>
                </div>
                {history.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearHistory}
                    className="px-2.5 py-1 text-[11px] font-medium rounded-lg border border-slate-700 text-slate-300 hover:text-rose-300 hover:border-rose-500/40 hover:bg-rose-500/10 transition shrink-0"
                  >
                    Clear All
                  </button>
                )}
              </div>

              {history.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-700/80 bg-slate-950/50 p-5 text-center space-y-1.5">
                  <History className="w-6 h-6 text-slate-500 mx-auto" />
                  <p className="text-xs font-medium text-slate-300">No saved routes yet</p>
                  <p className="text-[11px] text-slate-500">
                    Generate a route to save it here automatically. Up to 10 recent routes are kept.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {history.map((entry) => {
                    const isActive = activeHistoryId === entry.id;
                    return (
                      <div
                        key={entry.id}
                        className={`rounded-xl border transition flex items-stretch overflow-hidden ${
                          isActive
                            ? 'bg-sky-500/10 border-sky-500/60 shadow-sm shadow-sky-950/40'
                            : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleRestoreHistory(entry)}
                          className="flex-1 min-w-0 p-3 text-left hover:bg-slate-800/30 transition space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-100 truncate">
                              {entry.name}
                            </span>
                            {isActive && (
                              <span className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-500/30 shrink-0">
                                Loaded
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-300">
                            <span className="font-semibold text-sky-300">
                              {entry.distKm.toFixed(1)} km
                            </span>
                            <span className="text-emerald-300">↑ {entry.ascentM} m</span>
                            <span className="capitalize text-slate-400">{entry.bikeType}</span>
                            <span className="capitalize text-slate-400">{entry.elevationPref}</span>
                            <span className="text-slate-400">{entry.waypoints.length} pts</span>
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {new Date(entry.createdAt).toLocaleString()}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteHistoryEntry(entry.id)}
                          aria-label={`Delete ${entry.name}`}
                          title="Delete saved route"
                          className="px-3 flex items-center justify-center border-l border-slate-800/80 text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 transition text-xs shrink-0"
                        >
                          ✕
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </aside>

        {/* Right Map + Elevation Area */}
        <main
          className={`flex-1 flex flex-col min-h-0 ${
            mobileTab === 'map' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <div className="flex-1 min-h-0 relative">
            <RouteMap
              coords={route?.coords || []}
              coordSurfaces={route?.coordSurfaces || []}
              selectedSurface={selectedSurface}
              waypoints={
                route?.waypoints ||
                (hasStart
                  ? [
                      {
                        id: 'preview-start',
                        lat: startPoint.lat,
                        lon: startPoint.lon,
                        label: startPoint.label,
                      },
                    ]
                  : [])
              }
              pois={pois}
              photos={routePhotos}
              showPhotos={showPhotos && appSettings.photosEnabled}
              onSelectPhoto={(photo) => {
                const idx = routePhotos.findIndex((p) => p.id === photo.id);
                if (idx >= 0) setActivePhotoIndex(idx);
              }}
              hoverIndex={hoverIndex}
              onHoverIndex={setHoverIndex}
              addMode={addMode}
              onToggleAddMode={() => setAddMode((v) => !v)}
              onMapClickAdd={handleMapClickAdd}
              onMoveWaypoint={handleMoveWaypoint}
              onAddPoiWaypoint={handleAddPoiWaypoint}
              canUndo={undoStack.length > 0}
              undoLabel={undoStack[undoStack.length - 1]?.actionLabel}
              onUndo={handleUndo}
              isVisible={mobileTab === 'map'}
            />

            {/* Floating Map Add-Waypoint Overlay (Tap map OR search by address/spot) */}
            {addMode && (
              <div className="absolute top-[88px] sm:top-14 left-3 right-3 sm:right-auto sm:w-88 z-[420] bg-slate-900/95 backdrop-blur-md border border-sky-500/50 rounded-xl p-3 shadow-2xl space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-sky-300">
                    Tap anywhere on the map or search a spot
                  </span>
                  <button
                    type="button"
                    onClick={() => setAddMode(false)}
                    aria-label="Close add waypoint panel"
                    className="text-slate-400 hover:text-slate-100 p-0.5"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <AddWaypointSearch
                  near={waypointSearchBias}
                  onSelectPlace={handleSelectSearchedWaypoint}
                  onCancel={() => setAddMode(false)}
                  placeholder="Type address or spot..."
                  compact
                />
              </div>
            )}

            {/* Quick Undo Toast Banner after a waypoint edit */}
            {route && undoToast && undoStack.length > 0 && (
              <div className="absolute bottom-20 left-1/2 -translate-x-1/2 z-[450] flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-900/95 border border-amber-400/50 text-xs text-slate-100 shadow-2xl whitespace-nowrap max-w-[92vw]">
                <span className="truncate">{undoToast}</span>
                <button
                  type="button"
                  onClick={handleUndo}
                  className="px-2 py-0.5 rounded-full bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold flex items-center gap-1 transition shrink-0"
                >
                  <Undo2 className="w-3 h-3" />
                  <span>Undo</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (undoToastTimerRef.current !== null) {
                      window.clearTimeout(undoToastTimerRef.current);
                      undoToastTimerRef.current = null;
                    }
                    setUndoToast(null);
                  }}
                  aria-label="Dismiss undo prompt"
                  className="text-slate-400 hover:text-slate-200 p-0.5 shrink-0"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}

            {/* Floating Quick-Stop Bar on Map when route is active */}
            {route && (
              <div className="absolute bottom-7 left-2.5 right-2.5 z-[400] flex flex-wrap gap-1.5 pointer-events-none">
                <button
                  onClick={() => handleAddStopAlongRoute('water')}
                  disabled={Boolean(stopLoading) || loading}
                  className="pointer-events-auto flex items-center gap-1.5 px-2.5 py-1.5 sm:px-3 sm:py-2 rounded-xl text-xs sm:text-sm font-medium bg-slate-900/90 hover:bg-slate-800 text-cyan-300 border border-slate-700 shadow-lg disabled:opacity-50"
                >
                  {stopLoading === 'water' ? (
                    <Loader2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 animate-spin" />
                  ) : (
                    <Droplets className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  )}
                  <span>+ Water Refill</span>
                </button>
                <button
                  onClick={() => handleAddStopAlongRoute('supermarket')}
                  disabled={Boolean(stopLoading) || loading}
                  className="pointer-events-auto flex items-center gap-1.5 px-2.5 py-1.5 sm:px-3 sm:py-2 rounded-xl text-xs sm:text-sm font-medium bg-slate-900/90 hover:bg-slate-800 text-emerald-300 border border-slate-700 shadow-lg disabled:opacity-50"
                >
                  {stopLoading === 'supermarket' ? (
                    <Loader2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 animate-spin" />
                  ) : (
                    <ShoppingCart className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  )}
                  <span>+ Supermarket</span>
                </button>
                <button
                  onClick={() => handleAddStopAlongRoute('bakery')}
                  disabled={Boolean(stopLoading) || loading}
                  className="pointer-events-auto flex items-center gap-1.5 px-2.5 py-1.5 sm:px-3 sm:py-2 rounded-xl text-xs sm:text-sm font-medium bg-slate-900/90 hover:bg-slate-800 text-amber-300 border border-slate-700 shadow-lg disabled:opacity-50"
                >
                  {stopLoading === 'bakery' ? (
                    <Loader2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 animate-spin" />
                  ) : (
                    <Coffee className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  )}
                  <span>+ Bakery / Café</span>
                </button>
                {appSettings.photosEnabled && (
                  <button
                    onClick={() => {
                      if (routePhotos.length > 0) setActivePhotoIndex(0);
                    }}
                    disabled={routePhotos.length === 0 && !photosLoading}
                    className="pointer-events-auto flex items-center gap-1.5 px-2.5 py-1.5 sm:px-3 sm:py-2 rounded-xl text-xs sm:text-sm font-medium bg-slate-900/90 hover:bg-slate-800 text-yellow-300 border border-slate-700 shadow-lg disabled:opacity-45"
                    title="View photos along route"
                  >
                    {photosLoading ? (
                      <Loader2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 animate-spin" />
                    ) : (
                      <Camera className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    )}
                    <span>
                      {photosLoading
                        ? 'Photos...'
                        : `Photos (${routePhotos.length})`}
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>

          {route && (
            <ElevationProfile
              coords={route.coords}
              coordSurfaces={route.coordSurfaces}
              cumDistKm={route.cumDistKm}
              surfaces={route.surfaces}
              hoverIndex={hoverIndex}
              onHoverIndex={setHoverIndex}
              selectedSurface={selectedSurface}
              onSelectSurface={setSelectedSurface}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (Android PWA friendly) */}
      <nav className="lg:hidden h-13 shrink-0 bg-slate-900 border-t border-slate-800 grid grid-cols-4 text-xs">
        <button
          onClick={() => setMobileTab('plan')}
          className={`flex flex-col items-center justify-center gap-0.5 ${
            mobileTab === 'plan' ? 'text-sky-400 font-semibold' : 'text-slate-400'
          }`}
        >
          <RouteIcon className="w-4 h-4" />
          <span>Plan</span>
        </button>
        <button
          onClick={() => setMobileTab('map')}
          className={`flex flex-col items-center justify-center gap-0.5 ${
            mobileTab === 'map' ? 'text-sky-400 font-semibold' : 'text-slate-400'
          }`}
        >
          <MapPin className="w-4 h-4" />
          <span>Map</span>
        </button>
        <button
          onClick={() => setMobileTab('waypoints')}
          className={`flex flex-col items-center justify-center gap-0.5 ${
            mobileTab === 'waypoints' ? 'text-sky-400 font-semibold' : 'text-slate-400'
          }`}
        >
          <Compass className="w-4 h-4" />
          <span>Waypoints {route ? `(${route.waypoints.length})` : ''}</span>
        </button>
        <button
          onClick={() => setMobileTab('history')}
          className={`flex flex-col items-center justify-center gap-0.5 ${
            mobileTab === 'history' ? 'text-sky-400 font-semibold' : 'text-slate-400'
          }`}
        >
          <History className="w-4 h-4" />
          <span>History {history.length > 0 ? `(${history.length})` : ''}</span>
        </button>
      </nav>

      {stopCandidates && (
        <div className="fixed inset-0 z-[1000] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-100">
                {stopCandidates.category === 'water'
                  ? 'Select Water Refill Stop'
                  : stopCandidates.category === 'supermarket'
                    ? 'Select Supermarket Stop'
                    : 'Select Bakery / Café Stop'}
              </h3>
              <button
                onClick={() => setStopCandidates(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-400">
              Top {stopCandidates.items.length} options along your route:
            </p>
            <div className="space-y-2">
              {stopCandidates.items.map((cand) => (
                <button
                  key={cand.poi.id}
                  onClick={() => handleConfirmStop(cand)}
                  className="w-full text-left flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 hover:border-sky-500/50 transition"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-100 truncate">
                      {cand.poi.name}
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5">
                      ~{cand.routePct}% into ride · +{cand.detourKm} km detour
                    </div>
                  </div>
                  <span className="shrink-0 text-xs font-semibold px-2.5 py-1 rounded-lg bg-sky-500/15 text-sky-300 border border-sky-500/30">
                    Add
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {pendingWaypoint && (
        <div className="fixed inset-0 z-[1000] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-slate-100">Place Waypoint</h3>
              <button
                onClick={() => setPendingWaypoint(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-300 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 truncate">
              {pendingWaypoint.wp.label}
            </p>
            <div className="space-y-2">
              <button
                onClick={() => handleConfirmWaypointPlacement('optimal')}
                className="w-full text-left flex items-center justify-between gap-3 p-3 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/50 transition"
              >
                <div>
                  <div className="text-sm font-semibold text-sky-300">
                    Ideally Placed Along Route
                  </div>
                  <div className="text-xs text-slate-300 mt-0.5">
                    Insert at position #{pendingWaypoint.optimalIndex} (minimal detour)
                  </div>
                </div>
                <span className="shrink-0 text-[11px] font-semibold px-2 py-0.5 rounded bg-sky-500 text-slate-950">
                  Best
                </span>
              </button>

              <button
                onClick={() => handleConfirmWaypointPlacement('start')}
                className="w-full text-left flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 transition"
              >
                <div>
                  <div className="text-sm font-semibold text-slate-100">Move to Start</div>
                  <div className="text-xs text-slate-400 mt-0.5">Set as new Start (S)</div>
                </div>
                <span className="shrink-0 w-6 h-6 rounded-full bg-emerald-500 text-white text-xs font-bold flex items-center justify-center">
                  S
                </span>
              </button>

              <button
                onClick={() => handleConfirmWaypointPlacement('end')}
                className="w-full text-left flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 transition"
              >
                <div>
                  <div className="text-sm font-semibold text-slate-100">Move to End</div>
                  <div className="text-xs text-slate-400 mt-0.5">Set as new Finish (E)</div>
                </div>
                <span className="shrink-0 w-6 h-6 rounded-full bg-orange-500 text-white text-xs font-bold flex items-center justify-center">
                  E
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {activePhotoIndex !== null && routePhotos[activePhotoIndex] && (
        <div className="fixed inset-0 z-[1000] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-2xl w-full p-4 sm:p-5 shadow-2xl space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm sm:text-base font-semibold text-slate-100 truncate">
                    {routePhotos[activePhotoIndex].title}
                  </h3>
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-yellow-400/15 text-yellow-300 border border-yellow-400/30">
                    km {routePhotos[activePhotoIndex].routeKm.toFixed(1)}
                  </span>
                  <span className="text-[11px] px-2 py-0.5 rounded bg-slate-800 text-sky-300 border border-slate-700">
                    {routePhotos[activePhotoIndex].categoryLabel ||
                      (routePhotos[activePhotoIndex].source === 'panoramax'
                        ? 'Panoramax · Path View'
                        : routePhotos[activePhotoIndex].source === 'wikipedia'
                          ? 'Wikipedia'
                          : 'Wikimedia Commons')}
                  </span>
                  {routePhotos[activePhotoIndex].distanceFromRouteM !== undefined && (
                    <span
                      className={`text-[11px] px-2 py-0.5 rounded border ${
                        routePhotos[activePhotoIndex].distanceFromRouteM <= 25
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                          : 'bg-slate-800 text-slate-300 border-slate-700'
                      }`}
                    >
                      {routePhotos[activePhotoIndex].distanceFromRouteM <= 25
                        ? 'Directly on path'
                        : routePhotos[activePhotoIndex].distanceFromRouteM <= 150
                          ? `${routePhotos[activePhotoIndex].distanceFromRouteM} m from path`
                          : `${routePhotos[activePhotoIndex].distanceFromRouteM} m nearby`}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                  {routePhotos[activePhotoIndex].attribution}
                </p>
              </div>
              <button
                onClick={() => setActivePhotoIndex(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 shrink-0"
                aria-label="Close photo gallery"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="relative bg-slate-950 border border-slate-800 rounded-xl overflow-hidden flex items-center justify-center h-64 sm:h-80">
              <img
                src={routePhotos[activePhotoIndex].fullUrl}
                alt={routePhotos[activePhotoIndex].title}
                onError={(e) => {
                  const img = e.currentTarget;
                  const fallback = routePhotos[activePhotoIndex]?.thumbUrl;
                  if (fallback && img.src !== fallback) {
                    img.src = fallback;
                  }
                }}
                className="max-h-full max-w-full object-contain"
              />
              {routePhotos.length > 1 && (
                <>
                  <button
                    onClick={() =>
                      setActivePhotoIndex(
                        (activePhotoIndex - 1 + routePhotos.length) % routePhotos.length
                      )
                    }
                    className="absolute left-2 top-1/2 -translate-y-1/2 p-2 rounded-full bg-slate-900/80 hover:bg-slate-800 text-slate-100 border border-slate-700"
                    aria-label="Previous spot photo"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() =>
                      setActivePhotoIndex((activePhotoIndex + 1) % routePhotos.length)
                    }
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-full bg-slate-900/80 hover:bg-slate-800 text-slate-100 border border-slate-700"
                    aria-label="Next spot photo"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </>
              )}
            </div>

            {routePhotos.length > 1 && (
              <div className="flex gap-2 overflow-x-auto pb-1">
                {routePhotos.map((p, idx) => (
                  <button
                    key={p.id}
                    onClick={() => setActivePhotoIndex(idx)}
                    className={`relative shrink-0 w-16 h-12 rounded-lg overflow-hidden border-2 transition ${
                      idx === activePhotoIndex
                        ? 'border-yellow-400'
                        : 'border-slate-700 opacity-70 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={p.thumbUrl}
                      alt={p.title}
                      className="w-full h-full object-cover"
                    />
                    <span className="absolute bottom-0 right-0 bg-slate-950/85 text-yellow-300 text-[9px] font-mono px-1">
                      {Math.round(p.routeKm)}k
                    </span>
                  </button>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800 text-xs">
              <button
                onClick={() => setShowPhotos((v) => !v)}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
              >
                {showPhotos ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{showPhotos ? 'Hide Pins on Map' : 'Show Pins on Map'}</span>
              </button>

              {routePhotos[activePhotoIndex].sourceUrl && (
                <a
                  href={routePhotos[activePhotoIndex].sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-1 text-sky-400 hover:text-sky-300 font-medium"
                >
                  <span>Open Original</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {showExport && route && (
        <ExportModal
          route={route}
          routeName={routeName}
          suggestedName={suggestedRouteName}
          mode={mode}
          bikeType={bikeType}
          elevationPref={elevationPref}
          onChangeRouteName={handleChangeRouteName}
          onResetRouteName={handleResetRouteName}
          onClose={() => setShowExport(false)}
        />
      )}

      {showImportShared && (
        <ImportSharedRouteModal
          onImport={handleLoadSharedRoute}
          onClose={() => setShowImportShared(false)}
        />
      )}

      {showSettings && (
        <SettingsModal
          settings={appSettings}
          onUpdateSettings={handleUpdateSettings}
          onApplyDefaultsToPlanner={handleApplyDefaultsFromModal}
          onResetFactoryDefaults={handleResetFactoryDefaults}
          onClose={() => setShowSettings(false)}
        />
      )}
    </div>
  );
}
