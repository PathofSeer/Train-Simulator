# Highland Steam 1936 — Progress Log

## Current Status
- **Active phase:** Phase 5 — cameras, HUD declutter, lighting, and scenery polish (**complete — STOPPING HERE for 5-player test before Phase 6**)
- **Next phase:** Phase 6 — extend (only after user confirms the leg is fun with 5 new players)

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
- **Telemetry & reproducible capture** (`0f10b32`, `144178b`): Added `#drawcall-badge` (`DC • tris`) in `?dev=1` Inspect drawer, `window.__steamDebug`, and `?dev=1` view params (`s`, `cam`, `yaw`, `pitch`, `time`, `wx`).
- **Cameras** (`364404a`, `015473b`):
  - **Cab camera:** Driver leans out the right cab window (`eyeRight = 1.50` desktop / `1.44` mobile, `eyeTan = -1.48` / `-1.66`, `pitchBase = -0.045`), giving an unobstructed line ahead with boiler barrel, brass spectacle, and whistle cord framed on the left.
  - **Chase camera:** 3/4 rear-right view (`yaw = +0.72`, `dist = 18.5 m`, `up = 5.4 m` on open line; tucked `yaw = +0.44`, `dist = 20.5 m`, `up = 7.8 m` at stations to clear the stone goods shed roof cleanly) framing the whole 4-6-0 locomotive, driving wheels/valve gear, cab, tender, and forward track.
- **HUD declutter & mobile menu** (`5ce4884`, `015473b`):
  - Kept `#g-speed` as the sole hero circular analog dial; replaced duplicate `#g-boiler` / `#g-brake` SVGs with compact `#vital-pills` (`BOILER`, `BRAKE`, `FIRE`) shown in **Driver mode** and hidden in **Easy mode**.
  - Fixed `#tt-time` during active scored levels to count down the booked `5:00` time instead of Free Roam ETA (`7:05`).
  - Added mobile/narrow `☰` dropdown menu (`#btn-mobile-menu` / `#top-secondary-wrap`, `<= 760px`) keeping top-right bar to **1 clean row** (`Easy/Driver`, `Retry`, `Cam`, `☰`), lifted `#hud-top` `z-index: 35` above `#banner-stack`, and stacked `#driver-controls` sliders above action buttons `< 900px`.
- **Lighting & exposure** (`65a820e`): Rebalanced keyframe exposures (`dawn 1.08 → 0.95`, `golden 1.08 → 0.94`, `midday 1.04 → 0.96`, `dusk 1.05 → 0.98`), replaced clipped additive sky sun disc with controlled warm cream-gold disc (`smoothstep` `0.56`), cut additive `sunShafts` opacity (`0.22 → 0.10`), and lifted murky ground shadows via warmer/brighter `hemiGround` + `hemiIntensity` (`dawn 1.05 → 1.32`) and subtle terrain ambient lift.
- **Scenery along Braehead Halt → Glenmore Bridge only** (`5abd6be`):
  - **3 instanced tree shapes** ([src/world/vegetation.ts](file:///home/antigravity/highland-steam-1936/src/world/vegetation.ts)): Highland Spruce (3-tier cones), Scots Pine (tall slender trunk + wide umbrella crown), and Silver Birch (pale trunk + airy rounded cluster crown), sharing `trunkMat` / `leafMat` wind-sway shader.
  - **Ground colour variation** ([src/world/terrain.ts](file:///home/antigravity/highland-steam-1936/src/world/terrain.ts)): Leg-capsule shader mask blending golden bracken, heather-russet patches, and damp moss (**0 extra draw calls**, **0 extra textures**).
  - **Detailed station buildings** ([src/world/structures.ts](file:///home/antigravity/highland-steam-1936/src/world/structures.ts)): **Braehead Halt** and **Glenmore Bridge** only — sandstone plinth & quoins, pitched slate roof with twin chimneys & clay pots, front/rear panelled doors & thresholds, mullioned Victorian sash windows responding to `lampFactor`, canopy cream fascia valance, and goods shed sliding cargo door + gable loft windows.

#### Before → After Draw Calls & Triangles (`http://localhost:4173/?level=glenmore_stopper&dev=1`)
*(Measured via `#dev-drawer` Performance badge at `Mobile (30 FPS)` tier auto-selected `<= 640px`.)*

| View (Exact Same URL) | BEFORE DC • Tris | AFTER DC • Tris | Delta |
| --- | ---: | ---: | --- |
| `s=1640` Cab (`640×360`) | `500–503 • 205.7k` | **`504–505 • 204.1k`** | `+2–4` DC, `-1.6k` tris |
| `s=1640` Chase (`640×360`) | `578 • 203.8k` | **`583–585 • 199.6k`** | `+5–7` DC, `-4.2k` tris |
| `s=2580` Corridor (`640×360`) | `503–504 • 200.4k` | **`421–423 • 185.4k`** | `-81` DC, `-15.0k` tris |
| `s=5768` Glenmore (`640×360`) | `497 • 200.6k` | **`562–564 • 199.9k`** | `+65–67` DC (station detail), `-0.7k` tris |
| `s=1640` Mobile (`390×844`) | `393–396 • 196.7k` | **`342 • 192.3k`** | `-51–54` DC, `-4.4k` tris |

## Decisions & Notes
- **Performance awareness for Phase 6 / laptop+phone testing:** Draw calls are `~342–585` at `Mobile (30 FPS)` tier (mostly individual station/structure meshes, instanced sectors, and track/props). If real phones dip below `30 fps` during the 5-player test, merging the static Braehead/Glenmore station trim meshes (`BufferGeometryUtils.mergeGeometries`) will cut `~50–60` DC immediately.
- **Verification:** `npm run build` passed, `npm test` **27/27 passed**, `npm run sim` deterministic and green. All 5 before/after positions + open mobile `☰` dropdown + `640×360` Driver mode checked visually with zero JS/page errors.

## Next Step (STOP per MASTER_PLAN.md)
User will test with **five new players** before starting **Phase 6** (extending other legs into levels, career run finishes/medals, upgrade trade-offs, Glenmore–Pinecrest halt/water stop, and placing special moments in normal play).
