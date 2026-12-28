# Highland Steam 1936

An atmospheric 1936 Scottish Highland steam train driving simulator built with **Vite**, **TypeScript**, **Three.js**, and **Web Audio** — zero runtime npm dependencies beyond `three`.

**Live Demo (Google Cloud Run):**
- https://highland-steam-express.cloud.run
- https://highland-steam-1936-1037807842660.asia-southeast1.run.app

Drive a hero 1936 **4-6-0 mixed-traffic locomotive** hauling a matching **6-wheel coal tender** and **5 articulated Crimson Lake & Cream corridor carriages** across a continuous **20.44 km Highland loop** featuring Loch Shore, Pine Forest, Peat Moor, the Glenmore & Kestrel Gorge stone viaducts, the Ben Kestrel Spiral Rock Tunnel, a coastal Fishing Harbour, and the Snowy Summit Pass.

> *Read the line. Nurse the engine. Land the stop.*

## Features

### Hero 1936 Train, Consist & 3D Cab (`src/train/`)
- **4-6-0 Locomotive (`src/train/locomotive.ts`)**: Tapered `LatheGeometry` boiler stepping into a curved-shoulder Belpaire firebox, flared copper-capped chimney (`4.00 m` British loading gauge), skirted steam dome, Ross Pop safety bonnet, twin chime whistle, unobstructed riveted black smokebox door with central dart handles, low `HIGHLAND EXPRESS` headboard, curved brass-beaded splashers, `TubeGeometry` handrails on brass stanchions, curved external steam pipes, vacuum hose/coupling/buffer beam detail, instanced spoked driving & bogie wheels with crescent balance weights, and mathematically linked Walschaerts valve gear on both sides.
- **6-Wheel Tender & 5 Articulated Carriages (`src/train/consist.ts`)**: Panelled riveted tender with dynamic coal pile and matching Depot livery hook (`setLivery()`), hauling a **64.2 m** 5-carriage rake (`NO. 4201 • FIRST`, `NO. 4202 • THIRD`, `NO. 4203 • DINING`, `NO. 4204 • THIRD`, `NO. 4205 • BRAKE THIRD` with rear guard's tail lamp) featuring extruded curved tumblehome bodies, arched elliptical roofs, recessed multi-pane compartment windows with warm dusk/night glow, corrugated gangways, bogie sideframes/springs, underframe truss rods, and instanced spoked wheels.
- **Interactive 3D Cab (`src/train/cab.ts`)**: Raycast-draggable controls, live brass gauges (Speed MPH, Boiler PSI, Brake Pipe PSI), grade-affected water sight glass, roaring firebox glow, builder's nameplate, rain droplets on spectacle windows, and smooth `Digit1` lean-out ↔ interior camera toggle.
- **Instanced Steam & Smoke (`src/train/steam.ts`)**: Single-draw-call camera-facing billboard shader for billowing exhaust, safety blow-off, cylinder drains, and trapped tunnel smoke.

### World, Lighting & Atmosphere (`src/world/`)
- **20.44 km Banked Highland Loop (`src/world/routeData.ts`, `track.ts`, `structures.ts`)**: 5 leveled stations (`Braehead Halt`, `Glenmore Bridge`, `Cairn Moor Halt`, `Pinecrest Junction`, `Kestrel Falls`), sidings & points, viaducts, spiral rock tunnel, coastal harbour, and living village props (passengers, whisky casks, mail sacks).
- **Grounded Permanent Way & PBR Textures (`src/world/track.ts`, `textures.ts`, `scripts/generate-pbr-textures.mjs`)**: 14 locally generated seamless `512×512` PBR texture sets (including Voronoi crushed granite ballast with centerline oil/soot stain, neutral tintable riveted steel livery base, `coach_crimson`, and `coach_cream`). Rail ribbons use vertex colors differentiating gleaming steel railheads from weathered rusty webs on both mainline and sidings.
- **Shared PBR Lighting & Shadows (`src/world/atmosphere.ts`, `src/main.ts`)**: Cached sky-dome `PMREMGenerator` environment lighting (`scene.environment`, dimmed to `0.10` inside Ben Kestrel Tunnel) and train-following `1024×1024` `THREE.PCFShadowMap` shadows (`high`/`medium` tiers).
- **Terrain, Clouds & GPU Weather (`src/world/terrain.ts`, `atmosphere.ts`, `weather.ts`, `vegetation.ts`)**: Full-loop biome coloring, triplanar granite cliffs with sign-aware normal blending & cavity shading, 2-octave wind-drifted procedural fBM sky-dome clouds, Aurora Borealis shader, Dawn/Golden/Dusk/Night presets, 4 seasonal palettes, GPU-advected instanced rain streaks & snowflakes, wet rail sheen, snow accumulation, and distance-culled instanced forest sectors.

### Authentic Steam Physics & Career Loop (`src/train/physics.ts`, `src/game/`, `src/career/`)
- **Physics & Stakes**: Fixed `1/60 s` accumulator, dynamic 300–360 t mass inertia, honest gradient gravity (`+2.56%` spiral climb, `-3.40%` harbour descent), firebox thermodynamics & overfiring, Ross Pop safety valve hysteresis, **Westinghouse main reservoir** air recharge/depletion, **grade-affected sight glass & fusible plug** protection, wet/snowy adhesion + sanders, and downhill runaway physics.
- **3-State Driving Mode Cycle**: **Easy Mode** → **Driver + Callum** (AI fireman assisting) → **Full Manual** (advisory only), synced across HUD, Settings, and Gamepad `Y`.
- **5 Scored Full-Loop Legs (`src/game/levels/`)**:
  1. **The Glenmore Stopper** (`glenmore_stopper`) — Braehead → Glenmore Bridge (`4.1 km`)
  2. **The Peat Moor Run** (`peat_moor_run`) — Glenmore → Cairn Moor (`4.2 km`, approach-controlled red signal + 1919 Ghost Signal mystery allowance)
  3. **The Spiral Ascent** (`spiral_ascent`) — Cairn Moor → Pinecrest (`5.8 km`, spiral tunnel + approach-controlled red signal)
  4. **The Summit Descent** (`summit_descent`) — Pinecrest → Kestrel Falls (`3.5 km`, winter rail & `-3.4%` bank)
  5. **The Harbour Loop** (`harbour_loop`) — Kestrel Falls → Braehead (`2.8 km`, loop-seam wraparound & dusk rain)
- **Career Progression (`src/career/`)**: **Driver Ranks** (`Relief Fireman` → `Shed Driver` → `Highland Express` → `Royal Mail Master`) with Depot discounts (`0%–20%`), 4 upgrades × 3 levels, 4 heritage locomotives (`Highland No. 42` in Brunswick Green, `Caledonian Express No. 123`, `Ben Nevis Mogul No. 88`, `Golden Sovereign No. 1`), **AI Fireman Callum**, **5 Scripted Highland Moments** (Red Deer Herd with batched leap animation, Snowdrift Breakthrough, Northern Lights, 1919 Ghost Signal, Sunrise Viaduct Piper), live signed `±M:SS` pace delta, comfort-drop pulse, dynamic 100-pt scoring rubric, and instant Retry.

### Hybrid Web Audio & Accessibility (`src/audio/`, `src/ui/`)
- **Soundscape**: Local bundled WAV loops + Web Audio DSP (`ConvolverNode` reverb, stereo valley-echo chime whistle, wheel-locked chuffs, 60-ft rail-joint clacks, flange squeal, firebox roar, separate rain/environment & steam/sander buses, procedural foley fallbacks, and synthesized Great Highland Bagpipes).
- **UI & Tools**: Interactive 20 km SVG Route Map, Driver's Logbook, Locomotive Depot, async `toBlob()` **1936 Vintage Postcard** PNG exporter, Player Settings & Accessibility Suite (High Contrast, Reduced Motion, Larger UI, Visual Sound Captions, Colorblind-Safe `CLR`/`CAU`/`STP` Signals), Multi-Touch mobile controls, and Gamepad API support.

## Controls

| Action | Key / UI |
| --- | --- |
| Throttle / Regulator | `W` / `S` or slider / 3D lever |
| Reverser / Cutoff | `R` / `T` |
| Train Brake | `Space` / `B` |
| Shovel Coal / Injector | `F` / `I` |
| Sanders / Whistle | `X` / `H` |
| Cameras 1–5 | `1` Cab (press `1` again to toggle lean-out ↔ interior) · `2` Chase · `3` Trackside · `4` Drone · `5` Coach Window |
| Logbook / Depot / Map / Photo | `L` · `D` · `M` · `P` |
| Close Active Modal | `Esc` |

## Development, Testing & Verification

```bash
npm install
npm run dev           # Start local Vite dev server (http://localhost:5173/)
npm run typecheck:all # Type-check src/, tests/, and scripts/ (tsconfig.check.json)
npm run build         # Type-check & build production bundle to dist/
npm test              # Run all 50 headless unit, route, physics & autopilot tests
npm run sim           # Run deterministic physics & full-loop simulation audit
npm run preview       # Preview production build locally (http://localhost:4173/)
npm start             # Serve dist/ via zero-dependency server.mjs (Cloud Run entrypoint)
```

Dev inspection parameters (append to URL): `?dev=1&s=<meters>&cam=<cab|chase|trackside|drone|passenger>&time=<dawn|golden|dusk|night>&wx=<clear|mist|rain|snow>&quality=<high|medium|low|mobile>`.

## Project Structure

```text
src/
  app/      cameraRig, inputBinder, session, devTools
  audio/    acoustics, bagpipes, layers, whistle
  career/   fireman (Callum), moments, runs (ranks, liveries, upgrades)
  config/   quality presets
  core/     lifecycle, storage, time, types
  game/     levelTypes, runner, scoring, levels/ (5 full-loop legs)
  train/    cab, consist, controls, locomotive, physics, steam
  ui/       accessibility, depot, devDrawer, hud, hudGauges, logbook, photoMode, resultsModal, routeMap
  world/    atmosphere, geometryMerge, noise, operations, routeData, structures, terrain, textures, track, vegetation, weather
scripts/    generate-pbr-textures.mjs, generate-audio-assets.mjs, sim.ts
tests/      phase0..phase11 headless contract, physics, route & autopilot suites (50 tests)
docs/       BASELINE.md, PROGRESS.md (full phase-by-phase metrics & commit log)
public/     assets/textures/ (14 PBR sets), assets/audio/ (6 WAV loops/oneshots)
server.mjs  Zero-dependency static HTTP server for Cloud Run
```

## Asset Regeneration

All textures and audio files are bundled locally in `public/assets/` with zero external hotlinks (documented in [ASSETS.md](./ASSETS.md)):

```bash
npm run assets
node scripts/generate-audio-assets.mjs
```

## Deployment

`dist/` is a self-contained static site configured with `base: './'` and `${import.meta.env.BASE_URL}assets/...`. It runs cleanly on any static host (GitHub Pages, Netlify, Cloudflare Pages, Firebase Hosting, Cloud Storage) or on **Google Cloud Run** using the included zero-dependency [server.mjs](./server.mjs), `npm start`, and `.gcloudignore`:

```bash
npm run build
CLOUDSDK_CORE_INTERACTIVE_UX_STYLE=OFF gcloud alpha run deploy highland-steam-1936 \
  --source . --no-build --base-image=nodejs22 --run-upload \
  --region=asia-southeast1 --allow-unauthenticated \
  --labels=managed-by=antigravity --quiet
```
*(Add `--max=1 --no-cpu-boost` when deploying on Google Cloud Starter Tier.)*
