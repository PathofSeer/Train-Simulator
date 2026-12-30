import type { LevelDef } from '../levelTypes';
import { ROUTE_LANDMARKS } from '../../world/routeData';

/**
 * Leg 4: "The Summit Descent"
 * Pinecrest Junction -> Kestrel Falls, ~3.48 km beneath the Northern Lights & down a -3.4% coastal bank.
 */
export const SUMMIT_DESCENT: LevelDef = {
  id: 'summit_descent',
  title: 'The Summit Descent',
  subtitle: 'Pinecrest → Kestrel Falls • 3.5 km',
  briefing: 'Push through the winter snowdrift under the shimmering Aurora Borealis, then ride the Westinghouse brakes gently down the 3.4% coastal grade into Kestrel Falls.',
  startStationId: 'pinecrest',
  endStationId: 'kestrel_falls',
  timePreset: 'night',
  season: 'winter',
  weather: 'snow',
  massTons: 310,
  bookedTimeSec: 270,
  defaultLimitMPH: 40,
  brakingBoardOffsetsM: [400, 200, 100],
  briefCallout: "Northern Lights over Cairn Pass! Keep steam up for the snowdrift, then check your speed on the steep descent.",
  speedZones: [
    { id: 'pine_plat', anchor: 'start', offsetStartM: -180, offsetEndM: 140, limitMPH: 20, reason: 'Pinecrest Junction' },
    { id: 'summit_desc', anchor: 'summit', offsetStartM: 0, offsetEndM: 2700, limitMPH: 40, reason: 'Summit Descent' },
    { id: 'kest_plat', anchor: 'end', offsetStartM: -180, offsetEndM: 140, limitMPH: 20, reason: 'Kestrel Falls' },
  ],
  signals: [
    { id: 'sig_pine_dep', label: 'Pinecrest Starter', anchor: 'start', offsetM: 260, aspect: 'green' },
    { id: 'sig_summit', label: 'Cairn Summit Pass', anchor: 'summit', offsetM: 900, aspect: 'green' },
    { id: 'sig_kest_app', label: 'Kestrel Falls Home', anchor: 'end', offsetM: -330, aspect: 'yellow' },
  ],
  events: [
    { id: 'aurora', s: ROUTE_LANDMARKS.summitS, description: 'Northern Lights shimmering across the Snowy Summit Pass.' },
    { id: 'snowdrift', s: ROUTE_LANDMARKS.snowdriftS, description: 'Winter snowdrift across the summit cut — keep pressure up & sanders ready.' },
  ],
  prompts: [
    { id: 'start', text: 'Winter rail — use sanders (X) if wheels slip' },
    { id: 'limit', text: 'Hold 40 MPH max down the steep coastal bank' },
    { id: 'brake', text: '400 m to Kestrel Falls — ease off gently before stopping' },
  ],
  mailCatchers: [
    { id: 'mail_summit_pass', label: 'Summit Pass Mail Exchange', s: 17450, minMPH: 22, maxMPH: 34 },
  ],
  medals: {
    bronze: 60,
    silver: 75,
    gold: 90,
  },
  rewardBonus: 220,
};
