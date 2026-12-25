import React from 'react';
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileUp,
  Link2,
  Pencil,
  RotateCcw,
  Share2,
  Smartphone,
  X,
} from 'lucide-react';
import type {
  ActivityMode,
  BikeType,
  ElevationPreference,
  GeneratedRoute,
  RouteMode,
} from '../types';
import {
  buildGpx,
  buildTcx,
  openRouteFileInApp,
  saveRouteFile,
  shareRouteFile,
} from '../services/routeExport';
import { buildExportFilename } from '../utils/routeName';
import { buildShareMessage } from '../utils/routeShare';

interface ExportModalProps {
  route: GeneratedRoute;
  routeName: string;
  suggestedName: string;
  mode?: RouteMode;
  bikeType?: BikeType;
  elevationPref?: ElevationPreference;
  activityMode?: ActivityMode;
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
  activityMode,
  onChangeRouteName,
  onResetRouteName,
  onClose,
}) => {
  const [shareMsg, setShareMsg] = React.useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [copiedCode, setCopiedCode] = React.useState(false);

  const effectiveActivityMode: ActivityMode = activityMode ?? route.activityMode ?? 'cycling';
  const effectiveName = routeName.trim() || suggestedName || 'WWayfinder Ride';
  const gpxFilename = buildExportFilename(effectiveName, 'gpx');
  const tcxFilename = buildExportFilename(effectiveName, 'tcx');
  const showAutoReset =
    Boolean(suggestedName) && routeName.trim() !== suggestedName.trim();

  const handleDownloadFile = async (content: string, filename: string, mime: string) => {
    try {
      const res = await saveRouteFile(content, filename, mime);
      setShareMsg({ ok: true, text: res.message });
    } catch (e: any) {
      setShareMsg({
        ok: false,
        text: e?.message || `Could not save ${filename}.`,
      });
    }
  };

  const handleShareGpxFile = async () => {
    try {
      const gpxContent = buildGpx(route.coords, effectiveName, effectiveActivityMode);
      const res = await shareRouteFile(
        gpxContent,
        gpxFilename,
        'application/gpx+xml',
        effectiveName
      );
      setShareMsg({ ok: res.kind !== 'cancelled', text: res.message });
    } catch (e: any) {
      setShareMsg({
        ok: false,
        text: e?.message || 'Could not share GPX file.',
      });
    }
  };

  const handleOpenGpxInApp = async () => {
    try {
      const gpxContent = buildGpx(route.coords, effectiveName, effectiveActivityMode);
      const res = await openRouteFileInApp(
        gpxContent,
        gpxFilename,
        'application/gpx+xml',
        `Open ${gpxFilename}`
      );
      setShareMsg({ ok: true, text: res.message });
    } catch (e: any) {
      setShareMsg({
        ok: false,
        text:
          e?.message ||
          'No app registered to open .gpx directly—download .GPX and import it in Strava / Komoot / iGPSPORT.',
      });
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
          activityMode: effectiveActivityMode,
          waypoints: route.waypoints,
        },
        { distKm: route.distKm, ascentM: route.ascentM }
      );
    } catch {
      return null;
    }
  }, [
    effectiveName,
    mode,
    bikeType,
    elevationPref,
    effectiveActivityMode,
    route.waypoints,
    route.distKm,
    route.ascentM,
  ]);

  const handleCopyShareLink = async () => {
    if (!shareBundle) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareBundle.text);
        setCopiedCode(true);
        setShareMsg({ ok: true, text: 'Copied TourDeWW share message & code!' });
        window.setTimeout(() => setCopiedCode(false), 2200);
        return;
      }
    } catch {
      // Fallback below
    }
    setShareMsg({ ok: false, text: 'Could not access clipboard automatically.' });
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
        setShareMsg({ ok: true, text: 'Shared WWayfinder route link!' });
      } catch (e: any) {
        const msg = String(e?.message || e || '').toLowerCase();
        if (msg.includes('cancel') || msg.includes('abort')) {
          setShareMsg({ ok: false, text: 'Share cancelled.' });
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
        setShareMsg({ ok: true, text: 'Shared WWayfinder route link!' });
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
          <h3 className="text-base font-semibold text-slate-100">Share &amp; Export Route</h3>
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
              <span>Route &amp; Export Name</span>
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
              Send a WWayfinder link or copy the code—teammates tap it or paste into{' '}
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
            type="button"
            onClick={() =>
              handleDownloadFile(
                buildGpx(route.coords, effectiveName, effectiveActivityMode),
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
            type="button"
            onClick={() =>
              handleDownloadFile(
                buildTcx(route.coords, route.cumDistKm, effectiveName, effectiveActivityMode),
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

        <div className="space-y-2">
          <button
            type="button"
            onClick={handleShareGpxFile}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/40 font-medium text-sm transition"
          >
            <Share2 className="w-4 h-4" />
            <span>Share .GPX File (WhatsApp / Mail / Drive)</span>
          </button>

          {Capacitor.isNativePlatform() && (
            <button
              type="button"
              onClick={handleOpenGpxInApp}
              className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-medium text-xs transition"
            >
              <FileUp className="w-3.5 h-3.5 text-emerald-400" />
              <span>Open .GPX Directly in App (Komoot / iGPSPORT / Maps)</span>
            </button>
          )}
        </div>

        {shareMsg && (
          <p
            className={`text-xs text-center font-medium px-3 py-2 rounded-xl border ${
              shareMsg.ok
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
            }`}
          >
            {shareMsg.text}
          </p>
        )}

        <div className="space-y-2.5 pt-2 border-t border-slate-800 text-xs text-slate-300">
          <div className="bg-slate-950/70 rounded-xl p-3 border border-slate-800 space-y-1">
            <div className="font-semibold text-slate-100 flex items-center gap-1.5">
              <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
              iGPSPORT Sync
            </div>
            <p className="text-slate-400 leading-relaxed">
              Tap <strong className="text-slate-200">Download .GPX</strong> above to save directly
              to your phone&apos;s <strong className="text-slate-200">Downloads</strong> folder, or
              use <strong className="text-slate-200">Open .GPX Directly in App</strong> to import into{' '}
              <strong className="text-slate-200">iGPSPORT App → Roadbook / Import Route</strong>.
            </p>
          </div>

          <div className="bg-slate-950/70 rounded-xl p-3 border border-slate-800 space-y-1.5">
            <div className="font-semibold text-slate-100">Strava &amp; Komoot</div>
            <p className="text-slate-400 leading-relaxed">
              Strava&apos;s Android app does not accept routes via the system Share sheet. Tap{' '}
              <strong className="text-slate-200">Download .GPX</strong> above, then tap{' '}
              <strong className="text-slate-200">Strava Routes</strong> below and select the saved{' '}
              <code className="text-sky-300">.gpx</code> file from{' '}
              <strong className="text-slate-200">Downloads</strong>.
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
