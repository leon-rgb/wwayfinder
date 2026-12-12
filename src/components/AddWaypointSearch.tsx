import React, { useState } from 'react';
import { Loader2, MapPin, Plus, Search, X } from 'lucide-react';
import type { GeoPoint } from '../types';
import { searchAddress } from '../services/geocoder';

interface AddWaypointSearchProps {
  near?: { lat: number; lon: number };
  onSelectPlace: (place: GeoPoint) => void;
  placeholder?: string;
  autoFocus?: boolean;
  compact?: boolean;
  onCancel?: () => void;
}

export const AddWaypointSearch: React.FC<AddWaypointSearchProps> = ({
  near,
  onSelectPlace,
  placeholder = 'Type address, town, or spot...',
  autoFocus = false,
  compact = false,
  onCancel,
}) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GeoPoint[]>([]);
  const [searching, setSearching] = useState(false);
  const [noResults, setNoResults] = useState(false);

  const handleSearch = async () => {
    const trimmed = query.trim();
    if (!trimmed || searching) return;
    setSearching(true);
    setNoResults(false);
    try {
      const found = await searchAddress(trimmed, near);
      const top = found.slice(0, 5);
      setResults(top);
      setNoResults(top.length === 0);
    } catch {
      setResults([]);
      setNoResults(true);
    } finally {
      setSearching(false);
    }
  };

  const handlePick = (place: GeoPoint) => {
    onSelectPlace(place);
    setQuery('');
    setResults([]);
    setNoResults(false);
  };

  return (
    <div className="space-y-1.5">
      <div className="flex gap-1.5">
        <div className="relative flex-1 min-w-0">
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (noResults) setNoResults(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleSearch();
              } else if (e.key === 'Escape') {
                if (results.length > 0 || noResults) {
                  setResults([]);
                  setNoResults(false);
                } else {
                  onCancel?.();
                }
              }
            }}
            placeholder={placeholder}
            aria-label="Search waypoint by address or spot"
            autoFocus={autoFocus}
            className={`w-full bg-slate-950 border border-slate-700 rounded-lg text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500 ${
              compact ? 'pl-2.5 pr-7 py-1.5' : 'pl-3 pr-7 py-2'
            }`}
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setResults([]);
                setNoResults(false);
              }}
              aria-label="Clear waypoint search"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 p-0.5"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={handleSearch}
          disabled={!query.trim() || searching}
          aria-label="Search waypoint"
          className="px-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-45 disabled:pointer-events-none text-slate-950 font-medium flex items-center justify-center transition shrink-0"
        >
          {searching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
        </button>
      </div>

      {results.length > 0 && (
        <div className="bg-slate-950 border border-slate-700 rounded-lg divide-y divide-slate-800 max-h-44 overflow-y-auto shadow-lg">
          {results.map((r, idx) => (
            <button
              key={`${r.lat}-${r.lon}-${idx}`}
              type="button"
              onClick={() => handlePick(r)}
              className="w-full text-left px-2.5 py-2 text-xs hover:bg-slate-800/80 text-slate-200 flex items-center justify-between gap-2 transition"
            >
              <span className="flex items-center gap-1.5 min-w-0">
                <MapPin className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <span className="truncate">{r.label}</span>
              </span>
              <span className="shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 flex items-center gap-0.5">
                <Plus className="w-2.5 h-2.5" /> Add
              </span>
            </button>
          ))}
        </div>
      )}

      {noResults && (
        <p className="text-[11px] text-amber-300 px-1">
          No matching spots found. Try a street, town, or landmark.
        </p>
      )}
    </div>
  );
};
