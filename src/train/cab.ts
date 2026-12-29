import * as THREE from 'three';
import type { WorldTextures } from '../world/textures';
import type { SteamPhysicsState } from './physics';
import { clamp, lerp } from '../world/noise';
import { StaticMeshBatcher } from '../world/geometryMerge';

export type CabControlId =
  | 'regulator'
  | 'reverser'
  | 'brake'
  | 'sander'
  | 'damper'
  | 'injector'
  | 'whistle'
  | 'firebox';

export interface CabCallbacks {
  onRegulator(v: number): void;
  onReverser(v: number): void;
  onBrake(v: number): void;
  onDamper(v: number): void;
  onSanderToggle(): void;
  onInjectorToggle(): void;
  onWhistle(pullDepth: number): void;
  onLeverClank?(pitch: number): void;
  onFireboxShovel(): void;
  onHoverTip(tip: string | null, x: number, y: number): void;
}

export interface InteractiveCab {
  group: THREE.Group;
  interactables: THREE.Object3D[];
  /** Trigger hinged firebox opening & 3D coal shovel scooping animation */
  triggerShovelAnimation(): void;
  /** Toggle firebox door open/closed */
  setFireboxOpen(open: boolean): void;
  isFireboxOpen(): boolean;
  /** Highlight the currently hovered or dragged 3D control */
  setHoveredControl(id: CabControlId | null): void;
  /** Update live 3D gauges, water glass, levers, flickering firebox light, lamp, and shovel */
  update(
    dt: number,
    phys: SteamPhysicsState,
    sandersOn: boolean,
    injectorOn: boolean,
    whistleOn: boolean,
    inTunnel: boolean,
    rainAmount?: number
  ): void;
  /** Raycast interactive handler helpers */
  hitTest(raycaster: THREE.Raycaster): { id: CabControlId; tip: string } | null;
  applyDrag(id: CabControlId, dx: number, dy: number, phys: SteamPhysicsState): void;
  setWoodAndNameplate(woodHex: number, title: string, sub: string): void;
}

/** Pure dimensional layout bounds exported for headless non-overlap contract tests (Phase 13). */
export const CAB_LAYOUT_BOUNDS = {
  innerHalfWidth: 1.33,
  roofInnerCrownY: 3.88,
  spectacles: [
    { x: -0.84, y: 3.00, rx: 0.36, ry: 0.31, z: 0.30 },
    { x: 0.84, y: 3.00, rx: 0.36, ry: 0.31, z: 0.30 },
  ],
  gauges: [
    { id: 'boiler', x: -0.22, y: 3.04, r: 0.115 },
    { id: 'speed', x: 0.04, y: 3.24, r: 0.120 },
    { id: 'brake', x: 0.28, y: 3.04, r: 0.115 },
  ],
  manifoldY: 2.82,
  manifoldR: 0.042,
  sightGlass: { x: -0.54, yMin: 2.30, yMax: 2.74 },
  regulator: { pivotX: 0.04, pivotY: 2.48, armLen: 0.33 },
  whistle: { anchorX: 0.72, anchorY: 3.74, anchorZ: 0.78 },
  reverserBaseY: 1.48,
  brakeStandBaseY: 1.48,
} as const;

