import type { GeoPoint } from '../types';

export async function searchAddress(
  query: string,
  near?: { lat: number; lon: number }
): Promise<GeoPoint[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  // Primary: Komoot's Photon geocoder (fast, OSM-based, CORS-friendly)
  try {
    const biasParams =
      near && Number.isFinite(near.lat) && Number.isFinite(near.lon)
        ? `&lat=${near.lat.toFixed(4)}&lon=${near.lon.toFixed(4)}`
        : '';
    const res = await fetch(
      `https://photon.komoot.io/api/?q=${encodeURIComponent(trimmed)}&limit=5&lang=en${biasParams}`
    );
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.features) && data.features.length > 0) {
        return data.features.map((f: any) => {
          const p = f.properties || {};
          const parts = [
            p.street && p.housenumber ? `${p.street} ${p.housenumber}` : p.name || p.street,
            p.city || p.town || p.village,
            p.country,
          ].filter(Boolean);
          return {
            lat: f.geometry.coordinates[1],
            lon: f.geometry.coordinates[0],
            label: parts.join(', ') || trimmed,
          };
        });
      }
    }
  } catch {
    // fallback below
  }

  // Fallback: Nominatim
  const res = await fetch(
    `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(trimmed)}&format=json&limit=5`
  );
  if (!res.ok) return [];
  const items = await res.json();
  return items.map((it: any) => ({
    lat: parseFloat(it.lat),
    lon: parseFloat(it.lon),
    label: it.display_name,
  }));
}

export async function reverseGeocode(lat: number, lon: number): Promise<string> {
  try {
    const res = await fetch(
      `https://photon.komoot.io/reverse?lon=${lon}&lat=${lat}`
    );
    if (res.ok) {
      const data = await res.json();
      const f = data.features?.[0];
      if (f?.properties) {
        const p = f.properties;
        const label = [p.name || p.street, p.city || p.town || p.village].filter(Boolean).join(', ');
        if (label) return label;
      }
    }
  } catch {
    // ignore
  }
  return `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
}
