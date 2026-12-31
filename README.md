# Highland Steam 1936

A high-stakes 1936 Scottish Highland steam driving game built with **Vite**, **TypeScript**, **Three.js**, and **Web Audio** — zero runtime npm dependencies beyond `three`.

**Live Demo (Google Cloud Run):**
- https://highland-steam-express.cloud.run
- https://highland-steam-1936-imayu56qiq-as.a.run.app

Drive a hero 1936 **4-6-0 mixed-traffic locomotive** hauling a matching **6-wheel coal tender** and **5 articulated Crimson Lake & Cream corridor carriages** across a continuous **20.44 km Highland loop** featuring Loch Shore, Pine Forest, Peat Moor, the Glenmore & Kestrel Gorge stone viaducts, the Ben Kestrel Spiral Rock Tunnel, a coastal Fishing Harbour, and the Snowy Summit Pass.

> *Feel the Speed. Respect the Machine. Survive the Mountain. Earn Your Keep.*

## Features

### Modern Minimalist 1936 HUD & 5-Control Core
- **Streamlined Modern Core (default):** Drive immediately with **Throttle + Redline Overdrive (`W/S`, `Shift+W`)**, **Air Brake (`Space`/`B`)**, **Stoke Coal (`F`)**, **Sand (`X`)**, **Whistle (`H`)**, and contextual **Water Injector (`I`)**. Automatic cutoff/damper regulation keeps driving brisk while real wet/steep wheelslip, finite coal/water, Westinghouse air depletion, and fusible-plug protection stay active.
- **Redline Overdrive (`Shift+W` or drag > 100%):** When `boilerPSI > 135`, unlocks `+18%` tractive effort and `+14 MPH` speed envelope at `1.65×` coal & water burn.
- **Optional Pro Steam Mode (`R/T`, `C/V`):** Toggle in Settings (`Esc`) or Gamepad `Y` to unlock manual Reverser/Cutoff & Damper micro-arcs and Mastery payouts.
- **Smoked-Glass & Burnished-Brass HUD:** Thin top-center `#horizon-bar` (1.5 km slope/signal/marker/PB-ghost ribbon + expandable stop/boarding strip), curved Speed & Redline SVG arc with 2×2 radial rings (`PSI`, `COAL`, `WATER`, `SAND/AIR`), single prioritized `#alert-pill`, bottom-left Callum subtitle & sound-caption feed, Cruise Auto-Fade, Minimal Cinema HUD (`U`), unified **Pause & Operations Hub** (`Esc`), and `52 px` mobile touch paddles.

### Hero 1936 Train, World & Painterly HDR Pipeline
- **4-6-0 Locomotive, Tender & 5 Coaches (`src/train/`):** Tapered boiler, Belpaire firebox, instanced spoked wheels & Walschaerts valve gear, 64.2 m articulated Crimson Lake & Cream rake, interactive raycast 3D cab with live brass gauges & grade-sloshed sight glass, and instanced billboard steam/smoke.
- **20.44 km Highland Loop (`src/world/`):** 5 leveled stations, stone viaducts, spiral rock tunnel, coastal harbour, triplanar granite cliffs, height-pooled mist & shoreline water absorption/foam, 2-octave procedural sky-dome clouds, Aurora Borealis shader, 4 seasons & time presets, and GPU-advected rain/snow.
- **Painterly Post-Processing (`src/world/postProcessing.ts`):** `EffectComposer` + `UnrealBloomPass` + `FilmGradeShader` (1936 split-tone, vignette, subtle grain respecting `reducedMotion`) on `high`/`medium` tiers, paired with texel-snapped `1024×1024` `PCFShadowMap` shadows.

### Authentic Physics, Career & Hybrid Audio
- **Physics & Stakes (`src/train/physics.ts`):** Fixed `1/60 s` accumulator, 300–360 t mass inertia, honest gravity (`+2.56%` / `-3.40%`), firebox thermodynamics & overfiring, Ross Pop safety hysteresis, Westinghouse main reservoir, fusible-plug blowout, Prime Fire & Cutoff Groove bonuses, and downhill runaway physics.
- **5 Scored Full-Loop Legs (`src/game/levels/`):** Glenmore Stopper, Peat Moor Run, Spiral Ascent, Summit Descent, and Harbour Loop — plus Special Services, Free Roam, PB Ghost pace traces, TPO Mail-Pouch catchers, Highland Whistle Salutes, Driver Ranks & Depot trade-offs, AI Fireman Callum, and 5 Highland Moments.
- **Hybrid Web Audio (`src/audio/`):** Local bundled WAV loops + Web Audio DSP (`ConvolverNode` reverb, stereo valley-echo chime whistle, wheel-locked chuffs, 60-ft rail-joint clacks, procedural fallbacks, and synthesized Highland bagpipes).

