# Highland Steam 1936 — Progress Log

## Current Status
- **Active phase:** Architecture v2 Consolidation & Philosophy Reset (in progress — Task A1 complete)
- **Baseline commit:** `48ed9a9` (pushed to `origin/main`, live on Cloud Run revision `highland-steam-1936-00007-t7p`)
- **Live URLs:** https://highland-steam-express.cloud.run · https://highland-steam-1936-imayu56qiq-as.a.run.app
- **Next phase:** Phase 21 — Speed Rush, Visceral Sanding/Brake Fade & Catastrophic Train Destruction

## Active Metrics Snapshot (Pre-A2 Baseline @ `48ed9a9`)
| Metric | Value |
| --- | ---: |
| `src/main.ts` | `1,835` lines (target `< 220` lines after A2c) |
| Automated tests (`npm test`) | `105/105` across `20` `tests/phase*.test.ts` files (target: `6` domain suites) |
| App JS (`dist/assets/index-*.js`) | `451.87 kB` (`134.51 kB` gzip) |
| Vendor JS (`dist/assets/three-*.js`) | `615.23 kB` (`154.04 kB` gzip) |
| Production CSS (`dist/assets/index-*.css`) | `42.72 kB` (`9.41 kB` gzip) |
| `npm run sim` Full-Power Easy Lap | `840.7 s`, `20440.8 m`, `54.4 / 87.5 MPH`, `0.0%` blow-off |
| Autopilots (`phase4` & `phase6`) | `93 / 95 / 94 / 93 / 93 / 93` Gold, `0` SPADs |

## Key References
- [docs/ARCHITECTURE.md](./ARCHITECTURE.md) — living subsystem map, `EventBus`, loop, and Phase 21–22 plug-in points
- [docs/HISTORY.md](./HISTORY.md) — complete verbatim Phase 0–20.5 progress log and metrics
- [docs/BASELINE.md](./BASELINE.md) — untouched Phase 0 `npm run sim` baseline output
- [AGENTS.md](../AGENTS.md) — pillars, test philosophy, asset policy, and workflow rules
