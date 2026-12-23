import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { CompassDirectionPicker } from './CompassDirectionPicker';
import { COMPASS_DIRECTIONS } from '../utils/compassDirection';
import type { WeatherData } from '../types';

const SAMPLE_WEATHER: WeatherData = {
  tempC: 16,
  windKmh: 20,
  windDirDeg: 45,
  windDirLabel: 'NE',
  tailwindDirLabel: 'SW',
  precipMm: 0,
  recentRainMm: 0,
  weatherCode: 0,
  summary: 'Clear',
  advice: 'Breezy',
  isDampOrCold: false,
};

describe('CompassDirectionPicker', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders all 8 directions + Auto center with radiogroup/radio ARIA roles and supports selection & toggle reset', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <CompassDirectionPicker value={null} onChange={onChange} />
    );

    const group = screen.getByRole('radiogroup', { name: /preferred route direction/i });
    expect(group).toBeTruthy();

    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(9); // 8 directions + Auto center

    const autoBtn = screen.getByRole('radio', { name: /auto/i });
    expect(autoBtn.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('compass-status-label').textContent).toBe(
      'Auto (best terrain & wind)'
    );

    // Every one of the 8 compass directions is clickable and returns its ID
    for (const dir of COMPASS_DIRECTIONS) {
      const btn = screen.getByRole('radio', {
        name: new RegExp(`${dir.fullName} \\(${dir.bearingDeg}°\\)`, 'i'),
      });
      fireEvent.click(btn);
      expect(onChange).toHaveBeenLastCalledWith(dir.id);
    }

    // Re-render with NE active: status updates and clicking NE a second time toggles back to Auto (null)
    onChange.mockClear();
    rerender(<CompassDirectionPicker value="NE" onChange={onChange} weather={SAMPLE_WEATHER} />);
    expect(screen.getByTestId('compass-status-label').textContent).toBe('Preferred: NE (45°)');
    const neBtn = screen.getByRole('radio', { name: /north-east \(45°\)/i });
    expect(neBtn.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('compass-wind-marker')).toBeTruthy();
    expect(screen.getByTestId('compass-wind-advisory').textContent).toContain('headwind');

    fireEvent.click(neBtn);
    expect(onChange).toHaveBeenCalledWith(null);

    // Clicking Auto center also resets to null
    onChange.mockClear();
    fireEvent.click(screen.getByRole('radio', { name: /auto/i }));
    expect(onChange).toHaveBeenCalledWith(null);
  });

  it('supports keyboard navigation (ArrowRight, ArrowLeft, Escape -> Auto)', () => {
    const onChange = vi.fn();
    const { rerender } = render(<CompassDirectionPicker value="N" onChange={onChange} />);
    const group = screen.getByRole('radiogroup', { name: /preferred route direction/i });

    fireEvent.keyDown(group, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenLastCalledWith('NE');

    fireEvent.keyDown(group, { key: 'ArrowLeft' });
    expect(onChange).toHaveBeenLastCalledWith('NW');

    rerender(<CompassDirectionPicker value="SE" onChange={onChange} />);
    fireEvent.keyDown(group, { key: 'Escape' });
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it('disables all buttons and displays round-trip hint when disabled (Point-to-Point mode)', () => {
    const onChange = vi.fn();
    render(<CompassDirectionPicker value="E" onChange={onChange} disabled={true} />);

    expect(screen.getByTestId('compass-status-label').textContent).toBe('Only for round-trips');
    const radios = screen.getAllByRole('radio') as HTMLButtonElement[];
    expect(radios.every((b) => b.disabled)).toBe(true);

    fireEvent.click(screen.getByRole('radio', { name: /north \(0°\)/i }));
    expect(onChange).not.toHaveBeenCalled();
  });
});
