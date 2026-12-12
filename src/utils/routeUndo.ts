import type { GeneratedRoute } from '../types';

export const MAX_UNDO_STEPS = 20;

export interface RouteUndoEntry {
  route: GeneratedRoute;
  actionLabel: string;
  routeName?: string;
  isCustomName?: boolean;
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
  nameMeta?: { routeName?: string; isCustomName?: boolean }
): RouteUndoEntry[] {
  if (maxSteps <= 0) return [];
  const next = [
    ...stack,
    {
      route: cloneRouteSnapshot(route),
      actionLabel,
      ...(nameMeta?.routeName !== undefined ? { routeName: nameMeta.routeName } : {}),
      ...(nameMeta?.isCustomName !== undefined ? { isCustomName: nameMeta.isCustomName } : {}),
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
