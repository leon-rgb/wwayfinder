import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AddWaypointSearch } from './AddWaypointSearch';
import { searchAddress } from '../services/geocoder';

vi.mock('../services/geocoder', () => ({
  searchAddress: vi.fn(),
}));

describe('AddWaypointSearch', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('searches with location bias, renders matching spots, and resets after selection', async () => {
    const mockedSearch = vi.mocked(searchAddress);
    mockedSearch.mockResolvedValue([
      { lat: 48.787, lon: 9.084, label: 'Schloss Solitude, Stuttgart, Germany' },
      { lat: 48.789, lon: 9.09, label: 'Solitudeallee, Gerlingen, Germany' },
    ]);

    const onSelectPlace = vi.fn();
    const near = { lat: 48.86, lon: 9.18 };
    render(<AddWaypointSearch near={near} onSelectPlace={onSelectPlace} />);

    const input = screen.getByLabelText(/search waypoint by address or spot/i) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Schloss Solitude' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => {
      expect(mockedSearch).toHaveBeenCalledWith('Schloss Solitude', near);
      expect(screen.getByText('Schloss Solitude, Stuttgart, Germany')).toBeTruthy();
    });

    fireEvent.click(screen.getByText('Schloss Solitude, Stuttgart, Germany'));
    expect(onSelectPlace).toHaveBeenCalledWith({
      lat: 48.787,
      lon: 9.084,
      label: 'Schloss Solitude, Stuttgart, Germany',
    });
    expect(input.value).toBe('');
    expect(screen.queryByText('Solitudeallee, Gerlingen, Germany')).toBeNull();
  });

  it('shows a helpful hint when no spots match the query', async () => {
    const mockedSearch = vi.mocked(searchAddress);
    mockedSearch.mockResolvedValue([]);

    render(<AddWaypointSearch onSelectPlace={vi.fn()} />);
    const input = screen.getByLabelText(/search waypoint by address or spot/i);
    fireEvent.change(input, { target: { value: 'Nowhere Place XYZ' } });
    fireEvent.click(screen.getByRole('button', { name: /search waypoint/i }));

    await waitFor(() => {
      expect(screen.getByText(/No matching spots found/i)).toBeTruthy();
    });
  });
});
