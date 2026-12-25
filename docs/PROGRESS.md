# Highland Steam 1936 — Progress Log

## Current Status
- **Active phase:** Phase 7 — correctness, type-safe tests & control hygiene (**complete**)
- **Next phase:** Playtest, real-device tuning & audio/feel polish (manual checks below)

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

## Verification Summary (End of Phase 7)
- `npm run typecheck:all`: passed (zero errors across `src/`, `tests/`, `scripts/`).
- `npm run build`: passed (`dist/assets/index-C3mPQDzP.js`, `875.10 kB` / `233.56 kB` gzip; `dist/assets/index-CDp6F_Sd.css`, `24.23 kB` / `6.12 kB` gzip).
- `npm test`: **36/36 passed** (Phases 0–4, 6–7; zero existing assertions weakened).
- `npm run sim`: passed deterministically.
- Browser smoke check (`http://localhost:4173`, zero JS/page errors): `1280×720` functional check (HUD, Driver Mode `#vital-pills`, Sanders toggle, Chase cam cycle, Retry reset, Logbook & Depot open/close) + `640×360` screenshot fallback (WebGL capture timeout at `1280×720`), and `390×844` Driver Mode (`☰` right edge `384 px <= 390 px`, open dropdown unoccluded).

## Manual Checks Still Needed (User)
- **Gamepad input** on a physical controller (Drone-lock isolation, Driver Mode `RT` / D-pad cutoff & damper / `B` injector toggle / `RB` sanders press & release)
- **Audio** (Viaduct Piper bagpipes fade/stop/re-trigger & real-browser WAV playback; headless webview blocks `/assets/audio/*.wav` with HTTP 403 though `vite preview` serves `200 OK`)
- **Driving feel** (wheelslip onset on `Caledonian Express` / `Golden Sovereign` / upgraded `Superheater`, Ross Pop valve venting `195 → 192.5 PSI`, and Free Roam `ComfortTracker` smooth-stop `%`)
- **Frame rate** (`60 fps` laptop, `30 fps` phone) & **touch controls**
