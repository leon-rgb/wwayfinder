import React, { useMemo, useState } from 'react';
import { ClipboardPaste, Link2, MapPin, X } from 'lucide-react';
import { decodeSharedRoute, type SharedRoutePayload } from '../utils/routeShare';

interface ImportSharedRouteModalProps {
  onImport: (payload: SharedRoutePayload) => void;
  onClose: () => void;
}

const BIKE_LABELS: Record<SharedRoutePayload['bikeType'], string> = {
  race: 'Race Bike',
  asphalt_tour: 'Asphalt Tour',
  gravel: 'Gravel',
  mtb: 'MTB',
};

export const ImportSharedRouteModal: React.FC<ImportSharedRouteModalProps> = ({
  onImport,
  onClose,
}) => {
  const [rawText, setRawText] = useState('');
  const [pasteErr, setPasteErr] = useState<string | null>(null);

  const decoded = useMemo(() => decodeSharedRoute(rawText), [rawText]);
  const hasInput = rawText.trim().length > 0;

  const handlePasteClipboard = async () => {
    setPasteErr(null);
    try {
      if (!navigator.clipboard?.readText) {
        setPasteErr('Clipboard access unavailable—paste directly into the box below.');
        return;
      }
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setPasteErr('Clipboard is empty.');
        return;
      }
      setRawText(text);
    } catch {
      setPasteErr('Could not read clipboard—paste directly into the box below.');
    }
  };

  return (
    <div className="fixed inset-0 z-[1000] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-semibold text-slate-100 flex items-center gap-2">
            <Link2 className="w-4 h-4 text-sky-400" />
            <span>Open Shared WWayfinder Route</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-slate-400 leading-relaxed">
          Paste a <code className="text-sky-300">WWF1.…</code> share code, a WWayfinder link, or
          the entire WhatsApp message from your <strong className="text-slate-200">TourDeWW</strong>{' '}
          group—no server required.
        </p>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label htmlFor="shared-route-input" className="text-xs font-medium text-slate-300">
              Shared Link or Message
            </label>
            <button
              type="button"
              onClick={handlePasteClipboard}
              className="text-xs font-medium text-sky-400 hover:text-sky-300 flex items-center gap-1"
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              <span>Paste</span>
            </button>
          </div>
          <textarea
            id="shared-route-input"
            rows={4}
            value={rawText}
            onChange={(e) => {
              setRawText(e.target.value);
              setPasteErr(null);
            }}
            placeholder="Paste wwayfinder://route?data=WWF1... or a TourDeWW WhatsApp message"
            className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400 font-mono"
          />
          {pasteErr && <p className="text-xs text-amber-300">{pasteErr}</p>}
        </div>

        {decoded ? (
          <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/35 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-emerald-200 truncate">
                {decoded.name}
              </span>
              <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 shrink-0">
                {BIKE_LABELS[decoded.bikeType]} · {decoded.elevationPref}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5 text-[11px] text-slate-300">
              {decoded.waypoints.slice(0, 5).map((wp) => (
                <span
                  key={wp.id}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-900/80 border border-slate-700/80"
                >
                  <MapPin className="w-3 h-3 text-sky-400 shrink-0" />
                  <span className="truncate max-w-[130px]">{wp.label}</span>
                </span>
              ))}
              {decoded.waypoints.length > 5 && (
                <span className="text-slate-400 px-1 py-0.5">
                  +{decoded.waypoints.length - 5} more
                </span>
              )}
            </div>
          </div>
        ) : hasInput ? (
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 px-3 py-2 text-xs text-rose-300">
            No valid WWayfinder share code (<code className="font-mono">WWF1.…</code>) found in
            the pasted text.
          </div>
        ) : null}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium border border-slate-700 transition"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!decoded}
            onClick={() => {
              if (decoded) onImport(decoded);
            }}
            className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-40 disabled:pointer-events-none text-slate-950 text-xs font-bold transition"
          >
            Load Route on Map
          </button>
        </div>
      </div>
    </div>
  );
};
