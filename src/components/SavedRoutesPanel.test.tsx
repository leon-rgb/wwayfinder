import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RouteHistoryEntry } from '../services/history';
import {
  computeRouteFingerprint,
  MAX_FAVORITE_ROUTES,
  type FavoriteRouteEntry,
} from '../services/favorites';
import { SavedRoutesPanel } from './SavedRoutesPanel';

function makeFavorite(id: string, name: string, seed = 1): FavoriteRouteEntry {
  const coords: [number, number, number][] = [
    [9.18 + seed * 0.01, 48.86 + seed * 0.01, 290],
    [9.19 + seed * 0.01, 48.87 + seed * 0.01, 340],
  ];
  const waypoints = [
    { id: 'wp-start', lat: coords[0][1], lon: coords[0][0], label: `Start ${seed}` },
    { id: 'wp-end', lat: coords[1][1], lon: coords[1][0], label: `End ${seed}` },
  ];
  return {
    id,
    savedAt: '2026-06-01T10:00:00.000Z',
    updatedAt: '2026-06-01T10:00:00.000Z',
    name,
    mode: 'roundtrip',
    bikeType: 'race',
    elevationPref: 'hilly',
    distKm: 42.5,
    ascentM: 520,
    descentM: 515,
    estMinutes: 110,
    surfaces: { asphalt: 42500, paved: 0, gravel: 0, unpaved: 0, cobbles: 0, other: 0 },
    waypoints,
    poisNearby: [],
    coords,
    coordSurfaces: ['asphalt', 'asphalt'],
    cumDistKm: [0, 42.5],
    fingerprint: computeRouteFingerprint({
      mode: 'roundtrip',
      bikeType: 'race',
      elevationPref: 'hilly',
      distKm: 42.5,
      ascentM: 520,
      waypoints,
      coords,
    }),
  };
}

function makeHistoryEntry(id: string, name: string, seed = 1): RouteHistoryEntry {
  const coords: [number, number, number][] = [
    [9.18 + seed * 0.01, 48.86 + seed * 0.01, 290],
    [9.19 + seed * 0.01, 48.87 + seed * 0.01, 340],
  ];
  return {
    id,
    createdAt: '2026-06-02T12:00:00.000Z',
    name,
    mode: 'roundtrip',
    bikeType: 'race',
    elevationPref: 'hilly',
    distKm: 42.5,
    ascentM: 520,
    descentM: 515,
    estMinutes: 110,
    surfaces: { asphalt: 42500, paved: 0, gravel: 0, unpaved: 0, cobbles: 0, other: 0 },
    waypoints: [
      { id: 'wp-start', lat: coords[0][1], lon: coords[0][0], label: `Start ${seed}` },
      { id: 'wp-end', lat: coords[1][1], lon: coords[1][0], label: `End ${seed}` },
    ],
    poisNearby: [],
    coords,
    coordSurfaces: ['asphalt', 'asphalt'],
    cumDistKm: [0, 42.5],
  };
}

