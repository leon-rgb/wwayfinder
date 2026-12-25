import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_APP_SETTINGS,
  loadAppSettings,
  resetAppSettings,
  saveAppSettings,
  SETTINGS_STORAGE_KEY,
} from './settings';

describe('settings service', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('returns factory defaults when storage is empty or corrupted', () => {
    expect(loadAppSettings()).toEqual(DEFAULT_APP_SETTINGS);
    expect(DEFAULT_APP_SETTINGS.photosEnabled).toBe(true);
    expect(DEFAULT_APP_SETTINGS.defaultAvoidCities).toBe(true);
    expect(DEFAULT_APP_SETTINGS.defaultAvoidFerries).toBe(true);

    window.localStorage.setItem(SETTINGS_STORAGE_KEY, '{broken-json');
    expect(loadAppSettings()).toEqual(DEFAULT_APP_SETTINGS);
  });

  it('persists custom settings including disabling photos and custom routing defaults', () => {
    const saved = saveAppSettings({
      ...DEFAULT_APP_SETTINGS,
      photosEnabled: false,
      defaultTargetDistKm: 75,
      defaultBikeType: 'gravel',
      defaultElevationPref: 'hilly',
      defaultAvoidCities: false,
      defaultAvoidFerries: false,
      defaultWindAware: false,
    });

    expect(saved.photosEnabled).toBe(false);
    expect(saved.defaultTargetDistKm).toBe(75);
    expect(saved.defaultBikeType).toBe('gravel');
    expect(saved.defaultAvoidCities).toBe(false);
    expect(saved.defaultAvoidFerries).toBe(false);

    const reloaded = loadAppSettings();
    expect(reloaded).toEqual(saved);
  });

  it('clamps and sanitizes out-of-range or invalid persisted fields and defaults legacy missing defaultAvoidFerries to true', () => {
    window.localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({
        photosEnabled: false,
        defaultTargetDistKm: 999,
        defaultBikeType: 'hoverboard',
        defaultElevationPref: 'vertical',
        defaultAvoidCities: 'yes',
      })
    );
    const loaded = loadAppSettings();
    expect(loaded.photosEnabled).toBe(false);
    expect(loaded.defaultTargetDistKm).toBe(120);
    expect(loaded.defaultBikeType).toBe('race');
    expect(loaded.defaultElevationPref).toBe('rolling');
    expect(loaded.defaultAvoidCities).toBe(true);
    expect(loaded.defaultAvoidFerries).toBe(true);
    expect(loaded.activityMode).toBe('cycling');
    expect(loaded.defaultRunningTargetDistKm).toBe(10);

    const savedRun = saveAppSettings({
      ...DEFAULT_APP_SETTINGS,
      activityMode: 'running',
      defaultRunningTargetDistKm: 3,
    });
    expect(savedRun.activityMode).toBe('running');
    expect(savedRun.defaultRunningTargetDistKm).toBe(5);
    expect(
      saveAppSettings({ ...DEFAULT_APP_SETTINGS, defaultRunningTargetDistKm: 99 })
        .defaultRunningTargetDistKm
    ).toBe(50);
  });

  it('restores factory defaults via resetAppSettings', () => {
    saveAppSettings({ ...DEFAULT_APP_SETTINGS, photosEnabled: false, defaultTargetDistKm: 90 });
    const reset = resetAppSettings();
    expect(reset).toEqual(DEFAULT_APP_SETTINGS);
    expect(loadAppSettings()).toEqual(DEFAULT_APP_SETTINGS);
  });
});
