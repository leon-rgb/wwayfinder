import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ImportSharedRouteModal } from './ImportSharedRouteModal';
import { buildShareMessage, type SharedRoutePayload } from '../utils/routeShare';

const sample: SharedRoutePayload = {
  name: 'TourDeWW Sunday Neckar Loop',
  mode: 'roundtrip',
  bikeType: 'race',
  elevationPref: 'flat',
  waypoints: [
    { id: 'wp-start', lat: 48.8612, lon: 9.1855, label: 'Kornwestheim' },
    { id: 'wp-1', lat: 48.9425, lon: 9.2485, label: 'Marbach Bridge', isPoi: true },
    { id: 'wp-end', lat: 48.8612, lon: 9.1855, label: 'Kornwestheim (Finish)' },
  ],
};

describe('ImportSharedRouteModal', () => {
  afterEach(() => {
    cleanup();
  });
  it('decodes a pasted TourDeWW WhatsApp share message and imports the route', () => {
    const onImport = vi.fn();
    const onClose = vi.fn();
    render(<ImportSharedRouteModal onImport={onImport} onClose={onClose} />);

    const loadBtn = screen.getByRole('button', { name: /Load Route on Map/i });
    expect((loadBtn as HTMLButtonElement).disabled).toBe(true);

    const msg = buildShareMessage(sample, { distKm: 42.5, ascentM: 210 });
    const textarea = screen.getByLabelText(/Shared Link or Message/i);
    fireEvent.change(textarea, { target: { value: msg.text } });

    expect(screen.getByText('TourDeWW Sunday Neckar Loop')).toBeTruthy();
    expect(screen.getByText('Marbach Bridge')).toBeTruthy();
    expect((loadBtn as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(loadBtn);
    expect(onImport).toHaveBeenCalledTimes(1);
    expect(onImport.mock.calls[0][0].name).toBe('TourDeWW Sunday Neckar Loop');
    expect(onImport.mock.calls[0][0].waypoints).toHaveLength(3);
  });

  it('shows a clear error message when invalid text is pasted', () => {
    render(<ImportSharedRouteModal onImport={vi.fn()} onClose={vi.fn()} />);

    const textarea = screen.getByLabelText(/Shared Link or Message/i);
    fireEvent.change(textarea, { target: { value: 'random non-route text' } });

    expect(screen.getByText(/No valid WWayfinder share code/i)).toBeTruthy();
    const loadBtn = screen.getByRole('button', { name: /Load Route on Map/i });
    expect((loadBtn as HTMLButtonElement).disabled).toBe(true);
  });
});
