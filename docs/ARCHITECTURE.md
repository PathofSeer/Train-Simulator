# Architecture — Highland Steam 1936 (v2)

Living map of subsystem boundaries, runtime loops, and extension hooks. Keep concise (`< 120` lines).

## Subsystem Topology

```mermaid
flowchart TD
  Main["src/main.ts (&lt;220 lines)<br/>Composition Root &amp; rAF Loop"]
  Bus["src/core/events.ts<br/>Typed EventBus&lt;GameEvents&gt;"]
  World["WorldManager<br/>src/world/worldManager.ts"]
  Train["TrainController<br/>src/train/trainController.ts"]
  Run["RunDirector<br/>src/app/runDirector.ts"]
  UI["UiManager<br/>src/ui/uiManager.ts"]
  Session["GameSession<br/>src/app/session.ts"]
  Audio["SteamAudioEngine<br/>src/audio/index.ts"]
  Cam["CameraRig &amp; InputBinder<br/>src/app/"]
  Dev["DevTools (?dev=1)<br/>src/app/devTools.ts"]

  Main --> Bus
  Main --> World
  Main --> Train
  Main --> Run
  Main --> UI
  Main --> Audio
  Main --> Cam
  Main --> Dev
  Run --> Session
  World -.->|"route / wx / atm"| Train
  Train -.->|"train:* / audio:unlock"| Bus
  Run -.->|"run:* / callum:speak / ui:toast"| Bus
  UI -.->|"ui:modalChanged / quality:changed"| Bus
  Bus -.-> Audio
  Bus -.-> UI
```

## Ownership & Boundaries

| Module | Owns | Must NOT own |
| --- | --- | --- |
| `src/main.ts` | Renderer, scene, camera, `EventBus`, rAF loop, `simTimeScale` proxy, WebGL context recovery, `destroy()` | Physics math, DOM markup, modal state, shaders, career rules |
| `src/core/events.ts` | Zero-dependency typed `EventBus<GameEvents>` (`on`, `off`, `emit`, `clear`) | DOM or Three.js dependencies |
| `src/world/worldManager.ts` | `route`, `textures`, `atmosphere`, `weather`, `terrain`, `track`, `structures`, `vegetation`, lights, shadow texel snapping, `PostProcessingPipeline` (`postProcessing.ts`) | Train state, HUD, audio, career saves |
| `src/train/trainController.ts` | `physics`, `controls`, `loco`, `consist`, `cab`, `steam`, `1/60 s` accumulator, `simTimeScale`, `prevPose*` interpolation, `setExternalWreckControl()` | Modals, career persistence, level scoring |
| `src/app/runDirector.ts` | `operations` (3D furniture + Free Roam loop), `callum`, `moments`, level/career/Free-Roam orchestration, `onFixedStep`, one-time tips, HUD telemetry assembly | Direct Three.js rendering, modal DOM markup |
| `src/app/session.ts` | Pure career/level persistence (`v2` saves, upgrades, liveries, PB traces, gradient-strip cache) | DOM, Three.js, `ui/`, or `main.ts` imports |
| `src/ui/uiManager.ts` | `DrivingHud`, `PauseMenu`, `LogbookModal`, `DepotModal`, `RouteMapModal`, `AccessibilityModal`, `ResultsModal`, `PhotoModeOverlay`, `TitleCurtain`, pause sync, toast/Callum/caption routing | Physics mutations, audio DSP internals |
| `src/audio/index.ts` | Web Audio DSP, WAV hot-swap, acoustics (`ConvolverNode`), chime whistle, bagpipes, foley | Game rules, DOM elements |
| `src/app/cameraRig.ts` & `inputBinder.ts` | 5 camera modes, title orbit, kinesthetics, pointer/wheel/raycast/keyboard shortcuts | Modal HTML, physics state mutation |
| `src/world/operationsLogic.ts` | Single-source-of-truth pure helpers: `computeSignedStationOffset`, `resolveSpeedLimitAtS`, `detectSignalCrossing`, `collectHorizonMarkers` | Three.js meshes or mutable state |

## Coordinates & Fixed-Step Loop

- **Route loop:** Closed `20.44 km` spline parameterized by arc length `s` (`0 .. totalLength`, wrapped via `wrapMod`). Local locomotive basis is `[right, up, -tan]`; platform boards sit relative to `STOP_BOARD_LOCAL_Z`.
- **Single-threaded loop (`requestAnimationFrame`):** `dt = Math.min(clock.getDelta(), 0.05)`.
  - `TrainController.stepFixed(dt, ctx)` accumulates `simDt = dt * simTimeScale` (capped at `6 * 1/60 s`).
  - Inside each `1/60 s` substep: `syncPrevRenderPose()` → `physics.step(FIXED_DT, ...)` → `onFixedStep(FIXED_DT)` (calls `RunDirector.stepFixed` to step `ComfortTracker` and `LevelRunner` *inside* the deterministic tick, never per render frame).
  - Visuals interpolate between `prevPose*` and current physics state using `renderAlpha = clamp(accum / FIXED_DT, 0, 1)` with `lerpWrapped` across the `s = 0` seam.

## `EventBus` Catalogue (`src/core/events.ts`)

- **Audio / Train:** `audio:unlock`, `train:shovel`, `train:whistle`, `train:wheelslip`, `train:sandBite` *(Phase 21)*, `train:mailCaught`
- **Run lifecycle:** `run:start`, `run:retry`, `run:completed`, `run:failed`
- **Hazards (Phase 21 hooks):** `hazard:warning`, `hazard:catastrophe`
- **UI / System:** `ui:modalChanged`, `ui:toast`, `callum:speak`, `camera:changed`, `quality:changed`

## Extension Plug-In Points

- **Phase 21 (Speed Rush, Brake Fade & Catastrophic Destruction):**
  - Plug `WreckSimulation` into `TrainController.setExternalWreckControl(true)` (suspends player input/physics stepping and releases `loco.group` / `consist` transforms).
  - Set `app.simTimeScale = 0.35` (`TrainController.setSimTimeScale`) for slow-motion Wreck Cam without touching the rAF loop.
  - Emit `train:sandBite`, `hazard:warning`, and `hazard:catastrophe` on `EventBus` for audio, sparks, UI pills, and RunDirector failure flow.
- **Phase 22 (Living Economics & Progression):**
  - Subscribe to `run:completed` / `run:failed` and mutate/persist balances, maintenance, and contracts exclusively inside `GameSession`.

## Verification Guardrail

Run `npm run audit` (`scripts/audit-architecture.mjs`) to enforce `src/main.ts <= 220` lines, `0` circular imports, `0` orphan modules, `0` unused exports, and `0` dead CSS selectors (with dynamic runtime class whitelisting).
