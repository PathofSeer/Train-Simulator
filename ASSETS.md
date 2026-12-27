# Highland Steam 1936 — Asset Manifest & Provenance

All assets bundled locally inside `public/assets/` with zero unverified external hotlinks.

## Milestone 1: Environment PBR Surface Textures (`public/assets/textures/`)

Generated locally via deterministic periodic-noise generator (`scripts/generate-pbr-textures.mjs`) so every map tiles seamlessly at `512×512` across the 20.4 km terrain, viaducts, tunnel portals, and railway permanent way with guaranteed offline availability and zero licensing ambiguity.

| Material Set | Files | Resolution | Channels | Source | License |
| --- | --- | --- | --- | --- | --- |
| Highland Meadow Grass | `grass_meadow_{albedo,normal,roughness}.png` | 512×512 | Albedo (sRGB), Tangent Normal, Roughness | `scripts/generate-pbr-textures.mjs` (original procedural) | CC0 / Public Domain |
| Peat Moor & Heather | `peat_moor_{albedo,normal,roughness}.png` | 512×512 | Albedo (sRGB), Tangent Normal, Roughness | `scripts/generate-pbr-textures.mjs` (original procedural) | CC0 / Public Domain |
| Scottish Granite Rock | `granite_rock_{albedo,normal,roughness}.png` | 512×512 | Albedo (sRGB), Tangent Normal, Roughness | `scripts/generate-pbr-textures.mjs` (original procedural) | CC0 / Public Domain |
| Alpine Summit Snow | `snow_alpine_{albedo,normal,roughness}.png` | 512×512 | Albedo (sRGB), Tangent Normal, Roughness | `scripts/generate-pbr-textures.mjs` (original procedural) | CC0 / Public Domain |
| Crushed Granite Ballast | `ballast_{albedo,normal,roughness}.png` | 512×512 | Albedo (sRGB), Tangent Normal, Roughness | `scripts/generate-pbr-textures.mjs` (Voronoi angular granite + centerline oil/soot stain) | CC0 / Public Domain |
| Ashlar Sandstone Masonry | `stone_masonry_{albedo,normal,roughness}.png` | 512×512 | Albedo (sRGB), Tangent Normal, Roughness | `scripts/generate-pbr-textures.mjs` (original procedural) | CC0 / Public Domain |
| Creosoted Sleeper Timber | `sleeper_wood_{albedo,normal,roughness}.png` | 512×512 | Albedo (sRGB), Tangent Normal, Roughness | `scripts/generate-pbr-textures.mjs` (original procedural) | CC0 / Public Domain |

## Milestone 3: Locomotive, Cab & Consist PBR Textures (`public/assets/textures/`)

| Material Set | Files | Resolution | Channels | Source | License |
| --- | --- | --- | --- | --- | --- |
| Neutral Riveted Steel Livery Base | `loco_green_{albedo,normal,roughness}.png` | 512×512 | Albedo (sRGB), Tangent Normal, Roughness | `scripts/generate-pbr-textures.mjs` (high-value tintable steel, rivet rows & soot) | CC0 / Public Domain |
| Oily Hammered Cast Iron | `cast_iron_{albedo,normal,roughness}.png` | 512×512 | Albedo (sRGB), Tangent Normal, Roughness | `scripts/generate-pbr-textures.mjs` (original procedural) | CC0 / Public Domain |
| Aged Locomotive Brass | `aged_brass_{albedo,normal,roughness}.png` | 512×512 | Albedo (sRGB), Tangent Normal, Roughness | `scripts/generate-pbr-textures.mjs` (brushed patina) | CC0 / Public Domain |
| Varnished Cab Mahogany | `cab_mahogany_{albedo,normal,roughness}.png` | 512×512 | Albedo (sRGB), Tangent Normal, Roughness | `scripts/generate-pbr-textures.mjs` (plank grain) | CC0 / Public Domain |
| 1936 Coach Crimson Lake | `coach_crimson_{albedo,normal,roughness}.png` | 512×512 | Albedo (sRGB), Tangent Normal, Roughness | `scripts/generate-pbr-textures.mjs` (double gold/black waist lining & lower grime) | CC0 / Public Domain |
| 1936 Coach Cream Upper Panel | `coach_cream_{albedo,normal,roughness}.png` | 512×512 | Albedo (sRGB), Tangent Normal, Roughness | `scripts/generate-pbr-textures.mjs` (weathered cream lacquer, door seams & eaves shadow) | CC0 / Public Domain |
| Anthracite Coal Pile | `coal_pile_{albedo,normal,roughness}.png` | 512×512 | Albedo (sRGB), Tangent Normal, Roughness | `scripts/generate-pbr-textures.mjs` (faceted glint) | CC0 / Public Domain |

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

## Regenerating Assets

```bash
npm run assets
node scripts/generate-audio-assets.mjs
```

## Runtime Canvas Textures (Self-Contained, Zero External Hotlinks)
- Live 3D cab gauge faces (Speed MPH, Boiler PSI, Brake Pipe PSI), builder's nameplate (`HIGHLAND NO. 42`), headboard, and billowing smoke/steam alpha sprites generated in-memory via HTML5 `<canvas>` inside `src/train/cab.ts`, `src/train/locomotive.ts`, and `src/train/steam.ts`.

## Milestone 6: Career Moments & Audio Additions
- **Great Highland Bagpipes** (`src/audio/bagpipes.ts`): Pure Web Audio procedural synthesis (twin A2/A3 drones + D-mixolydian chanter melody) — zero external audio hotlinks.
- **3D Moment Props** (`src/career/moments.ts`) & **Living Village Props** (`src/world/structures.ts`): Procedural stylized geometry (Red Deer stag & hinds, summit snowdrift mounds, 1919 spectral blue semaphore, Highland piper figure, waiting passengers, whisky casks, mail sacks).
- **Aurora Borealis Shader** (`src/world/atmosphere.ts`): Procedural GLSL shimmering green-and-violet ribbon curtains arching over the starry sky dome.


