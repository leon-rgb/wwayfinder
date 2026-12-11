import type { POI } from '../types';

export async function fetchNearbyPois(
  lat: number,
  lon: number,
  radiusMeters: number
): Promise<POI[]> {
  const clampedRadius = Math.min(Math.max(radiusMeters, 3000), 25000);
  const query = `
    [out:json][timeout:10];
    (
      node["tourism"="viewpoint"]["name"](around:${clampedRadius},${lat},${lon});
      node["historic"="castle"]["name"](around:${clampedRadius},${lat},${lon});
      node["amenity"="cafe"]["name"](around:${clampedRadius},${lat},${lon});
      node["natural"="peak"]["name"](around:${clampedRadius},${lat},${lon});
    );
    out body 40;
  `;

  try {
    const res = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `data=${encodeURIComponent(query)}`,
    });
    if (!res.ok) return [];
    const data = await res.json();
    const elements = data.elements || [];

    return elements
      .filter((el: any) => el.lat && el.lon && el.tags?.name)
      .map((el: any): POI => {
        const t = el.tags;
        let category: POI['category'] = 'viewpoint';
        if (t.historic === 'castle') category = 'castle';
        else if (t.amenity === 'cafe') category = 'cafe';
        else if (t.natural === 'peak') category = 'peak';

        return {
          id: String(el.id),
          lat: el.lat,
          lon: el.lon,
          name: t.name,
          category,
        };
      });
  } catch {
    return [];
  }
}
