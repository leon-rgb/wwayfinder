# WWayfinder — TourDeWW Smart Route Planner & Suggestor (PC & Android PWA)

A weather-aware cycling route planner and suggestor built for **TourDeWW** (W&W AG / Tour de France / WorldWide) using **React, TypeScript, Vite, Tailwind CSS, Leaflet, BRouter, Open-Meteo, Photon (Komoot), and Overpass (OpenStreetMap POIs)**.

## Features
- **Route Generation & Suggestion**:
  - Round-trip loop or Start → End point-to-point
  - Target distance (15–120 km), elevation preference (Flat / Rolling / Hilly)
  - Bike & surface profiles: Race (Fast Asphalt), Asphalt (Low Traffic), Gravel / All-Road, MTB
  - Live weather & recent precipitation via **Open-Meteo** (auto-biases away from damp/shaded forest roads when cold/wet, and starts into headwinds when breezy)
  - Automatic discovery & routing through **OpenStreetMap POIs** (viewpoints, castles, cafes, peaks)
- **Interactive Map & Waypoint Editor**:
  - CyclOSM, OpenStreetMap, and OpenTopoMap layers
  - Click map to add waypoints, drag markers to reshape, remove waypoints, or reverse loop with instant BRouter recalculation
  - Interactive elevation profile & surface breakdown bar
- **Export & Sync (iGPSPORT / Strava / Komoot)**:
  - Download `.GPX` and `.TCX`
  - One-tap **Android Web Share** to send `.GPX` directly to the **iGPSPORT** or **Komoot** Android app

## Running on PC
```bash
npm install
npm run dev
```

## Running on Android
1. **Install as Android PWA (Recommended)**: Host the built `dist/` folder over HTTPS (e.g. GitHub Pages, Cloudflare Pages, Vercel, or Netlify), open in Android Chrome, and tap **Add to Home Screen / Install App**.
2. **Optional Native APK via Capacitor**:
   ```bash
   npm run build
   npm install @capacitor/core @capacitor/cli @capacitor/android
   npx cap init WWayfinder com.tourdeww.wwayfinder --web-dir dist
   npx cap add android
   npx cap open android
   ```
