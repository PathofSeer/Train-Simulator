import type { LevelDef } from '../levelTypes';
import { ROUTE_LANDMARKS } from '../../world/routeData';

/**
 * Leg 2: "The Peat Moor Run"
 * Glenmore Bridge -> Cairn Moor Halt (Water Stop), ~4.22 km across the dusk moorland climb.
 */
export const PEAT_MOOR_RUN: LevelDef = {
  id: 'peat_moor_run',
  title: 'The Peat Moor Run',
  subtitle: 'Glenmore → Cairn Moor • 4.2 km',
  briefing: 'Climb out of Glenmore onto the windswept peat moor at dusk. Watch the yellow caution at Cairn Moor, stop respectfully if the pale-blue ghost arm appears, and top up water at the crane.',
  startStationId: 'glenmore_bridge',
  endStationId: 'cairn_moor',
  timePreset: 'dusk',
  season: 'autumn',
  weather: 'mist',
  massTons: 290,
  bookedTimeSec: 300,
  defaultLimitMPH: 55,
  brakingBoardOffsetsM: [400, 200, 100],
  waterRefillAtFinish: true,
  briefCallout: "Dusk over the peat moor—4.2 km up to Cairn Moor water stop. Mind the mist and any strange signals!",
  speedZones: [
    { id: 'glen_plat', anchor: 'start', offsetStartM: -180, offsetEndM: 140, limitMPH: 20, reason: 'Glenmore Bridge' },
    { id: 'moor_box', anchor: 'abs', offsetStartM: 8650, offsetEndM: 8950, limitMPH: 40, reason: 'Peat Moor Box' },
    { id: 'cairn_plat', anchor: 'end', offsetStartM: -180, offsetEndM: 140, limitMPH: 20, reason: 'Cairn Moor Halt' },
  ],
  signals: [
    { id: 'sig_glen_dep', label: 'Glenmore Starter', anchor: 'start', offsetM: 260, aspect: 'green' },
    { id: 'sig_moor_mid', label: 'Peat Moor Box', anchor: 'abs', offsetM: 8800, aspect: 'yellow' },
    { id: 'sig_cairn_app', label: 'Cairn Moor Home', anchor: 'end', offsetM: -280, aspect: 'red', approachClearBelowMPH: 20, approachClearDistM: 420 },
  ],
  events: [
    { id: 'ghost', s: ROUTE_LANDMARKS.ghostS, description: '1919 pale-blue Ghost Signal on the peat moor — optional mysterious stop.' },
  ],
  prompts: [
    { id: 'start', text: 'Start gently — ease power forward' },
    { id: 'limit', text: 'Watch the 40 MPH Peat Moor Box board ahead' },
    { id: 'brake', text: '400 m to Cairn Moor — begin braking smoothly' },
  ],
  mailCatchers: [
    { id: 'mail_rannoch', label: 'Rannoch Moor Mail Exchange', s: 7950, minMPH: 26, maxMPH: 42 },
  ],
  medals: {
    bronze: 60,
    silver: 75,
    gold: 90,
  },
  rewardBonus: 120,
};
