import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import {
  AlertTriangle,
  ArrowLeftRight,
  Bike,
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
  Footprints,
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
  Ship,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  Star,
  Sun,
  Trash2,
  Trees,
  Undo2,
  Wind,
  X,
} from 'lucide-react';
import type {
  ActivityMode,
  BikeType,
  CompassDirection,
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
  isStopInWaypoints,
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
  computeRouteFingerprintForGenerated,
  deleteFavoriteRoute,
  findMatchingFavorite,
  loadFavoriteRoutes,
  MAX_FAVORITE_ROUTES,
  renameFavoriteRoute,
  restoreRouteFromFavorite,
  toggleFavoriteFromHistoryEntry,
  toggleFavoriteRoute,
  type FavoriteRouteEntry,
} from './services/favorites';
import {
  loadAppSettings,
  resetAppSettings,
  saveAppSettings,
  type AppSettings,
} from './services/settings';
import {
  generateSmartRoute,
  getBrouterCooldownStatus,
  isBrouterError,
  routeFromWaypoints,
  type BrouterErrorKind,
} from './services/router';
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
  type RouteUndoOptions,
} from './utils/routeUndo';
import {
  canRemoveWaypoint,
  findOptimalWaypointInsertIndex,
  insertWaypointAtPlacement,
  moveWaypointByIndex,
  type WaypointPlacement,
} from './utils/waypoints';
import { RouteMap } from './components/RouteMap';
import { AddWaypointSearch } from './components/AddWaypointSearch';
import { CompassDirectionPicker } from './components/CompassDirectionPicker';
import { ElevationProfile, type SurfaceFilter } from './components/ElevationProfile';
import type { ElevationRange } from './utils/elevationGradient';
import { ExportModal } from './components/ExportModal';
import { ImportSharedRouteModal } from './components/ImportSharedRouteModal';
import {
  SavedRoutesPanel,
  type FavoriteFeedbackNotice,
  type SavedRoutesSubTab,
} from './components/SavedRoutesPanel';
import { SettingsModal } from './components/SettingsModal';

const FALLBACK_CENTER: GeoPoint = {
  lat: 51.1657,
  lon: 10.4515,
  label: '',
};

const BIKE_TYPE_LABELS: Record<BikeType, string> = {
  race: 'Race (Fast Asphalt)',
  asphalt_tour: 'Asphalt (Low Traffic)',
  gravel: 'Gravel / All-Road',
  mtb: 'MTB / Trail',
};

const ELEVATION_LABELS: Record<ElevationPreference, string> = {
  flat: 'Flat',
  rolling: 'Rolling',
  hilly: 'Hilly',
};

const WEATHER_MODE_LABELS: Record<WeatherMode, string> = {
  auto: 'Auto',
  sunny_dry: 'Dry',
  cold_damp: 'Damp',
  windy: 'Wind',
  rainy: 'Rain',
};

