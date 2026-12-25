import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  isNative: true,
  nativePlugin: {
    saveToDownloads: vi.fn(),
    shareFile: vi.fn(),
    openFile: vi.fn(),
  },
  writeFile: vi.fn(),
  share: vi.fn(),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => mocks.isNative },
  registerPlugin: vi.fn(() => mocks.nativePlugin),
}));

vi.mock('@capacitor/filesystem', () => ({
  Directory: { Cache: 'CACHE', Documents: 'DOCUMENTS' },
  Encoding: { UTF8: 'utf8' },
  Filesystem: { writeFile: mocks.writeFile },
}));

vi.mock('@capacitor/share', () => ({
  Share: { share: mocks.share },
}));

import { openRouteFileInApp, saveRouteFile, shareRouteFile } from './routeExport';

describe('routeExport', () => {
  beforeEach(() => {
    mocks.isNative = true;
    vi.clearAllMocks();
  });

  it('saves GPX/TCX directly to Android Downloads on native without opening share sheet', async () => {
    mocks.nativePlugin.saveToDownloads.mockResolvedValue({
      uri: 'content://media/external/downloads/42',
      filename: 'Test-Route.gpx',
      folder: 'Downloads',
    });

    const result = await saveRouteFile('<gpx/>', 'Test-Route.gpx', 'application/gpx+xml');

    expect(mocks.nativePlugin.saveToDownloads).toHaveBeenCalledWith({
      filename: 'Test-Route.gpx',
      content: '<gpx/>',
      mimeType: 'application/gpx+xml',
    });
    expect(mocks.share).not.toHaveBeenCalled();
    expect(mocks.nativePlugin.shareFile).not.toHaveBeenCalled();
    expect(result).toEqual({
      kind: 'saved',
      message: 'Saved Test-Route.gpx to Downloads!',
    });
  });

  it('falls back to Documents directory if MediaStore saveToDownloads rejects', async () => {
    mocks.nativePlugin.saveToDownloads.mockRejectedValue(new Error('MediaStore unavailable'));
    mocks.writeFile.mockResolvedValue({ uri: 'file:///Documents/Test-Route.tcx' });

    const result = await saveRouteFile('<tcx/>', 'Test-Route.tcx', 'application/vnd.garmin.tcx+xml');

    expect(mocks.writeFile).toHaveBeenCalledWith({
      path: 'Test-Route.tcx',
      data: '<tcx/>',
      directory: 'DOCUMENTS',
      encoding: 'utf8',
    });
    expect(mocks.share).not.toHaveBeenCalled();
    expect(result).toEqual({
      kind: 'saved',
      message: 'Saved Test-Route.tcx to Documents!',
    });
  });

  it('triggers standard browser blob download on web', async () => {
    mocks.isNative = false;
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:mock-url');
    URL.revokeObjectURL = vi.fn();
    const clickSpy = vi.fn();
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      const el = origCreateElement(tagName);
      if (tagName === 'a') {
        el.click = clickSpy;
      }
      return el;
    });

    try {
      const result = await saveRouteFile('<gpx/>', 'Web-Route.gpx', 'application/gpx+xml');
      expect(mocks.nativePlugin.saveToDownloads).not.toHaveBeenCalled();
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(result).toEqual({
        kind: 'saved',
        message: 'Downloaded Web-Route.gpx!',
      });
    } finally {
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
      vi.restoreAllMocks();
    }
  });

  it('uses native RouteExport.shareFile on Android without falling back to text share', async () => {
    mocks.nativePlugin.shareFile.mockResolvedValue({
      uri: 'content://com.tourdeww.wwayfinder.fileprovider/shared_routes/Route.gpx',
      filename: 'Route.gpx',
    });

    const result = await shareRouteFile('<gpx/>', 'Route.gpx', 'application/gpx+xml', 'Share GPX');

    expect(mocks.nativePlugin.shareFile).toHaveBeenCalledWith({
      filename: 'Route.gpx',
      content: '<gpx/>',
      mimeType: 'application/gpx+xml',
      dialogTitle: 'Share GPX',
    });
    expect(result.kind).toBe('shared');
  });

  it('falls back to file-only Capacitor Share without text if native shareFile rejects', async () => {
    mocks.nativePlugin.shareFile.mockRejectedValue(new Error('Plugin unavailable'));
    mocks.writeFile.mockResolvedValue({ uri: 'file:///cache/Route.gpx' });
    mocks.share.mockResolvedValue(undefined);

    const result = await shareRouteFile('<gpx/>', 'Route.gpx', 'application/gpx+xml', 'Share GPX');

    expect(mocks.share).toHaveBeenCalledTimes(1);
    const shareOptions = mocks.share.mock.calls[0][0];
    expect(shareOptions).toEqual({
      title: 'Share GPX',
      files: ['file:///cache/Route.gpx'],
      dialogTitle: 'Share GPX',
    });
    expect(shareOptions).not.toHaveProperty('text');
    expect(result.kind).toBe('shared');
  });

  it('shares a File via navigator.share on web without text property', async () => {
    mocks.isNative = false;
    const navShare = vi.fn().mockResolvedValue(undefined);
    const navCanShare = vi.fn().mockReturnValue(true);
    Object.defineProperty(navigator, 'share', { configurable: true, value: navShare });
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: navCanShare });

    const result = await shareRouteFile('<gpx/>', 'Web.gpx', 'application/gpx+xml', 'Share GPX');

    expect(navShare).toHaveBeenCalledTimes(1);
    const arg = navShare.mock.calls[0][0];
    expect(arg).not.toHaveProperty('text');
    expect(arg.files).toHaveLength(1);
    expect(arg.files[0]).toBeInstanceOf(File);
    expect(arg.files[0].name).toBe('Web.gpx');
    expect(result.kind).toBe('shared');
  });

  it('opens GPX/TCX directly via native RouteExport.openFile on Android', async () => {
    mocks.nativePlugin.openFile.mockResolvedValue({
      uri: 'content://com.tourdeww.wwayfinder.fileprovider/shared_routes/Ride.gpx',
      filename: 'Ride.gpx',
    });

    const result = await openRouteFileInApp('<gpx/>', 'Ride.gpx', 'application/gpx+xml', 'Open Ride.gpx');

    expect(mocks.nativePlugin.openFile).toHaveBeenCalledWith({
      filename: 'Ride.gpx',
      content: '<gpx/>',
      mimeType: 'application/gpx+xml',
      dialogTitle: 'Open Ride.gpx',
    });
    expect(result).toEqual({
      kind: 'opened',
      message: 'Opened Ride.gpx in external app.',
    });
  });

  it('exports Running vs Biking sport types in GPX and TCX files', async () => {
    const { buildGpx, buildTcx, getExportSportType } = await import('./routeExport');
    const coords: [number, number, number][] = [
      [9.185, 48.861, 290],
      [9.195, 48.871, 305],
    ];
    const cum = [0, 1.5];

    expect(getExportSportType('cycling')).toBe('Biking');
    expect(getExportSportType('running')).toBe('Running');

    const runGpx = buildGpx(coords, 'Park Run', 'running');
    expect(runGpx).toContain('<type>Running</type>');
    const runTcx = buildTcx(coords, cum, 'Park Run', 'running');
    expect(runTcx).toContain('<Course Sport="Running">');

    const bikeGpx = buildGpx(coords, 'Club Ride', 'cycling');
    expect(bikeGpx).toContain('<type>Biking</type>');
    const bikeTcx = buildTcx(coords, cum, 'Club Ride', 'cycling');
    expect(bikeTcx).toContain('<Course Sport="Biking">');
  });
});
