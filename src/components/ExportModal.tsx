import React from 'react';
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Link2,
  Pencil,
  RotateCcw,
  Share2,
  Smartphone,
  X,
} from 'lucide-react';
import type { BikeType, ElevationPreference, GeneratedRoute, RouteMode } from '../types';
import { buildGpx, buildTcx } from '../services/router';
import { buildExportFilename } from '../utils/routeName';
import { buildShareMessage } from '../utils/routeShare';

interface ExportModalProps {
  route: GeneratedRoute;
  routeName: string;
  suggestedName: string;
  mode?: RouteMode;
  bikeType?: BikeType;
  elevationPref?: ElevationPreference;
  onChangeRouteName: (name: string) => void;
  onResetRouteName: () => void;
  onClose: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  route,
  routeName,
  suggestedName,
  mode = 'roundtrip',
  bikeType = 'race',
  elevationPref = 'rolling',
  onChangeRouteName,
  onResetRouteName,
  onClose,
}) => {
  const [shareMsg, setShareMsg] = React.useState<string | null>(null);
  const [copiedCode, setCopiedCode] = React.useState(false);

  const effectiveName = routeName.trim() || suggestedName || 'WWayfinder Ride';
  const gpxFilename = buildExportFilename(effectiveName, 'gpx');
  const tcxFilename = buildExportFilename(effectiveName, 'tcx');
  const showAutoReset =
    Boolean(suggestedName) && routeName.trim() !== suggestedName.trim();

  const shareNativeFile = async (
    content: string,
    filename: string,
    title: string,
    text: string
  ) => {
    try {
      const { uri } = await Filesystem.writeFile({
        path: filename,
        data: content,
        directory: Directory.Cache,
        encoding: Encoding.UTF8,
      });
      await Share.share({
        title,
        text,
        files: [uri],
        dialogTitle: title,
      });
      setShareMsg(`Shared ${filename} successfully!`);
    } catch (e: any) {
      const msg = String(e?.message || e || '').toLowerCase();
      if (msg.includes('cancel') || msg.includes('abort')) {
        setShareMsg('Share cancelled.');
      } else {
        setShareMsg('Could not open Android share sheet. Please try again.');
      }
    }
  };

  const downloadFile = async (content: string, filename: string, mime: string) => {
    if (Capacitor.isNativePlatform()) {
      await shareNativeFile(
        content,
        filename,
        effectiveName,
        `${effectiveName} (${filename})`
      );
      return;
    }

    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleAndroidShare = async () => {
    const gpxContent = buildGpx(route.coords, effectiveName);
    if (Capacitor.isNativePlatform()) {
      await shareNativeFile(
        gpxContent,
        gpxFilename,
        effectiveName,
        `${effectiveName} · TourDeWW GPX for iGPSPORT / Komoot / Strava`
      );
      return;
    }

    const file = new File([gpxContent], gpxFilename, {
      type: 'application/gpx+xml',
    });
    if (navigator.share && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({
          title: effectiveName,
          text: `${effectiveName} · TourDeWW cycling route GPX`,
          files: [file],
        });
        setShareMsg('Shared GPX successfully!');
      } catch (e: any) {
        if (e?.name !== 'AbortError') {
          setShareMsg('Share cancelled or unsupported—use Download GPX instead.');
        }
      }
    } else {
      await downloadFile(gpxContent, gpxFilename, 'application/gpx+xml');
      setShareMsg('Direct Android Share unavailable on this browser; downloaded GPX instead.');
    }
  };

  const shareBundle = React.useMemo(() => {
    try {
      return buildShareMessage(
        {
          name: effectiveName,
          mode,
          bikeType,
          elevationPref,
          waypoints: route.waypoints,
        },
        { distKm: route.distKm, ascentM: route.ascentM }
      );
    } catch {
      return null;
    }
  }, [effectiveName, mode, bikeType, elevationPref, route.waypoints, route.distKm, route.ascentM]);

  const handleCopyShareLink = async () => {
    if (!shareBundle) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareBundle.text);
        setCopiedCode(true);
        setShareMsg('Copied TourDeWW share message & code!');
        window.setTimeout(() => setCopiedCode(false), 2200);
        return;
      }
    } catch {
      // Fallback below
    }
    setShareMsg('Copy the share code directly from the field above.');
  };

  const handleShareInApp = async () => {
    if (!shareBundle) return;
    if (Capacitor.isNativePlatform()) {
      try {
        await Share.share({
          title: effectiveName,
          text: shareBundle.text,
          dialogTitle: 'Share WWayfinder Route',
        });
        setShareMsg('Shared WWayfinder route link!');
      } catch (e: any) {
        const msg = String(e?.message || e || '').toLowerCase();
        if (msg.includes('cancel') || msg.includes('abort')) {
          setShareMsg('Share cancelled.');
        } else {
          await handleCopyShareLink();
        }
      }
      return;
    }

    if (navigator.share) {
      try {
        await navigator.share({
          title: effectiveName,
          text: shareBundle.text,
        });
        setShareMsg('Shared WWayfinder route link!');
        return;
      } catch (e: any) {
        if (e?.name === 'AbortError') return;
      }
    }

    await handleCopyShareLink();
  };

  return (
    <div className="fixed inset-0 z-[1000] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto p-5 shadow-2xl space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-slate-100">Share & Export Route</h3>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-1.5 bg-slate-950/70 rounded-xl p-3 border border-slate-800">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="export-route-name-input"
              className="text-xs font-semibold text-slate-200 flex items-center gap-1.5"
            >
              <Pencil className="w-3.5 h-3.5 text-sky-400" />
              <span>Route & Export Name</span>
            </label>
            {showAutoReset && (
              <button
                type="button"
                onClick={onResetRouteName}
                className="text-[11px] font-medium text-sky-400 hover:text-sky-300 flex items-center gap-1"
                title="Reset to auto-generated name"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Auto</span>
              </button>
            )}
          </div>
          <input
            id="export-route-name-input"
            type="text"
            value={routeName}
            onChange={(e) => onChangeRouteName(e.target.value)}
            maxLength={120}
            placeholder={suggestedName}
            aria-label="Route and export name"
            className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
          />
          <p className="text-[11px] font-mono text-slate-400 truncate">
            Export file: {gpxFilename}
          </p>
        </div>

        {shareBundle && (
          <div className="space-y-2 bg-sky-500/10 rounded-xl p-3 border border-sky-500/30">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-sky-200 flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 text-sky-400" />
                <span>Share in WWayfinder (TourDeWW)</span>
              </div>
              <span className="text-[10px] font-medium text-sky-300/80">No server needed</span>
            </div>
            <p className="text-[11px] text-slate-300 leading-relaxed">
              Send via WhatsApp or copy the link—teammates tap it or paste into{' '}
              <strong className="text-slate-100">Open Shared</strong> to load the exact waypoints.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleShareInApp}
                className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs transition"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Share Route Link</span>
              </button>
              <button
                type="button"
                onClick={handleCopyShareLink}
                className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 font-medium text-xs transition"
              >
                {copiedCode ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-sky-400" />
                )}
                <span>{copiedCode ? 'Copied!' : 'Copy Share Code'}</span>
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          <button
            onClick={() =>
              downloadFile(
                buildGpx(route.coords, effectiveName),
                gpxFilename,
                'application/gpx+xml'
              )
            }
            className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-sky-300 border border-sky-500/40 font-semibold text-sm transition"
          >
            <Download className="w-4 h-4" />
            Download .GPX
          </button>

          <button
            onClick={() =>
              downloadFile(
                buildTcx(route.coords, route.cumDistKm, effectiveName),
                tcxFilename,
                'application/vnd.garmin.tcx+xml'
              )
            }
            className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 font-medium text-sm border border-slate-700 transition"
          >
            <Download className="w-4 h-4 text-sky-400" />
            Download .TCX
          </button>
        </div>

        <button
          onClick={handleAndroidShare}
          className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/40 font-medium text-sm transition"
        >
          <Share2 className="w-4 h-4" />
          Share GPX to iGPSPORT / Komoot (Android)
        </button>

        {shareMsg && <p className="text-xs text-amber-300 text-center">{shareMsg}</p>}

        <div className="space-y-2.5 pt-2 border-t border-slate-800 text-xs text-slate-300">
          <div className="bg-slate-950/70 rounded-xl p-3 border border-slate-800 space-y-1">
            <div className="font-semibold text-slate-100 flex items-center gap-1.5">
              <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
              iGPSPORT Sync
            </div>
            <p className="text-slate-400 leading-relaxed">
              iGPSPORT does not provide a public third-party web upload API. On Android, tap{' '}
              <strong className="text-slate-200">Share GPX</strong> above (or open the downloaded{' '}
              <code className="text-sky-300">.gpx</code>) in the{' '}
              <strong className="text-slate-200">iGPSPORT App → Roadbook / Import Route</strong> to
              push directly to your bike computer over Bluetooth.
            </p>
          </div>

          <div className="bg-slate-950/70 rounded-xl p-3 border border-slate-800 space-y-1.5">
            <div className="font-semibold text-slate-100">Strava & Komoot</div>
            <p className="text-slate-400 leading-relaxed">
              Strava&apos;s public API only accepts completed rides (not planned routes). Download
              the <code className="text-sky-300">.gpx</code> and upload it directly in Strava or
              Komoot:
            </p>
            <div className="flex gap-2 pt-1">
              <a
                href="https://www.strava.com/routes/new"
                target="_blank"
                rel="noreferrer"
                className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg bg-orange-500/15 text-orange-300 border border-orange-500/30 hover:bg-orange-500/25 font-medium"
              >
                Strava Routes <ExternalLink className="w-3 h-3" />
              </a>
              <a
                href="https://www.komoot.com/plan"
                target="_blank"
                rel="noreferrer"
                className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg bg-lime-500/15 text-lime-300 border border-lime-500/30 hover:bg-lime-500/25 font-medium"
              >
                Komoot Plan <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
