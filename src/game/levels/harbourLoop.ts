import type { LevelDef } from '../levelTypes';

/**
 * Leg 5: "The Harbour Loop"
 * Kestrel Falls -> Braehead Halt (~2.81 km wrapped across s=0 past Fishing Harbour in autumn rain).
 */
export const HARBOUR_LOOP: LevelDef = {
  id: 'harbour_loop',
  title: 'The Harbour Loop',
  subtitle: 'Kestrel Falls → Braehead • 2.8 km',
  briefing: 'Sweep along the rain-slick sea cliffs past the red-and-white lighthouse and Fishing Harbour, bringing the train smoothly back home to Braehead Halt.',
  startStationId: 'kestrel_falls',
  endStationId: 'braehead',
  timePreset: 'dawn',
  season: 'autumn',
  weather: 'rain',
  massTons: 280,
  bookedTimeSec: 210,
  defaultLimitMPH: 50,
  brakingBoardOffsetsM: [400, 200, 100],
  briefCallout: "Last leg home around the harbour! Rails are slick with rain—mind your sanders and bring her smoothly into Braehead.",
  speedZones: [
    { id: 'kest_plat', anchor: 'start', offsetStartM: -180, offsetEndM: 140, limitMPH: 20, reason: 'Kestrel Falls' },
    { id: 'harbour_curve', anchor: 'harbour', offsetStartM: 78, offsetEndM: 778, limitMPH: 40, reason: 'Fishing Harbour Curves' },
    { id: 'brae_plat', anchor: 'end', offsetStartM: -180, offsetEndM: 140, limitMPH: 20, reason: 'Braehead Halt' },
  ],
  signals: [
    { id: 'sig_kest_dep', label: 'Kestrel Falls Starter', anchor: 'start', offsetM: 250, aspect: 'green' },
    { id: 'sig_harbour', label: 'Fishing Harbour Caution', anchor: 'harbour', offsetM: 480, aspect: 'yellow' },
    { id: 'sig_brae_app', label: 'Braehead Home', anchor: 'end', offsetM: -340, aspect: 'yellow' },
  ],
  events: [],
  prompts: [
    { id: 'start', text: 'Rain-slick rail — ease regulator gently' },
    { id: 'limit', text: 'Hold 40 MPH around the Fishing Harbour curves' },
    { id: 'brake', text: '400 m to Braehead Halt — feather brakes smoothly' },
  ],
  mailCatchers: [
    { id: 'mail_harbour_ret', label: 'Lochside Return Mail Exchange', s: 480, minMPH: 25, maxMPH: 38 },
  ],
  medals: {
    bronze: 60,
    silver: 75,
    gold: 90,
  },
  rewardBonus: 160,
};
