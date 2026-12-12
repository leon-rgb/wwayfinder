# WWayfinder — TourDeWW Smart Route Planner & Suggestor (PC & Android PWA)

[![CI](https://github.com/leon-rgb/wwayfinder/actions/workflows/ci.yml/badge.svg)](https://github.com/leon-rgb/wwayfinder/actions/workflows/ci.yml)
[![Build Android APK](https://github.com/leon-rgb/wwayfinder/actions/workflows/build-android-apk.yml/badge.svg)](https://github.com/leon-rgb/wwayfinder/actions/workflows/build-android-apk.yml)

A weather-aware cycling route planner and suggestor built for **TourDeWW** (W&W AG / Tour de France / WorldWide) using **React, TypeScript, Vite, Tailwind CSS, Leaflet, BRouter, Open-Meteo, Photon (Komoot), and Overpass (OpenStreetMap POIs)**.

## Features
- **Route Generation & Suggestion**:
  - Round-trip loop or Start → End point-to-point
  - Target distance (15–120 km) and **Flat** / **Rolling** / **Hilly** routing combining Open-Meteo DEM analysis with BRouter uphill/downhill cost tuning to follow flat river/valley corridors or hit hilly local climbs
  - Bike & surface profiles: Race (Fast Asphalt), Asphalt (Low Traffic), Gravel / All-Road, MTB
  - Live weather & recent precipitation via **Open-Meteo** (auto-biases away from damp/shaded forest roads when cold/wet, and starts into headwinds when breezy)
  - Automatic discovery & routing through **OpenStreetMap POIs** (viewpoints, castles, cafes, peaks)
- **Interactive Map, Photos & Waypoint Editor**:
  - CyclOSM, OpenStreetMap, and OpenTopoMap layers
  - Add waypoints by tapping the map, clicking POIs, or typing an address/spot — with placement choice (Ideally Placed Along Route / Start / End), marker dragging (with accidental tiny-drag guard), reordering/reversing, and instant **Undo** (`Ctrl+Z` / toolbar / map overlay)
  - Up to 10 route spot photos (max 1 per 5 km) blending dense **Panoramax** street/path imagery directly on the track with visible nearby scenic landmarks via **Wikimedia Commons / Wikipedia** (excluding train stations & urban clutter)
  - Interactive elevation profile & clickable surface breakdown bar
  - **History** saving the last 10 planned routes locally for instant reload & export
- **Export & Sync (iGPSPORT / Strava / Komoot)**:
  - Smart auto-generated route & export names (start city, scenic highlight, distance, and elevation) that can be customized anytime and embedded into exports & History
  - Download `.GPX` and `.TCX` with descriptive filenames
  - One-tap **Android Share** to send `.GPX` directly to the **iGPSPORT** or **Komoot** Android app

## Running on PC
```bash
npm install
npm run dev
```

## Running on Android
1. **Direct APK Download (Recommended)**:
   - Every push to `main` automatically builds an installable Android APK via [`.github/workflows/build-android-apk.yml`](.github/workflows/build-android-apk.yml) and updates the rolling `latest` release:
   - Download directly on your phone: [WWayfinder.apk (Latest Release)](https://github.com/leon-rgb/wwayfinder/releases/latest/download/WWayfinder.apk)
   - On Android, open the downloaded `WWayfinder.apk` and allow **Install unknown apps** for your browser or Files app when prompted. *(Debug CI APKs use an ephemeral signing key, so uninstall any previous debug APK before installing a newer build if Android warns about a signature conflict.)*
2. **Install as Android PWA**: Host the built `dist/` folder over HTTPS (e.g. GitHub Pages, Cloudflare Pages, Vercel, or Netlify), open in Android Chrome, and tap **Add to Home Screen / Install App**.
3. **Build APK Locally with Capacitor**:
   ```bash
   npm install
   npm run cap:sync
   npx cap open android
   # Or via Gradle CLI (requires Android SDK + Java 21):
   cd android && ./gradlew assembleDebug
   ```

## Development & CI
Every push and pull request runs the [`.github/workflows/ci.yml`](.github/workflows/ci.yml) pipeline (lint, typecheck, Vitest unit/component tests with coverage, production build + Capacitor sync, and `npm audit`), and [`build-android-apk.yml`](.github/workflows/build-android-apk.yml) verifies tests pass before building `WWayfinder.apk`:

```bash
npm run lint           # Strict oxlint (--deny-warnings)
npm run typecheck      # TypeScript check (tsc -b)
npm test               # Run Vitest unit & component tests
npm run test:coverage  # Run tests with V8 coverage report
```

