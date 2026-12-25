import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Download,
  Footprints,
  History,
  Pencil,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { MAX_HISTORY_ITEMS, type RouteHistoryEntry } from '../services/history';
import {
  computeRouteFingerprintForHistoryEntry,
  MAX_FAVORITE_ROUTES,
  type FavoriteRouteEntry,
} from '../services/favorites';

export type SavedRoutesSubTab = 'favorites' | 'history';

export interface FavoriteFeedbackNotice {
  kind: 'warning' | 'error' | 'success';
  message: string;
  showManageAction?: boolean;
}

interface SavedRoutesPanelProps {
  activeSubTab: SavedRoutesSubTab;
  onChangeSubTab: (tab: SavedRoutesSubTab) => void;
  favorites: FavoriteRouteEntry[];
  history: RouteHistoryEntry[];
  activeFavoriteId: string | null;
  activeHistoryId: string | null;
  notice: FavoriteFeedbackNotice | null;
  onDismissNotice: () => void;
  onLoadFavorite: (entry: FavoriteRouteEntry) => void;
  onExportFavorite: (entry: FavoriteRouteEntry) => void;
  onRenameFavorite: (id: string, nextName: string) => void;
  onDeleteFavorite: (id: string) => void;
  onLoadHistory: (entry: RouteHistoryEntry) => void;
  onToggleHistoryFavorite: (entry: RouteHistoryEntry) => void;
  onDeleteHistory: (id: string) => void;
  onClearHistory: () => void;
}

