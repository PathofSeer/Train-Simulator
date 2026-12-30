# Highland Steam 1936 — Progress Log

## Current Status
- **Active phase:** Phase 18 — Painterly 1936 Atmosphere, Post-Processing, Grounded Shadows & World Dressing (**complete**)
- **Next phase:** User visual/hardware-GPU review & optional follow-up polish (dry-stone wall coping continuity, hillside boulder grounding on `low`/`mobile`, goods shed masonry UV repeat)

## Phase History

### Phase 0: safety net
- Commits `5112882`–`be71942`. Git + `.gitignore`, `npm ci`, `npm run build`, `tsx`, `npm test`, `npm run sim`, [scripts/sim.ts](file:///home/antigravity/highland-steam-1936/scripts/sim.ts), [tests/phase0.test.ts](file:///home/antigravity/highland-steam-1936/tests/phase0.test.ts) (3/3), [docs/BASELINE.md](file:///home/antigravity/highland-steam-1936/docs/BASELINE.md), [AGENTS.md](file:///home/antigravity/highland-steam-1936/AGENTS.md).

### Phase 1: honest physics
- Commits `3837c18`–`c4adc6c`. Fixed `1/60 s` accumulator, dynamic consist mass inertia, `heatGen` `6.4 → 4.2`, honest gravity + climb-only `locoGradeResistMul`, Easy-mode gentle start, [tests/phase1.test.ts](file:///home/antigravity/highland-steam-1936/tests/phase1.test.ts) (11/11).

### Phase 2: close the holes
- Commits `dc7ccc9`–`964a88f`. Player settings modal (`⚙`) + `?dev=1` Inspect gate, leg-driven station pay (`≥60%`, reset on teleport), signed overshoot + Easy Set Back (`≤10 MPH`) + missed station (`>400 m`), action-gated moments + deer collision `-25` rep, Night Mail stays at Pinecrest Junction, Depot effects + firebox description clarification, `.brass-btn.hidden` CSS fix, [tests/phase2.test.ts](file:///home/antigravity/highland-steam-1936/tests/phase2.test.ts) (16/16).

### Phase 3: regrade the route
- Commits `e54426c`–`4d6d9fb`. Control-point regrade leaving spiral tunnel untouched, platform leveling (`≤ 0.10%` max), `Kestrel Falls` raised `58.1 m → 75.8 m`, [tests/phase3.test.ts](file:///home/antigravity/highland-steam-1936/tests/phase3.test.ts) (20/20).

### Phase 4: one excellent level — "The Glenmore Stopper"
- Commits `9dc7f4a`–`a04ac05`. Data-driven level (`4,143.2 m`, `5:00` booked, fixed speed limits & scripted signals, Red Deer + Lone Piper), Driver-mode timing firing (`11` shovels, `0` overfire), `ComfortTracker` + 100-pt rubric + Callum weakest-category tip + first-run prompts + instant Retry, [tests/phase4.test.ts](file:///home/antigravity/highland-steam-1936/tests/phase4.test.ts) (**27/27 passing**, autopilot **93/100 Gold**).

### Phase 5: make that leg look and read well
- Commits `0f10b32`–`bbe9106`. Telemetry (`#drawcall-badge`, `window.__steamDebug`, `?dev=1` view params), leaning-out Cab cam & 3/4 rear-right Chase cam, single `#g-speed` dial + Driver-mode `#vital-pills` + mobile `☰` dropdown menu, balanced exposure/sun/shadow lighting, and leg-only scenery (3 instanced tree shapes, capsule ground variation, detailed Braehead & Glenmore buildings).
- Draw calls at `Mobile (30 FPS)` tier (`<= 640px`): Cab `504–505 • 204.1k`, Chase `583–585 • 199.6k`, Corridor `421–423 • 185.4k` (`-81 DC`), Glenmore `562–564 • 199.9k`, Mobile `342 • 192.3k` (`-51–54 DC`).

### Phase 6: extend across the entire line
- Commits `1e2b5b6`–`301a077`. Cairn Moor Halt & Water Stop (`s = 10001 m`, `y = 90.9 m`, `0.01%` max platform grade), full 5-leg `FULL_LEVEL_CATALOG`, career run finishes/medals/reputation/`£` bonuses, Depot upgrade trade-offs, normal-play special moments, UI polish, and [tests/phase6.test.ts](file:///home/antigravity/highland-steam-1936/tests/phase6.test.ts) (**32/32 passing**).

### Refactor: lean architecture (`c75aafc`)
- Merged `refactor/lean-architecture` (`f16613e`–`6ecb5f0`) into `main`: deleted dead stubs (`src/career/index.ts`, `src/train/inspectionRig.ts`), added `src/core/{storage,time,lifecycle,types}.ts`, split `hud.ts` into `hudGauges.ts` (cached SVG gradient strip) + lazy `devDrawer.ts`, decomposed `main.ts` into `src/app/{cameraRig,inputBinder,session,devTools}.ts`, enabled `noUnusedLocals`/`noUnusedParameters`, `0` circular deps, `0` orphan files.

### Phase 7: correctness, type-safe tests & control hygiene
- **Type-check `tests/` & `scripts/` + fix `sander:` typos** (`043c501`): Added [tsconfig.check.json](file:///home/antigravity/highland-steam-1936/tsconfig.check.json), zero-dependency [tests/node-shims.d.ts](file:///home/antigravity/highland-steam-1936/tests/node-shims.d.ts) (with `asserts value` on `ok`/`equal`), and `npm run typecheck:all` (`tsc -p tsconfig.check.json`). Fixed 6 silent `sander:` → `sanders:` typos across `tests/phase4.test.ts` (4) and `tests/phase6.test.ts` (2).
- **Scaled wheelslip, Ross Pop valve hysteresis & comfort unification** (`36ea7dc`):
  - Scaled wheelslip force checks by `teScale` (`scaledTractiveN = rawTractiveN * teScale`) in [src/train/physics.ts](file:///home/antigravity/highland-steam-1936/src/train/physics.ts).
  - Implemented true Ross Pop valve latching hysteresis: latches open at `>= safetyPsi`, vents while open (`Math.max(0, boilerPSI - safetyPsi) * 1.4 * dt + 1.8 * dt`), reseats shut at `<= safetyPsi - 2.5`.
  - Unified Free Roam ([src/world/operations.ts](file:///home/antigravity/highland-steam-1936/src/world/operations.ts)) onto `ComfortTracker`, removed `joltScore` (and unused `lastAccelMs2`) from `SteamPhysics`, and kept `decelPeakMs2` for Callum's heavy-brake callout in [src/career/fireman.ts](file:///home/antigravity/highland-steam-1936/src/career/fireman.ts).
- **Gamepad Driver Mode & Drone-lock isolation** (`2c8e446`): Skipped gamepad train-control mutations when `keyLocked` is true; reset `sanders`/`whistle` to UI state in `setDroneInputLocked(true)`; combined `ui || key || gp` in one pass; always updated edge history (`B`/`X`/`Y`) before mode checks; completed Driver Mode bindings (`RT` regulator up, D-pad Up/Down cutoff, D-pad Right/Left damper, `B` edge-toggle injector, `RB` momentary sanders).
- **`HighlandBagpipes` timer & dispose leak fix** (`0381217`): Tracked `noteTimer`, `autoStopTimer`, and `pendingCleanups: Map<number, () => void>` inside [src/audio/bagpipes.ts](file:///home/antigravity/highland-steam-1936/src/audio/bagpipes.ts), kept `if (this.active) return;`, added `stop(immediate = false)` + `dispose()`, and called `this.bagpipes.dispose()` from `SteamAudioEngine.dispose()`.
- **Tests** (`6d5518b`): Added [tests/phase7.test.ts](file:///home/antigravity/highland-steam-1936/tests/phase7.test.ts) covering scaled wheelslip, Ross Pop valve hysteresis (`boilerLvl = 0` & `1`), Drone-lock isolation + clearing `RB`/`A` on lock + Driver Mode gamepad bindings + stale edge prevention, and `HighlandBagpipes` timer/oscillator cleanup on `dispose()`.

#### Before → After Autopilot & Sim Deltas
| Probe / Autopilot | Before Phase 7 (`c75aafc`) | After `sander:` Fix (`043c501`) | After Physics Fixes (`36ea7dc` / `6d5518b`) |
| --- | --- | --- | --- |
| `phase4` `glenmore_stopper` | `93 Gold`, `308.75 s`, `4.20 s` over | `93 Gold`, `308.48 s`, `4.18 s` over | **`93 Gold`, `309.18 s`, `4.17 s` over** (`11` shovels, `0` overfire) |
| `phase6` `glenmore_stopper` | `95 Gold`, `316 s`, `+5.0 m` | `95 Gold`, `316 s`, `+5.0 m` | **`95 Gold`, `316 s`, `+5.0 m`** |
| `phase6` `peat_moor_run` | `95 Gold`, `291 s`, `+4.8 m` | `95 Gold`, `291 s`, `+4.8 m` | **`95 Gold`, `291 s`, `+4.8 m`** |
| `phase6` `spiral_ascent` | `88 Silver`, `473 s`, `+3.4 m` | `88 Silver`, `473 s`, `+3.4 m` | **`88 Silver`, `474 s`, `+3.4 m`** |
| `phase6` `summit_descent` | `93 Gold`, `251 s`, `+4.9 m` | `93 Gold`, `251 s`, `+4.9 m` | **`93 Gold`, `251 s`, `+4.9 m`** |
| `phase6` `harbour_loop` | `93 Gold`, `203 s`, `+4.9 m` | **`93 Gold`, `197 s`, `+5.0 m`** (`-6 s`) | **`93 Gold`, `197 s`, `+5.0 m`** |
| `sim` Heavy draw @ 60 s / 90 s | `160.1 / 149.1 PSI` | — | **`160.3 / 149.2 PSI`** |
| `sim` Cruise 40 MPH end PSI | `195.0 PSI` | — | **`194.2 PSI`** (hysteresis reseat) |
| `sim` 0→30 MPH (`280 t vs 360 t`) | `29.75 s vs 38.23 s (+28.5%)` | — | **`29.75 s vs 38.32 s (+28.8%)`** |

*(Easy full-power lap `869.9 s`, `0.0%` blow-off, `0.0 s` wheelslip, and all braking distances unchanged.)*

### Phase 8: draw-call & frame-time slash (visual parity preserved)
- **Steam billboards** (`d706c81`): Added [src/world/geometryMerge.ts](file:///home/antigravity/highland-steam-1936/src/world/geometryMerge.ts) (`mergeGeometries` from `three/addons/utils/BufferGeometryUtils.js`, explicit throw on `null`, `Float32BufferAttribute` linear vertex colors). Replaced 150 `THREE.Sprite` meshes in [src/train/steam.ts](file:///home/antigravity/highland-steam-1936/src/train/steam.ts) with 1 `THREE.InstancedMesh` camera-facing billboard shader (`#include <tonemapping_fragment>`, `#include <colorspace_fragment>`, linear RGB `aColorAlpha`, zero per-frame allocs).
- **Locomotive** (`ed06051`): Merged static body parts via `StaticMeshBatcher` in [src/train/locomotive.ts](file:///home/antigravity/highland-steam-1936/src/train/locomotive.ts), kept `greenMat`/`wheelHubMat` (`setLivery`) & `headlamp` separate, instanced 6 driving wheels (`3` DC) + 4 bogie wheels (`2` DC) using Y-rotation `Math.PI` + `th - Math.PI` phase offset (no negative X scale), kept all Walschaerts rods untouched.
- **Consist** (`2b33fe7`): Merged static vehicle parts by material in [src/train/consist.ts](file:///home/antigravity/highland-steam-1936/src/train/consist.ts), instanced 19 axles across 4 world-space `InstancedMesh`es (`frustumCulled = false`), kept `coalPileMesh` dynamic, `vehicles[1].group` for passenger window cam, `setNightAndSnow()` on `windowMat`/`roofMat`, and removed per-frame `dir.clone()`.
- **Structures** (`3cdbc3e`): Merged viaducts, spiral tunnel, all 5 stations (linear vertex-colored props), and harbour by material in [src/world/structures.ts](file:///home/antigravity/highland-steam-1936/src/world/structures.ts); added `update(cameraPos)` distance culling (`2200 m` viaducts/tunnel, `1850 m` stations, `2600 m` harbour) wired in [src/main.ts](file:///home/antigravity/highland-steam-1936/src/main.ts).
- **Vegetation** (`09ba701`): Merged multi-tier crowns per species (spruce, pine, birch) in [src/world/vegetation.ts](file:///home/antigravity/highland-steam-1936/src/world/vegetation.ts) with `Float32BufferAttribute` brightening multipliers (`1.16`, `1.32`, `1.18`, `1.15`) and rescaled `swayH` in `leafMat.onBeforeCompile`.
- **Track & Terrain** (`789c5d6`): Chunked mainline ballast, bridge ballast, and merged twin rails into `600 m` spatial sectors in [src/world/track.ts](file:///home/antigravity/highland-steam-1936/src/world/track.ts) (including closed-loop wrap segment `[len-1 → 0]` with continuous UVs/normals) and culled merged station sidings (`980 m`). Amortized continuous terrain chunk builds to `<= 2` chunks/frame in [src/world/terrain.ts](file:///home/antigravity/highland-steam-1936/src/world/terrain.ts) while keeping startup, quality change, and teleports `> CHUNK_SIZE * 1.5` synchronous.
- **Cab static trim** (`eb0230e`): Merged 20 static non-interactive trim meshes in [src/train/cab.ts](file:///home/antigravity/highland-steam-1936/src/train/cab.ts) down to `4` DC, leaving all interactive raycast levers, dial gauges, firebox door/light, nameplate, water bar, and rain glass untouched.

#### Before → After Draw Calls & Triangles (`?level=glenmore_stopper&dev=1&time=dawn&wx=mist`)
| View | Before (`75cbabe`) | After Commits 1–6 (`789c5d6`) | After Commit 7 (`eb0230e`) | Reduction |
| --- | ---: | ---: | ---: | ---: |
| `s=1640` Cab (`640×360`, `cam=cab`) | `505–506 • 203.9k` | `189 • 86.6k` | **`183 • 87.3k`** | **-63.8% DC / -57.2% tris** |
| `s=1640` Chase (`640×360`, `cam=chase`) | `640–642 • 203.4k` | `224 • 88.8k` | **`208 • 88.8k`** | **-67.5% DC / -56.3% tris** |
| `s=2580` Corridor (`640×360`, `cam=chase`) | `432 • 196.0k` | **`152 • 84.9k`** | *(unchanged view)* | **-64.8% DC / -56.7% tris** |
| `s=5768` Glenmore (`640×360`, `cam=chase`) | `542–543 • 199.5k` | **`170 • 87.3k`** | *(unchanged view)* | **-68.6% DC / -56.2% tris** |
| `s=1640` Mobile (`390×844`, `cam=cab`) | `335–336 • 192.1k` | `144 • 84.4k` | **`142 • 85.2k`** | **-57.6% DC / -55.6% tris** |
| `s=1640` Desktop (`1280×720`, `cam=chase`) | *(not baselined)* | `233 • 104.6k` | — | *(screenshot timed out)* |

*(Note: Stretch targets were `< 150 DC` desktop/640×360 and `< 100 DC` mobile; remaining draw calls come from terrain chunks, visible track/vegetation sectors, dynamic actors/moments, and interactive cab controls. Headless software WebGL remains `1–4 FPS`, so `1280×720` `capturePage` still timed out.)*

### Phase 9: full-line visual polish & authentic steam stakes
- **Full-loop terrain & trees** (`ed6dd5a`): Removed `uLegStartXZ`/`uLegEndXZ` capsule mask in [src/world/terrain.ts](file:///home/antigravity/highland-steam-1936/src/world/terrain.ts) so moss, golden bracken, and heather blend naturally across all non-rock, non-snow slopes (`0` extra DC). Removed `inLeg` restriction in [src/world/vegetation.ts](file:///home/antigravity/highland-steam-1936/src/world/vegetation.ts) with biome/elevation species selection (Spruce + Pine + Birch in glens/loch/harbour; Spruce + Pine on moor margins; pure Spruce `>= 125 m`).
- **Westinghouse main reservoir** (`b492e1e`): Added `mainReservoirPSI` (`40..115`, start `110`) and `lowAirWarn` (`< 75 PSI`) in [src/train/physics.ts](file:///home/antigravity/highland-steam-1936/src/train/physics.ts) with steam-compressor recharge (`boilerPSI > 70`), pipe-release draw, reachable pipe ceiling `Math.min(targetPipePSI, mainReservoirPSI)`, and low-air cylinder pressure cap (`< 72 PSI`). Added Callum advisory in [src/career/fireman.ts](file:///home/antigravity/highland-steam-1936/src/career/fireman.ts) and compact `90 / R110` readout + `.warn` tint inside `#pill-brake` in [src/ui/hud.ts](file:///home/antigravity/highland-steam-1936/src/ui/hud.ts).
- **Sight glass, fusible plug & downhill runaway** (`2c808c3`): Added `waterGlassPct` (grade-affected slosh bound to [src/train/cab.ts](file:///home/antigravity/highland-steam-1936/src/train/cab.ts)), `dryCrownSec` gated on `waterGlassPct < 5 && fireboxTempF > 600` (`>= 8 s` blows fusible plug, douses fire, vents boiler; `refillSupplies()` cannot repair it), `LevelRunner` fail reason + `buildCallumTip` water/injector tip, and valve/back-pressure `valveTaper` + `42.0 m/s` runaway ceiling.
- **Leg 5 (`harbour_loop`) & route landmarks** (`3de8404`): Added 3 scripted semaphore signals to [src/game/levels/harbourLoop.ts](file:///home/antigravity/highland-steam-1936/src/game/levels/harbourLoop.ts), exported `ROUTE_LANDMARKS` & `route.landmarks` in [src/world/routeData.ts](file:///home/antigravity/highland-steam-1936/src/world/routeData.ts) (`summitS = 16400`), wrapped resolved signal/speed-zone arc lengths with `wrapMod` in [src/game/scoring.ts](file:///home/antigravity/highland-steam-1936/src/game/scoring.ts), and fixed drifted landmarks in [src/ui/routeMap.ts](file:///home/antigravity/highland-steam-1936/src/ui/routeMap.ts).
- **Tests** (`a1530ac`): Added [tests/phase9.test.ts](file:///home/antigravity/highland-steam-1936/tests/phase9.test.ts) covering normal stop vs brake fanning + pipe ceiling + recharge, downhill sight-glass slosh blowing fusible plug & failing `LevelRunner`, `-3.4%` runaway vs `<= 30.0 m/s` level envelope, and `harbour_loop` signals/`route.landmarks`.

#### Before → After Draw Calls & Sim
| View | Phase 8 (`eb0230e`) | Phase 9 (`a1530ac`) | Delta |
| --- | ---: | ---: | ---: |
| `s=1640` Cab (`640×360`, `cam=cab`) | `183 • 87.3k` | **`185 • 87.4k`** | `+2 DC` |
| `s=1640` Chase (`640×360`, `cam=chase`) | `208 • 88.8k` | **`206 • 88.6k`** | `-2 DC` |
| `s=5768` Glenmore (`640×360`, `cam=chase`) | `170 • 87.3k` | **`160 • 88.3k`** | `-10 DC` |
| `s=9383` Peat Moor (`640×360`, non-Leg-1) | — | **`142 • 79.5k`** | *(new view)* |
| `s=19572` Fishing Harbour (`640×360`, non-Leg-1) | — | **`158 • 86.4k`** | *(new view)* |
| `s=1640` Mobile Driver (`390×844`, `cam=cab`) | `142 • 85.2k` | **`140 • 85.0k`** | `-2 DC` (`BRAKE 90 / R112`, `☰` `384 px`) |

- `npm run sim`: Full-Power Easy Lap `869.9 s → 843.0 s`, avg/max **`52.6 / 67.1 → 54.2 / 87.5 MPH`** (true `-3.4%` runaway); all braking distances, boiler probes, and 5 autopilots (`95 / 95 / 88 / 93 / 93`) unchanged.

### Phase 10: correctness, career clarity & atmospheric polish
- **Seam, scoring, camera safety & modal pause** (`60dfbad`): Fixed `sampleGradientAhead()` wraparound seam with `wrapMod` + `computeSignedStationOffset`; added largest-remainder `maxStop`/`maxPunctuality`/`maxComfort`/`maxDiscipline` (always summing to `100`) to `LevelScoreBreakdown` and `ResultsModal`; unified `syncPausedState()` across all 6 modals (`photoMode`, `logbook`, `depot`, `resultsModal`, `routeMap`, `accessibility`); clamped `chase`/`trackside` camera Y above terrain (`+1.8 m`) outside tunnels and replaced `Math.random()` cab `slipShake` with time-accumulated multi-sine oscillation; switched `moments.ts` proximity checks to `computeSignedStationOffset`.
- **Audio routing & async postcard export** (`1b26a8c`): Split rain patter onto dedicated `rainGain` routed to `envBus` (keeping `sandGain` solely on `steamBus`); added procedural noise-envelope fallbacks in `playShovelCoal()` and `playLeverClank()`; switched `PhotoModeOverlay` PNG export to async `out.toBlob()` + `URL.createObjectURL()` cleanup.
- **Career ranks, pace delta & 3-state mode** (`8185f98`): Added `rewardBonus: 100` to `GLENMORE_STOPPER`; derived `getDriverRank()` (`0+`/`150+`/`350+`/`600+`) and `getDiscountedCost()` applied consistently in `GameSession` and `DepotModal`; clarified `LogbookModal` sections & weight badges; added `legLengthM`, live signed `±M:SS` `paceDeltaSec` (after `8 s`), lateness-only `40 s` Ghost Signal allowance on `peat_moor_run`, `comfortDropPulse` animation on `#comfort-fill`, and 3-state mode cycle (`Easy Mode` → `Driver + Callum` → `Full Manual` / `Driver (No AI)`) wired to both HUD button and Gamepad `Y` (`onModeCycle`), synced with `AccessibilityModal`.
- **Approach-controlled red signals & cab peek-out toggle** (`8865937`): Added `approachClearBelowMPH`/`approachClearDistM` on level signals (`sig_cairn_app` & `sig_pine_app`: `'red'`, clear to `'yellow'` below `20 MPH` within `420 m`); added null-initialized `prevS` and deduplicated `spadSignalIds` SPAD detection in `LevelRunner`, live `setSignalAspect()` sync in `RailwayOperations` (disabling Free-Roam 4 s red timer in `scriptedMode`); added smoothly blended `cabLeanOut` toggle (`Digit1` while in `cab`, with brief toast).
- **Triplanar cliffs, PBR pruning & sky-dome clouds** (`8f0e892`): Pruned 6 unbound terrain maps (`grass/peat/snow` normals + all 4 terrain roughness maps) from `loadWorldTextures()`; bound `textures.rock.normalMap` with triplanar rock sampling & sign-aware Whiteout normal blending (`rockMask > 0.08`) + slope cavity shading in `terrain.ts`; replaced 12 `THREE.Sprite` clouds with 2-octave wind-drifted procedural fBM clouds in `atmosphere.ts`.
- **GPU-advected precipitation, wet rails & batched deer** (`9ef8ea9`): Replaced CPU `THREE.Points` with 2 GPU-advected `THREE.InstancedMesh` quad shaders (wrapped CPU drift `uOffset`, camera-centered vertex wrapping, `uRelVel` streak tilting, zero per-frame JS loops/uploads); added `TrackSystem.setRailWetness()` unified with `setSnowCover()` via `applySurfaceState()`; batched Red Deer with shared materials via `StaticMeshBatcher` (`4` DC total) with bounding leap + pitch tilt animation.
- **Tests**: Added `tests/phase10.test.ts` (6 new tests) and updated `tests/phase6.test.ts` autopilot to obey approach-controlled red signals (`0` SPADs across all 5 levels).

#### Before → After Draw Calls & Triangles
| View | Phase 9 (`a1530ac`) | Phase 10 | Delta |
| --- | ---: | ---: | ---: |
| `s=1640` Cab (`640×360`, lean-out) | `185 • 87.4k` | **`164 • 87.4k`** | **-21 DC** |
| `s=1640` Cab (`640×360`, inside-cab) | — | **`165 • 87.4k`** | *(new view)* |
| `s=1640` Chase (`640×360`, dawn mist) | `206 • 88.6k` | **`185 • 88.6k`** | **-21 DC** |
| `s=4157` Glenmore Viaduct (`640×360`, golden clear) | — | **`142 • 89.3k`** | *(new view)* |
| `s=19572` Fishing Harbour (`640×360`, dusk rain) | `158 • 86.4k` | **`154 • 87.0k`** | **-4 DC** |
| `s=1640` Mobile Driver (`390×844`) | `140 • 85.0k` | **`119 • 85.0k`** | **-21 DC** |

## Verification Summary (End of Phase 10)
- `npm run typecheck:all`: passed (zero errors across `src/`, `tests/`, `scripts/`).
- `npm run build`: passed (`dist/assets/index-BDF9L4DI.js`, `895.02 kB`, `index-B7xUsQGB.css`, `24.57 kB`).
- `npm test`: **46/46 passed** (all 5 Driver-mode autopilots: `glenmore_stopper` 95 Gold, `peat_moor_run` 94 Gold, `spiral_ascent` 82 Silver, `summit_descent` 93 Gold, `harbour_loop` 93 Gold — **0 SPADs**).
- `npm run sim`: passed deterministically (identical to Phase 9 baseline: `843.0 s`, `54.2 / 87.5 MPH`, all braking/boiler probes unchanged).
- Browser check (`http://localhost:4173`, zero unexpected JS/page errors; expected HTTP `403` on `/assets/audio/*.wav` in sandbox): Cab lean-out & `Digit1` interior view, Chase sky-dome clouds, Glenmore cliffs, Fishing Harbour dusk rain streaks & wet rails, and Mobile `390×844` 3-state mode cycle + `Route Map`/`Settings` modal pause all verified clean.

## Manual Checks Still Needed (User)
- **Real-device frame rate** & feel across GPU rain/snow, triplanar cliffs, and procedural sky-dome clouds
- **Inside-cab driving UX** (`Digit1` toggle) — raycast lever reachability and gauge readability
- **Audio bus separation** (rain on Environment vs. sanders on Steam) & **procedural foley fallbacks** (`F` shovel, lever clank)
- **Gamepad `Y` 3-state cycle**, **touch controls**, and **high-DPR async postcard PNG export**

### Phase 11: shared PBR lighting, hero 1936 train (5 carriages) & grounded track
- **Cached sky IBL & grounded shadows** (`96c13e2`): Added `bakeEnvironment()` in `src/world/atmosphere.ts` (radius-`10` offscreen IBL sky sphere inside `PMREMGenerator.fromScene()`'s frustum, lower hemisphere blended to `hemiGround` so undersides don't glow) assigned to `scene.environment` across all tiers and dimmed to `0.10` inside Ben Kestrel Spiral Tunnel (`0.72` open air). Replaced `PCFSoftShadowMap` with `THREE.PCFShadowMap` (`1024×1024` on `high`/`medium`, off on `low`/`mobile`), centered `sun.target` `32 m` behind the locomotive with `±54 m` (`high`) / `±48 m` (`medium`) frustum covering the full train, and added `?quality=` dev override in `src/main.ts`.
- **High-craft PBR textures** (`6574805`): Upgraded `scripts/generate-pbr-textures.mjs` (`ballast` Voronoi crushed granite + dark centerline oil/soot/rust stain at `u ≈ 0.36..0.64`; neutralized high-value riveted `loco_green` for clean tinting across all 4 liveries; double gold/black waist lining on `coach_crimson`; added `coach_cream` upper lacquer panels with door seams & eaves shadow). Updated `highland42.boilerHex` to true Brunswick Green (`0x1e4d33`) in `src/career/runs.ts` and documented in `ASSETS.md`.
- **Hero 4-6-0 locomotive** (`644a786`): Tapered `LatheGeometry` boiler barrel stepping into curved-shoulder Belpaire firebox, flared copper-capped chimney capped at `y = 4.00 m` (`chimneyLocal = (0, 4.02, -7.35)`), skirted cast steam dome, Ross Pop safety bonnet, twin chime whistle, unobstructed riveted black smokebox door & dart handles with compact `HIGHLAND EXPRESS` headboard low above buffer beam, curved splashers w/ brass beading, `TubeGeometry` handrails on brass stanchions, external curved steam pipes, detailed buffer beam (vacuum hose, coupling link, flanged buffers), exterior cab shell cleared from `cab.ts` (`x = ±1.38`, thickness `0.07`, handrails `±1.40`), crescent balance weights on spoked driving wheels, `castShadow`/`receiveShadow` on primary meshes, and exported `LOCO_BOUNDS`.
- **Hero 6-wheel tender & 5 tumblehome carriages** (`82945a9` + roof/DC fix): Upgraded tender with flared coal coping, panelled sides, outside axleboxes/leaf springs, rear ladder/buffers, instanced spoked wheels (`r = 0.54`), preserved dynamic `coalPileMesh`, and `setLivery(boilerHex)` wired in `src/main.ts`. Expanded consist to 5 articulated carriages (`NO. 4201 • FIRST` `13.2 m`, `NO. 4202 • THIRD` `13.2 m`, `NO. 4203 • DINING` `13.2 m`, `NO. 4204 • THIRD` `13.2 m`, `NO. 4205 • BRAKE THIRD` `11.4 m`, `64.2 m` rake, `0.78 m` gangways) with extruded curved tumblehome bodies, planar Z-Y UVs, recessed multi-pane compartment windows (dark reflective glass + warm dusk glow), corrugated gangways, bogie sideframes/springs, underframe truss rods, and instanced spoked wheels (`r = 0.46`). **Browser-caught fix:** replaced sideways-rotated `CylinderGeometry` coach roof with an explicit extruded elliptical arch centered at `x = 0` pointing `+Y`, and consolidated `winFrameMat`/`bellowsMat` into `crimsonMat`/`ironMat` (`-10 DC` across the 5 carriages).
- **Railhead vertex colors & shadow receivers** (`dcdb88b`): Differentiated gleaming steel railhead (`#d8e0e8`) vs. weathered rusty web/foot (`#5c4338`) via vertex colors (`0` extra DC) propagated in **both** `buildChunkedRibbon()` and `buildOffsetTrack()` (station sidings). Enabled `receiveShadow = true` on mainline/bridge/siding ballast, instanced sleepers, viaducts, and station platforms.
- **Tests**: Added `tests/phase11.test.ts` (4 new headless contract tests — **50/50 passing**).

#### Before → After Draw Calls & Triangles
| View | Phase 10 (`0c898b2`) | Phase 11 | Notes |
| --- | ---: | ---: | --- |
| `s=1640` Cab (`640×360`, lean-out) | `164 • 87.4k` | **`166 • 117.4k`** | `+2 DC` (hero loco detail, unobstructed) |
| `s=1640` Cab (`640×360`, inside-cab) | `165 • 87.4k` | **`184 • 118.2k`** | `<= 185 DC`, gauges & levers clear |
| `s=1640` Chase (`1280×720`, `?quality=high`, shadows+IBL) | `185 • 88.6k` *(640px, no shadow)* | **`237 • 187.6k`** | Includes `1024×1024` shadow pass + 5 spoked carriages |
| `s=2580` Chase Golden Hour (`1280×720`, `?quality=high`) | — | **`182 • 186.0k`** | Fixed roof arch, right-side livery + shadows crisp |
| `s=19572` Fishing Harbour Dusk Rain (`1280×720`, `?quality=high`) | `154 • 87.0k` *(640px)* | **`242 • 192.4k`** | Warm dusk windows + wet IBL + rain |
| `s=1640` Coach Window (`1280×720`, `cam=passenger`) | — | **`271 • 169.6k`** | Roof fix cleared Camera 5 view |
| `s=12164` Ben Kestrel Tunnel (`1280×720`) | — | **`247 • 200.4k`** | Zero clipping, dimmed `0.10` IBL |
| `s=1640` Mobile (`390×844`, Chase Dawn Mist) | `119 • 85.0k` | **`144 • 117.4k`** | `+4 DC` over `140` target (5 carriages + spoked wheels) |

## Verification Summary (End of Phase 11)
- `npm run assets`: passed (regenerated all 14 PBR texture sets including new `coach_cream`).
- `npm run typecheck:all`: passed (zero errors across `src/`, `tests/`, `scripts/`).
- `npm run build`: passed (`dist/assets/index-B7jmhMYw.js` `889K`, `index-B7xUsQGB.css` `24K`).
- `npm test`: **50/50 passed** (all 5 Driver-mode autopilots unchanged: `95 Gold / 94 Gold / 82 Silver / 93 Gold / 93 Gold`, **0 SPADs**).
- `npm run sim`: passed deterministically (identical to Phase 10: `843.0 s`, `54.2 / 87.5 MPH`, all braking/boiler probes unchanged).
- Browser check (`http://localhost:4173`, `0` non-audio console errors; expected `403` on `/assets/audio/*.wav`): visually verified hero 4-6-0 silhouette, copper chimney, spoked driving/tender/bogie wheels, Brunswick green + Crimson Lake & Cream 5-carriage rake, fixed centered extruded roofs on both sides, Voronoi oil-stained ballast, gleaming railheads vs. rusty webs, grounded shadows, dimmed tunnel IBL, and clear Camera 5. **Phase 12 note:** a couple of low-poly trees on the steep hillside above `s=2580` float slightly — good target for Phase 12 (Highland world cohesion).

## Manual Checks Still Needed (User)
- **Real-device desktop & mobile FPS** with `PMREM` sky IBL + `1024×1024` `PCFShadowMap` + 5 spoked carriages (check whether mobile `144 DC` feels smooth or needs further coach-batch merging)
- **Depot livery switch visual check** across all 4 locomotives (`Highland No. 42`, `Caledonian Express No. 123`, `Ben Nevis Mogul No. 88`, `Golden Sovereign No. 1`) confirming tender matches locomotive cleanly
- **Confirm zero `PCFSoftShadowMap` deprecation warnings** in real browser DevTools console (sandbox webview HUD only surfaces errors)
- **Audio & controls**: valve-gear/exhaust sync visually vs. chuff cadence, touch controls, gamepad `Y` 3-state cycle, and postcard PNG export

### Phase 12: gameplay truth, input hygiene & first-run loop
- **Unify 3D `STOP` board, speed limits/boards & braking-board disposal** (`c44ab5e`): Exported `STOP_BOARD_LOCAL_Z = -9.0`, `resolveSpeedLimitAtS()`, and `buildScriptedSpeedBoardSpecs()` in `src/world/operationsLogic.ts`. Moved physical 3D `STOP` boards to `z = -9.0 m` (aligning loco nose at `-9.08 m` with `st.s` `0 m` stop mark). Added `speedBonusMPH` sync on `LevelRunner` and passed `level.defaultLimitMPH` into `RailwayOperations.setScriptedLevel()` so HUD limits, 3D speed boards, and level scoring stay identical (including wrapped `s = 0` zones). Suppressed Free Roam `-£40`/`-£5` cash fines inside `scriptedMode` and added `disposeGroupChildren()` to eliminate braking-board/speed-board GPU leaks on retry.
- **Input hygiene, pause gating, Easy `Space` ramp & Callum cooldown** (`500a006`): Added `setPaused()`/`isInputBlocked()` and changed Easy Mode `Space` clamp from `[-1, 0]` to `[-1, 1]` in `src/train/controls.ts` so braking smoothly eases off power. Added `setPaused()` on `SteamAudioEngine`, `timeSinceShovelSec >= 6.5` cooldown on assisting `CallumFireman`, `window` `blur` cleanup + pause/photo-look guards in `src/app/inputBinder.ts`, `closeAllModals()`, `onCabLeanToggle` toast feedback, and `isPaused` gating for `cab.update`, `cameraRig.update`, and `audio.update` in `src/main.ts`.
- **Sight-glass water truth, alert split & Free Roam shed repair** (`0a2d9e4`): Added `SteamPhysics.repairFusiblePlug()` (keeping `refillSupplies()` non-repairing), `#btn-shed-repair` in Free Roam, dedicated `#boiler-banner` separated from `#slip-banner` so wheelslip can never mask critical water/crown-sheet/air warnings, and bound the HUD water bar to grade-sloshed `waterGlassPct` with `▴`/`▾` slosh indicators.
- **Leg 1 default boot, `spiral_ascent` `465 s` & Next-Leg chaining** (`f7c76e1`): Raised `SPIRAL_ASCENT.bookedTimeSec` from `420 → 465 s`, exported `getNextFullLevel()`, narrowed short-stop auto-finish to `signedDist <= 28 m` (allowing forward creep from early stops), added `#res-next` / `onNextLeg` to `ResultsModal` (chaining Legs 1→5), and defaulted normal boots (`/` without `?dev=1`, `?freeroam=1`, or `?level=`) straight into **Leg 1 ("The Glenmore Stopper")**.
- **Tests**: Added `tests/phase12.test.ts` (6 new headless contract tests — **56/56 passing**).

#### Before → After Autopilot & Sim Deltas
| Probe / Autopilot | Before Phase 12 (Phase 11) | After Phase 12 | Delta |
| --- | --- | --- | --- |
| `phase4` `glenmore_stopper` | `93 Gold`, `309.18 s`, `4.17 s` over | **`93 Gold`, `309.18 s`, `4.89 m` short, `100%` comfort, `11` shovels** | Unchanged |
| `phase6` `glenmore_stopper` | `95 Gold`, `316 s`, `+5.0 m` | **`95 Gold`, `316 s`, `+5.0 m`, `99%` comfort** | Unchanged |
| `phase6` `peat_moor_run` | `94 Gold`, `291 s`, `+4.8 m` | **`94 Gold`, `313 s`, `+4.8 m`, `97%` comfort** | Same score/medal (`0` SPADs) |
| `phase6` `spiral_ascent` | `82–88 Silver`, `474 s` vs `420 s` | **`94 Gold`, `493 s` vs `465 s`, `+3.5 m`, `99%` comfort** | **+6 to +12 pts (Silver → Gold)** |
| `phase6` `summit_descent` | `93 Gold`, `251 s`, `+4.9 m` | **`93 Gold`, `251 s`, `+4.9 m`, `100%` comfort** | Unchanged |
| `phase6` `harbour_loop` | `93 Gold`, `197 s`, `+5.0 m` | **`93 Gold`, `197 s`, `+5.0 m`, `100%` comfort** | Unchanged |
| `npm run sim` Full-Power Easy Lap | `843.0 s`, `54.2 / 87.5 MPH` | **`843.0 s`, `54.2 / 87.5 MPH`** | Identical |

## Verification Summary (End of Phase 12)
- `npm run typecheck:all`: passed (zero errors across `src/`, `tests/`, `scripts/`).
- `npm run build`: passed (`dist/assets/index-DKTFAmgy.js` `915.59 kB` / `246.33 kB` gzip, `index-B7xUsQGB.css` `24.57 kB`).
- `npm test`: **56/56 passed** (`0` failed, `0` skipped).
- `npm run sim`: passed deterministically (identical to Phase 11 baseline).
- Browser check (`http://localhost:4173`, `0` non-audio console errors; expected `403` on `/assets/audio/*.wav` in sandbox):
  - Default `/` at `1280×720` DOM verified straight into **Leg 1 ("The Glenmore Stopper — Booked 5:00")** (`#level-hud-strip`, `#btn-level-retry`, `#prompt-banner`, `20 MPH` plaque, `#onboarding-hint`/`#btn-shed-repair`/`#boiler-banner` hidden); desktop screenshot captured at `770×433` (`?quality=low`, software WebGL compositor timed out at `1280×720`). Note: existing narrow-desktop `770px` `Log` button overlap against `#level-hud-strip`/`#onboarding-hint` remains scheduled for Phase 17 UI polish.
  - Mobile `390×844` `/` verified clean zero-overlap Leg 1 HUD layout with gradient strip, Comfort, `Retry`, prompt banner, and sight-glass `WATER 78%`.
  - `?dev=1&s=5784&cam=chase&time=golden&wx=clear` verified Free Roam + `Inspect` button AND visually confirmed the 3D white/red `STOP` board now stands right beside the locomotive front buffer beam at Glenmore Bridge (`DISTANCE: 0 m`).
  - `?freeroam=1` at `1280×720` verified clean Free Roam launch without dev drawer (`#btn-dev-toggle` & `#dev-drawer` absent).

## Manual Checks Still Needed (User)
- **Audio pause & resume feel** when opening/closing Logbook, Depot, Map, Settings, Photo Mode, and Results Modal
- **Easy Mode `Space` braking feel** (smooth ramp down from full power without sudden jerk) and **Driver Mode `Digit1` cab lean-out toast**
- **Real-device frame rate & draw-call stats** on desktop `1280×720` and mobile `390×844`, plus **touch controls & gamepad `Y`/pause behavior**
- **Full end-to-end Leg 1 → Next Leg → Leg 5 chaining** and **Free Roam Shed Repair** after a downhill fusible-plug blowout

### Phase 13: Hero Train Craft, PBR & Shader Truth, Sculpted Cab, Coupling & Terrain/Portal Clearance
- **Terrain LOD clearances, tunnel portal arch cutouts & smooth Chase camera** (`e83b81a`): Added `corridorPadM` widening on `buildChunkGeometry()` in `src/world/terrainMath.ts` / `src/world/terrain.ts` (preserving `corridorPadM = 0` default for analytical queries and `tests/phase3.test.ts`), guaranteed a `3×3` (`1536 m × 1536 m`) LOD 0 carpet centered on focus, switched chunk rebuild trigger to `128 m` quarter-chunk cells with `CHUNK_BUILD_BUDGET = 4`, and cut `r = 3.42 m` tunnel portal archways via `isInsidePortalArch()` + GLSL fragment `discard` at both Ben Kestrel mouths. Eliminated the 180° Chase-cam tunnel flip and instant station snap in `src/app/cameraRig.ts` (smooth exponential rear framing clamped cleanly inside the `6.80 m` bore crown, `resetChaseSmoothing()` called on `jumpToS`).
- **OpenGL `+Y` normals, grayscale roughness PNGs & pruned textures** (`78f77a5`): Flipped tangent-space normal `ny` from `-dy` to `+dy` in `scripts/generate-pbr-textures.mjs`, added single-channel 8-bit grayscale PNG writer (`colorType = 0`) for roughness maps, softened `cast_iron` (`strength = 5.4`, `rough 0.50..0.88`), removed 7 unused terrain PNGs (`grass_meadow`, `peat_moor`, `snow_alpine` normal/roughness + `granite_rock_roughness`), ran `npm run assets` (`11M / 42 files → 8.7M / 35 files`), and calibrated `roughness: 1.0` wherever `roughnessMap` is bound (`locomotive.ts`, `consist.ts`, `cab.ts`).
- **Unified ACES + sRGB shaders & dark Ben Kestrel Tunnel** (`6ad9dc9`): Appended `#include <tonemapping_fragment>` + `#include <colorspace_fragment>` across terrain, water, sky dome, sun shafts, rain, and snow (leaving `iblMat` untonemapped linear HDR for PMREM), recalibrated terrain biome literals to linear-sRGB without raw-linear hacks (eliminating pale glowing distant trees in dusk fog), and smoothly attenuated `sun`/`hemi`/`fill`/`environmentIntensity` inside Ben Kestrel Tunnel via `tunnelLightBlend` in `src/main.ts`.
- **Forward-rolling wheels, standard-gauge fit, solid couplings & exterior polish** (`d15f190`): Negated visual wheel/valve-gear spin (`WHEEL_SPIN_SIGN = -1`, `CONSIST_WHEEL_SPIN_SIGN = -1`), tucked wheel flanges inside `HALF_GAUGE` (`DRIVER_WHEEL_X = 0.745`, `BOGIE_WHEEL_X = 0.735`, `CONSIST_AXLE_XSPAN = 1.52`), extended loco main frame to `z = +2.74` with rear dragbox/rubbing buffers/forged drawbar/safety chains/hoses/fallplate/steps, added tender front dragbox/rubbing blocks/deck/grab rails and rear screw coupling bar/vacuum hose, removed misplaced gangway bellows on Coach 0 front & Brake Van rear (exposing unobstructed red tail lamp) with kissing head-to-head buffers (`9.97 m`) and inter-coach drawbars/hoses, switched coach numberplates to lit `MeshStandardMaterial`, fixed driving-wheel splasher Euler orientation (removed erroneous `rotation.y`), replaced single-sided cab roof with extruded elliptical arch (`<= 3.96 m`), added smokebox saddle, stepped running board over outside valve chests, replaced hard headlamp cone with custom soft axial+Fresnel volumetric shader, refined Walschaerts linkage + `valveSpindle`, wired dynamic Depot headboard (`setHeadboard`), and decoupled tender `coalPileMesh` from firebox `coalBed` (driven from cumulative `shovelCount`).
- **Sculpted 1936 interactive 3D cab interior & labeled controls** (`5af7acf`): Overhauled `src/train/cab.ts` with beveled Belpaire backhead, lagging bands/rivets, recessed arched firehole & sill, timber plank floor + treadplate apron, arched front bulkhead matching exterior roof, 4 roof carlines, padded leather armrests & tip-up seats, real overhead brass cab lamp `PointLight` (removing self-emissive wood), `256×256` numbered vintage cream gauges with digital readout pill behind glass covers, cylindrical Klinger water sight glass strictly below copper manifold, curved brass regulator quadrant clear below gauges, floor-anchored reverser pedestal & Westinghouse brake stand, roof-anchored whistle clear of right spectacle, etched brass control tags, and live `setHoveredControl()` highlight wired in `src/app/inputBinder.ts` + `src/main.ts`.
- **Tests**: Added `tests/phase13.test.ts` (6 new headless contract tests — **62/62 passing**) + minimal `node:fs`/`node:path` shims in `tests/node-shims.d.ts`.

#### Before → After Metrics
| Metric | Before Phase 13 (Phase 12) | After Phase 13 | Delta |
| --- | ---: | ---: | ---: |
| Terrain encroachments (LOD 0, all 4 tiers) | `up to +35.4 m` (adjacent LOD1/2 + plugged portals) | **`0` non-tunnel encroachments** | Eliminated |
| Non-spiral LOD 1/2 encroachments | `52..1,955` samples | **`0` samples** (within `380 m + cellStep` protected by `3×3` LOD 0 carpet) | Eliminated |
| Chase cam jump at Ben Kestrel lower / upper portal | `~34 m` (180° teleport) | **`1.245 m / 0.794 m`** (always behind tender, `<= 4.51 m` above rail) | Eliminated |
| `public/assets/textures` size / file count | `11M` / `42` PNGs | **`8.7M` (`8856 KB`) / `35` PNGs** | **-2.3 MB / -7 files** |
| Automated tests (`npm test`) | `56/56` | **`62/62`** | **+6 tests** |
| Production JS bundle (`dist/assets/index-*.js`) | `915.59 kB` (`246.33 kB` gzip) | **`933.77 kB` (`251.97 kB` gzip)** | `+18.18 kB` (`+5.64 kB` gzip) |
| `npm run sim` Full-Power Easy Lap | `843.0 s`, `54.2 / 87.5 MPH` | **`843.0 s`, `54.2 / 87.5 MPH`** | Identical |

## Verification Summary (End of Phase 13)
- `npm run typecheck:all`: passed (zero errors across `src/`, `tests/`, `scripts/`).
- `npm run build`: passed (`dist/assets/index-DibBs6H2.js` `933.77 kB` / `251.97 kB` gzip, `index-B7xUsQGB.css` `24.57 kB`).
- `npm test`: **62/62 passed** (`0` failed, `0` skipped; all 5 full-loop autopilots remain Gold `95 / 94 / 94 / 93 / 93`, `0` SPADs).
- `npm run sim`: passed deterministically (identical to Phase 12 baseline).
- Browser check (`http://localhost:4173`, zero console/WebGL/shader errors; expected `403` on `/assets/audio/*.wav` ignored):
  - `1280×720` `/` DOM verified straight into Leg 1 (`#level-hud-strip`, `#btn-level-retry`, `20 MPH`, `Water 78%`).
  - `770×433` (`?quality=low`) screenshots inspected: Inside Cab (`final_step_34.png` — sculpted Belpaire backhead, numbered gauges, Klinger sight glass, regulator quadrant, nameplate, brake stand, reverser, firebox glow), Golden Hour Chase `s=2580` (`final_step_42.png` — solid loco-tender-coach couplings, splashers, arched roof, ACES fog), Lower Portal `s=11448` (`final_step_48.png` — unobstructed `BEN KESTREL` archway), Inside Tunnel `s=11545` (`final_step_54.png` — smooth rear Chase framing, dark bore, lit cab dials, soft volumetric headlamp beam), Dusk Rain Harbour `s=19572` (`final_step_60.png` — unified ACES dusk fog with zero glowing white distant trees, soft headlamp glow, live `WATER 69% ▾` slosh), and Mobile `390×844` Leg 1 (`final_step_66.png` — zero HUD overlap).
  - **Notes logged for Phase 14 / Phase 17:** Pre-existing `structures.ts` black `collarGeo` rectangle protrudes slightly behind the masonry coping around `BEN KESTREL` portal mouth, one telegraph pole stands inside the right wing wall, a couple of hillside trees float slightly above `s=2580`, and at narrow `770px` desktop the transient departure toast overlaps the top-right `Log` button.

## Manual Checks Still Needed (User)
- **Live tunnel drive-through** across both Ben Kestrel portals (confirm smooth rear Chase camera transition, unobstructed archways, dark bore lighting, and zero terrain pop/teleport)
- **3D cab interior drag & hover feel** (`Digit1` inside footplate — regulator/reverser/brake/damper/whistle hover glow, dragging ergonomics, gauge legibility in daylight & dark tunnel)
- **Forward wheel spin & Walschaerts valve-gear sync** visually while starting/rolling forward, plus **Depot locomotive headboard & livery switching** across all 4 engines
- **Audio, real-device FPS, touch controls, and gamepad** across desktop `1280×720` and mobile `390×844`

### Phase 14: World Craft, Cab Shell/Wainscoting Polish, Grounded Forests/Viaducts, Victorian Stations & Harbour
- **Sculpted cab shell, riveted steel front bulkhead, framed wainscoting & tubular brass railings** (`36bb303`): Replaced boxy cab exterior sides in `src/train/locomotive.ts` with an extruded steel cab side sheet (`cabSideShape`, rounded-corner Victorian window, planar UVs), half-round brass window sill moulding, waist beading, crimson/brass numberplate frame, and 3 cast-brass stanchions on the exterior grab rail. Upgraded `src/train/cab.ts` with framed raised-stile Victorian mahogany wainscoting (`outer edge 1.330 <= 1.34`), dado/skirting/riveted kickplate, rounded leather armrest bolster, brass-framed sliding side window sash, front & rear doorway tubular brass grab rails with stanchion bosses, overhead roof grip rails, sculpted tip-up seats with brass piping, brass-clipped Working Timetable clipboard, turned brass oil can, riveted dark cast-iron arched front bulkhead, corner gussets with brass rivets, curved brass arch fillet trim, curved tongue-and-groove matchboard ceiling lining, and 12 bolted retaining studs around each spectacle bezel.
- **Grounded forests, boulders, upgraded silhouettes & clean telegraph line** (`4770c54`, `2601312`): Exported `TREE_MAX_SLOPE = 0.58`, `TREE_ROOT_EMBED_M = 2.6`, `POLE_PORTAL_CLEARANCE_M = 32`, `POLE_VIADUCT_CLEARANCE_M = 20`, `POLE_MAX_TRACK_DROP_M = 4.5`, `computeTerrainSlope()`, and `isTelegraphPoleAllowed()` in `src/world/vegetation.ts`. Rejected steep slopes for both trees and boulders (re-checked after Pinecrest snow-ridge capture), seated trees at `min(y - slope * 1.4, yMin + 0.35)` with deep flared trunks (`-2.6 m`), upgraded silhouettes within 1 merged crown draw call per species (4-tier 7-sided spruce, 3-puff Scots pine with upper boughs, 3-puff airy silver birch), embedded boulders (`y - 0.35 - slope * 1.1`), filtered telegraph poles (`253` allowed, `47` rejected — clears portals, viaducts, and deep gorge lips), merged ceramic insulator nubs onto crossbars, and switched catenary wires to fog-aware lit `MeshStandardMaterial`.
- **Grounded viaduct piers, solid approach abutments, masonry UV scaling & clean Ben Kestrel portals** (`3a7ed81`, `2601312`): Exported `VIADUCT_APPROACH_LEN_M = 44` and `PORTAL_COLLAR_BOUNDS = { halfWidth: 6.9, maxY: 8.4, frontZ: -1.1 }` in `src/world/structures.ts`; set `stoneMat.roughness = 1.0`; grounded all piers below terrain (`worstPierEmbedM = 12.65 m`) with stringcourses & parapet refuge pilasters; built solid `44 m` battered stone approach abutments and stepped end piers at both ends of Glenmore & Kestrel Gorge; scaled pier/abutment/retaining-wall masonry UVs proportionally (`tileM = 6.0`, retaining wall top dropped below deck to `-1.65` to remove coplanar seam); tucked portal backing collar strictly behind the headwall (`frontZ = -1.1`); sculpted raised voussoir arch rings, keystones (`y = 6.72, h = 0.86` clear below plaque `y = 7.94, h = 1.18`), stepped corner pilasters, and wing-wall coping caps.
- **Victorian architectural parity across all 5 stations & sculpted fishing harbour** (`93ded8a`): Removed the `isLegStation` gate so all 5 stations share stone masonry walls (`stoneMat`, unused `mahoganyMat` removed), plinths, quoins, paneled mahogany doors, mullioned lit windows, pitched slate roofs, chimneys with terracotta pots, canopy valances, goods-shed details, white platform-edge safety lines, waiting benches, and tinned-steel milk churns. Added 2-storey Victorian Signal Boxes on the siding side of `glenmore_bridge`, `pinecrest` (`sidingSide = -1`, `x = -8.8`), and `kestrel_falls`. Upgraded coastal harbour cottages with pitched slate gable `ExtrudeGeometry` roofs, chimneys, and lit windows; replaced boxy boats with pointed-bow extruded Scottish trawler hulls (deck trim, wheelhouse w/ glazed strip, funnel w/ red band, mast, angled gaff boom); and added cast-iron quay mooring bollards.
- **Viaduct check rails, cast-iron mileposts/gradient posts & grounded Highland Piper** (`df0c8e0`): Added inner steel viaduct check rails at `±(HALF_GAUGE - 0.145)` merged into `railBatches` (0 extra draw calls), white-and-black cast-iron mileposts every `1,609.34 m`, and gradient posts at major grade transitions (`6000, 10200, 13200, 16000, 18500`) in `src/world/track.ts`. Exported `computePiperPlacement()` in `src/career/moments.ts` and grounded the Highland Piper upright (horizontal `lookAt`) atop a multi-tiered granite crag plunging `4.00 m` below lowest valley terrain (`piperY = 32.10`, `groundY = 6.38`, `cragBottomY = 2.38`).
- **Tests**: Added `tests/phase14.test.ts` (5 new headless contract tests — **67/67 passing**).

#### Before → After Metrics
| Metric | Before Phase 14 (Phase 13) | After Phase 14 | Delta |
| --- | ---: | ---: | ---: |
| Telegraph poles allowed / rejected | Unfiltered (portal & gorge poles present) | **`253` allowed / `47` rejected** (`0` in portals, viaducts, or `>4.5 m` drops) | Clean corridor |
| Worst viaduct pier embed depth | Fixed `v.depth + 14` (ungrounded approaches) | **`12.65 m` below min terrain + `44 m` solid abutments** | Eliminated gaps |
| Highland Piper ground clearance | `+25.71 m` floating (`placedY 32.10` vs `6.38`) | **`4.00 m` embedded granite crag** (`cragBottomY 2.38`) | Grounded |
| Ben Kestrel collar front Z / half-width | `z = -0.5` / `±12.5 m` (visible black protrusion) | **`frontZ = -1.1` / `±6.9 m`** (strictly behind headwall) | Eliminated |
| Automated tests (`npm test`) | `62/62` | **`67/67`** | **+5 tests** |
| Production JS bundle (`dist/assets/index-*.js`) | `933.77 kB` (`251.97 kB` gzip) | **`949.94 kB` (`257.23 kB` gzip)** | `+16.17 kB` (`+5.26 kB` gzip) |
| `npm run sim` Full-Power Easy Lap | `843.0 s`, `54.2 / 87.5 MPH` | **`843.0 s`, `54.2 / 87.5 MPH`** | Identical |

## Verification Summary (End of Phase 14)
- `npm run typecheck:all`: passed (zero errors).
- `npm run build`: passed (`dist/assets/index-D29f80Wj.js` `949.94 kB` / `257.23 kB` gzip, `index-B7xUsQGB.css` `24.57 kB`).
- `npm test`: **67/67 passed** (`0` failed, `0` skipped; all 5 full-loop autopilots remain Gold `95 / 94 / 94 / 93 / 93`, `0` SPADs).
- `npm run sim`: passed deterministically (identical to Phase 13 baseline).
- Browser check (`http://localhost:4173`, `0` non-audio console/WebGL/shader errors; expected `403` on `/assets/audio/*.wav` reported in View 2):
  - `1280×720` `/` DOM passed (`#level-hud-strip`, `#btn-level-retry`, `20 MPH`, `Water 79%`, `0` console errors; `networkRequests` unavailable in browser surface).
  - Mobile `390×844` `/` (`final_step_12.png`): riveted corner gusset, vertical brass grab rail, brass window sill moulding, leather armrest bolster, crisp telegraph poles w/ insulators & fog-aware wires, grounded spruces/pines.
  - Inside Cab `640×360` (`final_step_34.png`; `770×433` timed out in SwiftShader `capturePage`, retried cleanly at `640×360`): riveted dark cast-iron bulkhead, 12-stud spectacle bezels, framed mahogany wainscoting, sliding brass side window sash, Working Timetable clipboard, Braehead stone masonry visible outside window.
  - Ben Kestrel Lower Portal `640×360` (`final_step_42.png`): zero black backing collar protrusion, zero telegraph pole in wing wall, sculpted voussoir ring, keystone clear below `BEN KESTREL` plaque, stepped pilasters, wing-wall coping caps, rounded-corner cab window revealing glowing interior.
  - Kestrel Gorge Viaduct Approach `640×360` (initial `final_step_50.png` caught vertical UV stretching + `y = -0.5` seam; fixed in `2601312` and re-verified in `final_step_82.png`): crisp horizontal ashlar stone courses on both stepped abutment pier and `71 m` battered retaining wall, check rails, zero gorge telegraph poles.
  - Pinecrest Junction `640×360` (initial `final_step_58.png` → re-verified `final_step_90.png` after boulder slope cap): textured stone station building, slate roof, chimneys/pots, crimson canopy with white valance, platform safety line; distant rock beneath banner removed.
  - Glenmore Viaduct `640×360` (`final_step_66.png`): curved arches, grounded piers, refuge pilasters, stringcourses, steel check rails, Scots pines & spruces on ridge.
  - Coastal track `s=19572` `640×360` (`final_step_74.png`): grounded shore telegraph line & glowing cab window (note: harbour quay/trawlers sit off-angle across bay from this chase heading; check visually from Drone cam in manual play).

## Manual Checks Still Needed (User — Phase 14)
- **Cab wall/bulkhead/railing close-up feel** (inside footplate + lean-out + rear doorway grab rails + overhead roof grip rails + oil can + Working Timetable)
- **Harbour trawlers, gable cottages & mooring bollards** (Drone camera over coastal bay near `s=19572`) and **Highland Piper on granite crag** (Trackside/Drone view at Glenmore Viaduct `s=4080`), plus **Signal Boxes** at Glenmore, Pinecrest, and Kestrel Falls
- **Full-line visual check** of mileposts, gradient posts, viaduct check rails, and all 5 station interiors/benches/milk churns
- **Audio, real-device FPS, touch controls, and gamepad** across desktop `1280×720` and mobile `390×844`
- **Redeploy note**: Live Cloud Run (`https://highland-steam-express.cloud.run/`) still serves Phase 13 (`00002-7gr`) until user requests redeploy.



## Phase 14.1 — Cab Fidelity & Window Sightline Refinement
- Side window opening widened/lowered (z 0.50–2.26 / y 2.56–3.40 → z 0.36–2.28 / y 2.44–3.46); bulky half-round sill, bolster and sash replaced by a flush low-profile brass sill and slim elbow pad (top y 2.60 → 2.456).
- Spectacles 0.36×0.31 → 0.41×0.36; whistle moved inboard; front grab rail removed (touched bezel).
- Unified cab PBR palette (wood/iron/brass/copper/leather) and sculpted controls; daylight cab lamp 0.85.
- Cab cameras recalibrated (lean-out 1.50/-1.48 → 1.64/-0.78; eye Y 2.88) so boiler and chimney are visible on desktop and mobile.
- Tests 67 → 68 (sightline NDC test). Sim identical (843.0 s, 54.2/87.5 MPH). Bundle ~951 kB / ~257.6 kB gzip.
- Screenshots: final_step_104 (lean-out), 114 (inside), 122 (mobile).
- Manual checks: cab feel, lean-out vs inside comfort, rain on glass, whistle cord reach, audio/FPS/touch/gamepad. Live Cloud Run still serves Phase 13.

### Phase 15: Simulation Smoothness, Zero-GC Hot Path, Memory Hygiene & Mobile Cab Toggle
- **Render pose interpolation, fixed-step comfort & FPS-invariant damping** (`9c46cf0`): Exported `expLerpFactor(rate, dt)` and `lerpWrapped(prev, curr, alpha, period)` in `src/world/noise.ts`. Moved `ComfortTracker` (`stepComfort`) and `LevelRunner` stepping inside the `1/60 s` fixed-step loop (with `comfortSteppedExternally` guard in `src/world/operations.ts` and `physicsAccum` frozen when paused). Interpolated `renderS`, `renderWheelAngle`, `renderWheelTravel`, and `renderCabSway` for rendering (`loco`, `consist`, `shadowTarget`, `cameraRig`, `steam`, `audio`); added `onAfterJump` hook in `src/app/devTools.ts`; replaced linear `dt * k` smoothers with `expLerpFactor` across `cameraRig.ts`, `scoring.ts`, `weather.ts`, `atmosphere.ts`, `cab.ts`, `moments.ts`, and `main.ts` tunnel/fog blends.
- **Mild-grade static hold, clean `accelMs2` & aligned physics defaults** (`0e46e80`): Unified `SteamPhysics` constructor and `resetForLevelStart` via `createInitialState(startS)` (`185 PSI`, `880°F`, `0.55` cutoff, `90 PSI` brake pipe). Separated `staticRollingN` from `dynamicDragN`, included `staticRollingN` in zero-speed hold (`absV <= 0.005`) and zero-crossing stop checks, and computed `accelMs2` from unclamped `rawA` (zeroed when held/stopped).
- **Zero-GC hot path, culling & texel shadow snap** (`aa51350`): Exported `createRouteSample()` and `sampleAtSInto(s, out)` in `src/world/routeData.ts` (packed numeric spatial-hash key `(cx + 32768) * 65536 + (cz + 32768)`), switching hot-path callers in `main.ts`, `consist.ts`, `cameraRig.ts`, `scoring.ts`, `moments.ts`, and `routeMap.ts` to scratch samples. Gated `InteractiveCab.update(...)` rain/gauge canvas redraws on `isCabView`. Parented all 28 Walschaerts valve-gear meshes under `walschaerts_valve_gear` with `setValveGearVisible(visible)` (skips updates when hidden, resyncs on reveal), culled when `mode === 'cab' && !cabLeanOut && cabLeanBlendValue < 0.05`. Added `leafMat.customProgramCacheKey` in `src/world/vegetation.ts`, new `src/world/shadowSnap.ts` (`snapShadowTargetToTexelGrid`), and cached lookups in `src/game/runner.ts`.
- **Complete GPU/UI teardown & WebGL context-loss recovery** (`6d648ce`): Exported `disposeObject3D(root, { disposeTextures, sharedTextures })` in `src/world/geometryMerge.ts` and `collectWorldTextures`/`disposeWorldTextures` in `src/world/textures.ts`. Updated `TerrainSystem.dispose()` (chunks + water planes) and `AtmosphereSystem.dispose()` (`invalidateEnvironment()`, sky, shafts). Added `dispose()` to `Weather`, `Track`, `Structures`, `Operations`, `Vegetation`, `Locomotive`, `Cab`, `Consist`, `Steam`, `Moments`, and all 6 UI modals. Added `webglcontextlost`/`webglcontextrestored` handlers and full subsystem teardown in `src/main.ts`.
- **Mobile & touch `Inside Cab` / `Lean Out` view toggle & camera cycle fix** (`5c3c8bb`): Added `#btn-cab-view` (`Inside Cab` ↔ `Lean Out`, `aria-pressed`, `34 px` mobile portrait target) anchored `5 px` above `#hud-console` right edge in `src/ui/hud.ts` and `src/styles.css`. Updated `#btn-cam-cycle` to display the active camera label (`Cab`, `Chase`, `Side`, `Drone`, `Coach`) and hide `#btn-cab-view` outside cab mode. Fixed `onCameraCycle` in `src/main.ts` to route through `setCameraMode` (fixing drone-lock bypass and cab hover clearing), wired `photoMode` Cab toggle and keyboard toast sync with mobile-friendly phrasing.
- **Tests & verification** *(final Phase 15 commit)*: Added `tests/phase15.test.ts` (7 headless contract tests covering mild-grade hold/breakaway & default parity, `expLerpFactor` & `ComfortTracker` rate invariance, `lerpWrapped` seam continuity, `sampleAtSInto` & packed spatial-hash parity, `snapShadowTargetToTexelGrid`, GPU disposal & `sharedTextures` preservation, `CameraRig.toggleCabLeanOut()`, and `buildLocomotive` 28-mesh `walschaerts_valve_gear` culling/resync/disposal).

#### Before → After Metrics
| Metric | Before Phase 15 (`2b5da53`) | After Phase 15 | Delta |
| --- | ---: | ---: | ---: |
| Automated tests (`npm test`) | `68/68` | **`75/75`** | **+7 tests** |
| Production JS bundle (`dist/assets/index-*.js`) | `951.02 kB` (`257.55 kB` gzip) | **`958.46 kB` (`259.67 kB` gzip)** | `+7.44 kB` (`+2.12 kB` gzip) |
| Production CSS bundle (`dist/assets/index-*.css`) | `24.57 kB` (`6.21 kB` gzip) | **`24.79 kB` (`6.25 kB` gzip)** | `+0.22 kB` (`+0.04 kB` gzip) |
| `npm run sim` Full-Power Easy Lap | `843.0 s`, `20440.2 m`, `54.2 / 87.5 MPH`, min/max `168.0 / 190.0 PSI`, `0.0%` blow-off | **`840.7 s`, `20440.8 m`, `54.4 / 87.5 MPH`, min/max `179.3 / 195.0 PSI`, `0.0%` blow-off** | `-2.3 s` (aligned `185 PSI` start) |
| `npm run sim` Stop 40 MPH (`280 t vs 360 t`) | `+25.4%` dist, `+26.7%` time | **`+25.4%` dist, `+26.8%` time** | `+0.1 pp` time ratio |
| `phase4` autopilot (`glenmore_stopper`) | `93 Gold`, `309.18 s`, `stopOffsetM 4.894 m`, `100%` comfort | **`93 Gold`, `309.18 s`, `stopOffsetM 4.886 m`, `100%` comfort** | `-0.008 m` offset |
| `phase6` `spiral_ascent` autopilot | `94 Gold`, `493 s`, `99%` comfort | **`94 Gold`, `493 s`, `100%` comfort** | **`+1%` comfort** |
| Other `phase6` autopilots (`glenmore`, `peat_moor`, `summit`, `harbour`) | `95 / 94 / 93 / 93 Gold` (`0` SPADs) | **`95 / 94 / 93 / 93 Gold` (`0` SPADs)** | Identical |
| Walschaerts valve-gear meshes inside cab | `28` rendered & updated every frame | **`0` rendered (`visible = false`, update skipped)** | **-28 meshes / -28 DC vs un-culled** |

#### Browser Verification (`http://localhost:4173`, `0` non-audio errors)
- **Console/WebGL:** `0` page errors, `0` WebGL/shader errors, `0` non-audio console errors (only expected sandbox HTTP `403` on 6 `/assets/audio/*.wav` files).
- **Desktop `1280×720` (`/` and `?dev=1&s=1640&cam=cab&time=dawn&wx=mist`):** `#btn-cab-view` visible (`Inside Cab`, `aria-pressed="false"` → clicked → `Lean Out`, `aria-pressed="true"`), `#btn-cam-cycle` shows `Cab`, `#level-hud-strip` visible, zero overlap. Note on `#drawcall-badge`: leaning out showed `DC 239 • 204.2k` and stepping inside showed `DC 291 • 205.9k` (total draw calls are higher inside the cab than lean-out because the sculpted `InteractiveCab` interior enters the view frustum while `walschaerts_valve_gear`'s 28 meshes cull behind/beneath the floor; culling behavior is verified directly by the new unit test). Inside-cab `capturePage` timed out in SwiftShader software WebGL at `1280×720`, `640×360`, and `390×844`.
- **Mobile `390×844` (`/`):** `#btn-cab-view` (`34 px` tall, `5 px` above `#hud-console`) has zero overlap with `#hud-top`, `#level-hud-strip`, banners, or `#hud-console` in both Easy Mode and Driver Mode; hides cleanly when cycling `#btn-cam-cycle` from `Cab` → `Chase`. Pre-existing tightness noted in Driver Mode `390×844` top bar where `"Driver + Callum"` sits close to the `20 MPH` plaque. (In the resized SwiftShader sandbox, `.press('Enter')` activated buttons cleanly while `.click()` did not.)
- **Host-verified screenshots (`BROWSER_HOST_FACTS`):**
  - `final_step_66.png` — Mobile `390×844` Driver Mode `Chase` view confirming `#btn-cam-cycle` displays `Chase` and `#btn-cab-view` is hidden cleanly.
  - `final_step_72.png` — Mobile `390×844` Driver Mode `Cab` Lean Out view confirming crisp `#btn-cab-view` (`Inside Cab`) placement above `#hud-console`, zero overlap, `#btn-cam-cycle` displaying `Cab`, and aligned `187 PSI` / `881°F` startup state.

## Manual Checks Still Needed (User — Phase 15)
- **Audio & Web Audio mix** across chuff, whistle, firebox, rail clack, bagpipes, and mute/volume controls
- **Driving, braking & cab ergonomics feel** (fixed-step comfort curve, mild-grade zero-speed hold, lean-out ↔ inside-cab transition smoothness, 3D cab drag/hover)
- **Real-device frame rate & smoothness** (60 / 120 Hz desktop & mobile interpolation, shadow stability while moving, zero GC stutter)
- **Physical mobile touch controls** (tapping `Inside Cab` / `Lean Out`, `Cab` / `Chase` cycle button, sliders, and Driver Mode top bar fit on real phones)
- **Gamepad controls** (Driver Mode & Drone lock isolation)
- **Redeploy note:** Live Cloud Run (`https://highland-steam-express.cloud.run/`) still serves Phase 13 (`00002-7gr`) until user requests redeploy.

### Phase 16: Broadcast-Grade Web Audio & Mechanical Foley
- **Sub-frame chuff & rail-clack scheduling, decorrelated noise & `reset()` hygiene** (`58bd4cc`): Replaced frame-quantized `Math.floor` triggers in `src/audio/layers.ts` with continuous boundary crossing enumeration (`prevWheelAngle → wheelAngleRad` and `prevWheelTravel → wheelTravelM`, forward & reverse, capped safely per frame) scheduling exact sub-frame timestamps `now + frac * dt`. Added subtle 4-beat quartering gain/pitch accents and speed-adaptive chuff decay (`0.48 s → 0.16 s`). Replaced single shared-phase hiss noise with a 4 s white-noise buffer sampled at distinct prime offsets (`0.0`, `0.73`, `1.51`, `2.29`, `3.17`, plus `0.37`/`1.13`/`2.71` for new foley loops) to prevent comb filtering. Added `reset()` on `SteamLayers`, `ChimeWhistle` (`src/audio/whistle.ts`), and `SteamAudioEngine` (`src/audio/index.ts`), wired into `jumpToS()`, `startLevel()`, and `onShedRepair` in `src/main.ts`.
- **Acoustic graph optimization, whistle routing, modal suspend & bagpipes cleanup** (`4b9f257`): Updated `AcousticEnvironment` (`src/audio/acoustics.ts`) to dynamically connect/disconnect `ConvolverNode` slots once their fade reaches silence (`now + tc * 5`) and zeroed cross-zone bleed (`CAB`, `EXTERIOR`, and `TUNNEL` run strictly **1/3** convolvers; `VIADUCT` runs 1/3 exterior / 2/3 cab, never tunnel). Routed `viaductRumbleGain` through `envBus` (via `rumbleDestination` arg, no feedback cycle) and routed `whistleBus` into `acoustics.input` so tunnel reverb applies while preserving mixer bus isolation. Moved whistle low-pass damping (`echoLpL`/`echoLpR`) inside the stereo ping-pong delay feedback loop so valley echoes darken per bounce (and trimmed `TUNNEL` echo send to `0.16`). Guarded Node-unsafe globals (`import.meta.env`, `document`, `AudioContext`) in `src/audio/index.ts`, added click-free fade-then-suspend (`140 ms`) on `setPaused(true)`, and stored/disconnected `lpFilter` in `HighlandBagpipes` (`src/audio/bagpipes.ts`, leaving `GainNode` disconnect count at `1` so `tests/phase7.test.ts` stays unchanged).
- **Procedural firebox/wind fallbacks, 4 mechanical foley cues & `"audio:assets"` script** (`3179825`): Built deterministic seamless procedural buffers for firebox roar/crackle (`2.5 s`) and Highland wind gusts (`3.0 s`) started immediately inside `SteamLayers` and hot-swapped to decoded WAVs via `attachLoopBuffers()`, exposing `fallbackState`. Added 4 physics-driven foley cues: (1) low-speed cast-iron brake-shoe rub (`envBus`, `brakeCylinderPSI > 6` & `0.25 < absSpeedMPH < 14`), (2) cylinder-cock steam hiss (`steamBus`, matching `src/train/steam.ts`), (3) Westinghouse air-compressor double-thump (`steamBus`, `boilerPSI > 70 && mainReservoirPSI < 114.2`), and (4) fusible-plug blowout rising-edge metallic pop + `3.5 s` steam roar + dying hiss while `boilerPSI > 50` (`steamBus`). Exposed `"audio:assets": "node scripts/generate-audio-assets.mjs"` in `package.json`.
- **Tests & verification** *(final Phase 16 commit)*: Added 6 mock-`AudioContext` contract tests in `tests/phase16.test.ts` covering sub-frame chuff/rail-clack scheduling (forward & reverse), `layers.reset()` burst suppression, idle `ConvolverNode` bypass & `viaductRumbleGain → envBus` routing, `whistleBus → acoustics.input` + in-loop echo LP filters + `bagpipes` `lpFilter` cleanup, procedural firebox/wind fallback start & WAV hot-swap, and all 4 new mechanical cues.

#### Before → After Metrics
| Metric | Before Phase 16 (`620b004`) | After Phase 16 | Delta |
| --- | ---: | ---: | ---: |
| Automated tests (`npm test`) | `75/75` | **`81/81`** (`0` failed/skipped) | **+6 tests** |
| Production JS bundle (`dist/assets/index-*.js`) | `958.46 kB` (`259.67 kB` gzip) | **`968.18 kB` (`262.02 kB` gzip)** | `+9.72 kB` (`+2.35 kB` gzip) |
| Production CSS bundle (`dist/assets/index-*.css`) | `24.79 kB` (`6.25 kB` gzip) | **`24.79 kB` (`6.25 kB` gzip)** | Unchanged |
| Active stereo `ConvolverNode`s (`CAB` / `EXTERIOR` / `TUNNEL`) | `3/3` always running | **`1/3` active (`2/3` disconnected)** | **-67% convolution nodes** |
| `npm run sim` Full-Power Easy Lap | `840.7 s`, `20440.8 m`, `54.4 / 87.5 MPH`, `0.0%` blow-off | **`840.7 s`, `20440.8 m`, `54.4 / 87.5 MPH`, `0.0%` blow-off** | Identical (no physics change) |
| Autopilots (`phase4` & `phase6`) | `93 / 95 / 94 / 94 / 93 / 93 Gold`, `0` SPADs | **`93 / 95 / 94 / 94 / 93 / 93 Gold`, `0` SPADs** | Identical |

#### Browser Verification (`http://localhost:4173`, `0` non-audio errors)
- **Console/WebGL/AudioContext:** `0` page errors, `0` WebGL/shader errors, `0` AudioContext exceptions, `0` non-audio console errors (only expected sandbox HTTP `403` on the 6 `/assets/audio/*.wav` files on desktop).
- **Desktop `1280×720` (`?dev=1&s=1640&cam=cab&time=dawn&wx=mist`):** Opening `Inspect` (`#btn-dev-toggle`) unlocked audio cleanly (`#audio-state` = `"running · 0/6"` — procedural fallbacks active with zero exceptions even with all 6 WAVs returning `403`), and all `5` `.audio-meters .meter-fill` bars (`Chuff`, `Rail`, `Flange`, `Whst`, `Aux`) rendered; clicking the canvas kept `"running · 0/6"` with zero errors.
- **Mobile `390×844` (`/`):** `0` console/page/AudioContext/WebGL errors; `#btn-cab-view` (`"Inside Cab"`), `#btn-cam-cycle` (`"Cab"`), and `#hud-console` visible with zero overlap. *(Host environment note: `latest_screenshot: none` — SwiftShader frame capture timed out and the webview kept `1280×720` CSS bounds after `390×844` resize; visual mobile layout was unchanged from Phase 15's inspected `final_step_72.png`.)*

## Manual Checks Still Needed (User — Phase 16)
- **Real-speaker/headphone audio listening:**
  - Exhaust chuff cadence & quartering accents at 60 MPH and during wheelslip (zero flam/dropped beats on 30 FPS mobile)
  - Staggered 60-ft rail-joint clacks (forward & Set Back reverse) and zero glitch bursts on Retry / teleport / Shed Repair
  - Whistle tone in Ben Kestrel Tunnel (`convTun` rock-bore reverb + trimmed delay) and darkening ping-pong valley echoes outdoors
  - Mixer bus isolation: muting `Environment` silences viaduct rumble, wind, rain, flange, and brake-shoe rub; muting `Whistle` silences whistle + echoes
  - Procedural firebox roar/crackle & Highland wind fallback loops (when offline/blocked) and seamless swap to WAVs on normal serving
  - New mechanical cues: low-speed cast-iron brake-shoe rub, cylinder-cock departure hiss, Westinghouse compressor double-thump recharge cadence, and fusible-plug blowout pop + steam roar
  - Click-free modal pause fade-out (`140 ms`) and clean resume (including bagpipes stopping cleanly on pause)
- **Driving feel, real-device FPS, physical touch controls & gamepad** across desktop `1280×720` and mobile `390×844`
- **Redeploy note:** Live Cloud Run (`https://highland-steam-express.cloud.run/`) still serves Phase 13 (`00002-7gr`) until user requests redeploy.

### Phase 17: Career Mastery, 2D UI Craft, Accessibility & Delivery Hardening
- **Unified `v2` save, Mastery rewards, balanced economy, Superheater fix & Free Roam conditions** (`ef3307a`): Unified `pounds`, `completedStops`, `bestSmoothScore`, `violations`, career medals/scores/`completionCounts`/`masteryBadges`, `logEntries` (capped at `40`), and `seenPrompts` under validated `highland_steam_1936_save_v2` with lossless `v1` migration (`sanitizeCareerSave`) in `src/career/runs.ts`, routing `RailwayOperations` through `GameSession`'s save bridge (`src/app/session.ts`, `src/world/operations.ts`, `src/main.ts`). Extended `computeLevelRewards()` with backwards-compatible 4th `opts` argument awarding `+25% £` Mastery bonuses (`driver` / `manual`) and diminishing repeat payouts (`100% → 50% → 25%` with medal-upgrade floor); gated avoidable blow-off Discipline deductions on an open damper (`phys.safetyValveActive && phys.effDamper > 0.5`, `6 s` grace, capped `4` pts; overfire `1.5/ea`, capped `6` pts) in `src/game/runner.ts` / `src/game/scoring.ts`. Separated Special Service save keys (`careerRunId ?? levelId`), differentiated `whisky` (`dusk / autumn / rain / 380 t`) and `mail` (`night / winter / snow / 340 t / 1.4× punctuality / 250 s`), fixed Superheater low-speed curve (`lerp(1 - lvl*0.06, 1 + lvl*0.08, smoothstep(0, 4.5, absV))`) in `src/train/physics.ts`, and added Free Roam Time/Season/Weather selectors in `LogbookModal` and Settings (`AccessibilityModal`). *(Discrepancy noted: touch `Inside Cab` toggle listed in Phase 17 already shipped in Phase 15 `5c3c8bb`, so it was retained and enlarged to `44 px` rather than duplicated.)*
- **2D UI craft & responsive layout polish** (`0dabd7e`): Replaced emoji/glyph icons (`☰`, `⚙`, `📷`, `⛶`) with monochrome brass inline `<svg class="hud-icon">` icons + `aria-label` attributes (`src/ui/hud.ts`); raised secondary-menu collapse breakpoint from `760px` to `960px` (`src/styles.css`) eliminating narrow-desktop `770 px` top-bar wrapping over `#banner-stack`; lifted micro-labels to `9–9.5 px` with `--font-ui` `tabular-nums`; upgraded `buildBrassGaugeSVG` (`src/ui/hudGauges.ts`) with radial parchment vignette, recessed inner bezel, glass specular glint, and counterbalanced tapered needle; added warm radial sepia vignette, inner hairline border, and dashed inner postmark ring to `PhotoModeOverlay.savePostcardPNG()` (`src/ui/photoMode.ts`).
- **Accessibility, onboarding & logbook XSS escaping** (`2220627`): Added pure `escapeHtml()` (`src/core/html.ts`) escaping `logEntries` and dynamic text in `LogbookModal`; added `#tt-collapsed-strip` displaying distance and upcoming signal when `#timetable-card` collapses on mobile; expanded cooldown-guarded Visual Sound Captions in `src/main.ts` to SPAD alarm, wheelslip, safety valve blow-off, heavy air-brake exhaust, and fusible-plug blowout; added 4 one-time Driver Mode contextual tips (`drv_cutoff`, `drv_fire`, `drv_injector`, `drv_air`); added `Settings | Controls & Gamepad` tabs inside `AccessibilityModal` matching actual `src/train/controls.ts` bindings; raised mobile driving/menu touch targets to `≥44 px` (removing the `28 px` portrait override); replaced clipping `scale(1.06)` `Larger UI` with fluid viewport-safe sizing; honored `prefers-reduced-motion` in CSS and default load; and removed `maximum-scale=1.0, user-scalable=no` from `index.html`.
- **Delivery hardening** (`5b7ffad`): Split `three` into a dedicated hashed vendor chunk via Vite 8 Rolldown `build.rolldownOptions.output.codeSplitting.groups` (`vite.config.ts`). Exported `createAppServer()` and `SECURITY_HEADERS` in `server.mjs`, added streaming `br`/`gzip` compression with `Vary: Accept-Encoding`, broadened immutable caching regex to all hashed `/assets/*-[hash].{js,css}` chunks, and set `Content-Security-Policy`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, and `X-Content-Type-Options: nosniff`.
- **Tests & `390×844` clearance fix** *(final Phase 17 commit)*: Added 6 contract tests in `tests/phase17.test.ts` (plus minimal `node:http`/`node:zlib`/`*server.mjs` shims in `tests/node-shims.d.ts`) covering `v1 → v2` migration & invalid-save sanitization, `escapeHtml`, Mastery bonus / diminishing payouts / medal-upgrade floor / open-damper blow-off vs. trimmed damper, Special Service key separation & `whisky`/`mail` differentiation, Superheater `< 0.90×` low-speed lag, and live `server.mjs` `br`/`gzip`/cache/header HTTP verification. Also raised mobile portrait `#banner-stack` offset from `calc(58px + var(--safe-top))` to `calc(86px + var(--safe-top))` in `src/styles.css` after browser verification caught an `82×22 px` overlap beneath the taller `#tt-collapsed-strip`.

#### Before → After Metrics
| Metric | Before Phase 17 (`5c76fcb`) | After Phase 17 | Delta |
| --- | --- | --- | --- |
| Automated tests (`npm test`) | `81/81` | **`87/87`** (`0` failed/skipped) | **+6 tests** |
| App JS bundle (`dist/assets/index-*.js`) | `968.18 kB` (`262.02 kB` gzip) single chunk | **`394.81 kB` (`118.68 kB` gzip)** (`index-Ctl8McNL.js`) | **-59% app chunk** (cached separately from `three`) |
| Vendor JS chunk (`dist/assets/three-*.js`) | Bundled into `index-*.js` | **`595.09 kB` (`149.52 kB` gzip)** (`three-BqiuV-SB.js`) | Dedicated immutable vendor chunk |
| Production CSS (`dist/assets/index-*.css`) | `24.79 kB` (`6.25 kB` gzip) | **`28.43 kB` (`6.90 kB` gzip)** (`index-Bj_bO-ee.css`) | `+3.64 kB` (`+0.65 kB` gzip) |
| `server.mjs` delivery | Uncompressed, `index-*` only immutable, `nosniff` only | **`br`/`gzip` + `Vary`, all hashed JS/CSS immutable, `CSP`/`X-Frame-Options`/`Referrer-Policy`/`nosniff`** | Hardened for Cloud Run |
| `npm run sim` Full-Power Easy Lap | `840.7 s`, `20440.8 m`, `54.4 / 87.5 MPH`, `0.0%` blow-off | **`840.7 s`, `20440.8 m`, `54.4 / 87.5 MPH`, `0.0%` blow-off** | Identical (stock `superheaterLvl=0`) |
| Autopilots (`phase4` & `phase6`) | `93 / 95 / 94 / 94 / 93 / 93 Gold`, `0` SPADs | **`93 / 95 / 94 / 94 / 93 / 93 Gold`, `0` SPADs** | Identical |

#### Browser Verification (`PORT=4173 node server.mjs`, `0` CSP / non-audio errors)
- **Console / WebGL / CSP:** `0` CSP violations, `0` page errors, `0` WebGL errors, `0` non-audio console errors (only the 6 expected sandbox HTTP `403` responses on `/assets/audio/*.wav`).
- **Desktop `1280×720`:** Confirmed inline `<svg class="hud-icon">` on `#btn-access`, `#btn-photo`, and `#btn-fullscreen` (no emojis); Logbook displays Free Roam `#lb-fr-time`, `#lb-fr-season`, `#lb-fr-weather` dropdowns; Settings `Controls & Gamepad` tab switches cleanly (`#acc-pane-controls` visible, `#acc-pane-settings` hidden) and Free Roam selects are disabled during scripted Leg 1.
- **Narrow desktop `770×720`:** `#btn-mobile-menu` visible; `#top-right-bar` stays single-row (`height = 34 px`, `bottom = 42`) with `32 px` vertical clearance above `#banner-stack` / `#level-hud-strip` (`top = 74`).
- **Mobile `390×844` (re-verified after `src/styles.css` `#banner-stack` fix):** `#timetable-card` auto-collapses showing `#tt-collapsed-strip` (`"4.14 km"`, `"CLEAR • 290 m"` initially; truncates visually to `CLEA...` on `162 px` portrait card width — harmless, tap header to expand); `#btn-cab-view` and all 5 `#hud-console .action-btns .brass-btn` measure `44 px` (`44–46 px` under `Larger UI`). Default mode: `#timetable-card` `bottom = 75` clears `#banner-stack` `top = 86` (`11 px`). `Larger UI` ON: `#timetable-card` `bottom = 80` clears `#banner-stack` `top = 86` (`6 px`), `#btn-cab-view` `bottom = 620` clears `#hud-console` `top = 625` (`5 px`), `#hud-console` spans `left = 6..right = 384` (zero horizontal clipping).
- **Host-verified screenshot (`BROWSER_HOST_FACTS`):**
  - `final_step_74.png` — Mobile `390×844` Leg 1 with `Larger UI` ON confirming zero HUD overlap (`#timetable-card` above `#level-hud-strip`, `Inside Cab` above `#hud-console`), monochrome SVG menu button, upgraded brass speedometer dial (parchment vignette, recessed bezel, glass glint, counterbalanced needle), `44–46 px` touch buttons, and zero horizontal clipping.

## Manual Checks Still Needed (User — Phase 17)
- **Live Postcard PNG download** — verify radial vignette, inner hairline frame, and dashed `CALEDONIAN 1936` postmark ring visually in a downloaded PNG
- **Real-speaker/headphone audio listening** across chuff, whistle echoes, foley cues, procedural fallbacks, and modal pause fade (plus Visual Sound Captions toggle on live events)
- **Driving, Superheater & damper feel** — confirm softer `< 10 MPH` start with Superheater upgrades vs stronger cruise pull, Driver Mode contextual tips, `whisky` (dusk autumn rain `380 t`) & `mail` (`340 t`, `250 s`) Special Services, and Mastery `+25% £` / diminishing repeat payouts
- **Real-device FPS, physical mobile touch (`44 px` buttons & pinch zoom), and physical gamepad** matching the new `Controls & Gamepad` Settings tab
- **Live `v1 → v2` browser save migration check** if playing with existing `localStorage` data
- **Redeploy note:** Live Cloud Run (`https://highland-steam-express.cloud.run/`) still serves Phase 13 (`00002-7gr`) until user requests redeploy.

### Phase 18: Painterly 1936 Atmosphere, Post-Processing, Grounded Shadows & World Dressing
- **HDR Post-Processing Pipeline (`bc4fc85`):** Zero new runtime npm deps — used Three.js built-in addons (`EffectComposer`, `RenderPass`, `UnrealBloomPass`, `ShaderPass`, `OutputPass`) routed into the existing `three` vendor chunk. Enabled on `high` & `medium` tiers ONLY (`low`/`mobile` stay direct `renderer.render()`). Added HDR `WebGLRenderTarget` (`HalfFloatType`, `samples: quality.antialias && isWebGL2 ? 4 : 0` with graceful fallback to `0`), selective bloom (`threshold: 0.86`, `strength: 0.34 → 0.44` at dusk/night/tunnel, `radius: 0.42`), `OutputPass` (single ACESFilmic + sRGB pass — confirmed `#include <tonemapping_fragment>` / `#include <colorspace_fragment>` are automatic no-ops on linear offscreen targets in `three@^0.188.0`), and single-pass `FilmGradeShader` (warm espresso vignette `0.16`, cool-slate/warm-cream split-toning `0.08`, film grain `0.018` disabled when `reducedMotion` is enabled). Added `onResize` hook in `src/app/inputBinder.ts`, wired resize/quality/context-recovery/teardown and `PhotoModeOverlay.renderFrame` → `this.render()` in `src/main.ts`, and pushed lit headlamp (`src/train/locomotive.ts`), station/lighthouse/cottage lamps (`src/world/structures.ts`), and active signal lenses (`src/world/operations.ts`) into linear HDR.
- **Valley Height Fog, Terrain PCF Shadows & Shoreline Water Foam (`e05bc15`):** Exported pure math helpers matching GLSL in `src/world/terrainMath.ts` (`computeHeightFogFactor`, `computeShadowFrustumFade` returning `1.0` in `[0.06..0.94]` and exact `0.0` at `< 0.02` / `> 0.98`, `computeWaterShoreline`). Added per-keyframe height-fog params modulated by `mistAmount` and suppressed inside tunnel (`src/world/atmosphere.ts`). Extended `src/world/terrain.ts` with `setHeightFog`, `setShadow`, WebGL2 `sampler2DShadow` 4-tap PCF lookup (matching `three@^0.188.0` native `DepthTexture` `LessEqualCompare` format) affecting direct sun only so slate hemisphere shadows persist, and upgraded `createReflectiveWaterMesh` to `64×48` with baked static `aWaterDepth`, depth absorption (`< 1.6 m` shingle/peat vs `> 4.5 m` deep teal), animated shoreline foam (`0 < depth < 0.85`), `depthWrite: false`, and matching valley height fog. Synced `sun.shadow.updateMatrices(sun)` in `src/main.ts`.
- **Universal Contact-AO Shadows (`41a8314`):** Added optional `contactShadow?: THREE.CanvasTexture` (`128×128` radial-box soft espresso-black canvas texture), `collectWorldTextures` protection, and `createContactShadowMaterial()` in `src/world/textures.ts` (preserving `tests/phase15.test.ts` stub compatibility). Attached ground-hugging contact-AO planes (`y = 0.04`, `depthWrite: false`, `polygonOffset`, `opacity: 0.62`) beneath the 4-6-0 loco (`2.95×12.2`), tender (`2.85×6.7`), and all 5 carriages (`2.90×(len+0.5)`). Merged station platform, building plinth, water tower/goods shed, and signal box contact-AO planes (`opacity: 0.54`) into each station's `StaticMeshBatcher` (`src/world/structures.ts`).
- **Trackside Ground Cover & Scottish Dry-Stone Field Walls (`5fd96e9` + lateral ballast-clearance fix):** Added `GROUND_COVER_*`, `isGroundCoverAllowed()` (fixed during Task 18.6 after `tests/phase18.test.ts` caught coarse stride-2 hash distance letting cards slip within `2.4 m` of ballast — now checks perpendicular tangent distance `trackDist`), `document`-guarded `256×256` 2×2 botanical sprite sheet (purple bell heather, golden-rust bracken fern, olive sedge, damp lochside reeds), crossed-quad `InstancedMesh`es (`alphaTest: 0.42`, `DoubleSide`, GPU wind sway `'highland_groundcover_wind_v1'`, seasonal tinting) in `900 m` sectors culled at `750 m` (`high: 2800`, `medium: 1800`, `low/mobile: 800`) inside `src/world/vegetation.ts`. Added battered dry-stone field walls with coping caps (`~1.15 m` tall, terrain-conforming segments merged into station `StaticMeshBatcher` for `+0 DC`) around `braehead`, `glenmore_bridge`, and `cairn_moor` in `src/world/structures.ts` with temp geometry disposal after `flushInto`.
- **Procedural PBR Texture Overhaul & Custom CC0 Override Support (`ee4b937`):** Upgraded `scripts/generate-pbr-textures.mjs` with periodic `warpUV`, `highFreqGrain`, and crevice AO across all 14 sets (coursed irregular 9-row Scottish ashlar/rubble masonry w/ moss drips, double-frequency `36+64` Voronoi ballast w/ feathered oil/soot/rust, domed circular rivets w/ dark halo grime on `loco_green`/`coach_crimson`/`coach_cream`, domain-warped `cab_mahogany` pores, crisp terrain micro-detail). Added `--preserve-custom`, `--out-dir=<path>`, and `--only=<list>` honoring `custom-manifest.json` and `<filename>.keep` sidecars; preserved OpenGL `+Y` normals (`const ny = dy;`), 8-bit grayscale roughness PNGs, and exact 35-PNG inventory (`12M`). Updated `ASSETS.md`.
- **Tests & Verification:** Added `tests/phase18.test.ts` (5 unit tests covering height fog, shoreline depth/foam, shadow edge fade, ground-cover rules including perpendicular ballast clearance, and `--preserve-custom` manifest/`.keep` + PNG IHDR validation) + minimal `node:os` / `node:child_process` / `fs` write shims in `tests/node-shims.d.ts`.

#### Before → After Metrics
| Metric | Before Phase 18 (`adf63e2`) | After Phase 18 | Delta |
| --- | ---: | ---: | --- |
| Automated tests (`npm test`) | `87/87` | **`92/92`** (`0` failed/skipped) | **+5 tests** |
| App JS bundle (`dist/assets/index-*.js`) | `394.81 kB` (`118.68 kB` gzip) | **`412.19 kB` (`123.85 kB` gzip)** | `+17.38 kB` (`+5.17 kB` gzip) |
| Vendor JS chunk (`dist/assets/three-*.js`) | `595.09 kB` (`149.52 kB` gzip) | **`615.23 kB` (`154.04 kB` gzip)** | `+20.14 kB` (`+4.52 kB` gzip) |
| Production CSS (`dist/assets/index-*.css`) | `28.43 kB` (`6.90 kB` gzip) | **`28.43 kB` (`6.90 kB` gzip)** | Unchanged |
| `public/assets/textures` (`35` PNGs) | `8.7M` | **`12M`** | `+3.3M` (high-freq micro-grain) |
| `npm run sim` Full-Power Easy Lap | `840.7 s`, `20440.8 m`, `54.4 / 87.5 MPH`, `0.0%` blow-off | **`840.7 s`, `20440.8 m`, `54.4 / 87.5 MPH`, `0.0%` blow-off** | Identical |
| Autopilots (`phase4` & `phase6`) | `93 / 95 / 94 / 94 / 93 / 93 Gold`, `0` SPADs | **`93 / 95 / 94 / 94 / 93 / 93 Gold`, `0` SPADs** | Identical |

#### Browser Verification (`http://localhost:4173`, `0` non-audio / WebGL / shader errors)
- **Console / WebGL / GLSL Shaders:** **0 JS page errors and 0 WebGL/GLSL shader compile/link errors** across `quality=high`, `quality=medium` (all 3 views: Braehead `s=1640`, Glenmore `s=4157`, Harbour `s=19572`), `quality=low`, and `quality=mobile` (only the 6 expected sandbox HTTP `403` responses on `/assets/audio/*.wav`).
- **Sandbox constraints recorded honestly:**
  - `capturePage` timed out under SwiftShader software WebGL when `EffectComposer` was active (`quality=high`/`medium` at `1280×720` and `640×360`), whereas `quality=low`/`mobile` captured cleanly.
  - `#debug-stats` stayed empty inside the isolated browser worker environment, so live draw-call counts from `EffectComposer` could not be read automatically. (Expected overhead on `high`/`medium`: ~10–14 fullscreen post-processing passes; `low`/`mobile` keep direct `renderer.render()`.)
- **Host-verified screenshots (`BROWSER_HOST_FACTS`):**
  - `final_step_26.png` — Mobile `390×844` (`quality=mobile`, Dawn Mist Braehead): crisp double-frequency Voronoi ballast w/ oil stain, domed rivets & brass bands on locomotive/tender, coursed Scottish masonry on chimney & goods shed, ground-hugging contact-AO shadow under locomotive/wheels/platform, creamy dawn mist on hillside, clean HUD (`29...` minor truncation on `390 px` collapsed strip).
  - `final_step_50.png` — `640×360` (`quality=low`, Dawn Mist Braehead): rich atmospheric valley mist filling the distant right loch & hills, crisp foreground train/station separation, contact-AO grounding.
- **Visual follow-up notes spotted in screenshots (optional polish):**
  1. Dark hillside boulder above Braehead canopy appears starkly ungrounded on `low`/`mobile` (no cast shadow).
  2. `jY` jitter (`±0.06 m`) on adjacent dry-stone wall segments produces a slight visible step in the coping line.
  3. Goods shed walls use pre-existing `1×1` UVs on `stone_masonry`, making masonry blocks larger than on the dry-stone wall & chimney.

## Manual Checks Still Needed (User — Phase 18)
- **Hardware-GPU visual check on `high` / `medium`:** inspect `EffectComposer` + `UnrealBloomPass` selective bloom (headlamp, firebox, dusk coach windows, station/lighthouse lamps, signals, aurora), `FilmGradeShader` vignette/split-tone/film grain (`reducedMotion` toggle disables grain), `4-tap PCF` terrain directional shadows & frustum edge fade, and `64×48` shoreline water depth absorption & lapping foam across **Dawn Mist Braehead**, **Glenmore Viaduct**, and **Dusk Harbour** (`?dev=1&quality=high`).
- **1936 Postcard PNG export (`P` → Save Postcard):** confirm saved PNG captures the live bloom and film grade.
- **Real-device frame rate & draw-call counts** (`?dev=1` Inspect badge) on desktop `1280×720` (`high`/`medium`) and mobile `390×844` (`mobile`).
- **Audio, driving feel, physical touch controls, and gamepad** across desktop and mobile.