describe('SavedRoutesPanel', () => {
  afterEach(() => {
    cleanup();
  });

  it('displays the X / 20 counter and supports loading, exporting, inline renaming, and removing favorites', () => {
    const fav = makeFavorite('fav-1', 'Solitude Classic', 1);
    const onLoadFavorite = vi.fn();
    const onExportFavorite = vi.fn();
    const onRenameFavorite = vi.fn();
    const onDeleteFavorite = vi.fn();

    render(
      <SavedRoutesPanel
        activeSubTab="favorites"
        onChangeSubTab={vi.fn()}
        favorites={[fav]}
        history={[]}
        activeFavoriteId="fav-1"
        activeHistoryId={null}
        notice={null}
        onDismissNotice={vi.fn()}
        onLoadFavorite={onLoadFavorite}
        onExportFavorite={onExportFavorite}
        onRenameFavorite={onRenameFavorite}
        onDeleteFavorite={onDeleteFavorite}
        onLoadHistory={vi.fn()}
        onToggleHistoryFavorite={vi.fn()}
        onDeleteHistory={vi.fn()}
        onClearHistory={vi.fn()}
      />
    );

    expect(screen.getByLabelText(`Favorites count 1 of ${MAX_FAVORITE_ROUTES}`).textContent).toBe(
      `1 / ${MAX_FAVORITE_ROUTES}`
    );
    expect(screen.getByText('Loaded')).toBeTruthy();

    // Load favorite
    fireEvent.click(screen.getByText('Solitude Classic'));
    expect(onLoadFavorite).toHaveBeenCalledWith(fav);

    // Export / Share favorite
    fireEvent.click(screen.getByRole('button', { name: /export or share solitude classic/i }));
    expect(onExportFavorite).toHaveBeenCalledWith(fav);

    // Inline Rename
    fireEvent.click(screen.getByRole('button', { name: /^rename solitude classic$/i }));
    const input = screen.getByLabelText(/rename favorite solitude classic/i) as HTMLInputElement;
    expect(input.value).toBe('Solitude Classic');
    fireEvent.change(input, { target: { value: 'TourDeWW Evening Loop' } });
    fireEvent.click(screen.getByRole('button', { name: /save favorite name/i }));
    expect(onRenameFavorite).toHaveBeenCalledWith('fav-1', 'TourDeWW Evening Loop');

    // Remove favorite
    fireEvent.click(screen.getByRole('button', { name: /remove favorite solitude classic/i }));
    expect(onDeleteFavorite).toHaveBeenCalledWith('fav-1');
  });

  it('shows full limit banner at 20 / 20 and Manage Favorites CTA when warning is triggered on History tab', () => {
    const twentyFavs = Array.from({ length: MAX_FAVORITE_ROUTES }, (_, idx) =>
      makeFavorite(`fav-${idx + 1}`, `Route ${idx + 1}`, idx + 1)
    );
    const onChangeSubTab = vi.fn();

    const { rerender } = render(
      <SavedRoutesPanel
        activeSubTab="favorites"
        onChangeSubTab={onChangeSubTab}
        favorites={twentyFavs}
        history={[]}
        activeFavoriteId={null}
        activeHistoryId={null}
        notice={null}
        onDismissNotice={vi.fn()}
        onLoadFavorite={vi.fn()}
        onExportFavorite={vi.fn()}
        onRenameFavorite={vi.fn()}
        onDeleteFavorite={vi.fn()}
        onLoadHistory={vi.fn()}
        onToggleHistoryFavorite={vi.fn()}
        onDeleteHistory={vi.fn()}
        onClearHistory={vi.fn()}
      />
    );

    expect(screen.getByLabelText('Favorites count 20 of 20').textContent).toBe('20 / 20');
    expect(screen.getByText(/All 20 favorite slots are in use/i)).toBeTruthy();

    rerender(
      <SavedRoutesPanel
        activeSubTab="history"
        onChangeSubTab={onChangeSubTab}
        favorites={twentyFavs}
        history={[makeHistoryEntry('hist-21', 'Route 21', 21)]}
        activeFavoriteId={null}
        activeHistoryId={null}
        notice={{
          kind: 'warning',
          message: 'Favorites limit reached (20 / 20). Remove an existing favorite first.',
          showManageAction: true,
        }}
        onDismissNotice={vi.fn()}
        onLoadFavorite={vi.fn()}
        onExportFavorite={vi.fn()}
        onRenameFavorite={vi.fn()}
        onDeleteFavorite={vi.fn()}
        onLoadHistory={vi.fn()}
        onToggleHistoryFavorite={vi.fn()}
        onDeleteHistory={vi.fn()}
        onClearHistory={vi.fn()}
      />
    );

    expect(screen.getByRole('alert').textContent).toContain('20 / 20');
    fireEvent.click(screen.getByRole('button', { name: /manage favorites/i }));
    expect(onChangeSubTab).toHaveBeenCalledWith('favorites');
  });

  it('allows toggling favorites directly from History entries with accurate pressed state', () => {
    const fav1 = makeFavorite('fav-1', 'Pinned Ride', 1);
    const histPinned = makeHistoryEntry('hist-1', 'Pinned Ride', 1);
    const histUnpinned = makeHistoryEntry('hist-2', 'Other Ride', 2);
    const onToggleHistoryFavorite = vi.fn();

    render(
      <SavedRoutesPanel
        activeSubTab="history"
        onChangeSubTab={vi.fn()}
        favorites={[fav1]}
        history={[histPinned, histUnpinned]}
        activeFavoriteId={null}
        activeHistoryId={null}
        notice={null}
        onDismissNotice={vi.fn()}
        onLoadFavorite={vi.fn()}
        onExportFavorite={vi.fn()}
        onRenameFavorite={vi.fn()}
        onDeleteFavorite={vi.fn()}
        onLoadHistory={vi.fn()}
        onToggleHistoryFavorite={onToggleHistoryFavorite}
        onDeleteHistory={vi.fn()}
        onClearHistory={vi.fn()}
      />
    );

    const removeBtn = screen.getByRole('button', { name: /remove pinned ride from favorites/i });
    expect(removeBtn.getAttribute('aria-pressed')).toBe('true');

    const addBtn = screen.getByRole('button', { name: /add other ride to favorites/i });
    expect(addBtn.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(addBtn);
    expect(onToggleHistoryFavorite).toHaveBeenCalledWith(histUnpinned);
  });
});
