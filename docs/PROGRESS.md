# Highland Steam 1936 — Progress Log

## Current Status
- **Active phase:** **Architecture v2 Consolidation & Philosophy Reset — Complete** (local `main`; not yet pushed/deployed)
- **Prior deployed baseline:** `48ed9a9` (pushed to `origin/main`, live on Cloud Run revision `highland-steam-1936-00007-t7p`)
- **Live URLs:** https://highland-steam-express.cloud.run · https://highland-steam-1936-imayu56qiq-as.a.run.app
- **Next phase:** Phase 21 — Speed Rush, Visceral Sanding/Brake Fade & Catastrophic Train Destruction

## Architecture v2 Commits
- `66e7514` — **A1:** Reset guiding docs (`AGENTS.md`, `docs/ARCHITECTURE.md`, `docs/HISTORY.md`, `docs/PROGRESS.md`, `README.md`, `ASSETS.md`, `package.json`).
- `61c6ef0` — **A2a:** Add typed `EventBus` (`src/core/events.ts`), `PostProcessingPipeline`, and `WorldManager`.
- `ed3bccf` — **A2b:** Extract `TrainController` with fixed `1/60 s` `onFixedStep` hook, `simTimeScale`, and `setExternalWreckControl`.
- `34ec3b5` — **A2c:** Extract `TitleCurtain`, `UiManager`, and `RunDirector`; slim `src/main.ts` under 220 lines.
- `1d821d8` — **A3:** Modernize `TrainControls` (`controlScheme: 'modern' | 'pro'`), unify `detectSignalCrossing()`, purge legacy `highland_steam_1936_mode_v1`, clean HUD/runner APIs, and decouple `app/` from `ui/`.
- `6788639` — **A4:** Consolidate `20` `tests/phase*.test.ts` files into `6` domain suites (`route`, `physics`, `gameplay`, `rendering`, `audio`, `server`) + `tests/helpers.ts` (`-2,011` net test lines, `+3` Architecture v2 tests).
- **A5 (this commit):** Add zero-dependency `scripts/audit-architecture.mjs` (`npm run audit`), break the `operations.ts ↔ levelTypes.ts` type-only cycle by moving `SignalAspect` to `src/world/operationsLogic.ts`, remove dead `writeStorageString` and `sampleTerrainColor`, narrow `73` internal-only exports, and update this file.

## Before / After Metrics (Pre-A2 @ `48ed9a9` → Architecture v2)
| Metric | Before (`48ed9a9`) | After (Arch v2) |
| --- | ---: | ---: |
| `src/main.ts` | `1,835` lines | **`215` lines** (`<= 220`) |
| Architecture audit (`npm run audit`) | n/a | **`0` cycles / `0` orphans / `0` unused exports / `0` dead CSS** (`211` classes, `35` ids) |
| Automated tests (`npm test`) | `105/105` across `20` files | **`108/108` across `6` domain suites** (`4.86 s`, `0` fail/skip) |
| Autopilots (`glenmore` / `peat` / `spiral` / `summit` / `harbour`) | `93/95/94/93/93/93` Gold, `0` SPADs | **`95 / 94 / 93 / 93 / 93` Gold, `0` SPADs** (`glenmore` unified helper) |
| App JS (`dist/assets/index-*.js`) | `451.87 kB` (`134.51 kB` gz) | `456.62 kB` (`136.30 kB` gz) |
| Vendor JS (`dist/assets/three-*.js`) | `615.23 kB` (`154.04 kB` gz) | `615.23 kB` (`154.04 kB` gz) |
| Production CSS (`dist/assets/index-*.css`) | `42.72 kB` (`9.41 kB` gz) | `42.72 kB` (`9.41 kB` gz) |
| `npm run sim` vs pre-A1 baseline | Baseline (`840.7 s`, `20440.8 m`, `0.0%` blow-off) | **Byte-identical (0-byte diff)** |

## Browser Verification (Task A5)
- **Verified origins:** `http://localhost:4173` (sandbox preview server, `dist/`).
- **Desktop `1280×720`:** Title Curtain → `#btn-title-start` → Leg 1 Modern HUD (`#horizon-bar`, `#driving-cluster`, `#btn-pause-menu`, zero overflow); `#btn-pause-menu` / `#pm-resume` open & close `#pause-menu-modal`; Settings `#acc-pro-steam` toggle reveals/hides `#pro-steam-arcs`; camera keys `2` → `Chase`, `1` → `Cab`, `1` → `Lean Out`; `?dev=1&quality=low&s=1640` bypassed curtain cleanly.
- **Mobile `390×844`:** Title Curtain → Leg 1 Modern HUD (`html`/`body` `390×844`, zero overflow, zero overlap across `#horizon-bar`, `#driving-cluster`, `THR`/`BRK` paddles, `#btn-coal` action row, `#btn-pause-menu`); `.pause-hub-card` fits cleanly inside `12..378 × 137.8..706.2`. Host-verified screenshot: `final_step_44.png`.
- **Errors:** `0` JS/WebGL/CSP errors (only the 6 expected sandbox HTTP 403s on `/assets/audio/*.wav`).
- **Sandbox limitations (not verified here):** `page.evaluate` is unavailable in the browser sandbox, so live `window.__steamDebug.getStats()` draw-call/triangle readouts could not be polled this pass; `Escape` key toggle did not fire `#pause-menu-modal` inside the sandboxed webview even after clicking `#app-canvas` (though `Digit1`/`Digit2` did and `InputBinder` `Escape` unit tests pass — please verify `Escape` in a real browser).

## Manual Verification Needed by User
- Real-browser `Escape` key open/close for the Pause Hub & modals.
- Hardware-GPU frame rate, visual clarity, lighting, and `?dev=1` draw calls (`s=1640`).
- Audio mix, WAV playback, driving feel (Modern Core vs Pro Steam, Redline Overdrive, Set Back).
- Physical touchscreen ergonomics on mobile portrait and physical gamepad bindings (`Y` cycle, `RB` sand, `A` whistle, `X` coal, `B` injector).

## Key References
- [docs/ARCHITECTURE.md](./ARCHITECTURE.md) — living subsystem map, `EventBus`, loop, and Phase 21–22 plug-in points
- [docs/HISTORY.md](./HISTORY.md) — complete verbatim Phase 0–20.5 progress log and metrics
- [docs/BASELINE.md](./BASELINE.md) — untouched Phase 0 `npm run sim` baseline output
- [AGENTS.md](../AGENTS.md) — pillars, test philosophy, asset policy, and workflow rules
