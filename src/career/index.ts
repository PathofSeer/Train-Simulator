/**
 * Milestone 6 Career & Depot Progression Stub
 * Preserves station names, viaduct landmarks, and locomotive catalog from prototype.
 */
export interface LocomotiveSpec {
  id: string;
  name: string;
  wheelArrangement: string;
  price: number;
  maxSpeedMPH: number;
  livery: string;
}

export const LOCOMOTIVE_CATALOG: LocomotiveSpec[] = [
  { id: 'highland42', name: 'Highland No. 42', wheelArrangement: '0-6-0 Tank', price: 0, maxSpeedMPH: 60, livery: 'Brunswick Green' },
  { id: 'express123', name: 'Caledonian Express No. 123', wheelArrangement: '4-4-0', price: 350, maxSpeedMPH: 80, livery: 'Royal Prussian Blue' },
  { id: 'mogul88', name: 'Ben Nevis Mogul No. 88', wheelArrangement: '2-8-0', price: 750, maxSpeedMPH: 65, livery: 'Deep Crimson' },
  { id: 'sovereign1', name: 'Golden Sovereign No. 1', wheelArrangement: '4-6-2 Pacific', price: 1400, maxSpeedMPH: 100, livery: 'Gold-Lined Gloss Black' },
];
