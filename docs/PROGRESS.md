# Highland Steam 1936 — Progress Log

## Current Status
- **Active phase:** Phase 2 — close the holes (**complete, awaiting approval to start Phase 3**)
- **Next phase:** Phase 3 — regrade the route

## Phase History

### Phase 0: safety net
- Initialized Git repository on `main`, added `.gitignore` (`node_modules/`, `dist/`, `.DS_Store`, `*.log`), and committed the untouched project (`5112882`).
- Verified `npm ci` and `npm run build` (`tsc && vite build`).
- Installed `tsx` as a devDependency (`v4.23.16`); added `npm test` and `npm run sim`.
- Built headless simulation harness [scripts/sim.ts](file:///home/antigravity/highland-steam-1936/scripts/sim.ts), smoke tests [tests/phase0.test.ts](file:///home/antigravity/highland-steam-1936/tests/phase0.test.ts) (3/3), baseline [docs/BASELINE.md](file:///home/antigravity/highland-steam-1936/docs/BASELINE.md), and [AGENTS.md](file:///home/antigravity/highland-steam-1936/AGENTS.md).

### Phase 1: honest physics
- Fixed `1/60 s` physics accumulator (`3837c18`), dynamic mass inertia from `mods.massTons * 1000 * 1.08` (`3b4977f`), `heatGen` coeff `6.4 → 4.2` (`120756a`), honest gravity with climb-only `locoGradeResistMul` bonus (`6eeacb6`), Easy-mode gentle-start adhesion cap (`28e83b5`), and Phase 1 tests (`09571cf`, `11/11` passing).
- Key result: boiler blow-off `99.2% → 0.0%`, `280 t` vs `360 t` `+28.4%` accel time and `+25.4%` stop distance / `+26.7%` stop time, Easy start slip `6.65 s / 14.37 s → 0.00 s / 0.00 s`.

### Phase 2: close the holes
- **Developer tools & player settings** (`dc7ccc9`): Moved Graphics Quality, Audio Mute, and Master Volume into `Settings & Accessibility` (`⚙` modal); removed `#btn-dev-toggle` and `#dev-drawer` from DOM unless `?dev=1` is present.
- **Depot effects & Easy set-back** (`6307b75`): Wired `brakesLvl` faster pipe release (`32 * (1 + brakesLvl * 0.22)` PSI/s), `superheaterLvl` high-speed steam efficiency, `boilerLvl` Easy-mode pressure headroom, `locoSpeedBonusMPH` top-speed scaling, and `easySetBack` reverse cutoff capped at `10 MPH`.
- **Operations integrity** (`0079b31`): Added DOM-free [src/world/operationsLogic.ts](file:///home/antigravity/highland-steam-1936/src/world/operationsLogic.ts). Enforced pay eligibility (`!legTeleported && legDrivenM >= max(100, 0.6 * legDistanceM)`), signed overshoot readout (`"12 m past"`), missed station auto-advance past `400 m`, Easy-mode **Set Back (≤10 MPH)** UI toggle, and express `speedBonusMPH` on open-line limits (`>= 45 MPH`).
- **Action-gated moments & deer penalty** (`8d4c506`): Removed all immediate `onDiscover()` calls from `triggerMoment()`; rewards fire strictly after whistling deer clear, clearing the snowdrift, waiting `>= 2.2 s` at the ghost signal, witnessing the aurora (`>= 0.75`), or passing the piper. Struck unscattered deer cost `-25` reputation with no discovery reward.
- **Night Mail fix** (`86f2659`): Replaced `moments.triggerMoment('aurora', ...)` in `startCareerRun` with `moments.enableAurora()` so Night Mail starts cleanly at `Pinecrest Junction` without teleporting away.
- **Depot description clarity** (`b6d8ad1`): Updated `Efficient Firebox` description to clarify it applies in Driver mode (Easy mode auto-fires).
- **Tests** (`tests/phase2.test.ts`): Added 5 test suites covering pay eligibility, signed overshoot & missed station, Easy Set Back 10 MPH cap, all Depot upgrade/loco effects, and action-gated moments + deer penalty (`16/16` total passing).

## Decisions & Notes
- **Pay eligibility threshold:** `60%` forward driven distance (`>= 100 m`) with zero teleports; career run starts pass `{ isLegStart: true }` to `jumpToS`.
- **Express speed bonus:** Applies only when base limit `>= 45 MPH` so station (`20`), viaduct/tunnel (`35`), and summit descent (`40`) limits stay safe.
- **Speed-zone mirroring in `scripts/sim.ts`:** Still mirrors `src/world/operations.ts` speed zones; will unify into shared level data in Phase 4.

## Next Step
Plan and get approval for **Phase 3: regrade the route** (limit every gradient to `<= 3.5%`, station platforms `<= 0.5%`, raise Kestrel Falls from `~58 m` to `~76 m`, keep the spiral tunnel unchanged, and verify track clearance at harbour, Kestrel Falls, and both viaducts).
