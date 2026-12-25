# Highland Steam 1936 — Progress Log

## Current Status
- **Active phase:** Phase 9 — full-line visual polish & authentic steam stakes (**complete**)
- **Next phase:** Playtest, real-device tuning & Drive backup refresh (manual checks below)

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

## Verification Summary (End of Phase 9)
- `npm run typecheck:all`: passed (zero errors across `src/`, `tests/`, `scripts/`).
- `npm run build`: passed (`dist/assets/index-BVHyqT5i.js`, `891.76 kB` / `238.81 kB` gzip).
- `npm test`: **40/40 passed** (on `a1530ac`; zero existing assertions weakened).
- `npm run sim`: passed deterministically.
- Browser check (`http://localhost:4173`, zero unexpected JS/page errors; expected HTTP `403` on `/assets/audio/*.wav` in sandbox): Leg 1 (`Cab`, `Chase`, `Glenmore`), `Peat Moor`, `Fishing Harbour`, and Mobile `390×844` Driver Mode (`#pill-brake` `90 / R112`, `☰` right edge `384 px <= 390 px`) all verified clean.

## Manual Checks Still Needed (User)
- **Real-device frame rate** & visual feel across Peat Moor, Spiral Ascent, Summit Descent, and Harbour Loop
- **Brake-fanning feel & compressor recovery** on the `-3.4%` Summit Descent
- **3D cab sight-glass slosh** on grades & **fusible-plug warning / Callum voice line**
- **Physical gamepad**, **touch controls**, and **Web Audio / WAV playback**
