# AGENTS.md — Highland Steam 1936

High-stakes 1936 Scottish Highland steam driving game built with **Vite**, **TypeScript**, **Three.js**, and **Web Audio** — zero runtime npm dependencies beyond `three`.

**Design pillars:** *Feel the Speed. Respect the Machine. Survive the Mountain. Earn Your Keep.*

**Success test:** *On their very first run, a player feels the heavy rush of steam power, instinctively reads the sleek modern HUD, respects curves and bridges because the stakes are visibly real, and immediately hits Retry for a faster, smoother, more profitable run.*

## Commands
- `npm ci` — reproducible install from `package-lock.json`
- `npm run dev` — start Vite dev server (`http://localhost:5173/`)
- `npm run typecheck:all` — strict type-check across `src/`, `tests/`, and `scripts/`
- `npm run build` — type-check (`tsc`) and build production bundle to `dist/`
- `npm run preview` — serve `dist/` locally (`http://localhost:4173/`)
- `npm test` — run Node's built-in test runner on domain suites (`tests/*.test.ts`) via `tsx`
- `npm run sim` — run deterministic headless simulation harness (`scripts/sim.ts`)
- `npm run audit` — static architecture check (`main.ts` size, cycles, orphans, unused exports, dead CSS)
- `npm run assets` — regenerate local PBR textures in `public/assets/textures/` (`-- --preserve-custom` protects CC0 drop-ins)
- `npm run audio:assets` — regenerate local WAV audio loops/one-shots in `public/assets/audio/`

## Working Principles
1. **Phased discipline:** Do one phase at a time. Read relevant files first, present a concise plan, wait for approval, build cleanly, verify, update `docs/PROGRESS.md`, then **stop**.
2. **Preserve proven engines:** Keep the current stack (Vite + TS + Three.js + Web Audio). Do not rewrite working geometry/shaders/math from scratch. Ask before adding any runtime npm dependency.
3. **One small commit per task:** Keep commits focused, bisectable, and green (`typecheck:all`, `build`, `test`, `sim`).
4. **Smart Test Rule:** Never weaken or delete a **physics, math, route, disposal, save-integrity, or determinism invariant** to make a test pass (if a target number looks wrong, show the measurement and ask). When game design contracts intentionally evolve (UI copy, control schemes, economic rules), cleanly update the matching domain test rather than piling on backward-compatibility hacks.
5. **Hybrid Asset Policy:** Procedural assets remain clean offline defaults, and local bundled CC0 real-world textures, audio WAVs, or `.glb` models are explicitly encouraged (protected via `--preserve-custom`, `custom-manifest.json`, and `<filename>.keep` sidecars — see `ASSETS.md`).
6. **Architecture Guardrail:** Keep `src/main.ts` thin (`< 220 lines`). Communicate across major subsystems through the typed `EventBus` (`src/core/events.ts`) instead of threading deep callback chains through `main.ts`.
7. **Save integrity:** Keep existing `localStorage` career `v2` and `access_v1` saves working, or migrate cleanly.
8. **Verification:** After each phase run `npm run audit`, `npm run typecheck:all`, `npm run build`, `npm test`, and `npm run sim`, then verify the live build in the browser at `1280×720` and `390×844`.
9. **Honest reporting:** End each phase with what changed, before/after numbers, host-verified screenshots, and what the user must verify by hand (audio mix, driving feel, hardware-GPU frame rate, physical touch, gamepad). Never claim to have verified those in a headless sandbox.

## Key Docs
- `docs/PROGRESS.md` — compact current status, active metrics, and next phase
- `docs/ARCHITECTURE.md` — living subsystem map, `EventBus`, loop, and Phase 21–22 plug-in points
- `docs/HISTORY.md` — archived verbatim Phase 0–20.5 progress log
- `docs/BASELINE.md` — untouched Phase 0 `npm run sim` baseline output
- `ASSETS.md` — hybrid procedural + CC0 drop-in asset provenance
