import { Capacitor, registerPlugin } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { ActivityMode } from '../types';

export type ExportSportType = 'Biking' | 'Running';

export function getExportSportType(activityMode: ActivityMode = 'cycling'): ExportSportType {
  return activityMode === 'running' ? 'Running' : 'Biking';
}

export { buildGpx, buildTcx } from './router';

export interface NativeRouteExportPlugin {
  saveToDownloads(options: {
    filename: string;
    content: string;
    mimeType: string;
  }): Promise<{ uri: string; filename: string; folder: string }>;
  shareFile(options: {
    filename: string;
    content: string;
    mimeType: string;
    dialogTitle?: string;
  }): Promise<{ uri: string; filename: string }>;
  openFile(options: {
    filename: string;
    content: string;
    mimeType: string;
    dialogTitle?: string;
  }): Promise<{ uri: string; filename: string }>;
}

const NativeRouteExport = registerPlugin<NativeRouteExportPlugin>('RouteExport');

export interface ExportResult {
  kind: 'saved' | 'shared' | 'opened' | 'cancelled';
  message: string;
}

export async function saveRouteFile(
  content: string,
  filename: string,
  mimeType: string
): Promise<ExportResult> {
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await NativeRouteExport.saveToDownloads({
        filename,
        content,
        mimeType,
      });
      return {
        kind: 'saved',
        message: `Saved ${res.filename || filename} to ${res.folder || 'Downloads'}!`,
      };
    } catch {
      // Fallback to Capacitor Documents directory if MediaStore fails on older OEM ROMs
      await Filesystem.writeFile({
        path: filename,
        data: content,
        directory: Directory.Documents,
        encoding: Encoding.UTF8,
      });
      return {
        kind: 'saved',
        message: `Saved ${filename} to Documents!`,
      };
    }
  }

  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  return {
    kind: 'saved',
    message: `Downloaded ${filename}!`,
  };
}

export async function shareRouteFile(
  content: string,
  filename: string,
  mimeType: string,
  dialogTitle: string
): Promise<ExportResult> {
  if (Capacitor.isNativePlatform()) {
    try {
      await NativeRouteExport.shareFile({
        filename,
        content,
        mimeType,
        dialogTitle,
      });
      return {
        kind: 'shared',
        message: `Opened share sheet for ${filename} (file-only attachment).`,
      };
    } catch (nativeErr: any) {
      // Fallback to file-only Capacitor Share (NEVER pass `text` alongside `files`, or WhatsApp drops the file!)
      const msg = String(nativeErr?.message || nativeErr || '').toLowerCase();
      if (msg.includes('cancel') || msg.includes('abort')) {
        return { kind: 'cancelled', message: 'Share cancelled.' };
      }
      const { uri } = await Filesystem.writeFile({
        path: filename,
        data: content,
        directory: Directory.Cache,
        encoding: Encoding.UTF8,
      });
      await Share.share({
        title: dialogTitle,
        files: [uri],
        dialogTitle,
      });
      return {
        kind: 'shared',
        message: `Shared ${filename} successfully!`,
      };
    }
  }

  const file = new File([content], filename, { type: mimeType });
  if (navigator.share && navigator.canShare?.({ files: [file] })) {
    try {
      // Omit `text` when sharing a GPX/TCX file so mobile share targets attach the real file instead of text
      await navigator.share({
        title: dialogTitle,
        files: [file],
      });
      return {
        kind: 'shared',
        message: `Shared ${filename} successfully!`,
      };
    } catch (e: any) {
      if (e?.name === 'AbortError') {
        return { kind: 'cancelled', message: 'Share cancelled.' };
      }
    }
  }

  await saveRouteFile(content, filename, mimeType);
  return {
    kind: 'saved',
    message: `Direct file sharing unavailable here; downloaded ${filename} instead.`,
  };
}

export async function openRouteFileInApp(
  content: string,
  filename: string,
  mimeType: string,
  dialogTitle: string
): Promise<ExportResult> {
  if (Capacitor.isNativePlatform()) {
    await NativeRouteExport.openFile({
      filename,
      content,
      mimeType,
      dialogTitle,
    });
    return {
      kind: 'opened',
      message: `Opened ${filename} in external app.`,
    };
  }
  return saveRouteFile(content, filename, mimeType);
}
