import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SettingsModal } from './SettingsModal';
import { DEFAULT_APP_SETTINGS } from '../services/settings';

describe('SettingsModal', () => {
  afterEach(() => {
    cleanup();
  });

  it('toggles global route photos setting and default avoid-cities setting', () => {
    const onUpdateSettings = vi.fn();
    render(
      <SettingsModal
        settings={DEFAULT_APP_SETTINGS}
        onUpdateSettings={onUpdateSettings}
        onApplyDefaultsToPlanner={vi.fn()}
        onResetFactoryDefaults={vi.fn()}
        onClose={vi.fn()}
      />
    );

    const photosCheckbox = screen.getByLabelText(/Show route spot photos/i) as HTMLInputElement;
    expect(photosCheckbox.checked).toBe(true);
    fireEvent.click(photosCheckbox);
    expect(onUpdateSettings).toHaveBeenCalledWith(
      expect.objectContaining({ photosEnabled: false })
    );

    const avoidCitiesCheckbox = screen.getByLabelText(/Avoid cities by default/i) as HTMLInputElement;
    expect(avoidCitiesCheckbox.checked).toBe(true);
    fireEvent.click(avoidCitiesCheckbox);
    expect(onUpdateSettings).toHaveBeenCalledWith(
      expect.objectContaining({ defaultAvoidCities: false })
    );

    const avoidFerriesCheckbox = screen.getByLabelText(/Avoid ferries by default/i) as HTMLInputElement;
    expect(avoidFerriesCheckbox.checked).toBe(true);
    fireEvent.click(avoidFerriesCheckbox);
    expect(onUpdateSettings).toHaveBeenCalledWith(
      expect.objectContaining({ defaultAvoidFerries: false })
    );
  });

  it('triggers Apply to Current Plan and Factory Defaults callbacks', () => {
    const onApply = vi.fn();
    const onReset = vi.fn();
    render(
      <SettingsModal
        settings={DEFAULT_APP_SETTINGS}
        onUpdateSettings={vi.fn()}
        onApplyDefaultsToPlanner={onApply}
        onResetFactoryDefaults={onReset}
        onClose={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Factory Defaults/i }));
    expect(onReset).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Apply to Current Plan/i }));
    expect(onApply).toHaveBeenCalledWith(DEFAULT_APP_SETTINGS);
  });
});
