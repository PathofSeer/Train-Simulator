# Highland Steam 1936 — Progress Log

## Current Status
- **Active phase:** Phase 0 — safety net (**complete, awaiting approval to start Phase 1**)
- **Gameplay changes made:** None (`src/`, `index.html`, `public/`, `vite.config.ts` untouched)

## Phase History

### Phase 0: safety net
- Initialized Git repository on `main`, added `.gitignore` (`node_modules/`, `dist/`, `.DS_Store`, `*.log`), and committed the untouched project (`5112882`).
- Verified `npm ci` and `npm run build` (`tsc && vite build`).
- Installed `tsx` as a devDependency (`v4.23.16`); added `npm test` (`node --import tsx --test tests/*.test.ts`) and `npm run sim` (`tsx scripts/sim.ts`).
- Built headless simulation harness [scripts/sim.ts](file:///home/antigravity/highland-steam-1936/scripts/sim.ts) using `buildRoute()` and `SteamPhysics` directly with fixed `dt = 1/60 s`.
- Added passing Phase 0 smoke tests in [tests/phase0.test.ts](file:///home/antigravity/highland-steam-1936/tests/phase0.test.ts) (3/3 passing).
- Captured untouched baseline metrics in [docs/BASELINE.md](file:///home/antigravity/highland-steam-1936/docs/BASELINE.md).
- Created [AGENTS.md](file:///home/antigravity/highland-steam-1936/AGENTS.md).

## Decisions & Notes
- **Speed-zone mirroring in `scripts/sim.ts`:** `src/world/operations.ts` depends on DOM (`document.createElement('canvas')`, `localStorage`, `performance.now()`), so Phase 0 mirrors its speed-zone definitions in `scripts/sim.ts` to keep `src/` untouched. Phase 2 or 4 should extract pure speed-zone data into a DOM-free module so `operations.ts` and `sim.ts` share a single source of truth.
- **No `@types/node` needed yet:** `tsconfig.json` has `"include": ["src"]`, so `tsc` cleanly ignores `scripts/sim.ts` and `tests/phase0.test.ts`.
- **`.gitignore`:** Ignores `node_modules/` and `dist/` so builds do not pollute git diffs.

## Next Step
Plan and get approval for **Phase 1: honest physics** (fixed 1/60 s accumulator, `mods.massTons * 1000 * 1.08` inertia, `heatGen` coefficient tuning from `6.4` toward `4.2`, replacing `locoGradeResistMul` gravity division, and Easy mode gentle-start adhesion limiting).
