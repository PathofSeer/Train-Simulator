# Highland Steam 1936

An atmospheric 1936 Scottish Highland steam train driving simulator built with **Vite**, **TypeScript**, **Three.js**, and **Web Audio**.

Drive a weathered 4-6-0 mixed-traffic locomotive hauling a 300–360 ton crimson-and-cream corridor passenger consist across a continuous **20.44 km Highland loop** featuring Loch Shore, Pine Forest, Peat Moor, the Glenmore & Kestrel Gorge stone viaducts, the Ben Kestrel Spiral Rock Tunnel, a coastal Fishing Harbour, and the Snowy Summit Pass.

## Features
- **Track & Biomes (`src/world/`)**: 20.44 km banked spline loop, sidings & points at 4 stations (`Braehead Halt`, `Glenmore Bridge`, `Pinecrest Junction`, `Kestrel Falls`), reflective loch/harbour water, living village props (passengers, whisky casks, mail sacks), and spatially culled sectors.
- **Steam Physics & Controls (`src/train/`)**: Realistic 300–360t mass, gradient gravity, curve drag, boiler thermodynamics, water injector, safety valve, wet/snowy-rail adhesion + Sanders, Westinghouse air-brake lag, **Easy Mode** (single combined lever + auto-fireman), and **Driver Mode** (Keyboard, Mouse, Multi-Touch, Gamepad API).
- **Detailed Locomotive, Consist & 3D Cab (`src/train/`)**: Animated Walschaerts valve gear & side rods linked on both sides, articulated tender + 3 coaches + brake van, raycast-interactive 3D cab levers, live brass gauges, roaring firebox lighting, and pooled billowing steam / trapped tunnel smoke.
- **Hybrid Web Audio Soundscape (`src/audio/`)**: Local bundled WAV loops + DSP (`ConvolverNode` reverb, stereo valley-echo chime whistle, wheel-locked chuffs, 60-ft rail-joint clacks, curve flange squeal, firebox roar, brake hiss, and Highland bagpipes).
- **Time of Day, Four Seasons, Weather & Photo Mode (`src/world/atmosphere.ts`, `weather.ts`, `src/ui/photoMode.ts`)**: Dawn Mist, Golden Hour, Dusk Twilight, Starry Night with shimmering Aurora Borealis, Spring/Summer/Autumn/Winter palettes, GPU wind sway, snow accumulation, rain droplets on cab spectacle glass, `SpotLight` headlamp beam, **5 · Passenger Window** camera, and **1936 Vintage Postcard** PNG exporter.
- **1936 Career, AI Fireman, Depot & Accessibility (`src/career/`, `src/ui/`)**: Driver's Logbook (Free Roam + 4 narrative runs), opinionated AI Fireman (**Callum**), **5 Scripted Highland Moments** (Red Deer Herd at Dusk, Snowdrift Breakthrough, Northern Lights, 1919 Ghost Signal, Sunrise Viaduct Piper), Locomotive Depot (4 upgrades × 3 levels + 4 heritage locomotives), Interactive 20 km SVG Route Map, and Accessibility Suite (High Contrast, Reduced Motion, Larger UI, Visual Sound Captions, Colorblind-Safe `CLR`/`CAU`/`STP` Signals).

## Controls
| Action | Key / UI |
| --- | --- |
| Throttle / Regulator | `W` / `S` or slider / 3D lever |
| Reverser / Cutoff | `R` / `T` |
| Train Brake | `Space` / `B` |
| Shovel Coal / Injector | `F` / `I` |
| Sanders / Whistle | `X` / `H` |
| Cameras 1–5 | `1` Cab · `2` Chase · `3` Side · `4` Drone · `5` Coach Window |
| Logbook / Depot / Map / Photo | `L` · `D` · `M` · `P` |

## Development & Build
```bash
npm install
npm run dev       # Start local Vite dev server (http://localhost:5173/)
npm run build     # Type-check & build production bundle to dist/
```

## Asset Regeneration
All textures and audio files are bundled locally in `public/assets/` with zero external hotlinks (documented in [ASSETS.md](./ASSETS.md)):
```bash
npm run assets
node scripts/generate-audio-assets.mjs
```

## Deployment
`dist/` is a completely self-contained static site configured with `base: './'` and `${import.meta.env.BASE_URL}assets/...`. Deploy `dist/` to any static host (GitHub Pages, Netlify, Cloudflare Pages, Firebase Hosting, or Cloud Storage).
