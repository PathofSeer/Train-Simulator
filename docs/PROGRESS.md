# Highland Steam 1936 — Progress Log

## Current Status
- **Active phase:** Phase 4 — one excellent level, "The Glenmore Stopper" (**complete, awaiting approval to start Phase 5**)
- **Next phase:** Phase 5 — cameras, HUD declutter, lighting, and scenery polish

## Phase History

### Phase 0: safety net
- Commits `5112882`–`be71942`. Git + `.gitignore`, `npm ci`, `npm run build`, `tsx`, `npm test`, `npm run sim`, [scripts/sim.ts](file:///home/antigravity/highland-steam-1936/scripts/sim.ts), [tests/phase0.test.ts](file:///home/antigravity/highland-steam-1936/tests/phase0.test.ts) (3/3), [docs/BASELINE.md](file:///home/antigravity/highland-steam-1936/docs/BASELINE.md), [AGENTS.md](file:///home/antigravity/highland-steam-1936/AGENTS.md).

### Phase 1: honest physics
- Commits `3837c18`–`c4adc6c`. Fixed `1/60 s` accumulator, dynamic consist mass inertia, `heatGen` `6.4 → 4.2`, honest gravity + climb-only `locoGradeResistMul`, Easy-mode gentle start, [tests/phase1.test.ts](file:///home/antigravity/highland-steam-1936/tests/phase1.test.ts) (11/11).

### Phase 2: close the holes
- Commits `dc7ccc9`–`964a88f`. Player settings modal (`⚙`) + `?dev=1` Inspect gate, leg-driven station pay (`≥60%`, reset on teleport), signed overshoot + Easy Set Back (`≤10 MPH`) + missed station (`>400 m`), action-gated moments + deer collision `-25` rep, Night Mail stays at Pinecrest Junction, Depot effects + firebox description clarification, `.brass-btn.hidden` CSS fix, [tests/phase2.test.ts](file:///home/antigravity/highland-steam-1936/tests/phase2.test.ts) (16/16).

### Phase 3: regrade the route
- Commits `e54426c`–`4d6d9fb`. Control-point regrade leaving spiral tunnel untouched, platform leveling (`≤ 0.10%` max), `Kestrel Falls` raised `58.1 m → 75.8 m`, exhaustive [tests/phase3.test.ts](file:///home/antigravity/highland-steam-1936/tests/phase3.test.ts) (20/20), visual check of Glenmore Viaduct, Kestrel Viaduct, Kestrel Falls, and Fishing Harbour.

### Phase 4: one excellent level — "The Glenmore Stopper"
- **Data-driven level definition** (`9dc7f4a`): Added [src/game/levelTypes.ts](file:///home/antigravity/highland-steam-1936/src/game/levelTypes.ts) and [src/game/levels/glenmoreStopper.ts](file:///home/antigravity/highland-steam-1936/src/game/levels/glenmoreStopper.ts) (`braehead → glenmore_bridge`, `4,143.2 m`, `5:00` booked, fixed speed limits `20/55/35/20`, scripted signals, Red Deer `s=2480`, Lone Piper `s=4080`, bronze `60` / silver `75` / gold `90`).
- **Driver-mode firing** (`c5fb94e`): Tuned `burnRate` (`0.22 + draftBoost * 0.39`), added overfire cooling (`-48°F` + `8 s` `0.78×` `heatGen` when `coalBed >= 82%` or `< 6 s` since last shovel), `resetForLevelStart(startS)`, and shovel/overfire counters in [src/train/physics.ts](file:///home/antigravity/highland-steam-1936/src/train/physics.ts).
- **Scoring & headless runner** (`b9d103d`): Added `ComfortTracker`, `scoreLevelRun`, `resolveMedal`, `sampleGradientAhead` ([src/game/scoring.ts](file:///home/antigravity/highland-steam-1936/src/game/scoring.ts)) and headless `LevelRunner` ([src/game/runner.ts](file:///home/antigravity/highland-steam-1936/src/game/runner.ts)).
- **Scripted world & moments** (`0241a27`): Added `400/200/100 m` trackside braking boards, `setScriptedLevel`/`clearScriptedLevel` (zero random signal cycling or Free Roam missed-station auto-pay during levels) in [src/world/operations.ts](file:///home/antigravity/highland-steam-1936/src/world/operations.ts), and `configureForLevel`/`onDeerCleared` in [src/career/moments.ts](file:///home/antigravity/highland-steam-1936/src/career/moments.ts).
- **HUD, Logbook, Results & Retry** (`0aed0d6`, `850285a`, `9012bd5`): Added [src/ui/resultsModal.ts](file:///home/antigravity/highland-steam-1936/src/ui/resultsModal.ts), featured level card in [src/ui/logbook.ts](file:///home/antigravity/highland-steam-1936/src/ui/logbook.ts), **1.5 km gradient strip**, **500 m signed approach countdown**, **live comfort meter** (with green/`.low` gradient fill), **first-run prompts** (`highland_steam_1936_prompts_v1`), instant **Retry**, overfire warning toast/Callum line, and mobile portrait clearance fix (`#banner-stack` at `108px`).
- **Tests** (`120b93b`): Added [tests/phase4.test.ts](file:///home/antigravity/highland-steam-1936/tests/phase4.test.ts) (**27/27 passing** across Phases 0–4).

#### Autopilot & Firing Results (`tests/phase4.test.ts`)
| Metric | Value | Target |
| --- | ---: | --- |
| Driver-mode autopilot total score | **93 / 100 (Gold)** | `>= 75` (Silver+) |
| Elapsed time | **308.8 s (5:09)** | `±15 s` of `300 s` |
| Stop offset at Glenmore Bridge | **+4.9 m** (short) | `≤ 25 m` (`≤ 2 m` full) |
| Passenger comfort | **100%** | Rewards easing brake |
| Line discipline | **13 / 15** (4.2 s viaduct overspeed) | Flags weakest tip |
| Shovels used / overfire count | **11 / 0** | `<= 14` shovels |
| Full-power overshoot run | **Failed (`0/100`, `none`)** | Must fail |
| Repeatable Retry (3× dirty → reset) | Clean & deterministic replay | Identical state/score |

## Decisions & Notes
- **Dedicated `ComfortTracker`:** Avoided `SteamPhysics.state.joltScore` (which saturates at its `25` floor even on gentle stops) in favor of an EMA-smoothed jerk meter in [src/game/scoring.ts](file:///home/antigravity/highland-steam-1936/src/game/scoring.ts).
- **Visual catch on screenshots:** Initial Phase 4 screenshots revealed `#comfort-fill` lacked a background gradient and mobile portrait `#banner-stack` overlapped the 3rd top-bar button row by `~8 px`; both fixed in `9012bd5` and re-verified (`y = 108` vs row 3 bottom `y = 100`, green fill visible).
- **Known sandbox limitation:** In-webview audio WAV fetches still log `403` in the headless browser sandbox while `vite preview` serves `HTTP 200` `audio/wav`; Logbook modal screenshot timed out on continuous WebGL rendering though DOM presence of the featured card and `Start Level` button was verified.

## Next Step
Plan and get approval for **Phase 5** (cameras, HUD declutter, lighting, and scenery polish).