## Controls

| Action | Key / Input |
| --- | --- |
| Throttle / Redline Overdrive | `W` / `S` · `Shift+W` (Redline) · drag paddle > 100% |
| Air Brake Apply / Release | `Space` / `B` · `Shift+E` (Emergency) |
| Coal / Sand / Whistle / Injector | `F` · `X` (hold) · `H` (hold) · `I` |
| Pro Steam *(optional)* | `R` / `T` (Reverser) · `C` / `V` (Damper) |
| Cameras 1–5 | `1` Cab (press again: lean-out ↔ inside) · `2` Chase · `3` Side · `4` Drone · `5` Coach |
| Interface & Modals | `Esc` Pause Hub · `U` Minimal HUD · `L` Logbook · `D` Depot · `M` Map · `P` Photo |

## Development, Testing & Verification

```bash
npm ci
npm run dev           # Local Vite dev server (http://localhost:5173/)
npm run audit         # Architecture audit (main.ts budget, cycles, orphans, unused exports, dead CSS)
npm run typecheck:all # Strict type-check src/, tests/, and scripts/
npm run build         # Type-check & build production bundle to dist/
npm test              # 6 domain test suites (route, physics, gameplay, rendering, audio, server)
npm run sim           # Deterministic headless physics & full-loop simulation audit
npm run preview       # Preview production build locally (http://localhost:4173/)
npm start             # Serve dist/ via zero-dependency server.mjs (Cloud Run entrypoint)
```

Dev inspection parameters: `?dev=1&s=<meters>&cam=<cab|chase|trackside|drone|passenger>&time=<dawn|golden|dusk|night>&wx=<clear|mist|rain|snow>&quality=<high|medium|low|mobile>`.

## Architecture Overview

See [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) for the full diagram and Phase 21–22 hooks.

```text
src/
  main.ts   Thin composition root (< 220 lines), rAF loop, context recovery
  core/     events (typed EventBus), storage, time, lifecycle, html, types
  world/    worldManager, postProcessing, operations, operationsLogic, routeData, terrain, track, structures, vegetation, atmosphere, weather, textures, shadowSnap, geometryMerge, noise
  train/    trainController, controls (modern/pro), physics, locomotive, consist, cab, steam
  app/      runDirector, session (persistence-only), cameraRig, inputBinder, devTools
  ui/       uiManager, titleCurtain, hud, hudGauges, pauseMenu, accessibility, logbook, depot, routeMap, resultsModal, photoMode, devDrawer
  game/     levelTypes, runner, scoring, levels/ (5 full-loop legs)
  career/   fireman (Callum), moments, runs
  audio/    index, layers, acoustics, whistle, bagpipes
  config/   quality presets
scripts/    audit-architecture.mjs, generate-pbr-textures.mjs, generate-audio-assets.mjs, sim.ts
tests/      route, physics, gameplay, rendering, audio, server (.test.ts) + helpers.ts
docs/       PROGRESS.md, ARCHITECTURE.md, HISTORY.md, BASELINE.md
public/     assets/textures/ (14 PBR sets), assets/audio/ (6 WAV loops/one-shots)
```

## Hybrid Asset Pipeline

Local procedural generators provide guaranteed offline CC0 defaults, and local CC0 drop-in textures, WAVs, or `.glb` models are supported via `--preserve-custom`, `custom-manifest.json`, and `<filename>.keep` sidecars. See [ASSETS.md](./ASSETS.md).

## Deployment

`dist/` builds with `base: './'` and deploys cleanly to any static host or **Google Cloud Run** via [server.mjs](./server.mjs) and `.gcloudignore`:

```bash
npm run build
CLOUDSDK_CORE_INTERACTIVE_UX_STYLE=OFF gcloud alpha run deploy highland-steam-1936 \
  --source . --no-build --base-image=nodejs22 --run-upload \
  --region=asia-southeast1 --allow-unauthenticated \
  --labels=managed-by=antigravity --quiet
```
*(Add `--max=1 --no-cpu-boost` on Google Cloud Starter Tier.)*
