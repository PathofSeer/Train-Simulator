# Highland Steam 1936 — Asset Manifest & Provenance

All assets bundled locally inside `public/assets/` with zero unverified external hotlinks.

## Milestone 1: Environment PBR Surface Textures (`public/assets/textures/`)

Generated locally via deterministic periodic-noise generator (`scripts/generate-pbr-textures.mjs`) with domain warping, multi-scale micro-grain, and crevice AO so every map tiles seamlessly at `512×512` across the 20.4 km terrain, viaducts, tunnel portals, and railway permanent way with guaranteed offline availability and zero licensing ambiguity. Unused terrain normal/roughness maps remain pruned (35 PNGs total).

| Material Set | Files | Resolution | Channels | Source | License |
| --- | --- | --- | --- | --- | --- |
| Highland Meadow Grass | `grass_meadow_albedo.png` | 512×512 | Albedo (sRGB) | `scripts/generate-pbr-textures.mjs` (domain-warped moss/blade micro-detail) | CC0 / Public Domain |
| Peat Moor & Heather | `peat_moor_albedo.png` | 512×512 | Albedo (sRGB) | `scripts/generate-pbr-textures.mjs` (domain-warped peat & heather twigs) | CC0 / Public Domain |
| Scottish Granite Rock | `granite_rock_{albedo,normal}.png` | 512×512 | Albedo (sRGB), OpenGL `+Y` Normal | `scripts/generate-pbr-textures.mjs` (fissure AO, mica & lichen micro-detail) | CC0 / Public Domain |
| Alpine Summit Snow | `snow_alpine_albedo.png` | 512×512 | Albedo (sRGB) | `scripts/generate-pbr-textures.mjs` (sastrugi ripples & ice grain) | CC0 / Public Domain |
| Crushed Granite Ballast | `ballast_{albedo,normal,roughness}.png` | 512×512 | Albedo (sRGB), OpenGL `+Y` Normal, Grayscale Roughness | `scripts/generate-pbr-textures.mjs` (double-frequency Voronoi + feathered oil/soot/rust) | CC0 / Public Domain |
| Coursed Scottish Masonry | `stone_masonry_{albedo,normal,roughness}.png` | 512×512 | Albedo (sRGB), OpenGL `+Y` Normal, Grayscale Roughness | `scripts/generate-pbr-textures.mjs` (irregular ashlar/rubble, mortar AO & damp moss) | CC0 / Public Domain |
| Creosoted Sleeper Timber | `sleeper_wood_{albedo,normal,roughness}.png` | 512×512 | Albedo (sRGB), OpenGL `+Y` Normal, Grayscale Roughness | `scripts/generate-pbr-textures.mjs` (warped grain & split checks) | CC0 / Public Domain |

## Milestone 3: Locomotive, Cab & Consist PBR Textures (`public/assets/textures/`)

| Material Set | Files | Resolution | Channels | Source | License |
| --- | --- | --- | --- | --- | --- |
| Neutral Riveted Steel Livery Base | `loco_green_{albedo,normal,roughness}.png` | 512×512 | Albedo (sRGB), OpenGL `+Y` Normal, Grayscale Roughness | `scripts/generate-pbr-textures.mjs` (tintable steel, domed rivets, halo AO & soot streaks) | CC0 / Public Domain |
| Oily Hammered Cast Iron | `cast_iron_{albedo,normal,roughness}.png` | 512×512 | Albedo (sRGB), OpenGL `+Y` Normal, Grayscale Roughness | `scripts/generate-pbr-textures.mjs` (warped hammered pitting) | CC0 / Public Domain |
| Aged Locomotive Brass | `aged_brass_{albedo,normal,roughness}.png` | 512×512 | Albedo (sRGB), OpenGL `+Y` Normal, Grayscale Roughness | `scripts/generate-pbr-textures.mjs` (brushed patina) | CC0 / Public Domain |
| Varnished Cab Mahogany | `cab_mahogany_{albedo,normal,roughness}.png` | 512×512 | Albedo (sRGB), OpenGL `+Y` Normal, Grayscale Roughness | `scripts/generate-pbr-textures.mjs` (domain-warped pores & plank bevel AO) | CC0 / Public Domain |
| 1936 Coach Crimson Lake | `coach_crimson_{albedo,normal,roughness}.png` | 512×512 | Albedo (sRGB), OpenGL `+Y` Normal, Grayscale Roughness | `scripts/generate-pbr-textures.mjs` (enamel micro-grain, domed rivets & waist lining) | CC0 / Public Domain |
| 1936 Coach Cream Upper Panel | `coach_cream_{albedo,normal,roughness}.png` | 512×512 | Albedo (sRGB), OpenGL `+Y` Normal, Grayscale Roughness | `scripts/generate-pbr-textures.mjs` (lacquer micro-grain, rain streaks & eaves AO) | CC0 / Public Domain |
| Anthracite Coal Pile | `coal_pile_{albedo,normal,roughness}.png` | 512×512 | Albedo (sRGB), OpenGL `+Y` Normal, Grayscale Roughness | `scripts/generate-pbr-textures.mjs` (Voronoi facets & glint) | CC0 / Public Domain |

