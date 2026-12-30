import type { LevelDef } from '../levelTypes';

/**
 * Leg 3: "The Spiral Ascent"
 * Cairn Moor Halt -> Pinecrest Junction, ~5.79 km through Ben Kestrel Spiral Tunnel & Kestrel Gorge Viaduct.
 */
export const SPIRAL_ASCENT: LevelDef = {
  id: 'spiral_ascent',
  title: 'The Spiral Ascent',
  subtitle: 'Cairn Moor → Pinecrest • 5.8 km',
  briefing: 'Full water tank behind you and 360 tons of Highland casks on the drawbar! Hold steady at 35 MPH through the Ben Kestrel Spiral Tunnel and across Kestrel Gorge Viaduct.',
  startStationId: 'cairn_moor',
  endStationId: 'pinecrest',
  timePreset: 'golden',
  season: 'spring',
  weather: 'clear',
  massTons: 360,
  bookedTimeSec: 465,
  defaultLimitMPH: 50,
  brakingBoardOffsetsM: [400, 200, 100],
  briefCallout: "360 tons behind us and the great spiral climb ahead—nurse your steam and mind 35 MPH in Ben Kestrel!",
  speedZones: [
    { id: 'cairn_plat', anchor: 'start', offsetStartM: -180, offsetEndM: 140, limitMPH: 20, reason: 'Cairn Moor Halt' },
    { id: 'spiral_tun', anchor: 'tunnel', offsetStartM: -180, offsetEndM: 60, limitMPH: 35, reason: 'Ben Kestrel Spiral Tunnel' },
    { id: 'kest_viaduct', anchor: 'viaduct1', offsetStartM: -160, offsetEndM: 80, limitMPH: 35, reason: 'Kestrel Gorge Viaduct' },
    { id: 'pine_plat', anchor: 'end', offsetStartM: -180, offsetEndM: 140, limitMPH: 20, reason: 'Pinecrest Junction' },
  ],
  signals: [
    { id: 'sig_tun_app', label: 'Ben Kestrel Lower', anchor: 'tunnel', offsetM: -240, aspect: 'yellow' },
    { id: 'sig_tun_exit', label: 'Ben Kestrel Upper', anchor: 'tunnel', offsetM: 1822, aspect: 'green' },
    { id: 'sig_kest_v_app', label: 'Kestrel Gorge', anchor: 'viaduct1', offsetM: -220, aspect: 'green' },
    { id: 'sig_pine_app', label: 'Pinecrest Home', anchor: 'end', offsetM: -320, aspect: 'red', approachClearBelowMPH: 20, approachClearDistM: 420 },
  ],
  events: [],
  prompts: [
    { id: 'start', text: 'Heavy train — ease power steadily up to speed' },
    { id: 'limit', text: '35 MPH limit through Ben Kestrel Spiral Tunnel ahead' },
    { id: 'brake', text: '400 m to Pinecrest — begin braking smoothly' },
  ],
  mailCatchers: [
    { id: 'mail_kestrel_bank', label: 'Kestrel Bank Mail Exchange', s: 13650, minMPH: 22, maxMPH: 36 },
  ],
  medals: {
    bronze: 60,
    silver: 75,
    gold: 90,
  },
  rewardBonus: 180,
};
