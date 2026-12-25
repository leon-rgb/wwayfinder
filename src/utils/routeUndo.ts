import type {
  ActivityMode,
  BikeType,
  ElevationPreference,
  GeneratedRoute,
  WeatherMode,
} from '../types';

export const MAX_UNDO_STEPS = 20;

export interface RouteUndoOptions {
  activityMode?: ActivityMode;
  bikeType: BikeType;
  elevationPref: ElevationPreference;
  avoidCities: boolean;
  avoidFerries?: boolean;
  weatherMode: WeatherMode;
}

export interface RouteUndoEntry {
  route: GeneratedRoute;
  actionLabel: string;
  routeName?: string;
  isCustomName?: boolean;
  options?: RouteUndoOptions;
}

export function cloneRouteSnapshot(route: GeneratedRoute): GeneratedRoute {
  return {
    ...route,
    waypoints: route.waypoints.map((wp) => ({ ...wp })),
    poisNearby: route.poisNearby.map((poi) => ({ ...poi })),
  };
}

export function pushUndoSnapshot(
  stack: RouteUndoEntry[],
  route: GeneratedRoute,
  actionLabel: string,
  maxSteps = MAX_UNDO_STEPS,
  meta?: {
    routeName?: string;
    isCustomName?: boolean;
    options?: RouteUndoOptions;
  }
): RouteUndoEntry[] {
  if (maxSteps <= 0) return [];
  const next = [
    ...stack,
    {
      route: cloneRouteSnapshot(route),
      actionLabel,
      ...(meta?.routeName !== undefined ? { routeName: meta.routeName } : {}),
      ...(meta?.isCustomName !== undefined ? { isCustomName: meta.isCustomName } : {}),
      ...(meta?.options ? { options: { ...meta.options } } : {}),
    },
  ];
  return next.length > maxSteps ? next.slice(next.length - maxSteps) : next;
}

export function popUndoSnapshot(stack: RouteUndoEntry[]): {
  entry: RouteUndoEntry | null;
  nextStack: RouteUndoEntry[];
} {
  if (stack.length === 0) {
    return { entry: null, nextStack: stack };
  }
  const entry = stack[stack.length - 1];
  return {
    entry,
    nextStack: stack.slice(0, stack.length - 1),
  };
}
