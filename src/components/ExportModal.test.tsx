import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ExportModal } from './ExportModal';
import type { GeneratedRoute } from '../types';

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false },
}));

vi.mock('@capacitor/filesystem', () => ({
  Directory: { Cache: 'CACHE' },
  Encoding: { UTF8: 'utf8' },
  Filesystem: { writeFile: vi.fn() },
}));

vi.mock('@capacitor/share', () => ({
  Share: { share: vi.fn() },
}));

function makeRoute(): GeneratedRoute {
  return {
    coords: [
      [9.185, 48.861, 290],
      [9.084, 48.787, 494],
      [9.185, 48.861, 290],
    ],
    coordSurfaces: ['asphalt', 'asphalt', 'asphalt'],
    cumDistKm: [0, 18.5, 39.9],
    distKm: 39.9,
    ascentM: 458,
    descentM: 458,
    estMinutes: 112,
    surfaces: { asphalt: 39900, paved: 0, gravel: 0, unpaved: 0, cobbles: 0, other: 0 },
    gpx: '<gpx/>',
    tcx: '<tcx/>',
    waypoints: [
      { id: 'wp-start', lat: 48.861, lon: 9.185, label: 'Kornwestheim' },
      { id: 'wp-end', lat: 48.861, lon: 9.185, label: 'Kornwestheim (Finish)' },
    ],
    poisNearby: [],
  };
}

describe('ExportModal', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('displays editable route name with live GPX filename preview and Auto reset', () => {
    const onChangeRouteName = vi.fn();
    const onResetRouteName = vi.fn();
    const suggested = 'Kornwestheim – Schloss Solitude Loop · 39.9 km · ↑458m';

    const { rerender } = render(
      <ExportModal
        route={makeRoute()}
        routeName={suggested}
        suggestedName={suggested}
        onChangeRouteName={onChangeRouteName}
        onResetRouteName={onResetRouteName}
        onClose={vi.fn()}
      />
    );

    const input = screen.getByLabelText(/route and export name/i) as HTMLInputElement;
    expect(input.value).toBe(suggested);
    expect(
      screen.getByText(/Export file: Kornwestheim-Schloss-Solitude-Loop-39\.9-km-458m\.gpx/i)
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: /auto/i })).toBeNull();

    fireEvent.change(input, { target: { value: 'TourDeWW Feierabend Bärensee' } });
    expect(onChangeRouteName).toHaveBeenCalledWith('TourDeWW Feierabend Bärensee');

    rerender(
      <ExportModal
        route={makeRoute()}
        routeName="TourDeWW Feierabend Bärensee"
        suggestedName={suggested}
        onChangeRouteName={onChangeRouteName}
        onResetRouteName={onResetRouteName}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByText(/Export file: TourDeWW-Feierabend-Baerensee\.gpx/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /auto/i }));
    expect(onResetRouteName).toHaveBeenCalledTimes(1);
  });

  it('embeds the current route name inside downloaded GPX XML and uses the slugified filename', async () => {
    let capturedBlob: Blob | null = null;
    const createObjSpy = vi
      .spyOn(URL, 'createObjectURL')
      .mockImplementation((blob: Blob | MediaSource) => {
        capturedBlob = blob as Blob;
        return 'blob:mock-gpx';
      });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const origCreate = document.createElement.bind(document);
    let downloadAttr = '';
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      const el = origCreate(tag);
      if (tag === 'a') {
        Object.defineProperty(el, 'click', {
          value: () => {
            downloadAttr = (el as HTMLAnchorElement).download;
          },
        });
      }
      return el;
    });

    render(
      <ExportModal
        route={makeRoute()}
        routeName="Kornwestheim – Bärensee 40km"
        suggestedName="Kornwestheim – Schloss Solitude Loop · 39.9 km · ↑458m"
        onChangeRouteName={vi.fn()}
        onResetRouteName={vi.fn()}
        onClose={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /download \.gpx/i }));
    expect(createObjSpy).toHaveBeenCalledTimes(1);
    expect(downloadAttr).toBe('Kornwestheim-Baerensee-40km.gpx');
    expect(capturedBlob).not.toBeNull();
    const xmlText = await new Response(capturedBlob!).text();
    expect(xmlText).toContain('<name>Kornwestheim – Bärensee 40km</name>');
  });
});
