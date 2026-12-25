# Highland Steam 1936 — Progress Log

## Current Status
- **Active phase:** Phase 6 — extend across the entire line (**complete — all Phases 0–6 of `MASTER_PLAN.md` done**)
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
- **Cairn Moor Halt & Water Stop** (`1e2b5b6`, `7784665`): Added `cairn_moor` at `s = 10001 m` (`y = 90.9 m`, max platform grade `0.01%`, `isWaterStop: true`), stone water tower & cast-iron water crane, water top-up to `≥96%`, ID-based station lookups in [src/world/operations.ts](file:///home/antigravity/highland-steam-1936/src/world/operations.ts), blue marker on Route Map, and skipped passing siding mesh when `sidingLen === 0` in [src/world/track.ts](file:///home/antigravity/highland-steam-1936/src/world/track.ts). Route remains `20,440.2 m`, max `|grade| = 3.40%`.
- **Full-loop data-driven levels** (`d97462b`, `212033e`): Generalized `LevelDef` anchors/events/weights/payouts (`DEFAULT_REP_BY_MEDAL`: Gold `+40`, Silver `+25`, Bronze `+10`, None `0`, Fail `-15`) and added all 4 remaining legs to `FULL_LEVEL_CATALOG` ([src/game/levels/index.ts](file:///home/antigravity/highland-steam-1936/src/game/levels/index.ts)).
- **Career run finishes & payouts** (`1f23905`): All 4 non-free career runs (`school`, `whisky`, `doctor`, `mail`) launch scored levels, persist best score & highest medal for both `levelId` and `careerRunId`, apply `repDelta` (`0..1000`) & scaled `£` bonus (Gold `100%`, Silver `65%`, Bronze `35%`), display Rep & `£` on `ResultsModal`, and list all 5 levels in `LogbookModal`.
- **Depot upgrade trade-offs** (`f2c3a15`):
  - `boiler`: `+10 PSI` safety valve, `+12%` steam gen vs **`+6 t/lvl` water mass** & **`-12%/lvl` warm-up rate**.
  - `brakes`: `+14%` brake force, `+22%` faster release vs **`+15%/lvl` sharper apply bite**.
  - `firebox`: `-14%` coal burn (Driver mode) vs **tighter overfire threshold (`82 - 3·lvl%`)** & **deeper chill (`48 + 10·lvl°F`)**.
  - `superheater`: `+8%` tractive effort, `+7%` high-speed steam efficiency vs **`-6%/lvl` low-speed starting pull `< 4.5 m/s`**.
- **Normal-play special moments** (`5202c25`): All 5 moments (`deer`, `piper`, `ghost`, `snowdrift`, `aurora`) now trigger naturally in normal play without `?dev=1` (Ghost Signal at dusk/night/mist; Snowdrift in winter/snow; clear check moved outside `d < 14` gate in `64e1c2a`).
- **Tests & UI polish** (`64e1c2a`, `166125e`):
  - Added [tests/phase6.test.ts](file:///home/antigravity/highland-steam-1936/tests/phase6.test.ts) (5-leg autopilots, Cairn Moor split, career rewards, trade-offs, normal-play moments).
  - Updated station-count assertions in [tests/phase0.test.ts](file:///home/antigravity/highland-steam-1936/tests/phase0.test.ts) from `4 → 5` to reflect the approved Cairn Moor Halt addition (no other Phase 0–5 assertions weakened).
  - Cleaned Depot upgrade `Pro:` / `Trade-off:` labels (`src/ui/depot.ts`), fixed Route Map right-edge/spiral label placement (`src/ui/routeMap.ts`), and tightened `390×844` portrait topbar spacing (`src/styles.css`) so `☰` sits cleanly at `384 px <= 390 px`.

#### Full-Loop Driver-Mode Autopilot Results (`npm test`, 32/32 passing)
| Level ID | Route Leg | Booked | Elapsed | Stop Offset | Comfort | Disc | Shovels | Score / Medal |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `glenmore_stopper` | Braehead → Glenmore | `300 s` | `316 s` | `+5.0 m` | `99%` | `15/15` | `11` | **95/100 Gold** |
| `peat_moor_run` | Glenmore → Cairn Moor | `300 s` | `291 s` | `+4.8 m` | `99%` | `15/15` | `10` | **95/100 Gold** |
| `spiral_ascent` | Cairn Moor → Pinecrest (`360 t`) | `420 s` | `473 s` | `+3.4 m` | `100%` | `15/15` | `17` | **88/100 Silver** |
| `summit_descent` | Pinecrest → Kestrel Falls | `270 s` | `251 s` | `+4.9 m` | `100%` | `14/15` | `6` | **93/100 Gold** |
| `harbour_loop` | Kestrel Falls → Braehead | `210 s` | `203 s` | `+4.9 m` | `100%` | `13/15` | `5` | **93/100 Gold** |

## Verification Summary (End of Phase 6)
- `npm run build`: passed (`dist/assets/index-B13nR1qz.js`, `858.18 kB`, `dist/assets/index-bOZ_4YwD.css`, `24.01 kB`).
- `npm test`: **32/32 passed** (Phases 0–6).
- `npm run sim`: deterministic & green (`Cairn Moor Halt` `10001 m`, `90.9 m`, `0.01%` max platform grade; max `|grade|` `3.40%`; Phase 1 boiler probes unchanged).
- Browser check (`http://localhost:4173`, zero JS/page errors): verified Cairn Moor Halt water tower/crane, Logbook (all 5 scored legs + 5 career runs), Depot `Pro:`/`Trade-off:` cards, Route Map (all 5 stations & landmarks unclipped), and `390×844` mobile Driver Mode (`☰` right edge `384 px <= 390 px`).

## Manual Checks Still Needed (User)
- **Audio** (Web Audio synthesis & WAV playback on real browsers; headless webview blocks `/assets/audio/*.wav` with HTTP 403 though `vite preview` serves `200 OK`)
- **Driving feel** across all 5 legs and with each Depot upgrade's trade-off
- **Frame rate** (`60 fps` mid-range laptop, `30 fps` real phone — watch Glenmore Bridge station where draw calls peak at `562–585`)
- **Touch controls** & mobile `☰` dropdown ergonomics on real phones
- **Gamepad input**
