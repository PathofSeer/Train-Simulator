# Highland Steam 1936 — Progress Log

## Current Status
- **Active phase:** Phase 3 — regrade the route (**complete, awaiting approval to start Phase 4**)
- **Next phase:** Phase 4 — one excellent level, "The Glenmore Stopper"

## Phase History

### Phase 0: safety net
- Commits `5112882`–`be71942`. Git + `.gitignore`, `npm ci`, `npm run build`, `tsx`, `npm test`, `npm run sim`, [scripts/sim.ts](file:///home/antigravity/highland-steam-1936/scripts/sim.ts), [tests/phase0.test.ts](file:///home/antigravity/highland-steam-1936/tests/phase0.test.ts) (3/3), [docs/BASELINE.md](file:///home/antigravity/highland-steam-1936/docs/BASELINE.md), [AGENTS.md](file:///home/antigravity/highland-steam-1936/AGENTS.md).

### Phase 1: honest physics
- Commits `3837c18`–`c4adc6c`. Fixed `1/60 s` accumulator, dynamic consist mass inertia, `heatGen` `6.4 → 4.2`, honest gravity + climb-only `locoGradeResistMul`, Easy-mode gentle start, [tests/phase1.test.ts](file:///home/antigravity/highland-steam-1936/tests/phase1.test.ts) (11/11).

### Phase 2: close the holes
- Commits `dc7ccc9`–`964a88f`. Player settings modal (`⚙`) + `?dev=1` Inspect gate, leg-driven station pay (`≥60%`, reset on teleport), signed overshoot + Easy Set Back (`≤10 MPH`) + missed station (`>400 m`), action-gated moments + deer collision `-25` rep, Night Mail stays at Pinecrest Junction, Depot effects + firebox description clarification, `.brass-btn.hidden` CSS fix, [tests/phase2.test.ts](file:///home/antigravity/highland-steam-1936/tests/phase2.test.ts) (16/16).

### Phase 3: regrade the route
- **Control-point regrade & platform leveling** (`e54426c`): Edited `ctrl[]` heights in [src/world/routeData.ts](file:///home/antigravity/highland-steam-1936/src/world/routeData.ts) (keeping `spiralPts`, `ctrl[13]`, and `ctrl[27]` untouched), raised `Kestrel Falls` from `58.1 m` to `75.8 m` (updated signboard `elevText` to `'Elev. 249 ft'`), added smoothstep station platform leveling + 6 light smoothing passes.
- **Exhaustive tests** (`1d3391e`): Added [tests/phase3.test.ts](file:///home/antigravity/highland-steam-1936/tests/phase3.test.ts) checking every route sample (`|grade| <= 3.5%`), every station platform sample (`|grade| <= 0.5%`), Kestrel Falls elevation (`74..78 m`), spiral tunnel preservation, and terrain clearance across all non-tunnel samples (`20/20` tests passing).
- **Visual verification (`http://localhost:4173/?dev=1`):** Verified **Glenmore Stone Viaduct**, **Kestrel Gorge Viaduct**, **Kestrel Falls station**, and **Fishing Harbour** — zero buried or floating track.

#### Before → After (`npm run sim`)
| Metric | Phase 2 | Phase 3 | Target |
| --- | ---: | ---: | --- |
| Max uphill grade | +2.56% (spiral) | **+2.56%** (spiral untouched) | `<= 3.5%` |
| Max downhill grade | -5.95% (`s=19250`) | **-3.40%** (`s=19572`) | `<= 3.5%` |
| Braehead Halt (elev / max platform) | 14.1 m / 0.23% | 14.6 m / **0.06%** | `<= 0.5%` |
| Glenmore Bridge (elev / max platform) | 60.0 m / 0.96% | 60.0 m / **0.02%** | `<= 0.5%` |
| Pinecrest Junction (elev / max platform) | 165.4 m / 0.36% | 165.0 m / **0.05%** | `<= 0.5%` |
| Kestrel Falls (elev / max platform) | 58.1 m / 5.94% | **75.8 m** / **0.10%** | `~76 m` / `<= 0.5%` |
| Full-power Easy lap time | 873.9 s (14:33) | 870.7 s (14:30) | No stall |
| Boiler blow-off share | 0.0% | **0.0%** | `< 15%` |

## Decisions & Notes
- **Kestrel Gorge Viaduct exit abutment:** Automated clearance check noted a pre-existing `45 m` gorge-ramp edge at `s=15001` (`terrainMath.ts` drops steeply into the gorge right behind the exit abutment). Screenshot confirmed the abutment connects flush into the rocky ridge with zero floating track; Phase 5 can soften the cliff shoulder if desired.
- **Speed-zone mirroring in `scripts/sim.ts`:** Still mirrors `src/world/operations.ts` speed zones; will unify into shared level data in Phase 4.

## Next Step
Plan and get approval for **Phase 4: one excellent level, "The Glenmore Stopper"** (Braehead Halt to Glenmore Bridge, ~4.1 km, data-driven level definition in `src/game/levels/`, 5:00 booked time, scripted signals/speed limits, deer + piper events, gradient strip, braking boards, comfort meter, 100-point score & medals, Callum mentor, first-run prompts, timing-based Driver firing, instant Retry, autopilot & overshoot tests).
