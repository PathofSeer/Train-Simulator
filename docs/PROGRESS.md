# Highland Steam 1936 — Progress Log

## Current Status
- **Active phase:** Phase 1 — honest physics (**complete, awaiting approval to start Phase 2**)
- **Next phase:** Phase 2 — close the holes

## Phase History

### Phase 0: safety net
- Initialized Git repository on `main`, added `.gitignore` (`node_modules/`, `dist/`, `.DS_Store`, `*.log`), and committed the untouched project (`5112882`).
- Verified `npm ci` and `npm run build` (`tsc && vite build`).
- Installed `tsx` as a devDependency (`v4.23.16`); added `npm test` (`node --import tsx --test tests/*.test.ts`) and `npm run sim` (`tsx scripts/sim.ts`).
- Built headless simulation harness [scripts/sim.ts](file:///home/antigravity/highland-steam-1936/scripts/sim.ts) using `buildRoute()` and `SteamPhysics` directly with fixed `dt = 1/60 s`.
- Added passing Phase 0 smoke tests in [tests/phase0.test.ts](file:///home/antigravity/highland-steam-1936/tests/phase0.test.ts) (3/3 passing).
- Captured untouched baseline metrics in [docs/BASELINE.md](file:///home/antigravity/highland-steam-1936/docs/BASELINE.md).
- Created [AGENTS.md](file:///home/antigravity/highland-steam-1936/AGENTS.md).

### Phase 1: honest physics
- **Fixed timestep** (`3837c18`): Stepped `physics.step(...)` in [src/main.ts](file:///home/antigravity/highland-steam-1936/src/main.ts) with a `1/60 s` accumulator capped at `6` substeps; cleared accumulator on pause and `jumpToS`.
- **Dynamic mass inertia** (`3b4977f`): Removed constant `CONSIST_MASS_KG` / `EFFECTIVE_MASS_KG` in [src/train/physics.ts](file:///home/antigravity/highland-steam-1936/src/train/physics.ts); now computes `effectiveMassKg = mods.massTons * 1000 * 1.08`.
- **Boiler tuning** (`120756a`): Lowered `heatGen` coefficient from `6.4` to `4.2` in [src/train/physics.ts](file:///home/antigravity/highland-steam-1936/src/train/physics.ts).
- **Honest gravity** (`6eeacb6`): Replaced `gradeResistanceN / locoGradeResistMul` with exact `massKg * GRAVITY * gradeSin` and applied `locoGradeResistMul` as a smooth climb-only tractive/adhesion bonus (`grade > 0`).
- **Easy-mode gentle start** (`28e83b5`): Capped `effRegulator` below `adhLimitN * 0.90` in Easy mode when `railWetness <= 0.25 && snowCover <= 0.05` (covers clear & mist; keeps wheelslip active in rain/snow and Driver mode).
- **Verification suite** (`tests/phase1.test.ts`, `scripts/sim.ts`): Added 8 new acceptance tests covering all 6 Phase 1 criteria plus gravity honesty and timestep invariance (`11/11` tests passing).

#### Before → After (`npm run sim`)
| Metric | Phase 0 Baseline | Phase 1 Result |
| --- | ---: | ---: |
| Full-power Easy lap time | 836.8 s (13:56) | 873.9 s (14:33) |
| Boiler blow-off share | 99.2% | **0.0%** |
| Min / max boiler pressure | 168.0 / 195.0 PSI | 168.0 / 190.0 PSI |
| Wheelslip time (full lap) | 6.6 s | **0.0 s** |
| Heavy draw @ 60 s / 90 s | 195.0 / 195.0 PSI | 159.9 / **149.1 PSI** |
| Cruise 40 MPH min PSI (120 s) | 185.0 PSI | **185.0 PSI** |
| Rest recovery 145 → 190 PSI | 7.8 s | **12.0 s** |
| 0 → 30 MPH (280 t vs 360 t) | 31.45 vs 31.45 s (+0.0%) | 29.92 vs 38.40 s (**+28.4%**) |
| 40 MPH service stop (280 t vs 360 t) | 166.9 vs 166.9 m (+0.0%) | 156.9 vs 196.8 m (**+25.4% dist, +26.7% time**) |
| Easy start slip at Braehead (clear / mist) | 6.65 s / 14.37 s | **0.00 s / 0.00 s** |
| Gravity force delta (`1.0` vs `1.35`, ±2%) | non-zero (divided gravity) | **0.0000 kN / 0.0000 kN** |

## Decisions & Notes
- **Speed-zone mirroring in `scripts/sim.ts`:** Still mirrors `src/world/operations.ts` speed-zone definitions so `operations.ts` stays untouched until Phase 2/4.
- **`locoGradeResistMul` climb scaling:** Scaled with `climbFactor = clamp(sample.grade / 0.015, 0, 1)` so `bennevis88` (`1.35`) and `sovereign1` (`1.22`) feel strong on climbs while downhill gravity and braking remain honest.
- **Easy gentle-start weather cutoff:** `railWetness <= 0.25 && snowCover <= 0.05` covers `clear` and `mist` (`0.204` steady-state), keeping `rain`/`snow` slippery.

## Next Step
Plan and get approval for **Phase 2: close the holes** (gate Inspect drawer behind `?dev=1`, require driven distance before station pay, signed overshoot + Easy "Set back" + missed station >400 m, moment discovery/reward gating, fix Night Mail teleport, and implement/align depot upgrade effects).
