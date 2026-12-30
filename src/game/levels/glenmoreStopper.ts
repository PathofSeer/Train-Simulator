import type { LevelDef } from '../levelTypes';
import { ROUTE_LANDMARKS } from '../../world/routeData';

/**
 * Phase 4 flagship level: "The Glenmore Stopper"
 * Braehead Halt -> Glenmore Bridge (~4.14 km), climbing up to 2.0%.
 * Zero randomness: fixed speed limits, scripted signals, deer before climb, piper at viaduct.
 */
export const GLENMORE_STOPPER: LevelDef = {
  id: 'glenmore_stopper',
  title: 'The Glenmore Stopper',
  subtitle: 'Braehead → Glenmore Bridge • 4.1 km',
  briefing: 'Depart Braehead Halt in dawn mist, mind the Red Deer before the bank, hold 35 MPH across Glenmore Stone Viaduct, and land a silky-smooth stop at Glenmore Bridge in 5:00.',
  startStationId: 'braehead',
  endStationId: 'glenmore_bridge',
  timePreset: 'dawn',
  season: 'summer',
  weather: 'mist',
  massTons: 300,
  bookedTimeSec: 300,
  defaultLimitMPH: 55,
  brakingBoardOffsetsM: [400, 200, 100],
  speedZones: [
    { id: 'brae_plat', anchor: 'start', offsetStartM: -180, offsetEndM: 140, limitMPH: 20, reason: 'Braehead Halt' },
    { id: 'glen_viaduct', anchor: 'viaduct0', offsetStartM: -160, offsetEndM: 80, limitMPH: 35, reason: 'Glenmore Stone Viaduct' },
    { id: 'glen_plat', anchor: 'end', offsetStartM: -180, offsetEndM: 140, limitMPH: 20, reason: 'Glenmore Bridge' },
  ],
  signals: [
    { id: 'sig_brae_dep', label: 'Braehead Starter', anchor: 'start', offsetM: 290, aspect: 'green' },
    { id: 'sig_glen_v_app', label: 'Glenmore Viaduct', anchor: 'viaduct0', offsetM: -240, aspect: 'green' },
    { id: 'sig_glen_app', label: 'Glenmore Home', anchor: 'end', offsetM: -340, aspect: 'yellow' },
  ],
  events: [
    { id: 'deer', s: ROUTE_LANDMARKS.deerS, description: 'Red Deer herd on the line before the climb — whistle to clear.' },
    { id: 'piper', s: ROUTE_LANDMARKS.piperS, description: 'Lone Highland piper below Glenmore Stone Viaduct at sunrise.' },
  ],
  prompts: [
    { id: 'start', text: 'Start gently — ease power forward' },
    { id: 'whistle', text: 'Deer ahead — blow the whistle (H)' },
    { id: 'limit', text: 'Watch the 35 MPH viaduct limit ahead' },
    { id: 'brake', text: '400 m to Glenmore — begin braking smoothly' },
  ],
  mailCatchers: [
    { id: 'mail_lochside', label: 'Lochside Mail Exchange', s: 3250, minMPH: 24, maxMPH: 38 },
  ],
  medals: {
    bronze: 60,
    silver: 75,
    gold: 90,
  },
  rewardBonus: 100,
};