function resolveIsDampOrCold(weatherMode: WeatherMode, weather: WeatherData | null): boolean {
  return (
    weatherMode === 'cold_damp' ||
    weatherMode === 'rainy' ||
    (weatherMode === 'auto' && Boolean(weather?.isDampOrCold))
  );
}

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

  // Activity mode ALWAYS starts in 'cycling' on mount; user must explicitly tap Running
  const [activityMode, setActivityMode] = useState<ActivityMode>('cycling');
  const [cyclingTargetDistKm, setCyclingTargetDistKm] = useState<number>(
    () => appSettings.defaultTargetDistKm
  );
  const [runningTargetDistKm, setRunningTargetDistKm] = useState<number>(
    () => appSettings.defaultRunningTargetDistKm ?? 10
  );
  const targetDistKm =
    activityMode === 'running' ? runningTargetDistKm : cyclingTargetDistKm;
  const [elevationPref, setElevationPref] = useState<ElevationPreference>(
    () => appSettings.defaultElevationPref
  );
  const [bikeType, setBikeType] = useState<BikeType>(() => appSettings.defaultBikeType);
  const [weatherMode, setWeatherMode] = useState<WeatherMode>(() => appSettings.defaultWeatherMode);
  const [includePois, setIncludePois] = useState(() => appSettings.defaultIncludePois);
  const [windAware, setWindAware] = useState(() => appSettings.defaultWindAware);
  const [avoidCities, setAvoidCities] = useState(() => appSettings.defaultAvoidCities);
  const [avoidFerries, setAvoidFerries] = useState(() => appSettings.defaultAvoidFerries);
  const [preferredDirection, setPreferredDirection] = useState<CompassDirection | null>(null);

  // Live data & route state
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [route, setRoute] = useState<GeneratedRoute | null>(null);
  const [pois, setPois] = useState<POI[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState<string | null>(null);
  const [generationOptionHint, setGenerationOptionHint] = useState<string | null>(null);
  const [failedOptionRetry, setFailedOptionRetry] = useState<{
    options: RouteUndoOptions;
    actionLabel: string;
  } | null>(null);
  const [stopLoading, setStopLoading] = useState<StopCategory | null>(null);
  const [stopCandidates, setStopCandidates] = useState<{
    category: StopCategory;
    items: StopCandidate[];
  } | null>(null);
  const [routeStopsByCategory, setRouteStopsByCategory] = useState<
    Partial<Record<StopCategory, StopCandidate[]>>
  >({});
  const [showMapStops, setShowMapStops] = useState(true);
  const [visibleStopCategories, setVisibleStopCategories] = useState<StopCategory[]>([
    'water',
    'supermarket',
    'bakery',
  ]);
  const [focusedStopId, setFocusedStopId] = useState<string | null>(null);
  const [stopStatus, setStopStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [brouterCooldown, setBrouterCooldown] = useState<{
    remainingSec: number;
    kind: BrouterErrorKind | null;
  }>({ remainingSec: 0, kind: null });

  // Waypoint placement & reorder state
  const [pendingWaypoint, setPendingWaypoint] = useState<{
    wp: Waypoint;
    optimalIndex: number;
  } | null>(null);
  const [dragWpIndex, setDragWpIndex] = useState<number | null>(null);
  const [dragOverWpIndex, setDragOverWpIndex] = useState<number | null>(null);
  const reorderTimerRef = useRef<number | null>(null);
  const recalcSeqRef = useRef(0);
  const recalcAbortRef = useRef<AbortController | null>(null);
  const pendingOptionBaseRef = useRef<{
    route: GeneratedRoute;
    routeName: string;
    isCustomName: boolean;
    options: RouteUndoOptions;
  } | null>(null);

  // Map & UI state
  const [addMode, setAddMode] = useState(false);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [selectedSurface, setSelectedSurface] = useState<SurfaceFilter | null>(null);
  const [elevationZoomState, setElevationZoomState] = useState<{
    coordsRef: [number, number, number][];
    range: ElevationRange;
  } | null>(null);
  const [highlightZoomOnMap, setHighlightZoomOnMap] = useState(false);
  const [fitHighlightSeq, setFitHighlightSeq] = useState(0);

  // Derived active zoom range automatically resets on any route change, Reverse, Undo, or Clear
  const activeElevationZoom =
    route && elevationZoomState?.coordsRef === route.coords ? elevationZoomState.range : null;

  const handleElevationZoomChange = useCallback(
    (next: ElevationRange | null) => {
      if (!route || !next) {
        setElevationZoomState(null);
        return;
      }
      setElevationZoomState({ coordsRef: route.coords, range: next });
      // Gently fit map only when clicking a climb chip while Highlight on map is already active
      if (next.climbId && highlightZoomOnMap) {
        setFitHighlightSeq((s) => s + 1);
      }
    },
    [route, highlightZoomOnMap]
  );
  const [showExport, setShowExport] = useState(false);
  const [exportFavoriteTarget, setExportFavoriteTarget] = useState<{
    id: string;
    draftName: string;
  } | null>(null);
  const [showImportShared, setShowImportShared] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<'plan' | 'saved'>('plan');
  const [savedSubTab, setSavedSubTab] = useState<SavedRoutesSubTab>('favorites');
  const [mobileTab, setMobileTab] = useState<'plan' | 'waypoints' | 'map' | 'saved'>('plan');

  // Editable route name state
  const [routeName, setRouteName] = useState('');
  const [isCustomRouteName, setIsCustomRouteName] = useState(false);
  const [editingRouteName, setEditingRouteName] = useState(false);

  // Saved route history state (last 10 routes)
  const [history, setHistory] = useState<RouteHistoryEntry[]>(() => loadRouteHistory());
  const [activeHistoryId, setActiveHistoryId] = useState<string | null>(null);

  // Permanent favorite routes state (up to 20 routes, independent of history)
  const [favorites, setFavorites] = useState<FavoriteRouteEntry[]>(() => loadFavoriteRoutes());
  const [activeFavoriteId, setActiveFavoriteId] = useState<string | null>(null);
  const [favoriteNotice, setFavoriteNotice] = useState<FavoriteFeedbackNotice | null>(null);
  const favoriteNoticeTimerRef = useRef<number | null>(null);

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

  useEffect(() => {
    return () => {
      recalcAbortRef.current?.abort();
      if (reorderTimerRef.current !== null) {
        window.clearTimeout(reorderTimerRef.current);
      }
      if (undoToastTimerRef.current !== null) {
        window.clearTimeout(undoToastTimerRef.current);
      }
      if (favoriteNoticeTimerRef.current !== null) {
        window.clearTimeout(favoriteNoticeTimerRef.current);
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
      overrideEle?: ElevationPreference,
      overrideActivity?: ActivityMode
    ) =>
      generateRouteName({
        activityMode: overrideActivity ?? activityMode,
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
    [activityMode, mode, bikeType, elevationPref, startPoint.label]
  );

  const suggestedRouteName = route ? computeAutoRouteName(route) : '';

  const currentRouteFingerprint = useMemo(
    () =>
      route
        ? computeRouteFingerprintForGenerated({
            activityMode,
            mode,
            bikeType,
            elevationPref,
            route,
          })
        : null,
    [route, activityMode, mode, bikeType, elevationPref]
  );

  const matchedActiveFavorite = useMemo(
    () =>
      route
        ? findMatchingFavorite(favorites, {
            id: activeFavoriteId,
            fingerprint: currentRouteFingerprint,
          })
        : undefined,
    [route, favorites, activeFavoriteId, currentRouteFingerprint]
  );

  const showFavoriteFeedback = useCallback(
    (notice: FavoriteFeedbackNotice, autoDismissMs?: number) => {
      if (favoriteNoticeTimerRef.current !== null) {
        window.clearTimeout(favoriteNoticeTimerRef.current);
        favoriteNoticeTimerRef.current = null;
      }
      setFavoriteNotice(notice);
      if (autoDismissMs && autoDismissMs > 0) {
        favoriteNoticeTimerRef.current = window.setTimeout(() => {
          favoriteNoticeTimerRef.current = null;
          setFavoriteNotice(null);
        }, autoDismissMs);
      }
    },
    []
  );

  const dismissFavoriteNotice = useCallback(() => {
    if (favoriteNoticeTimerRef.current !== null) {
      window.clearTimeout(favoriteNoticeTimerRef.current);
      favoriteNoticeTimerRef.current = null;
    }
    setFavoriteNotice(null);
  }, []);

  const openFavoritesPanel = useCallback(() => {
    setSavedSubTab('favorites');
    setSidebarTab('saved');
    setMobileTab('saved');
  }, []);

  const clearLoadedStops = useCallback(() => {
    setRouteStopsByCategory({});
    setStopCandidates(null);
    setFocusedStopId(null);
  }, []);

  const allLoadedStopCandidates = useMemo(() => {
    if (!route) return [];
    const merged: StopCandidate[] = [];
    const seen = new Set<string>();
    for (const cat of ['water', 'supermarket', 'bakery'] as StopCategory[]) {
      const list = routeStopsByCategory[cat];
      if (!list) continue;
      for (const item of list) {
        if (seen.has(item.poi.id)) continue;
        seen.add(item.poi.id);
        merged.push(item);
      }
    }
    return merged;
  }, [route, routeStopsByCategory]);

  const recordUndoPoint = useCallback(
    (
      snapshotRoute: GeneratedRoute | null,
      actionLabel: string,
      showToast = false,
      overrideMeta?: {
        routeName?: string;
        isCustomName?: boolean;
        options?: RouteUndoOptions;
      }
    ) => {
      if (!snapshotRoute) return;
      setUndoStack((prev) =>
        pushUndoSnapshot(prev, snapshotRoute, actionLabel, undefined, {
          routeName: overrideMeta?.routeName ?? routeName,
          isCustomName: overrideMeta?.isCustomName ?? isCustomRouteName,
          options: overrideMeta?.options ?? {
            activityMode,
            bikeType,
            elevationPref,
            avoidCities,
            avoidFerries,
            weatherMode,
          },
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
    [
      routeName,
      isCustomRouteName,
      activityMode,
      bikeType,
      elevationPref,
      avoidCities,
      avoidFerries,
      weatherMode,
    ]
  );

  const syncBrouterCooldown = useCallback((err?: unknown) => {
    const status = getBrouterCooldownStatus();
    if (status.active) {
      setBrouterCooldown({
        remainingSec: Math.max(1, Math.ceil(status.remainingMs / 1000)),
        kind: status.kind,
      });
      return true;
    }
    if (isBrouterError(err) && err.cooldownUntilMs && err.cooldownUntilMs > Date.now()) {
      setBrouterCooldown({
        remainingSec: Math.max(1, Math.ceil((err.cooldownUntilMs - Date.now()) / 1000)),
        kind: err.kind,
      });
      return true;
    }
    setBrouterCooldown({ remainingSec: 0, kind: null });
    return false;
  }, []);

  const isBrouterCooldownActive = brouterCooldown.remainingSec > 0;

  useEffect(() => {
    if (!isBrouterCooldownActive) return;
    const timer = window.setInterval(() => {
      const status = getBrouterCooldownStatus();
      if (status.active) {
        setBrouterCooldown({
          remainingSec: Math.max(1, Math.ceil(status.remainingMs / 1000)),
          kind: status.kind,
        });
      } else {
        setBrouterCooldown((prev) =>
          prev.remainingSec > 1 ? { ...prev, remainingSec: prev.remainingSec - 1 } : { remainingSec: 0, kind: null }
        );
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isBrouterCooldownActive]);

  const handleGenerate = async () => {
    if (loading) return;
    const cooldown = getBrouterCooldownStatus();
    if (cooldown.active) {
      syncBrouterCooldown();
      const secs = Math.max(1, Math.ceil(cooldown.remainingMs / 1000));
      setError(
        cooldown.kind === 'forbidden'
          ? `Routing paused (${secs}s cooldown after HTTP 403). Please try again later or configure a local BRouter endpoint (VITE_BROUTER_URL).`
          : `Routing paused (${secs}s cooldown after rate limit). Please wait briefly before trying again.`
      );
      return;
    }
    if (!hasStart) {
      setError('Please allow GPS or search and select a starting address first.');
      return;
    }
    if (mode === 'point_to_point' && !endPoint) {
      setError('Please search and select a destination first.');
      return;
    }
    recalcAbortRef.current?.abort();
    recalcAbortRef.current = null;
    recalcSeqRef.current += 1;
    pendingOptionBaseRef.current = null;
    const prevRoute = route;
    setLoading(true);
    setLoadingMessage('Generating Route...');
    setError(null);
    setFailedOptionRetry(null);
    setGenerationOptionHint(null);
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
          activityMode,
          mode,
          start: startPoint,
          end: endPoint,
          targetDistKm,
          elevationPref,
          bikeType,
          weatherMode,
          includePois,
          windAware: activityMode === 'running' ? false : windAware,
          avoidCities,
          avoidFerries,
          preferredDirection: mode === 'roundtrip' ? preferredDirection : null,
        },
        activityMode === 'running' ? null : weather,
        nearby
      );
      const autoName = computeAutoRouteName(generated);
      const namedGenerated: GeneratedRoute = { ...generated, activityMode, name: autoName };
      if (prevRoute) {
        recordUndoPoint(prevRoute, 'Generated new route', false);
      }
      setRoute(namedGenerated);
      setRouteName(autoName);
      setIsCustomRouteName(false);
      setEditingRouteName(false);
      setActiveFavoriteId(null);
      clearLoadedStops();
      const saved = saveRouteToHistory({
        activityMode,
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
      syncBrouterCooldown(e);
      setError(e?.message || 'Failed to generate route.');
    } finally {
      setLoading(false);
      setLoadingMessage(null);
    }
  };

  const recalculate = useCallback(
    async (
      newWaypoints: Waypoint[],
      override?: {
        options?: Partial<RouteUndoOptions>;
        actionLabel?: string;
        loadingLabel?: string;
        isOptionChange?: boolean;
        deferredUndo?: { route: GeneratedRoute; actionLabel: string };
      }
    ) => {
      if (newWaypoints.length < 2) return;
      if (reorderTimerRef.current !== null) {
        window.clearTimeout(reorderTimerRef.current);
        reorderTimerRef.current = null;
      }
      reorderUndoCapturedRef.current = false;

      recalcAbortRef.current?.abort();
      const controller = new AbortController();
      recalcAbortRef.current = controller;

      const seq = ++recalcSeqRef.current;
      const effActivity: ActivityMode = override?.options?.activityMode ?? activityMode;
      const effOptions: RouteUndoOptions = {
        activityMode: effActivity,
        bikeType: override?.options?.bikeType ?? bikeType,
        elevationPref: override?.options?.elevationPref ?? elevationPref,
        avoidCities: override?.options?.avoidCities ?? avoidCities,
        avoidFerries: override?.options?.avoidFerries ?? avoidFerries,
        weatherMode: override?.options?.weatherMode ?? weatherMode,
      };
      const preservedWaypoints = newWaypoints.map((wp) => ({ ...wp }));

      setLoading(true);
      setLoadingMessage(override?.loadingLabel || 'Recalculating route...');
      setError(null);
      setFailedOptionRetry(null);
      try {
        const effIsDampOrCold =
          effActivity === 'running' ? false : resolveIsDampOrCold(effOptions.weatherMode, weather);
        const updated = await routeFromWaypoints(
          preservedWaypoints,
          effOptions.bikeType,
          effIsDampOrCold,
          pois,
          routeName || (effActivity === 'running' ? 'WWayfinder Run' : 'WWayfinder Ride'),
          effOptions.elevationPref,
          undefined,
          effOptions.avoidCities,
          controller.signal,
          undefined,
          effOptions.avoidFerries ?? true,
          effActivity
        );
        if (seq !== recalcSeqRef.current || controller.signal.aborted) {
          return;
        }

        const baseSnapshot = pendingOptionBaseRef.current;
        if (override?.isOptionChange && baseSnapshot) {
          recordUndoPoint(
            baseSnapshot.route,
            override.actionLabel || 'Updated route options',
            true,
            {
              routeName: baseSnapshot.routeName,
              isCustomName: baseSnapshot.isCustomName,
              options: baseSnapshot.options,
            }
          );
          pendingOptionBaseRef.current = null;
        } else if (override?.deferredUndo) {
          recordUndoPoint(
            override.deferredUndo.route,
            override.deferredUndo.actionLabel,
            true
          );
        }

        const effectiveIsCustomName = baseSnapshot ? baseSnapshot.isCustomName : isCustomRouteName;
        const effectiveBaseName = baseSnapshot ? baseSnapshot.routeName : routeName;
        const nextName =
          effectiveIsCustomName && effectiveBaseName.trim()
            ? effectiveBaseName.trim()
            : computeAutoRouteName(
                updated,
                mode,
                effOptions.bikeType,
                effOptions.elevationPref,
                effActivity
              );
        if (!effectiveIsCustomName || !effectiveBaseName.trim()) {
          setRouteName(nextName);
          setIsCustomRouteName(false);
        }

        const namedUpdated: GeneratedRoute = {
          ...updated,
          activityMode: effActivity,
          waypoints: preservedWaypoints,
          name: nextName,
        };
        setRoute(namedUpdated);
        setActiveFavoriteId(null);
        if (override?.isOptionChange) {
          clearLoadedStops();
        }
        const saved = saveRouteToHistory({
          id: activeHistoryId ?? undefined,
          activityMode: effActivity,
          name: nextName,
          mode,
          bikeType: effOptions.bikeType,
          elevationPref: effOptions.elevationPref,
          route: namedUpdated,
        });
        setActiveHistoryId(saved.entry.id);
        setHistory(saved.history);
      } catch (e: any) {
        if (
          seq !== recalcSeqRef.current ||
          controller.signal.aborted ||
          e?.name === 'AbortError'
        ) {
          return;
        }
        if (override?.isOptionChange && pendingOptionBaseRef.current) {
          const rollback = pendingOptionBaseRef.current.options;
          if (rollback.activityMode !== undefined) {
            setActivityMode(rollback.activityMode);
          }
          setBikeType(rollback.bikeType);
          setElevationPref(rollback.elevationPref);
          setAvoidCities(rollback.avoidCities);
          if (rollback.avoidFerries !== undefined) {
            setAvoidFerries(rollback.avoidFerries);
          }
          setWeatherMode(rollback.weatherMode);
          pendingOptionBaseRef.current = null;
          setFailedOptionRetry({
            options: effOptions,
            actionLabel: override.actionLabel || 'Updated route options',
          });
        }
        syncBrouterCooldown(e);
        setError(e?.message || 'Failed to recalculate route.');
      } finally {
        if (seq === recalcSeqRef.current) {
          setLoading(false);
          setLoadingMessage(null);
        }
      }
    },
    [
      activityMode,
      bikeType,
      weatherMode,
      weather,
      pois,
      activeHistoryId,
      mode,
      elevationPref,
      avoidCities,
      avoidFerries,
      isCustomRouteName,
      routeName,
      syncBrouterCooldown,
      computeAutoRouteName,
      recordUndoPoint,
      clearLoadedStops,
    ]
  );

  const applyRoutingOptionChange = useCallback(
    (partial: Partial<RouteUndoOptions>, actionLabel: string, loadingLabel: string) => {
      const nextActivity: ActivityMode = partial.activityMode ?? activityMode;
      const nextOptions: RouteUndoOptions = {
        activityMode: nextActivity,
        bikeType: partial.bikeType ?? bikeType,
        elevationPref: partial.elevationPref ?? elevationPref,
        avoidCities: partial.avoidCities ?? avoidCities,
        avoidFerries: partial.avoidFerries ?? avoidFerries,
        weatherMode: partial.weatherMode ?? weatherMode,
      };

      if (
        nextActivity === activityMode &&
        nextOptions.bikeType === bikeType &&
        nextOptions.elevationPref === elevationPref &&
        nextOptions.avoidCities === avoidCities &&
        nextOptions.avoidFerries === avoidFerries &&
        nextOptions.weatherMode === weatherMode
      ) {
        return;
      }

      // If user switches back to the original settled options while a re-route is still in flight, just cancel cleanly
      const pendingBase = pendingOptionBaseRef.current;
      if (
        pendingBase &&
        nextActivity === (pendingBase.options.activityMode ?? 'cycling') &&
        nextOptions.bikeType === pendingBase.options.bikeType &&
        nextOptions.elevationPref === pendingBase.options.elevationPref &&
        nextOptions.avoidCities === pendingBase.options.avoidCities &&
        nextOptions.avoidFerries === (pendingBase.options.avoidFerries ?? true) &&
        nextOptions.weatherMode === pendingBase.options.weatherMode
      ) {
        recalcAbortRef.current?.abort();
        recalcAbortRef.current = null;
        recalcSeqRef.current += 1;
        pendingOptionBaseRef.current = null;
        setActivityMode(nextActivity);
        setBikeType(nextOptions.bikeType);
        setElevationPref(nextOptions.elevationPref);
        setAvoidCities(nextOptions.avoidCities);
        setAvoidFerries(nextOptions.avoidFerries ?? true);
        setWeatherMode(nextOptions.weatherMode);
        setLoading(false);
        setLoadingMessage(null);
        setError(null);
        setFailedOptionRetry(null);
        return;
      }

      if (route && route.waypoints.length >= 2 && !pendingOptionBaseRef.current) {
        pendingOptionBaseRef.current = {
          route: cloneRouteSnapshot(route),
          routeName,
          isCustomName: isCustomRouteName,
          options: {
            activityMode,
            bikeType,
            elevationPref,
            avoidCities,
            avoidFerries,
            weatherMode,
          },
        };
      }

      setActivityMode(nextActivity);
      setBikeType(nextOptions.bikeType);
      setElevationPref(nextOptions.elevationPref);
      setAvoidCities(nextOptions.avoidCities);
      setAvoidFerries(nextOptions.avoidFerries ?? true);
      setWeatherMode(nextOptions.weatherMode);

      if (!route || route.waypoints.length < 2) {
        return;
      }

      void recalculate(route.waypoints, {
        options: nextOptions,
        actionLabel,
        loadingLabel,
        isOptionChange: true,
      });
    },
    [
      activityMode,
      bikeType,
      elevationPref,
      avoidCities,
      avoidFerries,
      weatherMode,
      route,
      routeName,
      isCustomRouteName,
      recalculate,
    ]
  );

  const handleSelectActivityMode = (nextActivity: ActivityMode) => {
    applyRoutingOptionChange(
      { activityMode: nextActivity },
      nextActivity === 'running' ? 'Switched to Running mode' : 'Switched to Cycling mode',
      nextActivity === 'running' ? 'Re-routing for running...' : 'Re-routing for cycling...'
    );
  };

  const handleSelectBikeType = (nextBike: BikeType) => {
    applyRoutingOptionChange(
      { bikeType: nextBike },
      `Changed bike profile to ${BIKE_TYPE_LABELS[nextBike]}`,
      `Re-routing (${BIKE_TYPE_LABELS[nextBike]})...`
    );
  };

  const handleSelectElevationPref = (nextEle: ElevationPreference) => {
    applyRoutingOptionChange(
      { elevationPref: nextEle },
      `Changed elevation to ${ELEVATION_LABELS[nextEle]}`,
      `Re-routing (${ELEVATION_LABELS[nextEle]} profile)...`
    );
  };

  const handleToggleAvoidCities = (nextAvoid: boolean) => {
    applyRoutingOptionChange(
      { avoidCities: nextAvoid },
      nextAvoid ? 'Enabled Avoid Cities' : 'Disabled Avoid Cities',
      nextAvoid ? 'Re-routing around cities...' : 'Re-routing direct path...'
    );
  };

  const handleToggleAvoidFerries = (nextAvoid: boolean) => {
    if (route && route.waypoints.length >= 2) {
      const cooldown = getBrouterCooldownStatus();
      if (cooldown.active) {
        syncBrouterCooldown();
        setAvoidFerries(nextAvoid);
        const secs = Math.max(1, Math.ceil(cooldown.remainingMs / 1000));
        setError(
          `Routing paused (${secs}s cooldown). "Avoid ferries" preference saved — retry once cooldown ends.`
        );
        return;
      }
    }
    applyRoutingOptionChange(
      { avoidFerries: nextAvoid },
      nextAvoid ? 'Enabled Avoid Ferries' : 'Disabled Avoid Ferries',
      nextAvoid ? 'Re-routing without ferries...' : 'Re-routing (ferries allowed)...'
    );
  };

  const handleSelectWeatherMode = (nextWeather: WeatherMode) => {
    if (nextWeather === weatherMode) return;
    if (!route || route.waypoints.length < 2) {
      setWeatherMode(nextWeather);
      return;
    }
    const prevDamp = resolveIsDampOrCold(weatherMode, weather);
    const nextDamp = resolveIsDampOrCold(nextWeather, weather);
    if (nextWeather === 'windy' && prevDamp === nextDamp) {
      setWeatherMode(nextWeather);
      setGenerationOptionHint(
        'Wind direction preference applies on next "Generate Ideal Route" — your current waypoints stay intact.'
      );
      return;
    }
    applyRoutingOptionChange(
      { weatherMode: nextWeather },
      `Changed weather mode to ${WEATHER_MODE_LABELS[nextWeather]}`,
      `Re-routing (${WEATHER_MODE_LABELS[nextWeather]} conditions)...`
    );
  };

  const handleSelectMode = (nextMode: RouteMode) => {
    if (nextMode === mode) return;
    setMode(nextMode);
    if (route) {
      setGenerationOptionHint(
        'Route mode applies on next "Generate Ideal Route" — your current waypoints stay intact.'
      );
    }
  };

  const handleChangeTargetDistKm = (nextDist: number) => {
    if (activityMode === 'running') {
      if (nextDist === runningTargetDistKm) return;
      setRunningTargetDistKm(nextDist);
    } else {
      if (nextDist === cyclingTargetDistKm) return;
      setCyclingTargetDistKm(nextDist);
    }
    if (route) {
      setGenerationOptionHint(
        'Target distance applies on next "Generate Ideal Route" — your current waypoints stay intact.'
      );
    }
  };

  const handleToggleIncludePois = (nextVal: boolean) => {
    if (nextVal === includePois) return;
    setIncludePois(nextVal);
    if (route) {
      setGenerationOptionHint(
        'POI selection applies on next "Generate Ideal Route" — your current waypoints stay intact.'
      );
    }
  };

  const handleToggleWindAware = (nextVal: boolean) => {
    if (nextVal === windAware) return;
    setWindAware(nextVal);
    if (route) {
      setGenerationOptionHint(
        'Wind optimization applies on next "Generate Ideal Route" — your current waypoints stay intact.'
      );
    }
  };

  const handleSelectPreferredDirection = (nextDir: CompassDirection | null) => {
    if (nextDir === preferredDirection) return;
    setPreferredDirection(nextDir);
    if (route) {
      setGenerationOptionHint(
        'Preferred direction applies on next "Generate Ideal Route" — your current waypoints stay intact.'
      );
    }
  };

  const handleRetryFailedOptionChange = () => {
    if (!failedOptionRetry || !route || route.waypoints.length < 2) return;
    const retryTarget = failedOptionRetry;
    applyRoutingOptionChange(
      retryTarget.options,
      retryTarget.actionLabel,
      'Retrying re-route with current waypoints...'
    );
  };

  const applyDefaultsToPlanner = (source: AppSettings) => {
    const nextRunDist = source.defaultRunningTargetDistKm ?? 10;
    const genChanged =
      source.defaultMode !== mode ||
      source.defaultTargetDistKm !== cyclingTargetDistKm ||
      nextRunDist !== runningTargetDistKm ||
      source.defaultIncludePois !== includePois ||
      source.defaultWindAware !== windAware;

    setMode(source.defaultMode);
    setCyclingTargetDistKm(source.defaultTargetDistKm);
    setRunningTargetDistKm(nextRunDist);
    setIncludePois(source.defaultIncludePois);
    setWindAware(source.defaultWindAware);
    setPreferredDirection(null);

    if (route && genChanged) {
      setGenerationOptionHint(
        'Default distance/mode/POI settings apply on next "Generate Ideal Route" — your current waypoints stay intact.'
      );
    }

    applyRoutingOptionChange(
      {
        bikeType: source.defaultBikeType,
        elevationPref: source.defaultElevationPref,
        avoidCities: source.defaultAvoidCities,
        avoidFerries: source.defaultAvoidFerries,
        weatherMode: source.defaultWeatherMode,
      },
      'Applied default routing options',
      'Re-routing with default options...'
    );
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
      defaultTargetDistKm: cyclingTargetDistKm,
      defaultRunningTargetDistKm: runningTargetDistKm,
      defaultBikeType: bikeType,
      defaultElevationPref: elevationPref,
      defaultWeatherMode: weatherMode,
      defaultIncludePois: includePois,
      defaultWindAware: windAware,
      defaultAvoidCities: avoidCities,
      defaultAvoidFerries: avoidFerries,
    });
    setAppSettings(saved);
    setDefaultsNotice('Saved current selections as defaults.');
    window.setTimeout(() => setDefaultsNotice(null), 2500);
  };

  const handleRestoreHistory = (entry: RouteHistoryEntry) => {
    recalcAbortRef.current?.abort();
    recalcAbortRef.current = null;
    recalcSeqRef.current += 1;
    pendingOptionBaseRef.current = null;
    if (route) {
      recordUndoPoint(route, 'Loaded route from history', false);
    }
    const entryActivity: ActivityMode = entry.activityMode === 'running' ? 'running' : 'cycling';
    const restored = restoreRouteFromHistory(entry);
    const autoName = computeAutoRouteName(
      restored,
      entry.mode,
      entry.bikeType,
      entry.elevationPref,
      entryActivity
    );
    setRoute(restored);
    setRouteName(entry.name);
    setIsCustomRouteName(entry.name.trim() !== autoName.trim());
    setEditingRouteName(false);
    setPois(entry.poisNearby);
    setActivityMode(entryActivity);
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
    setActiveFavoriteId(null);
    clearLoadedStops();
    setLoading(false);
    setLoadingMessage(null);
    setFailedOptionRetry(null);
    setGenerationOptionHint(null);
    setStopStatus(null);
    setError(null);
    setSidebarTab('plan');
    setMobileTab('map');
  };

  const handleRestoreFavorite = (entry: FavoriteRouteEntry) => {
    recalcAbortRef.current?.abort();
    recalcAbortRef.current = null;
    recalcSeqRef.current += 1;
    pendingOptionBaseRef.current = null;
    if (route) {
      recordUndoPoint(route, 'Loaded favorite route', false);
    }
    const entryActivity: ActivityMode = entry.activityMode === 'running' ? 'running' : 'cycling';
    const restored = restoreRouteFromFavorite(entry);
    setRoute(restored);
    setRouteName(entry.name);
    setIsCustomRouteName(true);
    setEditingRouteName(false);
    setPois(entry.poisNearby);
    setActivityMode(entryActivity);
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
    setActiveFavoriteId(entry.id);
    setActiveHistoryId(null);
    clearLoadedStops();
    setLoading(false);
    setLoadingMessage(null);
    setFailedOptionRetry(null);
    setGenerationOptionHint(null);
    setStopStatus(null);
    setError(null);
    setSidebarTab('plan');
    setMobileTab('map');
  };

  const handleToggleActiveFavorite = () => {
    if (!route) return;
    const effectiveName = routeName.trim() || suggestedRouteName || 'WWayfinder Favorite';
    const res = toggleFavoriteRoute({
      id: matchedActiveFavorite?.id,
      activityMode,
      name: effectiveName,
      mode,
      bikeType,
      elevationPref,
      route,
      sourceHistoryId: activeHistoryId ?? undefined,
    });
    if (!res.ok) {
      showFavoriteFeedback({
        kind: res.reason === 'limit_reached' ? 'warning' : 'error',
        message: res.error,
        showManageAction: true,
      });
      return;
    }
    setFavorites(res.favorites);
    if (res.action === 'added') {
      setActiveFavoriteId(res.entry.id);
      showFavoriteFeedback(
        {
          kind: 'success',
          message: `Saved to Favorites (${res.favorites.length} / ${MAX_FAVORITE_ROUTES}).`,
        },
        3200
      );
    } else {
      setActiveFavoriteId(null);
      showFavoriteFeedback(
        {
          kind: 'success',
          message: `Removed "${res.entry.name}" from Favorites.`,
        },
        2800
      );
    }
  };

  const handleToggleHistoryFavorite = (entry: RouteHistoryEntry) => {
    const res = toggleFavoriteFromHistoryEntry(entry);
    if (!res.ok) {
      showFavoriteFeedback({
        kind: res.reason === 'limit_reached' ? 'warning' : 'error',
        message: res.error,
        showManageAction: true,
      });
      return;
    }
    setFavorites(res.favorites);
    if (res.action === 'removed') {
      if (activeFavoriteId === res.entry.id) {
        setActiveFavoriteId(null);
      }
      showFavoriteFeedback(
        {
          kind: 'success',
          message: `Removed "${res.entry.name}" from Favorites.`,
        },
        2800
      );
    } else {
      if (currentRouteFingerprint && res.entry.fingerprint === currentRouteFingerprint) {
        setActiveFavoriteId(res.entry.id);
      }
      showFavoriteFeedback(
        {
          kind: 'success',
          message: `Added "${res.entry.name}" to Favorites (${res.favorites.length} / ${MAX_FAVORITE_ROUTES}).`,
        },
        3200
      );
    }
  };

  const handleRenameFavorite = useCallback(
    (id: string, nextName: string) => {
      const res = renameFavoriteRoute(id, nextName);
      if (!res.ok) {
        showFavoriteFeedback({
          kind: 'error',
          message: res.error,
        });
        return;
      }
      setFavorites(res.favorites);
      if (res.entry && (activeFavoriteId === id || matchedActiveFavorite?.id === id)) {
        setRouteName(res.entry.name);
        setIsCustomRouteName(true);
        setRoute((prev) => (prev ? { ...prev, name: res.entry!.name } : prev));
      }
    },
    [activeFavoriteId, matchedActiveFavorite, showFavoriteFeedback]
  );

  const handleDeleteFavorite = (id: string) => {
    const res = deleteFavoriteRoute(id);
    if (!res.ok) {
      showFavoriteFeedback({
        kind: 'error',
        message: res.error,
      });
      return;
    }
    setFavorites(res.favorites);
    if (activeFavoriteId === id) {
      setActiveFavoriteId(null);
    }
    if (exportFavoriteTarget?.id === id) {
      setExportFavoriteTarget(null);
    }
    if (favoriteNotice?.kind === 'warning') {
      dismissFavoriteNotice();
    }
  };

  const handleOpenExportFavorite = (entry: FavoriteRouteEntry) => {
    setShowExport(false);
    setExportFavoriteTarget({ id: entry.id, draftName: entry.name });
  };

  const handleLoadSharedRoute = useCallback(
    async (payload: SharedRoutePayload) => {
      recalcAbortRef.current?.abort();
      recalcAbortRef.current = null;
      recalcSeqRef.current += 1;
      pendingOptionBaseRef.current = null;
      setShowImportShared(false);
      setLoading(true);
      setLoadingMessage('Loading shared route...');
      setError(null);
      setFailedOptionRetry(null);
      setGenerationOptionHint(null);
      setStopStatus(null);
      setStopCandidates(null);
      setPendingWaypoint(null);
      setSelectedSurface(null);

      try {
        const sharedAct: ActivityMode = payload.activityMode ?? 'cycling';
        setActivityMode(sharedAct);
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
          payload.elevationPref,
          undefined,
          false,
          undefined,
          undefined,
          true,
          sharedAct
        );
        const named: GeneratedRoute = { ...rebuilt, activityMode: sharedAct, name: payload.name };
        setRoute(named);
        setPois([]);
        setActiveFavoriteId(null);
        clearLoadedStops();

        const saved = saveRouteToHistory({
          activityMode: sharedAct,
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
        setLoadingMessage(null);
      }
    },
    [clearLoadedStops]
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
    recalcAbortRef.current?.abort();
    recalcAbortRef.current = null;
    pendingOptionBaseRef.current = null;
    recalcSeqRef.current += 1;
    if (undoToastTimerRef.current !== null) {
      window.clearTimeout(undoToastTimerRef.current);
      undoToastTimerRef.current = null;
    }
    setUndoToast(null);
    setLoading(false);
    setLoadingMessage(null);
    setFailedOptionRetry(null);
    setError(null);
    setUndoStack(nextStack);

    const restoredOptions = entry.options;
    const restoredActivity: ActivityMode = restoredOptions?.activityMode ?? activityMode;
    const restoredBike = restoredOptions?.bikeType ?? bikeType;
    const restoredEle = restoredOptions?.elevationPref ?? elevationPref;
    if (restoredOptions) {
      if (restoredOptions.activityMode !== undefined) {
        setActivityMode(restoredOptions.activityMode);
      }
      setBikeType(restoredOptions.bikeType);
      setElevationPref(restoredOptions.elevationPref);
      setAvoidCities(restoredOptions.avoidCities);
      if (restoredOptions.avoidFerries !== undefined) {
        setAvoidFerries(restoredOptions.avoidFerries);
      }
      setWeatherMode(restoredOptions.weatherMode);
    }

    const restored = cloneRouteSnapshot(entry.route);
    const restoredName =
      entry.routeName ||
      restored.name ||
      computeAutoRouteName(restored, mode, restoredBike, restoredEle, restoredActivity);
    const restoredCustom = entry.isCustomName ?? false;
    setRoute(restored);
    setRouteName(restoredName);
    setIsCustomRouteName(restoredCustom);
    setEditingRouteName(false);
    clearLoadedStops();

    if (activeHistoryId) {
      const saved = saveRouteToHistory({
        id: activeHistoryId,
        activityMode: restoredActivity,
        name: restoredName,
        mode,
        bikeType: restoredBike,
        elevationPref: restoredEle,
        route: restored,
      });
      setActiveHistoryId(saved.entry.id);
      setHistory(saved.history);
    }
    setStopStatus(`Undid: ${entry.actionLabel}`);
  }, [
    undoStack,
    activeHistoryId,
    activityMode,
    mode,
    bikeType,
    elevationPref,
    computeAutoRouteName,
    clearLoadedStops,
  ]);

  const handleChangeRouteName = useCallback(
    (nextName: string) => {
      setRouteName(nextName);
      setIsCustomRouteName(true);
      const trimmed = nextName.trim();
      if (route && trimmed) {
        setRoute((prev) => (prev ? { ...prev, name: trimmed } : prev));
        if (activeHistoryId) {
          const saved = saveRouteToHistory({
            id: activeHistoryId,
            activityMode,
            name: trimmed,
            mode,
            bikeType,
            elevationPref,
            route,
          });
          setHistory(saved.history);
        }
        if (matchedActiveFavorite) {
          const renamed = renameFavoriteRoute(matchedActiveFavorite.id, trimmed);
          if (renamed.ok) {
            setFavorites(renamed.favorites);
          }
        }
      }
    },
    [route, activeHistoryId, matchedActiveFavorite, activityMode, mode, bikeType, elevationPref]
  );

  const handleResetRouteName = useCallback(() => {
    if (!route) return;
    const autoName = computeAutoRouteName(route);
    setRouteName(autoName);
    setIsCustomRouteName(false);
    setRoute((prev) => (prev ? { ...prev, name: autoName } : prev));
    if (activeHistoryId) {
      const saved = saveRouteToHistory({
        id: activeHistoryId,
        activityMode,
        name: autoName,
        mode,
        bikeType,
        elevationPref,
        route,
      });
      setHistory(saved.history);
    }
    if (matchedActiveFavorite) {
      const renamed = renameFavoriteRoute(matchedActiveFavorite.id, autoName);
      if (renamed.ok) {
        setFavorites(renamed.favorites);
      }
    }
  }, [
    route,
    computeAutoRouteName,
    activeHistoryId,
    matchedActiveFavorite,
    activityMode,
    mode,
    bikeType,
    elevationPref,
  ]);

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

  const handleRemoveWaypoint = useCallback(
    (id: string) => {
      if (!route || loading) return;
      const idx = route.waypoints.findIndex((w) => w.id === id);
      if (idx === -1) return;
      const check = canRemoveWaypoint(route.waypoints, idx, mode);
      if (!check.allowed) return;
      const filtered = route.waypoints.filter((w) => w.id !== id);
      recalculate(filtered, {
        loadingLabel: 'Removing waypoint...',
        deferredUndo: { route, actionLabel: 'Removed waypoint' },
      });
    },
    [route, loading, mode, recalculate]
  );

  const handleReverseRoute = () => {
    if (!route) return;
    recordUndoPoint(route, 'Reversed route', true);
    const reversed = [...route.waypoints].reverse();
    recalculate(reversed);
  };

  const handleAddStopAlongRoute = async (category: StopCategory) => {
    if (!route || stopLoading) return;
    setStopStatus(null);
    setError(null);

    // Reuse already-fetched stops for this route & category (zero duplicate API calls)
    const cachedForRoute = routeStopsByCategory[category];
    if (cachedForRoute && cachedForRoute.length > 0) {
      setShowMapStops(true);
      setVisibleStopCategories((prev) => (prev.includes(category) ? prev : [...prev, category]));
      setStopCandidates({ category, items: cachedForRoute });
      return;
    }

    setStopLoading(category);
    try {
      const stopLimit = Math.min(12, Math.max(6, Math.round(route.distKm / 8)));
      const items = await findTopStopsAlongRoute(
        route.coords,
        route.waypoints,
        category,
        stopLimit,
        route.cumDistKm
      );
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
      setRouteStopsByCategory((prev) => ({ ...prev, [category]: items }));
      setShowMapStops(true);
      setVisibleStopCategories((prev) => (prev.includes(category) ? prev : [...prev, category]));
      setStopCandidates({ category, items });
    } catch (e: any) {
      setError(e?.message || 'Failed to find stops along route.');
    } finally {
      setStopLoading(null);
    }
  };

  const handleConfirmStop = useCallback(
    async (cand: StopCandidate) => {
      if (!route) return;
      if (isStopInWaypoints(cand, route.waypoints)) {
        setStopCandidates(null);
        setStopStatus(`${cand.poi.name} is already part of your route.`);
        return;
      }
      recordUndoPoint(route, `Added ${cand.poi.name}`, true);
      setStopCandidates(null);
      setFocusedStopId(null);
      const insertIdx = findOptimalWaypointInsertIndex(
        route.waypoints,
        cand.poi.lat,
        cand.poi.lon
      );
      const wps = [...route.waypoints];
      wps.splice(insertIdx, 0, {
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
    },
    [route, recordUndoPoint, recalculate]
  );

  const handleFocusStopOnMap = (cand: StopCandidate) => {
    setShowMapStops(true);
    setVisibleStopCategories((prev) =>
      prev.includes(cand.category) ? prev : [...prev, cand.category]
    );
    setFocusedStopId(cand.poi.id);
    setStopCandidates(null);
    setMobileTab('map');
  };

  const handleToggleStopCategory = useCallback((cat: StopCategory) => {
    setVisibleStopCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  }, []);

  const exportFavoriteModalData = useMemo(() => {
    if (!exportFavoriteTarget) return null;
    const fav = favorites.find((item) => item.id === exportFavoriteTarget.id);
    if (!fav) return null;
    const restored = restoreRouteFromFavorite(fav);
    const suggestedName = generateRouteName({
      activityMode: fav.activityMode ?? 'cycling',
      mode: fav.mode,
      waypoints: fav.waypoints,
      poisNearby: fav.poisNearby,
      coords: fav.coords,
      distKm: fav.distKm,
      ascentM: fav.ascentM,
      bikeType: fav.bikeType,
      elevationPref: fav.elevationPref,
      fallbackStartLabel: fav.waypoints[0]?.label,
    });
    return {
      fav,
      route: restored,
      draftName: exportFavoriteTarget.draftName,
      suggestedName,
    };
  }, [exportFavoriteTarget, favorites]);

  const isCurrentRouteFavorited = Boolean(matchedActiveFavorite);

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
            type="button"
            disabled={!route}
            onClick={handleToggleActiveFavorite}
            aria-pressed={isCurrentRouteFavorited}
            aria-label={
              isCurrentRouteFavorited
                ? 'Remove current route from favorites'
                : 'Save current route to favorites'
            }
            title={
              !route
                ? 'Generate or load a route to save as favorite'
                : isCurrentRouteFavorited
                  ? `Saved in Favorites (${favorites.length} / ${MAX_FAVORITE_ROUTES}) — click to remove`
                  : `Save to Favorites (${favorites.length} / ${MAX_FAVORITE_ROUTES})`
            }
            className={`flex items-center gap-1.5 px-2 py-1.5 sm:px-3 sm:py-2 rounded-xl border text-xs sm:text-sm font-medium transition shrink-0 disabled:opacity-35 disabled:pointer-events-none ${
              isCurrentRouteFavorited
                ? 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 border-amber-400/50'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
            }`}
          >
            <Star
              className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 ${
                isCurrentRouteFavorited ? 'fill-amber-400 text-amber-400' : ''
              }`}
            />
            <span className="hidden md:inline">
              {isCurrentRouteFavorited ? 'Favorited' : 'Favorite'}
            </span>
          </button>
          <button
            disabled={!route}
            onClick={() => {
              setExportFavoriteTarget(null);
              setShowExport(true);
            }}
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

      {/* Subtle Ferry Crossing Notice when displayed route includes a ferry */}
      {route?.quality?.ferry?.hasFerry && (
        <div
          role="status"
          data-testid="ferry-warning-banner"
          className="shrink-0 border-b border-amber-400/40 bg-amber-500/15 px-3 sm:px-4 py-1.5 text-xs text-amber-200 flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Ship className="w-3.5 h-3.5 text-amber-300 shrink-0" />
            <span className="leading-snug">
              Contains ferry crossing ({route.quality.ferry.ferryDistanceKm.toFixed(1)} km
              {route.quality.ferry.ferryCount > 1
                ? ` · ${route.quality.ferry.ferryCount} crossings`
                : ''}
              )
              {avoidFerries
                ? ' — no ferry-free alternative was available for this route.'
                : '.'}
            </span>
          </div>
        </div>
      )}

      {/* Global Favorites Notice Banner (visible when Saved Routes panel is not open) */}
      {favoriteNotice && (
        <div
          role="alert"
          className={`shrink-0 border-b px-3 sm:px-4 py-2 text-xs flex items-center justify-between gap-2 ${
            mobileTab === 'saved' ? 'hidden' : 'flex'
          } ${sidebarTab === 'saved' ? 'lg:hidden' : 'lg:flex'} ${
            favoriteNotice.kind === 'error'
              ? 'bg-rose-500/15 border-rose-500/40 text-rose-200'
              : favoriteNotice.kind === 'warning'
                ? 'bg-amber-500/15 border-amber-400/50 text-amber-200'
                : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate sm:whitespace-normal">{favoriteNotice.message}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {favoriteNotice.showManageAction && (
              <button
                type="button"
                onClick={openFavoritesPanel}
                className="px-2.5 py-1 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/40 text-amber-100 font-semibold text-[11px] whitespace-nowrap transition"
              >
                Manage Favorites ({favorites.length} / {MAX_FAVORITE_ROUTES})
              </button>
            )}
            <button
              type="button"
              onClick={dismissFavoriteNotice}
              aria-label="Dismiss favorites notice"
              className="p-1 text-current opacity-75 hover:opacity-100"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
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
          <div className="hidden lg:grid grid-cols-3 border-b border-slate-800 bg-slate-900/95 shrink-0 text-xs font-medium">
            <button
              type="button"
              onClick={() => setSidebarTab('plan')}
              className={`py-2.5 px-1.5 flex items-center justify-center gap-1 border-b-2 transition ${
                sidebarTab === 'plan'
                  ? 'border-sky-400 text-sky-400 bg-slate-800/40'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <RouteIcon className="w-3.5 h-3.5 shrink-0" />
              <span>Plan</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSidebarTab('saved');
                setSavedSubTab('favorites');
              }}
              className={`py-2.5 px-1.5 flex items-center justify-center gap-1 border-b-2 transition ${
                sidebarTab === 'saved' && savedSubTab === 'favorites'
                  ? 'border-amber-400 text-amber-300 bg-slate-800/40'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Star
                className={`w-3.5 h-3.5 shrink-0 ${
                  favorites.length > 0 ? 'fill-amber-400 text-amber-400' : ''
                }`}
              />
              <span>
                Favorites ({favorites.length}/{MAX_FAVORITE_ROUTES})
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSidebarTab('saved');
                setSavedSubTab('history');
              }}
              className={`py-2.5 px-1.5 flex items-center justify-center gap-1 border-b-2 transition ${
                sidebarTab === 'saved' && savedSubTab === 'history'
                  ? 'border-sky-400 text-sky-400 bg-slate-800/40'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <History className="w-3.5 h-3.5 shrink-0" />
              <span>History ({history.length})</span>
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {/* PLAN SECTION */}
            <div
              className={
                sidebarTab === 'saved'
                  ? mobileTab === 'plan'
                    ? 'space-y-4 lg:hidden'
                    : 'hidden'
                  : mobileTab === 'plan'
                    ? 'space-y-4'
                    : 'hidden lg:block space-y-4'
              }
            >
              {/* Conscious Activity Mode Toggle (Cycling default; tap Running explicitly) */}
              <div
                role="group"
                aria-label="Activity mode"
                className="grid grid-cols-2 gap-1.5 p-1 bg-slate-950 rounded-xl border border-slate-800"
              >
                <button
                  type="button"
                  data-testid="activity-mode-cycling"
                  aria-pressed={activityMode === 'cycling'}
                  onClick={() => handleSelectActivityMode('cycling')}
                  className={`py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
                    activityMode === 'cycling'
                      ? 'bg-sky-500 text-slate-950 shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Bike className="w-3.5 h-3.5 shrink-0" />
                  <span>Cycling</span>
                </button>
                <button
                  type="button"
                  data-testid="activity-mode-running"
                  aria-pressed={activityMode === 'running'}
                  onClick={() => handleSelectActivityMode('running')}
                  className={`py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
                    activityMode === 'running'
                      ? 'bg-emerald-500 text-slate-950 shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Footprints className="w-3.5 h-3.5 shrink-0" />
                  <span>Running</span>
                </button>
              </div>

              {/* Mode Toggle */}
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-950 rounded-xl border border-slate-800">
                <button
                  onClick={() => handleSelectMode('roundtrip')}
                  className={`py-1.5 rounded-lg text-xs font-medium transition ${
                    mode === 'roundtrip'
                      ? 'bg-sky-500 text-slate-950 font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Round-Trip Loop
                </button>
                <button
                  onClick={() => handleSelectMode('point_to_point')}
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
                    <span
                      className={`font-mono font-semibold ${
                        activityMode === 'running' ? 'text-emerald-400' : 'text-sky-400'
                      }`}
                    >
                      {targetDistKm} km
                    </span>
                  </div>
                  <input
                    key={activityMode}
                    type="range"
                    min={activityMode === 'running' ? 5 : 15}
                    max={activityMode === 'running' ? 50 : 120}
                    step={activityMode === 'running' ? 1 : 5}
                    value={targetDistKm}
                    onChange={(e) => handleChangeTargetDistKm(Number(e.target.value))}
                    className={`w-full ${
                      activityMode === 'running' ? 'accent-emerald-500' : 'accent-sky-500'
                    }`}
                  />
                </div>
              )}

              {/* Path / Bike Type (Cycling only) */}
              {activityMode === 'cycling' && (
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
                        onClick={() => handleSelectBikeType(b.id)}
                        aria-pressed={bikeType === b.id}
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
              )}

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
                      onClick={() => handleSelectElevationPref(ev)}
                      aria-pressed={elevationPref === ev}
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

              {/* Avoid Cities & Traffic Lights Toggle (Cycling only) */}
              {activityMode === 'cycling' && (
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
                    onChange={(e) => handleToggleAvoidCities(e.target.checked)}
                    className="accent-sky-500 w-4 h-4 mt-0.5 shrink-0"
                  />
                </label>
              )}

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
                      {mode === 'roundtrip' && preferredDirection && (
                        <span
                          data-testid="advanced-direction-badge"
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-sky-500/20 border border-sky-400/50 text-[10px] font-bold font-mono text-sky-300"
                        >
                          <Compass className="w-2.5 h-2.5" />
                          {preferredDirection}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate mt-0.5">
                      {activityMode === 'running' ? (
                        <>
                          {avoidFerries ? 'No ferries' : 'Ferries ok'}
                          {mode === 'roundtrip' && preferredDirection
                            ? ` · Dir: ${preferredDirection}`
                            : ''}
                          {includePois ? ' · POIs' : ''}
                        </>
                      ) : (
                        <>
                          Weather: {weatherMode.replace('_', ' ')}
                          {avoidFerries ? ' · No ferries' : ' · Ferries ok'}
                          {mode === 'roundtrip' && preferredDirection
                            ? ` · Dir: ${preferredDirection}`
                            : ''}
                          {includePois ? ' · POIs' : ''}
                          {mode === 'roundtrip' && windAware ? ' · Wind' : ''}
                          {weather ? ` · ${Math.round(weather.tempC)}°C` : ''}
                        </>
                      )}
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
                    {/* Optional 8-Way Compass Direction Picker */}
                    <CompassDirectionPicker
                      value={preferredDirection}
                      onChange={handleSelectPreferredDirection}
                      disabled={mode !== 'roundtrip'}
                      weather={activityMode === 'running' ? null : weather}
                      hideWind={activityMode === 'running'}
                    />

                    {/* Weather Condition & Live Card (Cycling only) */}
                    {activityMode === 'cycling' && (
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
                                onClick={() => handleSelectWeatherMode(w.id)}
                                aria-pressed={weatherMode === w.id}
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
                    )}

                    {/* Avoid Ferries Toggle */}
                    <label className="flex items-start justify-between gap-2 bg-slate-900/70 border border-slate-800 rounded-xl px-3 py-2 cursor-pointer">
                      <div className="space-y-0.5">
                        <span className="text-xs text-slate-200 flex items-center gap-1.5 font-medium">
                          <Ship className="w-3.5 h-3.5 text-cyan-400" />
                          Avoid ferries
                        </span>
                        <div className="text-[11px] text-slate-400 leading-snug">
                          Prefer bridges and bypass ferry crossings
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        aria-label="Avoid ferries"
                        checked={avoidFerries}
                        onChange={(e) => handleToggleAvoidFerries(e.target.checked)}
                        className="accent-sky-500 w-4 h-4 mt-0.5 shrink-0"
                      />
                    </label>

                    {/* POI Toggle */}
                    <label className="flex items-center justify-between bg-slate-900/70 border border-slate-800 rounded-xl px-3 py-2 cursor-pointer">
                      <span className="text-xs text-slate-300 flex items-center gap-1.5">
                        <Compass className="w-3.5 h-3.5 text-purple-400" />
                        Route via Popular POIs &amp; Highlights
                      </span>
                      <input
                        type="checkbox"
                        checked={includePois}
                        onChange={(e) => handleToggleIncludePois(e.target.checked)}
                        className="accent-sky-500 w-4 h-4"
                      />
                    </label>

                    {/* Optional Wind-Aware Routing Toggle (Cycling only) */}
                    {activityMode === 'cycling' && mode === 'roundtrip' && (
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
                          onChange={(e) => handleToggleWindAware(e.target.checked)}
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

              {/* Subtle hint when generation-only options are adjusted on an existing route */}
              {route && generationOptionHint && (
                <div
                  role="status"
                  className="p-2.5 rounded-xl bg-sky-500/10 border border-sky-500/30 text-[11px] text-sky-200 flex items-start justify-between gap-2"
                >
                  <span className="leading-snug">{generationOptionHint}</span>
                  <button
                    type="button"
                    onClick={() => setGenerationOptionHint(null)}
                    aria-label="Dismiss hint"
                    className="text-sky-300/80 hover:text-sky-100 shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Generate Button */}
              <button
                onClick={handleGenerate}
                disabled={loading || brouterCooldown.remainingSec > 0}
                className="w-full py-2.5 px-4 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-sky-500/20 transition"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {loadingMessage || 'Generating Route...'}
                  </>
                ) : brouterCooldown.remainingSec > 0 ? (
                  <>
                    <AlertTriangle className="w-4 h-4" />
                    Routing paused ({brouterCooldown.remainingSec}s)
                  </>
                ) : (
                  <>
                    <RouteIcon className="w-4 h-4" />
                    Generate Ideal Route
                  </>
                )}
              </button>

              {brouterCooldown.remainingSec > 0 && (
                <div
                  role="status"
                  className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/35 text-[11px] text-amber-200 leading-snug"
                >
                  {brouterCooldown.kind === 'forbidden'
                    ? `Cooldown active (${brouterCooldown.remainingSec}s) after HTTP 403 to prevent repeated blocked requests.`
                    : `Cooldown active (${brouterCooldown.remainingSec}s) to let the routing server recover.`}
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-300 flex items-center justify-between gap-2"
                >
                  <span className="leading-snug">{error}</span>
                  {failedOptionRetry && route && (
                    <button
                      type="button"
                      onClick={handleRetryFailedOptionChange}
                      className="px-2.5 py-1 rounded-lg bg-rose-500/25 hover:bg-rose-500/35 border border-rose-400/40 text-rose-100 font-semibold text-[11px] shrink-0 transition"
                    >
                      Retry
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* WAYPOINTS & QUICK STOPS SECTION */}
            {route && (
              <div
                className={`pt-3 border-t border-slate-800 space-y-2.5 ${
                  sidebarTab === 'saved'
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
                      <button
                        type="button"
                        onClick={handleToggleActiveFavorite}
                        aria-pressed={isCurrentRouteFavorited}
                        className={`text-[11px] flex items-center gap-1 transition ${
                          isCurrentRouteFavorited
                            ? 'text-amber-300 hover:text-amber-200 font-medium'
                            : 'text-slate-300 hover:text-amber-300'
                        }`}
                        title={
                          isCurrentRouteFavorited
                            ? 'Remove route from favorites'
                            : 'Save route to favorites'
                        }
                      >
                        <Star
                          className={`w-3 h-3 ${
                            isCurrentRouteFavorited ? 'fill-amber-400 text-amber-400' : ''
                          }`}
                        />
                        <span>{isCurrentRouteFavorited ? 'Saved' : 'Favorite'}</span>
                      </button>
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
                      type="button"
                      onClick={handleReverseRoute}
                      disabled={loading}
                      title="Reverse route direction"
                      className="px-2 py-0.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-[11px] font-medium text-sky-300 flex items-center gap-1 transition disabled:opacity-45"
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
                        {canRemoveWaypoint(route.waypoints, idx, mode).allowed && (
                          <button
                            onClick={() => handleRemoveWaypoint(wp.id)}
                            disabled={loading}
                            className="p-1 text-slate-500 hover:text-rose-400 disabled:opacity-30 shrink-0"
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

            {/* SAVED ROUTES (FAVORITES & HISTORY) SECTION */}
            <div
              className={`${mobileTab === 'saved' ? 'block' : 'hidden'} ${
                sidebarTab === 'saved' ? 'lg:block' : 'lg:hidden'
              }`}
            >
              <SavedRoutesPanel
                activeSubTab={savedSubTab}
                onChangeSubTab={setSavedSubTab}
                favorites={favorites}
                history={history}
                activeFavoriteId={matchedActiveFavorite?.id ?? activeFavoriteId}
                activeHistoryId={activeHistoryId}
                notice={favoriteNotice}
                onDismissNotice={dismissFavoriteNotice}
                onLoadFavorite={handleRestoreFavorite}
                onExportFavorite={handleOpenExportFavorite}
                onRenameFavorite={handleRenameFavorite}
                onDeleteFavorite={handleDeleteFavorite}
                onLoadHistory={handleRestoreHistory}
                onToggleHistoryFavorite={handleToggleHistoryFavorite}
                onDeleteHistory={handleDeleteHistoryEntry}
                onClearHistory={handleClearHistory}
              />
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
              cumDistKm={route?.cumDistKm}
              routeMode={mode}
              selectedSurface={selectedSurface}
              highlightedRange={activeElevationZoom}
              showZoomHighlight={highlightZoomOnMap}
              fitHighlightSeq={fitHighlightSeq}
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
              stopCandidates={allLoadedStopCandidates}
              showStops={showMapStops}
              onToggleShowStops={() => setShowMapStops((v) => !v)}
              visibleStopCategories={visibleStopCategories}
              onToggleStopCategory={handleToggleStopCategory}
              focusedStopId={focusedStopId}
              onSelectStopCandidate={(cand) => setFocusedStopId(cand.poi.id)}
              onAddStopCandidate={handleConfirmStop}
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
              onRemoveWaypoint={route ? handleRemoveWaypoint : undefined}
              removeDisabled={loading}
              onAddPoiWaypoint={handleAddPoiWaypoint}
              canUndo={undoStack.length > 0}
              undoLabel={undoStack[undoStack.length - 1]?.actionLabel}
              onUndo={handleUndo}
              onReverseRoute={handleReverseRoute}
              reverseDisabled={loading}
              isVisible={mobileTab === 'map'}
            />

            {/* Non-destructive Re-Routing Loading Pill on Map (keeps map & waypoints visible) */}
            {loading && route && (
              <div
                role="status"
                aria-live="polite"
                className="absolute top-3 left-1/2 -translate-x-1/2 z-[430] flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-900/95 border border-sky-400/50 text-xs font-medium text-sky-200 shadow-2xl whitespace-nowrap max-w-[90vw]"
              >
                <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400 shrink-0" />
                <span className="truncate">{loadingMessage || 'Recalculating route...'}</span>
              </div>
            )}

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
              steepRampCount={route.quality?.geometry?.steepRampCount}
              zoomRange={activeElevationZoom}
              onZoomRangeChange={handleElevationZoomChange}
              highlightOnMap={highlightZoomOnMap}
              onToggleHighlightOnMap={() => setHighlightZoomOnMap((v) => !v)}
              onFitZoomedOnMap={() => setFitHighlightSeq((s) => s + 1)}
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
          onClick={() => setMobileTab('saved')}
          className={`flex flex-col items-center justify-center gap-0.5 ${
            mobileTab === 'saved' ? 'text-amber-300 font-semibold' : 'text-slate-400'
          }`}
        >
          <Star
            className={`w-4 h-4 ${
              mobileTab === 'saved' || favorites.length > 0 ? 'fill-amber-400 text-amber-400' : ''
            }`}
          />
          <span>
            Saved {favorites.length > 0 ? `(${favorites.length}/${MAX_FAVORITE_ROUTES})` : history.length > 0 ? `(${history.length})` : ''}
          </span>
        </button>
      </nav>

      {stopCandidates && (
        <div className="fixed inset-0 z-[1000] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full max-h-[85vh] overflow-y-auto p-5 shadow-2xl space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-slate-100">
                {stopCandidates.category === 'water'
                  ? 'Select Water Refill Stop'
                  : stopCandidates.category === 'supermarket'
                    ? 'Select Supermarket Stop'
                    : 'Select Bakery / Café Stop'}
              </h3>
              <button
                type="button"
                onClick={() => setStopCandidates(null)}
                aria-label="Close stop selection"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-400">
              {stopCandidates.items.length} options along your route (also shown on the map):
            </p>
            <div className="space-y-2">
              {stopCandidates.items.map((cand) => {
                const alreadyInRoute = route
                  ? isStopInWaypoints(cand, route.waypoints)
                  : false;
                return (
                  <div
                    key={cand.poi.id}
                    className={`flex items-center justify-between gap-2 p-3 rounded-xl border transition ${
                      focusedStopId === cand.poi.id
                        ? 'bg-sky-500/10 border-sky-400/60'
                        : 'bg-slate-950 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-slate-100 truncate">
                        {cand.poi.name}
                      </div>
                      <div className="text-xs text-slate-400 mt-0.5">
                        km {cand.routeKm.toFixed(1)} (~{cand.routePct}%) ·{' '}
                        {cand.distanceFromRouteM <= 30
                          ? 'on route'
                          : `+${cand.detourKm} km detour`}
                      </div>
                      {cand.openingHours && (
                        <div className="text-[11px] text-slate-500 truncate mt-0.5">
                          Hours: {cand.openingHours}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleFocusStopOnMap(cand)}
                        aria-label={`Show ${cand.poi.name} on map`}
                        title="Center & highlight on map"
                        className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition"
                      >
                        <MapPin className="w-3.5 h-3.5 text-sky-400" />
                      </button>
                      {alreadyInRoute ? (
                        <span className="text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                          ✓ In Route
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleConfirmStop(cand)}
                          className="text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 transition"
                        >
                          Add
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="pt-1 border-t border-slate-800 flex items-center justify-between gap-2 text-[11px] text-slate-400">
              <span>Markers stay visible on the map until toggled off.</span>
              <button
                type="button"
                onClick={() => {
                  setStopCandidates(null);
                  setMobileTab('map');
                }}
                className="text-sky-400 hover:text-sky-300 font-medium shrink-0"
              >
                View on Map
              </button>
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
          activityMode={activityMode}
          onChangeRouteName={handleChangeRouteName}
          onResetRouteName={handleResetRouteName}
          onClose={() => setShowExport(false)}
        />
      )}

      {exportFavoriteModalData && (
        <ExportModal
          route={exportFavoriteModalData.route}
          routeName={exportFavoriteModalData.draftName}
          suggestedName={exportFavoriteModalData.suggestedName}
          mode={exportFavoriteModalData.fav.mode}
          bikeType={exportFavoriteModalData.fav.bikeType}
          elevationPref={exportFavoriteModalData.fav.elevationPref}
          activityMode={exportFavoriteModalData.fav.activityMode ?? 'cycling'}
          onChangeRouteName={(nextName) => {
            setExportFavoriteTarget({ id: exportFavoriteModalData.fav.id, draftName: nextName });
            if (nextName.trim()) {
              handleRenameFavorite(exportFavoriteModalData.fav.id, nextName);
            }
          }}
          onResetRouteName={() => {
            setExportFavoriteTarget({
              id: exportFavoriteModalData.fav.id,
              draftName: exportFavoriteModalData.suggestedName,
            });
            handleRenameFavorite(
              exportFavoriteModalData.fav.id,
              exportFavoriteModalData.suggestedName
            );
          }}
          onClose={() => setExportFavoriteTarget(null)}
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