function makeNameplateTex(title = 'HIGHLAND NO. 42', sub = 'CALEDONIAN WORKS • 1936'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 160;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#33120d';
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = '#d9b155';
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 496, 144);
  ctx.lineWidth = 2.5;
  ctx.strokeRect(22, 22, 468, 116);
  ctx.fillStyle = '#f5da8c';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 40px Georgia, serif';
  ctx.fillText(title, 256, 62, 444);
  ctx.font = 'italic 22px Georgia, serif';
  ctx.fillStyle = '#dfc06d';
  ctx.fillText(sub, 256, 114, 444);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeBrassTagTex(label: string, sub?: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = sub ? 84 : 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, c.height);
  grad.addColorStop(0, '#d8b25a');
  grad.addColorStop(0.5, '#be933f');
  grad.addColorStop(1, '#9d742c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = '#2a1b08';
  ctx.lineWidth = 5;
  ctx.strokeRect(4, 4, c.width - 8, c.height - 8);
  ctx.fillStyle = '#1b1105';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (sub) {
    ctx.font = 'bold 28px Georgia, serif';
    ctx.fillText(label, 128, 30, 236);
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText(sub, 128, 60, 236);
  } else {
    ctx.font = 'bold 30px Georgia, serif';
    ctx.fillText(label, 128, 33, 236);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeKlingerBackTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f2ede0';
  ctx.fillRect(0, 0, 64, 256);
  ctx.fillStyle = '#1b1c1f';
  for (let y = -64; y < 320; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(64, y + 22);
    ctx.lineTo(64, y + 36);
    ctx.lineTo(0, y + 14);
    ctx.closePath();
    ctx.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface Live3DGauge {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  tex: THREE.CanvasTexture;
  title: string;
  maxVal: number;
  majorStep: number;
  dangerFrom?: number;
  lastDrawn: number;
}

function createLive3DGauge(title: string, maxVal: number, majorStep: number, dangerFrom?: number): Live3DGauge {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const g: Live3DGauge = { canvas, ctx, tex, title, maxVal, majorStep, dangerFrom, lastDrawn: -999 };
  draw3DGauge(g, 0);
  return g;
}

function draw3DGauge(g: Live3DGauge, val: number): void {
  const rounded = Math.round(val);
  if (rounded === g.lastDrawn) return;
  g.lastDrawn = rounded;
  const ctx = g.ctx;
  const cx = 128;
  const cy = 128;
  ctx.clearRect(0, 0, 256, 256);

  // Radial aged-parchment dial face with soft inner bezel vignette
  const bg = ctx.createRadialGradient(cx, cy - 12, 16, cx, cy, 122);
  bg.addColorStop(0, '#f8eed2');
  bg.addColorStop(0.76, '#ebdbb0');
  bg.addColorStop(1, '#bfa46b');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.arc(cx, cy, 120, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#5a3d14';
  ctx.lineWidth = 10;
  ctx.stroke();

  const minA = -Math.PI * 1.25;
  const maxA = Math.PI * 0.25;
  const spanA = maxA - minA;

  if (g.dangerFrom !== undefined) {
    const a0 = minA + (g.dangerFrom / g.maxVal) * spanA;
    ctx.strokeStyle = '#b9291e';
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.arc(cx, cy, 98, a0, maxA);
    ctx.stroke();
  }

  // Minor & major ticks + printed vintage numerals
  const minorCount = Math.round((g.maxVal / g.majorStep) * 4);
  for (let i = 0; i <= minorCount; i++) {
    const frac = i / minorCount;
    const a = minA + frac * spanA;
    const isMajor = i % 4 === 0;
    const r0 = isMajor ? 82 : 91;
    const r1 = 106;
    ctx.strokeStyle = '#201408';
    ctx.lineWidth = isMajor ? 4 : 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.stroke();

    if (isMajor) {
      const nVal = Math.round(frac * g.maxVal);
      if (nVal <= g.maxVal) {
        ctx.fillStyle = '#1b1106';
        ctx.font = 'bold 20px Georgia, serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(nVal), cx + Math.cos(a) * 65, cy + Math.sin(a) * 65);
      }
    }
  }

  ctx.fillStyle = '#4c2c10';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 17px Georgia, serif';
  ctx.fillText(g.title, cx, 174);

  // Subtle recessed digital readout pill for crisp glance readability
  ctx.fillStyle = '#221508';
  ctx.fillRect(cx - 32, 189, 64, 28);
  ctx.strokeStyle = '#a07934';
  ctx.lineWidth = 2;
  ctx.strokeRect(cx - 32, 189, 64, 28);
  ctx.fillStyle = '#f8e6b4';
  ctx.font = 'bold 21px Georgia, serif';
  ctx.fillText(String(rounded), cx, 204);

  // Tapered counterbalance needle
  const frac = clamp(val / g.maxVal, 0, 1);
  const na = minA + frac * spanA;
  const nx = Math.cos(na);
  const ny = Math.sin(na);
  const px = -ny;
  const py = nx;
  ctx.fillStyle = '#8b1a12';
  ctx.beginPath();
  ctx.moveTo(cx + nx * 92, cy + ny * 92);
  ctx.lineTo(cx + px * 5, cy + py * 5);
  ctx.lineTo(cx - nx * 24 + px * 7, cy - ny * 24 + py * 7);
  ctx.lineTo(cx - nx * 24 - px * 7, cy - ny * 24 - py * 7);
  ctx.lineTo(cx - px * 5, cy - py * 5);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#2b1b0a';
  ctx.beginPath();
  ctx.arc(cx, cy, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#d3a84a';
  ctx.beginPath();
  ctx.arc(cx, cy, 6, 0, Math.PI * 2);
  ctx.fill();

  g.tex.needsUpdate = true;
}

function tagInteractive(obj: THREE.Object3D, id: CabControlId, tip: string, bucket: THREE.Object3D[]): void {
  obj.userData.cabControl = id;
  obj.userData.cabTip = tip;
  obj.traverse((ch) => {
    ch.userData.cabControl = id;
    ch.userData.cabTip = tip;
    if ((ch as THREE.Mesh).isMesh) bucket.push(ch);
  });
}

/**
 * Builds the sculpted, weathered 1936 mahogany/cast-iron/brass/copper interactive 3D Cab.
 * Mounts cleanly inside LocomotiveRig.group (floor y = 1.48, backhead z = 0.24..0.58, cab back z = 2.66).
 */
export function buildInteractiveCab(textures: WorldTextures, callbacks: CabCallbacks): InteractiveCab {
  const g = new THREE.Group();
  g.name = 'interactive_3d_cab';
  const interactables: THREE.Object3D[] = [];
  const highlightMats = new Map<CabControlId, THREE.MeshStandardMaterial[]>();
  const registerHighlight = (id: CabControlId, base: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial => {
    const clone = base.clone();
    clone.emissive = new THREE.Color(0x000000);
    clone.emissiveIntensity = 0;
    const list = highlightMats.get(id) ?? [];
    list.push(clone);
    highlightMats.set(id, list);
    return clone;
  };

  // Honest PBR materials (zero fake self-emissive wood; lit by real overhead brass cab lamp & firebox!)
  const woodMat = new THREE.MeshStandardMaterial({
    map: textures.cabMahogany.map,
    normalMap: textures.cabMahogany.normalMap,
    roughnessMap: textures.cabMahogany.roughnessMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 1.0,
    metalness: 0.06,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    map: textures.castIron.map,
    normalMap: textures.castIron.normalMap,
    roughnessMap: textures.castIron.roughnessMap,
    normalScale: new THREE.Vector2(0.42, 0.42),
    roughness: 1.0,
    metalness: 0.62,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    map: textures.agedBrass.map,
    normalMap: textures.agedBrass.normalMap,
    roughnessMap: textures.agedBrass.roughnessMap,
    normalScale: new THREE.Vector2(0.32, 0.32),
    roughness: 1.0,
    metalness: 0.88,
  });
  const copperMat = new THREE.MeshStandardMaterial({
    color: 0xc87442,
    roughness: 0.24,
    metalness: 0.90,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xc2c8cf,
    roughness: 0.22,
    metalness: 0.92,
  });
  const leatherMat = new THREE.MeshStandardMaterial({
    color: 0x3e1e15,
    roughness: 0.72,
    metalness: 0.04,
  });
  const crimsonMat = new THREE.MeshStandardMaterial({
    color: 0x9c261b,
    roughness: 0.42,
    metalness: 0.22,
  });
  const glassCoverMat = new THREE.MeshStandardMaterial({
    color: 0xdff0ff,
    transparent: true,
    opacity: 0.16,
    roughness: 0.06,
    metalness: 0.15,
    depthWrite: false,
  });
  const coalMat = new THREE.MeshStandardMaterial({
    map: textures.coalPile.map,
    normalMap: textures.coalPile.normalMap,
    roughnessMap: textures.coalPile.roughnessMap,
    emissive: 0xff5a12,
    emissiveIntensity: 1.5,
    roughness: 1.0,
  });

  const staticBatch = new StaticMeshBatcher();
  const addStatic = (mesh: THREE.Mesh): void => {
    staticBatch.addMesh(mesh);
    mesh.geometry.dispose();
  };

  // ------------------------------------------------------------------
  // 1. Timber Plank Floor, Treadplate Apron, Panelled Walls, Seats & Arched Bulkhead
  // ------------------------------------------------------------------
  const floor = new THREE.Mesh(new THREE.BoxGeometry(2.64, 0.12, 2.50), woodMat);
  floor.position.set(0, 1.44, 1.44);
  const apron = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.03, 1.12), ironMat);
  apron.position.set(0, 1.505, 1.08);
  const kickTrim = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.035, 0.04), brassMat);
  kickTrim.position.set(0, 1.515, 1.64);
  addStatic(floor);
  addStatic(apron);
  addStatic(kickTrim);

  const applyPlanarUVs = (geo: THREE.BufferGeometry, scale = 0.72): void => {
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(i, pos.getX(i) * scale, pos.getY(i) * scale);
    }
    uv.needsUpdate = true;
  };

  // Framed Victorian raised-stile mahogany wainscoting side walls (outer edge 1.330 <= 1.34 clearance)
  for (const sx of [-1, 1]) {
    // Backing panel (x = 1.314 ± 0.016 -> outer face 1.330)
    const pan = new THREE.Mesh(new THREE.BoxGeometry(0.032, 1.06, 2.36), woodMat);
    pan.position.set(sx * 1.314, 1.99, 1.44);
    addStatic(pan);

    // 4 raised vertical hardwood stiles forming 3 recessed Victorian panels per side
    for (const sz of [0.38, 1.04, 1.74, 2.46]) {
      const stile = new THREE.Mesh(new THREE.BoxGeometry(0.026, 1.02, 0.11), woodMat);
      stile.position.set(sx * 1.292, 1.99, sz);
      addStatic(stile);
    }

    // Chamfered upper dado rail, lower skirting plinth, riveted iron kickplate & brass dado beading
    const railTop = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.068, 2.36), woodMat);
    railTop.position.set(sx * 1.294, 2.49, 1.44);
    const railBot = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.072, 2.36), woodMat);
    railBot.position.set(sx * 1.296, 1.54, 1.44);
    const kickPlate = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.24, 2.34), ironMat);
    kickPlate.position.set(sx * 1.288, 1.62, 1.44);
    const brassBead = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.022, 2.34), brassMat);
    brassBead.position.set(sx * 1.278, 2.44, 1.44);
    addStatic(railTop);
    addStatic(railBot);
    addStatic(kickPlate);
    addStatic(brassBead);

    // Kickplate brass rivets
    const kRiv = new THREE.SphereGeometry(0.008, 6, 5);
    for (let rz = 0.44; rz <= 2.44; rz += 0.33) {
      const rv = new THREE.Mesh(kRiv, brassMat);
      rv.position.set(sx * 1.274, 1.71, rz);
      addStatic(rv);
    }
    kRiv.dispose();

    // Contoured leather window armrest with rounded tubular leather bolster lip
    const armPad = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.042, 1.66), leatherMat);
    armPad.position.set(sx * 1.29, 2.55, 1.38);
    const bolster = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 1.66, 10), leatherMat);
    bolster.rotation.x = Math.PI / 2;
    bolster.position.set(sx * 1.25, 2.55, 1.38);
    addStatic(armPad);
    addStatic(bolster);

    // Brass-framed sliding side window sash (forward 35% of window opening)
    const sashTop = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.024, 0.58), brassMat);
    sashTop.position.set(sx * 1.318, 3.36, 0.84);
    const sashBot = sashTop.clone();
    sashBot.position.y = 2.60;
    const sashFront = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.78, 0.024), brassMat);
    sashFront.position.set(sx * 1.318, 2.98, 0.56);
    const sashRear = sashFront.clone();
    sashRear.position.z = 1.12;
    addStatic(sashTop);
    addStatic(sashBot);
    addStatic(sashFront);
    addStatic(sashRear);
    const sashGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.74), glassCoverMat);
    sashGlass.position.set(sx * 1.318, 2.98, 0.84);
    sashGlass.rotation.y = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
    g.add(sashGlass);

    // Front corner pillar vertical tubular brass grab rail + stanchion bosses
    const fgRail = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1.04, 8), brassMat);
    fgRail.position.set(sx * 1.22, 2.86, 0.44);
    addStatic(fgRail);
    for (const fy of [2.36, 3.36]) {
      const boss = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.04, 8), brassMat);
      boss.rotation.x = Math.PI / 2;
      boss.position.set(sx * 1.22, fy, 0.42);
      const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.015, 0.05, 8), brassMat);
      stand.rotation.x = Math.PI / 2;
      stand.position.set(sx * 1.22, fy, 0.43);
      addStatic(boss);
      addStatic(stand);
    }

    // Overhead tubular brass roof hand-grip rail anchored to the 4 carlines
    const ohRail = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.66, 8), brassMat);
    ohRail.rotation.x = Math.PI / 2;
    ohRail.position.set(sx * 0.92, 3.68, 1.55);
    addStatic(ohRail);
    for (const rz of [0.68, 1.28, 1.88, 2.48]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.007, 6, 10), brassMat);
      ring.position.set(sx * 0.92, 3.69, rz);
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.011, 0.07, 6), brassMat);
      stem.position.set(sx * 0.92, 3.73, rz);
      addStatic(ring);
      addStatic(stem);
    }

    // Sculpted tip-up driver & fireman seats (tapered pedestal + rounded cushion w/ brass piping + curved backrest)
    const stanchion = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.062, 0.56, 10), ironMat);
    stanchion.position.set(sx * 1.08, 1.76, 2.18);
    const seatFlange = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.125, 0.04, 12), ironMat);
    seatFlange.position.set(sx * 1.08, 1.50, 2.18);
    const cushion = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.18, 0.075, 14), leatherMat);
    cushion.scale.set(1.04, 1.0, 0.96);
    cushion.position.set(sx * 1.06, 2.04, 2.18);
    const seatPipe = new THREE.Mesh(new THREE.TorusGeometry(0.188, 0.010, 6, 18), brassMat);
    seatPipe.rotation.x = Math.PI / 2;
    seatPipe.scale.set(1.04, 0.96, 1.0);
    seatPipe.position.set(sx * 1.06, 2.065, 2.18);
    const backrest = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.055, 12, 1, false, 0, Math.PI), leatherMat);
    backrest.rotation.x = Math.PI / 2;
    backrest.scale.set(1.0, 1.0, 1.45);
    backrest.position.set(sx * 1.06, 2.14, 2.36);
    addStatic(stanchion);
    addStatic(seatFlange);
    addStatic(cushion);
    addStatic(seatPipe);
    addStatic(backrest);
  }

  // Authentic cab detail props: brass-clipped Working Timetable clipboard (right) + Brass Oil Can (left)
  const ttCanvas = document.createElement('canvas');
  ttCanvas.width = 160;
  ttCanvas.height = 220;
  const ttCtx = ttCanvas.getContext('2d')!;
  ttCtx.fillStyle = '#efe3c6';
  ttCtx.fillRect(0, 0, 160, 220);
  ttCtx.strokeStyle = '#3b2412';
  ttCtx.lineWidth = 6;
  ttCtx.strokeRect(4, 4, 152, 212);
  ttCtx.fillStyle = '#241508';
  ttCtx.textAlign = 'center';
  ttCtx.font = 'bold 14px Georgia, serif';
  ttCtx.fillText('HIGHLAND 1936', 80, 28);
  ttCtx.font = 'bold 11px sans-serif';
  ttCtx.fillText('WORKING TIMETABLE', 80, 46);
  ttCtx.fillStyle = '#5c2618';
  ttCtx.font = '10px monospace';
  const ttLines = [
    'BRAEHEAD    06:00',
    'GLENMORE    06:05',
    'CAIRN MOOR  06:10',
    'PINECREST   06:18',
    'KESTREL     06:22',
    'MAX 55 / 35 MPH',
  ];
  ttLines.forEach((ln, idx) => ttCtx.fillText(ln, 80, 78 + idx * 21));
  const ttTex = new THREE.CanvasTexture(ttCanvas);
  ttTex.colorSpace = THREE.SRGBColorSpace;
  const ttBoard = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.28, 0.20), ironMat);
  ttBoard.position.set(1.255, 2.18, 0.68);
  const ttClip = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.032, 0.09), brassMat);
  ttClip.position.set(1.246, 2.31, 0.68);
  addStatic(ttBoard);
  addStatic(ttClip);
  const ttCard = new THREE.Mesh(
    new THREE.PlaneGeometry(0.18, 0.25),
    new THREE.MeshStandardMaterial({ map: ttTex, roughness: 0.72 })
  );
  ttCard.position.set(1.244, 2.175, 0.68);
  ttCard.rotation.y = -Math.PI / 2;
  g.add(ttCard);

  // Turned brass long-spout oil can resting on left iron shelf
  const oilShelf = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.024, 0.24), ironMat);
  oilShelf.position.set(-1.21, 2.34, 0.68);
  const oilBody = new THREE.Mesh(new THREE.CylinderGeometry(0.040, 0.056, 0.095, 12), brassMat);
  oilBody.position.set(-1.20, 2.40, 0.68);
  const oilSpout = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.012, 0.14, 8), brassMat);
  oilSpout.position.set(-1.18, 2.49, 0.68);
  oilSpout.rotation.z = -0.22;
  const oilHandle = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.005, 6, 10, Math.PI), brassMat);
  oilHandle.rotation.z = Math.PI / 2;
  oilHandle.position.set(-1.24, 2.41, 0.68);
  addStatic(oilShelf);
  addStatic(oilBody);
  addStatic(oilSpout);
  addStatic(oilHandle);

  // Riveted dark cast-iron arched front cab bulkhead matching exterior elliptical roof (crown y = 3.88 m)
  const bulkShape = new THREE.Shape();
  bulkShape.moveTo(-CAB_LAYOUT_BOUNDS.innerHalfWidth, 1.46);
  bulkShape.lineTo(CAB_LAYOUT_BOUNDS.innerHalfWidth, 1.46);
  bulkShape.lineTo(CAB_LAYOUT_BOUNDS.innerHalfWidth, 3.50);
  bulkShape.quadraticCurveTo(1.18, 3.78, 0.68, 3.85);
  bulkShape.quadraticCurveTo(0.0, 3.91, -0.68, 3.85);
  bulkShape.quadraticCurveTo(-1.18, 3.78, -CAB_LAYOUT_BOUNDS.innerHalfWidth, 3.50);
  bulkShape.closePath();

  for (const sp of CAB_LAYOUT_BOUNDS.spectacles) {
    const win = new THREE.Path();
    win.absellipse(sp.x, sp.y, sp.rx, sp.ry, 0, Math.PI * 2, true, 0);
    bulkShape.holes.push(win);
  }
  const bulkGeo = new THREE.ExtrudeGeometry(bulkShape, { depth: 0.10, bevelEnabled: false, curveSegments: 18 });
  bulkGeo.translate(0, 0, 0.20);
  applyPlanarUVs(bulkGeo, 0.72);
  addStatic(new THREE.Mesh(bulkGeo, ironMat));

  // Cast-iron bulkhead corner gusset pillars with brass rivet studs & curved brass arch fillet trim
  const bRivGeo = new THREE.SphereGeometry(0.010, 6, 5);
  for (const sx of [-1, 1]) {
    const gusset = new THREE.Mesh(new THREE.BoxGeometry(0.09, 2.04, 0.08), ironMat);
    gusset.position.set(sx * 1.29, 2.50, 0.34);
    addStatic(gusset);
    for (let ry = 1.66; ry <= 3.38; ry += 0.28) {
      const rv = new THREE.Mesh(bRivGeo, brassMat);
      rv.position.set(sx * 1.26, ry, 0.382);
      addStatic(rv);
    }
  }
  const archTrimCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-1.30, 3.50, 0.315),
    new THREE.Vector3(-0.74, 3.78, 0.315),
    new THREE.Vector3(0, 3.86, 0.315),
    new THREE.Vector3(0.74, 3.78, 0.315),
    new THREE.Vector3(1.30, 3.50, 0.315),
  ]);
  addStatic(new THREE.Mesh(new THREE.TubeGeometry(archTrimCurve, 16, 0.018, 6, false), brassMat));

  // Curved tongue-and-groove matchboard timber ceiling lining just above the 4 roof carlines
  const ceilCurve = [
    [-1.32, 3.52], [-1.05, 3.68], [-0.74, 3.80], [-0.38, 3.86],
    [0.0, 3.88], [0.38, 3.86], [0.74, 3.80], [1.05, 3.68], [1.32, 3.52],
  ];
  for (let i = 0; i < ceilCurve.length - 1; i++) {
    const [x0, y0] = ceilCurve[i];
    const [x1, y1] = ceilCurve[i + 1];
    const segLen = Math.hypot(x1 - x0, y1 - y0);
    const slat = new THREE.Mesh(new THREE.BoxGeometry(segLen + 0.02, 0.026, 2.34), woodMat);
    slat.position.set((x0 + x1) * 0.5, (y0 + y1) * 0.5 + 0.022, 1.48);
    slat.rotation.z = Math.atan2(y1 - y0, x1 - x0);
    addStatic(slat);
  }

  // 4 curved iron roof carline ribs arching cleanly beneath the matchboard ceiling
  for (const rz of [0.68, 1.28, 1.88, 2.48]) {
    const ribCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.30, 3.50, rz),
      new THREE.Vector3(-0.74, 3.78, rz),
      new THREE.Vector3(0, 3.86, rz),
      new THREE.Vector3(0.74, 3.78, rz),
      new THREE.Vector3(1.30, 3.50, rz),
    ]);
    addStatic(new THREE.Mesh(new THREE.TubeGeometry(ribCurve, 14, 0.030, 6, false), ironMat));
  }

  // Real overhead brass cab lamp fixture with warm PointLight
  const lampStem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.10, 8), brassMat);
  lampStem.position.set(0.12, 3.81, 1.32);
  const lampShade = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.15, 0.08, 14, 1, true), brassMat);
  lampShade.position.set(0.12, 3.74, 1.32);
  addStatic(lampStem);
  addStatic(lampShade);

  const lampBulbMat = new THREE.MeshStandardMaterial({
    color: 0xffe9b5,
    emissive: 0xffc86a,
    emissiveIntensity: 0.9,
    roughness: 0.25,
  });
  const lampBulb = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 10), lampBulbMat);
  lampBulb.position.set(0.12, 3.71, 1.32);
  g.add(lampBulb);

  const cabLamp = new THREE.PointLight(0xffcf88, 0.55, 4.8, 1.6);
  cabLamp.position.set(0.12, 3.64, 1.32);
  g.add(cabLamp);

  // Brass spectacle bezels with 12 bolted retaining studs, tinted glass & animated rain-on-glass panes
  const rainCanvas = document.createElement('canvas');
  rainCanvas.width = 256;
  rainCanvas.height = 256;
  const rainCtx = rainCanvas.getContext('2d')!;
  const rainTex = new THREE.CanvasTexture(rainCanvas);
  rainTex.colorSpace = THREE.SRGBColorSpace;
  const rainGlassMat = new THREE.MeshBasicMaterial({
    map: rainTex,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const drops = Array.from({ length: 42 }, () => ({
    x: Math.random() * 256,
    y: Math.random() * 256,
    len: 10 + Math.random() * 22,
    spd: 58 + Math.random() * 92,
    r: 1.6 + Math.random() * 2.2,
  }));
  let rainGlassLevel = 0;

  for (const sp of CAB_LAYOUT_BOUNDS.spectacles) {
    const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.032, 8, 24), brassMat);
    bezel.scale.set(sp.rx / 0.35, sp.ry / 0.35, 1);
    bezel.position.set(sp.x, sp.y, 0.31);
    addStatic(bezel);
    for (let bi = 0; bi < 12; bi++) {
      const a = (bi / 12) * Math.PI * 2;
      const stud = new THREE.Mesh(bRivGeo, ironMat);
      stud.position.set(sp.x + Math.cos(a) * (sp.rx + 0.002), sp.y + Math.sin(a) * (sp.ry + 0.002), 0.335);
      addStatic(stud);
    }

    const tint = new THREE.Mesh(new THREE.CircleGeometry(0.34, 22), glassCoverMat);
    tint.scale.set(sp.rx / 0.34, sp.ry / 0.34, 1);
    tint.position.set(sp.x, sp.y, 0.296);
    g.add(tint);

    const pane = new THREE.Mesh(new THREE.CircleGeometry(0.34, 22), rainGlassMat);
    pane.scale.set(sp.rx / 0.34, sp.ry / 0.34, 1);
    pane.position.set(sp.x, sp.y, sp.z);
    g.add(pane);
  }
  bRivGeo.dispose();

  // ------------------------------------------------------------------
  // 2. Sculpted Belpaire Backhead, Recessed Firehole, Manifold & Gauge Bridge
  // ------------------------------------------------------------------
  const bhShape = new THREE.Shape();
  bhShape.moveTo(-0.74, 1.50);
  bhShape.lineTo(0.74, 1.50);
  bhShape.lineTo(0.74, 2.76);
  bhShape.quadraticCurveTo(0.74, 3.12, 0.42, 3.18);
  bhShape.lineTo(-0.42, 3.18);
  bhShape.quadraticCurveTo(-0.74, 3.12, -0.74, 2.76);
  bhShape.closePath();
  const bhGeo = new THREE.ExtrudeGeometry(bhShape, {
    depth: 0.30,
    bevelEnabled: true,
    bevelSize: 0.035,
    bevelThickness: 0.035,
    bevelSegments: 3,
    curveSegments: 12,
  });
  bhGeo.translate(0, 0, 0.24);
  addStatic(new THREE.Mesh(bhGeo, ironMat));

  // Brass boiler lagging bands & perimeter rivet studs
  for (const by of [2.14, 2.76]) {
    const band = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.035, 0.02), brassMat);
    band.position.set(0, by, 0.585);
    addStatic(band);
  }
  const rivetGeo = new THREE.SphereGeometry(0.012, 6, 5);
  for (const ry of [1.66, 1.88, 2.10, 2.32, 2.54, 2.72, 2.94]) {
    for (const sx of [-0.67, 0.67]) {
      const rv = new THREE.Mesh(rivetGeo, brassMat);
      rv.position.set(sx, ry, 0.578);
      addStatic(rv);
    }
  }
  rivetGeo.dispose();

  // Arched cast-iron firehole surround + coal tray sill
  const fhShape = new THREE.Shape();
  fhShape.moveTo(-0.36, 1.66);
  fhShape.lineTo(0.36, 1.66);
  fhShape.lineTo(0.36, 1.98);
  fhShape.quadraticCurveTo(0.36, 2.14, 0.0, 2.16);
  fhShape.quadraticCurveTo(-0.36, 2.14, -0.36, 1.98);
  fhShape.closePath();
  const fhHole = new THREE.Path();
  fhHole.moveTo(-0.27, 1.72);
  fhHole.lineTo(0.27, 1.72);
  fhHole.lineTo(0.27, 1.96);
  fhHole.quadraticCurveTo(0.27, 2.06, 0.0, 2.07);
  fhHole.quadraticCurveTo(-0.27, 2.06, -0.27, 1.96);
  fhHole.closePath();
  fhShape.holes.push(fhHole);
  const fhGeo = new THREE.ExtrudeGeometry(fhShape, { depth: 0.055, bevelEnabled: false, curveSegments: 10 });
  fhGeo.translate(0, 0, 0.575);
  addStatic(new THREE.Mesh(fhGeo, ironMat));

  const fhSill = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.045, 0.14), ironMat);
  fhSill.position.set(0, 1.64, 0.64);
  addStatic(fhSill);

  // Gleaming copper steam manifold (y = 2.82, r = 0.042 — clears gauges above and sight glass below!)
  const manifold = new THREE.Mesh(
    new THREE.CylinderGeometry(CAB_LAYOUT_BOUNDS.manifoldR, CAB_LAYOUT_BOUNDS.manifoldR, 1.48, 14),
    copperMat
  );
  manifold.rotation.z = Math.PI / 2;
  manifold.position.set(0, CAB_LAYOUT_BOUNDS.manifoldY, 0.59);
  addStatic(manifold);
  for (const fx of [-0.54, -0.24, 0.24, 0.54]) {
    const unionNut = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.045, 6), brassMat);
    unionNut.rotation.z = Math.PI / 2;
    unionNut.position.set(fx, CAB_LAYOUT_BOUNDS.manifoldY, 0.59);
    addStatic(unionNut);
  }

  // Curved copper feeder pipes routing cleanly down the backhead shoulders
  for (const sx of [-1, 1]) {
    const feedCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 0.66, CAB_LAYOUT_BOUNDS.manifoldY, 0.59),
      new THREE.Vector3(sx * 0.72, 2.52, 0.59),
      new THREE.Vector3(sx * 0.70, 2.02, 0.59),
      new THREE.Vector3(sx * 0.66, 1.64, 0.59),
    ]);
    addStatic(new THREE.Mesh(new THREE.TubeGeometry(feedCurve, 12, 0.022, 8, false), copperMat));
    // Miniature brass shutoff globe valve wheel on each feed line
    const gv = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.009, 6, 12), brassMat);
    gv.position.set(sx * 0.71, 2.66, 0.635);
    addStatic(gv);
  }

  // Builder's brass nameplate cleanly above firebox arch
  const plateMat = new THREE.MeshStandardMaterial({ map: makeNameplateTex(), roughness: 0.35, metalness: 0.4 });
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.175), plateMat);
  plate.position.set(0, 2.24, 0.605);
  g.add(plate);

  // Rear tender doorway framing & vertical tubular brass grab rails with stanchion bosses
  for (const sx of [-0.54, 0.54]) {
    const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.68, 0.14), ironMat);
    jamb.position.set(sx, 2.30, 2.58);
    addStatic(jamb);

    const railX = Math.sign(sx) * 0.58;
    const rgRail = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.18, 8), brassMat);
    rgRail.position.set(railX, 2.24, 2.465);
    addStatic(rgRail);
    for (const fy of [1.66, 2.82]) {
      const boss = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.030, 0.024, 8), brassMat);
      boss.rotation.x = Math.PI / 2;
      boss.position.set(railX, fy, 2.502);
      const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.015, 0.042, 8), brassMat);
      stand.rotation.x = Math.PI / 2;
      stand.position.set(railX, fy, 2.482);
      addStatic(boss);
      addStatic(stand);
    }
  }

  // ------------------------------------------------------------------
  // 3. Numbered Vintage Analog Gauges on Curved Brass Bridge
  // ------------------------------------------------------------------
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.24, 0.05), ironMat);
  bridge.position.set(0.03, 3.09, 0.585);
  const bridgeTrim = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.03, 0.06), brassMat);
  bridgeTrim.position.set(0.03, 2.97, 0.59);
  addStatic(bridge);
  addStatic(bridgeTrim);

  const gBoiler = createLive3DGauge('BOILER PSI', 220, 40, 195);
  const gSpeed = createLive3DGauge('SPEED MPH', 70, 10, 58);
  const gBrake = createLive3DGauge('BRAKE PSI', 90, 15);
  const gaugeDefs = [
    { ...CAB_LAYOUT_BOUNDS.gauges[0], gObj: gBoiler },
    { ...CAB_LAYOUT_BOUNDS.gauges[1], gObj: gSpeed },
    { ...CAB_LAYOUT_BOUNDS.gauges[2], gObj: gBrake },
  ];
  const gaugeFaceMats: THREE.MeshStandardMaterial[] = [];

  for (const gd of gaugeDefs) {
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(gd.r + 0.015, gd.r + 0.024, 0.06, 24), brassMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.set(gd.x, gd.y, 0.61);
    const faceMat = new THREE.MeshStandardMaterial({
      map: gd.gObj.tex,
      emissiveMap: gd.gObj.tex,
      emissive: new THREE.Color(0xffe4b0),
      emissiveIntensity: 0.18,
      roughness: 0.55,
      metalness: 0.05,
    });
    gaugeFaceMats.push(faceMat);
    const face = new THREE.Mesh(new THREE.CircleGeometry(gd.r, 24), faceMat);
    face.position.set(gd.x, gd.y, 0.642);
    const glass = new THREE.Mesh(new THREE.CircleGeometry(gd.r, 20), glassCoverMat);
    glass.position.set(gd.x, gd.y, 0.648);
    addStatic(rim);
    g.add(face, glass);
  }

  // ------------------------------------------------------------------
  // 4. Cylindrical Klinger Water Sight Glass (strictly below manifold!)
  // ------------------------------------------------------------------
  const sgX = CAB_LAYOUT_BOUNDS.sightGlass.x;
  const sgYMid = (CAB_LAYOUT_BOUNDS.sightGlass.yMin + CAB_LAYOUT_BOUNDS.sightGlass.yMax) * 0.5;
  const sgH = CAB_LAYOUT_BOUNDS.sightGlass.yMax - CAB_LAYOUT_BOUNDS.sightGlass.yMin;
  const sgZ = 0.64;

  const sgCardMat = new THREE.MeshStandardMaterial({ map: makeKlingerBackTex(), roughness: 0.65 });
  const sgCard = new THREE.Mesh(new THREE.PlaneGeometry(0.055, sgH - 0.06), sgCardMat);
  sgCard.position.set(sgX, sgYMid, sgZ - 0.022);
  g.add(sgCard);

  for (const cy of [CAB_LAYOUT_BOUNDS.sightGlass.yMin + 0.02, CAB_LAYOUT_BOUNDS.sightGlass.yMax - 0.02]) {
    const cock = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.055, 0.08), brassMat);
    cock.position.set(sgX, cy, sgZ - 0.01);
    const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.05, 6), brassMat);
    nut.rotation.x = Math.PI / 2;
    nut.position.set(sgX, cy, sgZ + 0.032);
    addStatic(cock);
    addStatic(nut);
  }
  // Drain cock handle at bottom
  const drainH = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.09, 6), brassMat);
  drainH.position.set(sgX + 0.03, CAB_LAYOUT_BOUNDS.sightGlass.yMin - 0.02, sgZ + 0.02);
  drainH.rotation.z = 0.45;
  addStatic(drainH);

  // 3 slim brass protector rods around glass tube
  for (const a of [0.35, -0.35, Math.PI]) {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, sgH - 0.04, 6), brassMat);
    rod.position.set(sgX + Math.sin(a) * 0.034, sgYMid, sgZ + Math.cos(a) * 0.028);
    addStatic(rod);
  }

  const sgWaterMat = new THREE.MeshStandardMaterial({
    color: 0x3fa9d9,
    emissive: 0x267aa8,
    emissiveIntensity: 0.42,
    transparent: true,
    opacity: 0.80,
    roughness: 0.14,
  });
  const sgColH = sgH - 0.10;
  const sgWater = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, sgColH, 12), sgWaterMat);
  sgWater.position.set(sgX, sgYMid, sgZ);
  const sgOuterGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, sgColH + 0.02, 14), glassCoverMat);
  sgOuterGlass.position.set(sgX, sgYMid, sgZ);
  g.add(sgWater, sgOuterGlass);

  const sgTag = new THREE.Mesh(
    new THREE.PlaneGeometry(0.14, 0.036),
    new THREE.MeshStandardMaterial({ map: makeBrassTagTex('WATER'), roughness: 0.35, metalness: 0.65 })
  );
  sgTag.position.set(sgX, CAB_LAYOUT_BOUNDS.sightGlass.yMax + 0.018, sgZ + 0.012);
  g.add(sgTag);

  // ------------------------------------------------------------------
  // 5. Hinged Ribbed Firebox Doors, Glowing Coal Bed & 3D Shovel
  // ------------------------------------------------------------------
  const fireboxGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.34), coalMat);
  fireboxGlow.position.set(0, 1.88, 0.585);
  g.add(fireboxGlow);

  const doorIronMat = registerHighlight('firebox', ironMat);
  const doorBrassMat = registerHighlight('firebox', brassMat);
  const doorL = new THREE.Group();
  doorL.position.set(-0.28, 1.88, 0.625);
  const dLM = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.34, 0.042), doorIronMat);
  dLM.position.set(0.14, 0, 0);
  const dLRib = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.04, 0.055), doorIronMat);
  dLRib.position.set(0.14, 0.07, 0.008);
  doorL.add(dLM, dLRib);

  const doorR = new THREE.Group();
  doorR.position.set(0.28, 1.88, 0.625);
  const dRM = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.34, 0.042), doorIronMat);
  dRM.position.set(-0.14, 0, 0);
  const dRRib = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.04, 0.055), doorIronMat);
  dRRib.position.set(-0.14, 0.07, 0.008);
  const dHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.14, 8), doorBrassMat);
  dHandle.rotation.x = Math.PI / 2;
  dHandle.position.set(-0.23, 0, 0.07);
  doorR.add(dRM, dRRib, dHandle);
  g.add(doorL, doorR);
  tagInteractive(doorL, 'firebox', 'Firebox Doors — Tap to swing open & shovel coal (F)', interactables);
  tagInteractive(doorR, 'firebox', 'Firebox Doors — Tap to swing open & shovel coal (F)', interactables);

  // 3D animated coal shovel
  const shovel = new THREE.Group();
  const sShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.05, 8), woodMat);
  sShaft.rotation.x = Math.PI / 2;
  const sBlade = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.03, 0.28), ironMat);
  sBlade.position.set(0, -0.02, -0.58);
  const sCoal = new THREE.Mesh(new THREE.DodecahedronGeometry(0.10, 0), coalMat);
  sCoal.position.set(0, 0.04, -0.56);
  shovel.add(sShaft, sBlade, sCoal);
  shovel.visible = false;
  shovel.position.set(0.08, 1.92, 1.65);
  g.add(shovel);

  const fireLight = new THREE.PointLight(0xff7722, 1.8, 5.2, 1.6);
  fireLight.position.set(0, 1.96, 0.96);
  g.add(fireLight);

  // ------------------------------------------------------------------
  // 6. Sculpted Labeled 3D Controls with Live Hover Highlight
  // ------------------------------------------------------------------
  const addTag = (label: string, sub: string | undefined, x: number, y: number, z: number, w = 0.22, h = 0.068, ry = 0) => {
    const tag = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshStandardMaterial({ map: makeBrassTagTex(label, sub), roughness: 0.34, metalness: 0.65 })
    );
    tag.position.set(x, y, z);
    tag.rotation.y = ry;
    g.add(tag);
  };

  // 6a. Regulator on curved notched brass quadrant (max Y = 2.81 strictly below gauges at 2.925!)
  const regX = CAB_LAYOUT_BOUNDS.regulator.pivotX;
  const regY = CAB_LAYOUT_BOUNDS.regulator.pivotY;
  const regLen = CAB_LAYOUT_BOUNDS.regulator.armLen;
  const regBoss = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.12, 14), brassMat);
  regBoss.rotation.x = Math.PI / 2;
  regBoss.position.set(regX, regY, 0.635);
  addStatic(regBoss);
  const regQuad = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.018, 6, 20, Math.PI * 0.56), brassMat);
  regQuad.rotation.z = Math.PI * 0.22;
  regQuad.position.set(regX, regY, 0.66);
  addStatic(regQuad);
  addTag('REGULATOR', 'SHUT — OPEN', regX, regY - 0.10, 0.62, 0.28, 0.072);

  const regBrassMat = registerHighlight('regulator', brassMat);
  const regWoodMat = registerHighlight('regulator', woodMat);
  const regPivot = new THREE.Group();
  regPivot.position.set(regX, regY, 0.69);
  const regArm = new THREE.Mesh(new THREE.BoxGeometry(0.036, regLen - 0.04, 0.032), regBrassMat);
  regArm.position.set(0, (regLen - 0.04) * 0.5, 0);
  const regGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.14, 12), regWoodMat);
  regGrip.rotation.x = Math.PI / 2;
  regGrip.position.set(0, regLen - 0.02, 0.045);
  regPivot.add(regArm, regGrip);
  g.add(regPivot);
  tagInteractive(regPivot, 'regulator', 'Regulator — Drag right/left to open throttle (W/S)', interactables);

  // 6b. Floor-anchored Reverser pedestal & notched toothed quadrant
  const revPed = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.68, 0.42), ironMat);
  revPed.position.set(1.12, 1.82, 1.24);
  const revFlange = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.05, 0.52), ironMat);
  revFlange.position.set(1.12, 1.50, 1.24);
  const revSector = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.022, 6, 20, Math.PI * 0.52), brassMat);
  revSector.rotation.y = Math.PI / 2;
  revSector.rotation.z = Math.PI * 0.24;
  revSector.position.set(1.12, 2.15, 1.24);
  const reachRod = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.96, 8), steelMat);
  reachRod.rotation.x = Math.PI / 2;
  reachRod.position.set(1.16, 2.02, 0.72);
  addStatic(revPed);
  addStatic(revFlange);
  addStatic(revSector);
  addStatic(reachRod);
  addTag('CUTOFF', 'REV • MID • FWD', 1.04, 2.26, 1.24, 0.24, 0.068, -Math.PI * 0.48);

  const revBrassMat = registerHighlight('reverser', brassMat);
  const revWoodMat = registerHighlight('reverser', woodMat);
  const revPivot = new THREE.Group();
  revPivot.position.set(1.12, 2.15, 1.24);
  const revRod = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.52, 0.044), revBrassMat);
  revRod.position.set(0, 0.24, 0);
  const revKnob = new THREE.Mesh(new THREE.SphereGeometry(0.052, 12, 10), revWoodMat);
  revKnob.position.set(0, 0.52, 0);
  revPivot.add(revRod, revKnob);
  g.add(revPivot);
  tagInteractive(revPivot, 'reverser', 'Reverser / Cutoff — Drag to adjust -75% to +75% (R/T)', interactables);

  // 6c. Floor-anchored Westinghouse Brake Stand with brass rotary valve & labeled quadrant
  const brkFlange = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.05, 12), ironMat);
  brkFlange.position.set(0.84, 1.50, 0.84);
  const brkCol = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.08, 0.80, 12), ironMat);
  brkCol.position.set(0.84, 1.92, 0.84);
  const brkHead = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.095, 0.10, 16), brassMat);
  brkHead.position.set(0.84, 2.34, 0.84);
  const brkQuad = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.016, 6, 18, Math.PI * 0.65), brassMat);
  brkQuad.rotation.x = Math.PI / 2;
  brkQuad.rotation.z = -Math.PI * 0.18;
  brkQuad.position.set(0.84, 2.37, 0.84);
  addStatic(brkFlange);
  addStatic(brkCol);
  addStatic(brkHead);
  addStatic(brkQuad);
  addTag('BRAKE', 'REL • LAP • APP', 0.84, 2.24, 0.96, 0.24, 0.068, -0.24);

  const brkBrassMat = registerHighlight('brake', brassMat);
  const brkCrimMat = registerHighlight('brake', crimsonMat);
  const brkPivot = new THREE.Group();
  brkPivot.position.set(0.84, 2.40, 0.84);
  const brkArm = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.036, 0.26), brkBrassMat);
  brkArm.position.set(0, 0, 0.13);
  const brkGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.11, 10), brkCrimMat);
  brkGrip.position.set(0, 0.05, 0.26);
  brkPivot.add(brkArm, brkGrip);
  g.add(brkPivot);
  tagInteractive(brkPivot, 'brake', 'Westinghouse Brake — Drag Release / Lap / Apply (Space/B)', interactables);

  // 6d. Sander pull rod + brass tag
  const sandBrassMat = registerHighlight('sander', brassMat);
  const sandPivot = new THREE.Group();
  sandPivot.position.set(0.56, 2.16, 0.66);
  const sandStem = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.26, 8), sandBrassMat);
  sandStem.rotation.x = Math.PI / 2;
  const sandKnob = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 10), sandBrassMat);
  sandKnob.position.set(0, 0, 0.14);
  sandPivot.add(sandStem, sandKnob);
  g.add(sandPivot);
  addTag('SAND', undefined, 0.56, 2.04, 0.62, 0.13, 0.042);
  tagInteractive(sandPivot, 'sander', 'Sanders — Tap to sand rails & stop wheelslip (X)', interactables);

  // 6e. Damper quadrant lever + brass tag
  const dmpIronMat = registerHighlight('damper', ironMat);
  const dmpBrassMat = registerHighlight('damper', brassMat);
  const dmpPivot = new THREE.Group();
  dmpPivot.position.set(0.44, 2.34, 0.65);
  const dmpArm = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.24, 0.028), dmpIronMat);
  dmpArm.position.set(0, 0.10, 0);
  const dmpTip = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 10), dmpBrassMat);
  dmpTip.position.set(0, 0.23, 0);
  dmpPivot.add(dmpArm, dmpTip);
  g.add(dmpPivot);
  addTag('DAMPER', undefined, 0.44, 2.24, 0.62, 0.14, 0.042);
  tagInteractive(dmpPivot, 'damper', 'Firebox Damper — Drag to control air draft (C/V)', interactables);

  // 6f. 4-Spoke Water Injector valve wheel on feedpipe T-junction + brass tag
  const injCrimMat = registerHighlight('injector', crimsonMat);
  const injBrassMat = registerHighlight('injector', brassMat);
  const injWheel = new THREE.Group();
  injWheel.position.set(-0.58, 2.12, 0.66);
  const injRim = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.018, 8, 18), injCrimMat);
  const injHub = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.08, 10), injBrassMat);
  injHub.rotation.x = Math.PI / 2;
  for (let i = 0; i < 4; i++) {
    const spk = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.18, 6), injBrassMat);
    spk.rotation.z = (i * Math.PI) / 4;
    injWheel.add(spk);
  }
  injWheel.add(injRim, injHub);
  g.add(injWheel);
  addTag('INJECTOR', undefined, -0.58, 1.98, 0.62, 0.16, 0.044);
  tagInteractive(injWheel, 'injector', 'Water Injector — Tap to toggle boiler water refill (I)', interactables);

  // 6g. Roof-anchored Whistle valve bracket & pull cord (clear of right spectacle!)
  const whX = CAB_LAYOUT_BOUNDS.whistle.anchorX;
  const whY = CAB_LAYOUT_BOUNDS.whistle.anchorY;
  const whZ = CAB_LAYOUT_BOUNDS.whistle.anchorZ;
  const whBracket = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 0.11), brassMat);
  whBracket.position.set(whX, whY + 0.02, whZ);
  addStatic(whBracket);
  addTag('WHISTLE', undefined, whX, whY - 0.04, whZ + 0.06, 0.14, 0.042);

  staticBatch.flushInto(g, 'cab_static');

  const whBrassMat = registerHighlight('whistle', brassMat);
  const whCrimMat = registerHighlight('whistle', crimsonMat);
  const whCord = new THREE.Group();
  whCord.position.set(whX, whY, whZ);
  const cordLine = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.48, 8), whBrassMat);
  cordLine.position.y = -0.24;
  const cordHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.032, 0.13, 10), whCrimMat);
  cordHandle.position.y = -0.52;
  whCord.add(cordLine, cordHandle);
  g.add(whCord);
  tagInteractive(whCord, 'whistle', 'Whistle Cord — Drag partway for soft quill, full down for chord (H)', interactables);

  // Dynamic state
  let fireboxOpen = false;
  let doorAng = 0;
  let shovelTimer = 0;
  let flickerT = 0;
  let whistlePullVis = 0;
  let hoveredId: CabControlId | null = null;

  function setHoveredControl(id: CabControlId | null): void {
    if (hoveredId === id) return;
    if (hoveredId) {
      for (const m of highlightMats.get(hoveredId) ?? []) {
        m.emissive.setHex(0x000000);
        m.emissiveIntensity = 0;
      }
    }
    hoveredId = id;
    if (hoveredId) {
      for (const m of highlightMats.get(hoveredId) ?? []) {
        m.emissive.setHex(0x8a5b14);
        m.emissiveIntensity = 0.65;
      }
    }
  }

  function triggerShovelAnimation(): void {
    fireboxOpen = true;
    shovelTimer = 1.6;
  }

  function setFireboxOpen(open: boolean): void {
    fireboxOpen = open;
  }

  function hitTest(raycaster: THREE.Raycaster): { id: CabControlId; tip: string } | null {
    const hits = raycaster.intersectObjects(interactables, false);
    if (!hits.length) return null;
    const obj = hits[0].object;
    const id = obj.userData.cabControl as CabControlId | undefined;
    if (!id) return null;
    return { id, tip: (obj.userData.cabTip as string) || id };
  }

  function applyDrag(id: CabControlId, dx: number, dy: number, phys: SteamPhysicsState): void {
    if (id === 'regulator') {
      const prev = Math.round(phys.effRegulator * 10);
      const next = clamp(phys.effRegulator + dx * 0.006 - dy * 0.004, 0, 1);
      if (Math.round(next * 10) !== prev) callbacks.onLeverClank?.(0.95 + next * 0.25);
      callbacks.onRegulator(next);
    } else if (id === 'reverser') {
      const prev = Math.round(phys.effReverser * 8);
      const next = clamp(phys.effReverser - dy * 0.006 + dx * 0.004, -0.75, 0.75);
      if (Math.round(next * 8) !== prev) callbacks.onLeverClank?.(0.84);
      callbacks.onReverser(next);
    } else if (id === 'brake') {
      const prev = Math.round(phys.effBrakeCmd * 6);
      const next = clamp(phys.effBrakeCmd + dy * 0.006 + dx * 0.004, 0, 1);
      if (Math.round(next * 6) !== prev) callbacks.onLeverClank?.(1.12);
      callbacks.onBrake(next);
    } else if (id === 'damper') {
      const prev = Math.round(phys.effDamper * 6);
      const next = clamp(phys.effDamper + dx * 0.006 - dy * 0.006, 0, 1);
      if (Math.round(next * 6) !== prev) callbacks.onLeverClank?.(0.76);
      callbacks.onDamper(next);
    } else if (id === 'whistle') {
      whistlePullVis = clamp(whistlePullVis + dy * 0.014, 0.25, 1);
      callbacks.onWhistle(whistlePullVis);
    }
  }

  function update(
    dt: number,
    phys: SteamPhysicsState,
    sandersOn: boolean,
    injectorOn: boolean,
    whistleOn: boolean,
    inTunnel: boolean,
    rainAmount = 0
  ): void {
    flickerT += dt;

    // Animated rain streaks on spectacle glass (clears inside Ben Kestrel Spiral Tunnel!)
    const targetGlass = inTunnel ? 0 : rainAmount;
    rainGlassLevel = lerp(rainGlassLevel, targetGlass, Math.min(1, dt * (inTunnel ? 2.6 : 1.8)));
    rainGlassMat.opacity = rainGlassLevel * 0.85;
    if (rainGlassLevel > 0.02) {
      rainCtx.clearRect(0, 0, 256, 256);
      rainCtx.fillStyle = `rgba(186, 210, 232, ${(rainGlassLevel * 0.14).toFixed(3)})`;
      rainCtx.fillRect(0, 0, 256, 256);
      const speedMul = 0.7 + phys.absSpeedMPH * 0.035;
      for (const dr of drops) {
        dr.y += dr.spd * speedMul * dt;
        dr.x += Math.sin(flickerT * 1.4 + dr.r * 5) * 6 * dt;
        if (dr.y > 266) {
          dr.y = -18;
          dr.x = Math.random() * 256;
        }
        const grad = rainCtx.createLinearGradient(dr.x, dr.y - dr.len, dr.x, dr.y);
        grad.addColorStop(0, 'rgba(220, 238, 255, 0)');
        grad.addColorStop(1, 'rgba(235, 246, 255, 0.72)');
        rainCtx.strokeStyle = grad;
        rainCtx.lineWidth = dr.r * 0.9;
        rainCtx.lineCap = 'round';
        rainCtx.beginPath();
        rainCtx.moveTo(dr.x, dr.y - dr.len);
        rainCtx.lineTo(dr.x, dr.y);
        rainCtx.stroke();
        rainCtx.fillStyle = 'rgba(245, 252, 255, 0.88)';
        rainCtx.beginPath();
        rainCtx.arc(dr.x, dr.y, dr.r, 0, Math.PI * 2);
        rainCtx.fill();
      }
      rainTex.needsUpdate = true;
    }

    // Two-way sync of sculpted 3D controls with physics
    regPivot.rotation.z = lerp(regPivot.rotation.z, lerp(0.70, -0.70, phys.effRegulator), Math.min(1, dt * 10));
    revPivot.rotation.x = lerp(revPivot.rotation.x, (phys.effReverser / 0.75) * -0.62, Math.min(1, dt * 10));
    brkPivot.rotation.y = lerp(brkPivot.rotation.y, lerp(-0.65, 0.85, phys.effBrakeCmd), Math.min(1, dt * 10));
    sandPivot.position.z = lerp(sandPivot.position.z, sandersOn ? 0.78 : 0.66, Math.min(1, dt * 12));
    dmpPivot.rotation.z = lerp(dmpPivot.rotation.z, lerp(0.55, -0.55, phys.effDamper), Math.min(1, dt * 10));
    if (injectorOn) injWheel.rotation.z += dt * 3.8;
    if (!whistleOn) whistlePullVis = 0;
    const whDrop = whistleOn ? Math.max(0.10, whistlePullVis * 0.18) : 0;
    whCord.position.y = lerp(whCord.position.y, whY - whDrop, Math.min(1, dt * 18));

    // Hinged firebox doors & coal shovel animation
    const targetDoor = fireboxOpen ? 1.28 : 0;
    doorAng = lerp(doorAng, targetDoor, Math.min(1, dt * 6));
    doorL.rotation.y = -doorAng;
    doorR.rotation.y = doorAng;

    if (shovelTimer > 0) {
      shovelTimer = Math.max(0, shovelTimer - dt);
      const t = 1 - shovelTimer / 1.6;
      shovel.visible = true;
      shovel.position.set(
        lerp(0.28, 0.0, Math.sin(t * Math.PI)),
        1.86 + Math.sin(t * Math.PI * 2) * 0.06,
        lerp(1.95, 0.96, Math.sin(t * Math.PI))
      );
      shovel.rotation.x = Math.sin(t * Math.PI) * -0.22;
      sCoal.visible = t < 0.55;
      if (shovelTimer === 0) shovel.visible = false;
    }

    // Dynamic roaring firebox coal glow, flickering firelight & real overhead brass cab lamp
    const heatNorm = clamp((phys.fireboxTempF - 250) / 850, 0.15, 1.0);
    const flicker = 0.84 + 0.16 * Math.sin(flickerT * 17.3) * Math.cos(flickerT * 11.1);
    const doorBoost = fireboxOpen ? 3.6 : 0.7;
    const shovelBoost = shovelTimer > 0 ? 1.8 : 0;
    coalMat.emissiveIntensity = (0.7 + heatNorm * 1.9) * flicker;
    fireLight.intensity = (doorBoost + shovelBoost) * heatNorm * flicker;
    fireLight.distance = fireboxOpen ? 6.8 : 4.2;

    const targetLamp = inTunnel ? 2.30 : 0.55;
    cabLamp.intensity = lerp(cabLamp.intensity, targetLamp, Math.min(1, dt * 4));
    lampBulbMat.emissiveIntensity = inTunnel ? 1.8 : 0.6;
    const targetGaugeEmit = inTunnel ? 0.72 : 0.18;
    for (const fm of gaugeFaceMats) {
      fm.emissiveIntensity = lerp(fm.emissiveIntensity, targetGaugeEmit, Math.min(1, dt * 4));
    }

    // Live numbered 3D analog gauges
    draw3DGauge(gBoiler, phys.boilerPSI);
    draw3DGauge(gBrake, phys.brakePipePSI);
    draw3DGauge(gSpeed, phys.absSpeedMPH);

    // Animated Klinger cylindrical water sight column
    const wFrac = clamp(phys.waterGlassPct / 100, 0.04, 1);
    sgWater.scale.y = wFrac;
    sgWater.position.y = (sgYMid - sgColH * 0.5) + (sgColH * wFrac) * 0.5;
    const lowW = phys.lowWaterWarn || phys.waterGlassPct < 25;
    sgWaterMat.color.setHex(lowW ? 0xe85a32 : 0x3fa9d9);
    sgWaterMat.emissive.setHex(lowW ? 0xb53214 : 0x267aa8);
  }

  function setWoodAndNameplate(woodHex: number, title: string, sub: string): void {
    woodMat.color.setHex(woodHex);
    const oldMap = plateMat.map;
    plateMat.map = makeNameplateTex(title, sub);
    plateMat.needsUpdate = true;
    oldMap?.dispose();
  }

  return {
    group: g,
    interactables,
    triggerShovelAnimation,
    setFireboxOpen,
    isFireboxOpen: () => fireboxOpen,
    setHoveredControl,
    update,
    hitTest,
    applyDrag,
    setWoodAndNameplate,
  };
}