export const SavedRoutesPanel: React.FC<SavedRoutesPanelProps> = ({
  activeSubTab,
  onChangeSubTab,
  favorites,
  history,
  activeFavoriteId,
  activeHistoryId,
  notice,
  onDismissNotice,
  onLoadFavorite,
  onExportFavorite,
  onRenameFavorite,
  onDeleteFavorite,
  onLoadHistory,
  onToggleHistoryFavorite,
  onDeleteHistory,
  onClearHistory,
}) => {
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const favoriteFingerprints = useMemo(
    () => new Set(favorites.map((fav) => fav.fingerprint)),
    [favorites]
  );

  const isFavoritesFull = favorites.length >= MAX_FAVORITE_ROUTES;

  const startRename = (fav: FavoriteRouteEntry) => {
    setRenamingId(fav.id);
    setRenameDraft(fav.name);
  };

  const commitRename = (id: string) => {
    const trimmed = renameDraft.trim();
    if (trimmed) {
      onRenameFavorite(id, trimmed);
    }
    setRenamingId(null);
    setRenameDraft('');
  };

  const cancelRename = () => {
    setRenamingId(null);
    setRenameDraft('');
  };

  return (
    <div className="space-y-3">
      {/* Sub-tab Switcher: Favorites & History */}
      <div
        role="tablist"
        aria-label="Saved routes sections"
        className="grid grid-cols-2 gap-1.5 p-1 bg-slate-950 rounded-xl border border-slate-800"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'favorites'}
          onClick={() => onChangeSubTab('favorites')}
          className={`py-2 px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition ${
            activeSubTab === 'favorites'
              ? 'bg-amber-400/20 text-amber-200 border border-amber-400/40 font-semibold'
              : 'text-slate-400 hover:text-slate-200 border border-transparent'
          }`}
        >
          <Star
            className={`w-3.5 h-3.5 shrink-0 ${
              activeSubTab === 'favorites' ? 'fill-amber-400 text-amber-400' : ''
            }`}
          />
          <span>Favorites</span>
          <span
            className={`font-mono text-[11px] px-1.5 py-0.5 rounded ${
              isFavoritesFull
                ? 'bg-amber-500/25 text-amber-200'
                : 'bg-slate-800 text-slate-300'
            }`}
          >
            {favorites.length} / {MAX_FAVORITE_ROUTES}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'history'}
          onClick={() => onChangeSubTab('history')}
          className={`py-2 px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition ${
            activeSubTab === 'history'
              ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40 font-semibold'
              : 'text-slate-400 hover:text-slate-200 border border-transparent'
          }`}
        >
          <History className="w-3.5 h-3.5 shrink-0" />
          <span>History</span>
          <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
            {history.length} / {MAX_HISTORY_ITEMS}
          </span>
        </button>
      </div>

      {/* Feedback / Limit / Quota Notice */}
      {notice && (
        <div
          role="alert"
          className={`rounded-xl border px-3 py-2.5 text-xs flex items-start gap-2 ${
            notice.kind === 'error'
              ? 'bg-rose-500/15 border-rose-500/40 text-rose-200'
              : notice.kind === 'warning'
                ? 'bg-amber-500/15 border-amber-400/50 text-amber-200'
                : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
          }`}
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0 space-y-1.5">
            <p className="leading-snug">{notice.message}</p>
            {notice.showManageAction && activeSubTab !== 'favorites' && (
              <button
                type="button"
                onClick={() => onChangeSubTab('favorites')}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/40 text-amber-100 font-semibold text-[11px] transition"
              >
                <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                <span>Manage Favorites ({favorites.length} / {MAX_FAVORITE_ROUTES})</span>
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onDismissNotice}
            aria-label="Dismiss favorites notice"
            className="p-0.5 text-current opacity-75 hover:opacity-100 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* FAVORITES VIEW */}
      {activeSubTab === 'favorites' && (
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-1.5">
                <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
                <span>Favorite Routes</span>
              </h2>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Permanently saved routes — never overwritten by History rotation.
              </p>
            </div>
            <span
              aria-label={`Favorites count ${favorites.length} of ${MAX_FAVORITE_ROUTES}`}
              className={`px-2 py-1 rounded-lg border font-mono text-xs font-semibold shrink-0 ${
                isFavoritesFull
                  ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                  : 'bg-slate-950 border-slate-700 text-slate-200'
              }`}
            >
              {favorites.length} / {MAX_FAVORITE_ROUTES}
            </span>
          </div>

          {isFavoritesFull && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 px-3 py-2 text-[11px] text-amber-200">
              All {MAX_FAVORITE_ROUTES} favorite slots are in use. Remove a favorite below before
              saving a new one.
            </div>
          )}

          {favorites.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-700/80 bg-slate-950/50 p-5 text-center space-y-1.5">
              <Star className="w-6 h-6 text-slate-500 mx-auto" />
              <p className="text-xs font-medium text-slate-300">No favorite routes yet</p>
              <p className="text-[11px] text-slate-500">
                Tap the star icon on your active route or any History route to pin up to{' '}
                {MAX_FAVORITE_ROUTES} favorites permanently.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {favorites.map((fav) => {
                const isActive = activeFavoriteId === fav.id;
                const isRenaming = renamingId === fav.id;
                return (
                  <div
                    key={fav.id}
                    className={`rounded-xl border transition overflow-hidden ${
                      isActive
                        ? 'bg-amber-500/10 border-amber-400/60 shadow-sm shadow-amber-950/40'
                        : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    {isRenaming ? (
                      <div className="p-3 space-y-2">
                        <label className="text-[11px] font-medium text-slate-300 block">
                          Rename Favorite
                        </label>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                commitRename(fav.id);
                              } else if (e.key === 'Escape') {
                                e.preventDefault();
                                cancelRename();
                              }
                            }}
                            maxLength={120}
                            aria-label={`Rename favorite ${fav.name}`}
                            autoFocus
                            className="flex-1 min-w-0 rounded-lg bg-slate-900 border border-amber-400/60 px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => commitRename(fav.id)}
                            aria-label="Save favorite name"
                            className="p-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 transition shrink-0"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={cancelRename}
                            aria-label="Cancel rename"
                            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition shrink-0"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onLoadFavorite(fav)}
                        className="w-full p-3 text-left hover:bg-slate-800/30 transition space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-100 truncate">
                            {fav.name}
                          </span>
                          {isActive && (
                            <span className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-200 border border-amber-400/40 shrink-0">
                              Loaded
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-300">
                          <span className="font-semibold text-sky-300">
                            {fav.distKm.toFixed(1)} km
                          </span>
                          <span className="text-emerald-300">↑ {fav.ascentM} m</span>
                          {(fav.activityMode ?? 'cycling') === 'running' ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-medium">
                              <Footprints className="w-3 h-3" />
                              Run
                            </span>
                          ) : (
                            <span className="capitalize text-slate-400">
                              {fav.bikeType.replace('_', ' ')}
                            </span>
                          )}
                          <span className="capitalize text-slate-400">{fav.elevationPref}</span>
                          <span className="text-slate-400">{fav.waypoints.length} pts</span>
                        </div>
                        <div className="text-[10px] text-slate-500">
                          Saved {new Date(fav.savedAt).toLocaleString()}
                        </div>
                      </button>
                    )}

                    {/* Action Bar (Touch-friendly) */}
                    {!isRenaming && (
                      <div className="grid grid-cols-3 border-t border-slate-800/80 divide-x divide-slate-800/80 text-[11px]">
                        <button
                          type="button"
                          onClick={() => onExportFavorite(fav)}
                          aria-label={`Export or share ${fav.name}`}
                          className="py-2 px-2 flex items-center justify-center gap-1.5 text-sky-300 hover:bg-sky-500/10 transition font-medium"
                        >
                          <Download className="w-3.5 h-3.5 shrink-0" />
                          <span>Share / Export</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => startRename(fav)}
                          aria-label={`Rename ${fav.name}`}
                          className="py-2 px-2 flex items-center justify-center gap-1.5 text-slate-300 hover:text-amber-200 hover:bg-slate-800/60 transition font-medium"
                        >
                          <Pencil className="w-3.5 h-3.5 shrink-0" />
                          <span>Rename</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteFavorite(fav.id)}
                          aria-label={`Remove favorite ${fav.name}`}
                          className="py-2 px-2 flex items-center justify-center gap-1.5 text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 transition font-medium"
                        >
                          <Trash2 className="w-3.5 h-3.5 shrink-0" />
                          <span>Remove</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* HISTORY VIEW */}
      {activeSubTab === 'history' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-1.5">
                <History className="w-4 h-4 text-sky-400" />
                <span>Recent History (Last {MAX_HISTORY_ITEMS})</span>
              </h2>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Automatically saved after generation or editing. Clearing History keeps your
                Favorites safe.
              </p>
            </div>
            {history.length > 0 && (
              <button
                type="button"
                onClick={onClearHistory}
                className="px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-slate-700 text-slate-300 hover:text-rose-300 hover:border-rose-500/40 hover:bg-rose-500/10 transition shrink-0"
              >
                Clear All
              </button>
            )}
          </div>

          {history.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-700/80 bg-slate-950/50 p-5 text-center space-y-1.5">
              <History className="w-6 h-6 text-slate-500 mx-auto" />
              <p className="text-xs font-medium text-slate-300">No recent routes yet</p>
              <p className="text-[11px] text-slate-500">
                Generate a route to save it here automatically. Up to {MAX_HISTORY_ITEMS} recent
                routes are kept.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {history.map((entry) => {
                const isActive = activeHistoryId === entry.id;
                const fp = computeRouteFingerprintForHistoryEntry(entry);
                const isFavorited = favoriteFingerprints.has(fp);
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
                      onClick={() => onLoadHistory(entry)}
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
                        {(entry.activityMode ?? 'cycling') === 'running' ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-medium">
                            <Footprints className="w-3 h-3" />
                            Run
                          </span>
                        ) : (
                          <span className="capitalize text-slate-400">
                            {entry.bikeType.replace('_', ' ')}
                          </span>
                        )}
                        <span className="capitalize text-slate-400">{entry.elevationPref}</span>
                        <span className="text-slate-400">{entry.waypoints.length} pts</span>
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {new Date(entry.createdAt).toLocaleString()}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleHistoryFavorite(entry)}
                      aria-pressed={isFavorited}
                      aria-label={
                        isFavorited
                          ? `Remove ${entry.name} from favorites`
                          : `Add ${entry.name} to favorites`
                      }
                      title={isFavorited ? 'Remove from favorites' : 'Save to favorites'}
                      className={`px-3 flex items-center justify-center border-l border-slate-800/80 transition shrink-0 ${
                        isFavorited
                          ? 'text-amber-400 bg-amber-500/10 hover:bg-amber-500/20'
                          : 'text-slate-400 hover:text-amber-300 hover:bg-amber-500/10'
                      }`}
                    >
                      <Star className={`w-4 h-4 ${isFavorited ? 'fill-amber-400' : ''}`} />
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteHistory(entry.id)}
                      aria-label={`Delete ${entry.name}`}
                      title="Delete from history"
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
      )}
    </div>
  );
};