## Milestone 4: Local Hybrid Audio Assets (`public/assets/audio/`)

Generated locally via deterministic acoustic synthesis (`scripts/generate-audio-assets.mjs`) as compact 16-bit PCM mono WAVs (`22,050 Hz`, `364 KB` total) paired with real-time Web Audio DSP (multi-tap valley-echo delay, `ConvolverNode` stereo impulse responses, EQ crossfades, flange resonance, and air-brake/injector/safety hiss). Zero external hotlinks; guaranteed offline playback. *(External CC0 repositories like Freesound require OAuth login, so self-contained local hybrid assets are used instead.)*

| Asset File | Duration | Size | Purpose | Source | License |
| --- | --- | --- | --- | --- | --- |
| `steam_chuff.wav` | 0.52 s | 22.4 KB | Wheel-locked 4-6-0 exhaust chuff bark & bass thump | `scripts/generate-audio-assets.mjs` | CC0 / Public Domain |
| `firebox_loop.wav` | 3.00 s | 129.2 KB | Seamless firebox draft roar & coal crackle bed | `scripts/generate-audio-assets.mjs` | CC0 / Public Domain |
| `wind_highland_loop.wav` | 3.50 s | 150.8 KB | Seamless Highland valley & viaduct wind loop | `scripts/generate-audio-assets.mjs` | CC0 / Public Domain |
| `rail_clack.wav` | 0.24 s | 10.4 KB | Per-axle 60-ft steel rail joint impact & sleeper thud | `scripts/generate-audio-assets.mjs` | CC0 / Public Domain |
| `shovel_coal.wav` | 0.82 s | 35.4 KB | Coal shovel metallic scoop scrape & anthracite drop | `scripts/generate-audio-assets.mjs` | CC0 / Public Domain |
| `lever_clank.wav` | 0.14 s | 6.1 KB | Tactile brass/cast-iron cab lever detent click | `scripts/generate-audio-assets.mjs` | CC0 / Public Domain |

## Hybrid Procedural + CC0 Drop-In Asset Pipeline

Procedural generators provide clean, deterministic, offline-safe CC0 defaults out of the box, **and** local bundled CC0 real-world assets (textures, WAV audio, or future `.glb` models) are explicitly encouraged to elevate art and audio craft — zero external hotlinks.

```bash
npm run assets
npm run assets -- --preserve-custom
npm run audio:assets
```

### Protecting Custom Drop-In Assets
- **Textures (`public/assets/textures/`):** Drop a seamless `512×512` (or power-of-two) PNG using the exact filename above (OpenGL `+Y` normals, grayscale roughness). Protect it with **either** a sidecar `<filename>.keep` file **or** an entry in `public/assets/textures/custom-manifest.json` (`["stone_masonry_albedo.png"]` or `{"files": ["stone_masonry_albedo.png"]}`), then run `npm run assets -- --preserve-custom` (optional flags: `--out-dir=<path>`, `--only=<mat1,mat2>`).
- **Audio WAVs (`public/assets/audio/`):** Replace any 16-bit PCM WAV (`steam_chuff.wav`, `firebox_loop.wav`, etc.) with a local CC0 field recording matching the filename; the Web Audio engine hot-swaps decoded buffers automatically over procedural fallbacks. Track provenance and license in this file before committing.
- **Future 3D Models (`.glb`):** Place CC0 `.glb` props/structures locally under `public/assets/models/` (record source URL & CC0 license in this manifest) so Vite bundles them cleanly with `base: './'`.

## Runtime Canvas Textures (Self-Contained, Zero External Hotlinks)
- Live 3D cab gauge faces (Speed MPH, Boiler PSI, Brake Pipe PSI), builder's nameplate (`HIGHLAND NO. 42`), headboard, and billowing smoke/steam alpha sprites generated in-memory via HTML5 `<canvas>` inside `src/train/cab.ts`, `src/train/locomotive.ts`, and `src/train/steam.ts`.

## Milestone 6: Career Moments & Audio Additions
- **Great Highland Bagpipes** (`src/audio/bagpipes.ts`): Pure Web Audio procedural synthesis (twin A2/A3 drones + D-mixolydian chanter melody) — zero external audio hotlinks.
- **3D Moment Props** (`src/career/moments.ts`) & **Living Village Props** (`src/world/structures.ts`): Procedural stylized geometry (Red Deer stag & hinds, summit snowdrift mounds, 1919 spectral blue semaphore, Highland piper figure, waiting passengers, whisky casks, mail sacks).
- **Aurora Borealis Shader** (`src/world/atmosphere.ts`): Procedural GLSL shimmering green-and-violet ribbon curtains arching over the starry sky dome.


