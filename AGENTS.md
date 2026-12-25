# AGENTS.md — Highland Steam 1936

Browser steam-driving game built with **Vite**, **TypeScript**, **Three.js**, and **Web Audio**.

**Design pillars:** *Read the line. Nurse the engine. Land the stop.* Every change should serve one of these.

**Success test:** after one run of the first leg, a new player immediately wants to retry for a smoother, on-time stop.

## Commands
- `npm ci` — reproducible install from `package-lock.json`
- `npm run dev` — start Vite dev server (`http://localhost:5173/`)
- `npm run build` — type-check (`tsc`) and build production bundle to `dist/`
- `npm run preview` — serve `dist/` locally (`http://localhost:4173/`)
- `npm test` — run Node's built-in test runner on `tests/*.test.ts` via `tsx`
- `npm run sim` — run headless simulation harness (`scripts/sim.ts`)
- `npm run assets` — regenerate local PBR textures in `public/assets/textures/`

## How to work
1. Do **one phase at a time**. Plan it, wait for approval, build it, verify it, then **stop**.
2. Read the relevant files before planning. Confirm review notes in the code and report any discrepancies.
3. Keep the current stack. Do not rewrite from scratch. Ask before adding a runtime dependency or external asset.
4. Make one small commit per task.
5. Never weaken or delete a test to make it pass. If a target number is wrong, show the measurement and ask.
6. Do not add features, seasons, or locomotives that the master plan does not ask for.
7. Keep existing `localStorage` saves working, or migrate them.
8. After each phase run the build, tests, and simulation, then check the game in the browser at `1280×720` and `390×844`.
9. End each phase with: what changed, numbers before and after, screenshots, and what the user must check by hand (audio, feel, frame rate, touch, gamepad). Do not claim to have verified those yourself.
10. Record progress and decisions in `docs/PROGRESS.md` so a new conversation can pick up from it.

## Key docs
- `docs/PROGRESS.md` — current phase status, decisions, and next step
- `docs/BASELINE.md` — untouched Phase 0 `npm run sim` baseline output
