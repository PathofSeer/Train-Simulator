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
  /** Update live 3D gauges, water glass, levers, flickering firebox light, and shovel */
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

function makeNameplateTex(title = 'HIGHLAND NO. 42', sub = 'CALEDONIAN WORKS • 1936'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 160;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#3d1510';
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = '#e5be62';
  ctx.lineWidth = 12;
  ctx.strokeRect(8, 8, 496, 144);
  ctx.lineWidth = 3;
  ctx.strokeRect(22, 22, 468, 116);
  ctx.fillStyle = '#f8e096';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 42px Georgia, serif';
  ctx.fillText(title, 256, 62);
  ctx.font = 'italic 24px Georgia, serif';
  ctx.fillStyle = '#e4bd63';
  ctx.fillText(sub, 256, 114);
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
  dangerFrom?: number;
  lastDrawn: number;
}

function createLive3DGauge(title: string, maxVal: number, dangerFrom?: number): Live3DGauge {
  const canvas = document.createElement('canvas');
  canvas.width = 192;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const g: Live3DGauge = { canvas, ctx, tex, title, maxVal, dangerFrom, lastDrawn: -999 };
  draw3DGauge(g, 0);
  return g;
}

function draw3DGauge(g: Live3DGauge, val: number): void {
  const rounded = Math.round(val);
  if (rounded === g.lastDrawn) return;
  g.lastDrawn = rounded;
  const ctx = g.ctx;
  const cx = 96;
  const cy = 96;
  ctx.clearRect(0, 0, 192, 192);
  ctx.fillStyle = '#f3e7c6';
  ctx.beginPath();
  ctx.arc(cx, cy, 90, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#6f4c17';
  ctx.lineWidth = 8;
  ctx.stroke();

  const minA = -Math.PI * 1.25;
  const maxA = Math.PI * 0.25;
  if (g.dangerFrom !== undefined) {
    const a0 = minA + (g.dangerFrom / g.maxVal) * (maxA - minA);
    ctx.strokeStyle = '#c83226';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(cx, cy, 72, a0, maxA);
    ctx.stroke();
  }

  for (let i = 0; i <= 10; i++) {
    const a = minA + (i / 10) * (maxA - minA);
    ctx.strokeStyle = '#24160a';
    ctx.lineWidth = i % 2 === 0 ? 5 : 2.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 62, cy + Math.sin(a) * 62);
    ctx.lineTo(cx + Math.cos(a) * 80, cy + Math.sin(a) * 80);
    ctx.stroke();
  }

  ctx.fillStyle = '#4a2910';
  ctx.textAlign = 'center';
  ctx.font = 'bold 20px Georgia, serif';
  ctx.fillText(g.title, cx, 134);
  ctx.fillStyle = '#1b1108';
  ctx.font = 'bold 26px Georgia, serif';
  ctx.fillText(String(rounded), cx, 158);

  const frac = clamp(val / g.maxVal, 0, 1);
  const na = minA + frac * (maxA - minA);
  ctx.strokeStyle = '#8f1d14';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(na) * 66, cy + Math.sin(na) * 66);
  ctx.stroke();

  ctx.fillStyle = '#24160a';
  ctx.beginPath();
  ctx.arc(cx, cy, 10, 0, Math.PI * 2);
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
 * Builds the atmospheric, weathered 1936 mahogany/cast-iron/brass/copper interactive 3D Cab.
 * Mounts cleanly inside LocomotiveRig.group (floor y = 1.48, backhead z = 0.28, cab back z = 2.66).
 */
export function buildInteractiveCab(textures: WorldTextures, callbacks: CabCallbacks): InteractiveCab {
  const g = new THREE.Group();
  g.name = 'interactive_3d_cab';
  const interactables: THREE.Object3D[] = [];

  const woodMat = new THREE.MeshStandardMaterial({
    map: textures.cabMahogany.map,
    normalMap: textures.cabMahogany.normalMap,
    roughnessMap: textures.cabMahogany.roughnessMap,
    emissive: 0x261207,
    emissiveIntensity: 0.35,
    roughness: 1.0,
    metalness: 0.06,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    map: textures.castIron.map,
    normalMap: textures.castIron.normalMap,
    roughnessMap: textures.castIron.roughnessMap,
    roughness: 1.0,
    metalness: 0.60,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    map: textures.agedBrass.map,
    normalMap: textures.agedBrass.normalMap,
    roughnessMap: textures.agedBrass.roughnessMap,
    roughness: 1.0,
    metalness: 0.88,
  });
  const copperMat = new THREE.MeshStandardMaterial({
    color: 0xc26e3c,
    roughness: 0.28,
    metalness: 0.88,
  });
  const crimsonMat = new THREE.MeshStandardMaterial({ color: 0xa62a1d, roughness: 0.42, metalness: 0.22 });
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
  // 1. Weathered Mahogany Floor, Interior Walls & Riveted Front Spectacles
  // ------------------------------------------------------------------
  const floor = new THREE.Mesh(new THREE.BoxGeometry(2.68, 0.12, 2.52), woodMat);
  floor.position.set(0, 1.44, 1.44);
  addStatic(floor);

  for (const sx of [-1, 1]) {
    const pan = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.12, 2.40), woodMat);
    pan.position.set(sx * 1.31, 2.00, 1.44);
    addStatic(pan);
  }

  // Front cab bulkhead with wide clear spectacle cutouts (especially right driver's view!)
  const bulkShape = new THREE.Shape();
  bulkShape.moveTo(-1.35, 1.46);
  bulkShape.lineTo(1.35, 1.46);
  bulkShape.lineTo(1.35, 3.82);
  bulkShape.lineTo(-1.35, 3.82);
  bulkShape.closePath();

  // Left & Right front spectacle windows (large panoramic brass-framed glass openings!)
  for (const wx of [-0.78, 0.78]) {
    const win = new THREE.Path();
    win.absellipse(wx, 3.00, 0.40, 0.34, 0, Math.PI * 2, true, 0);
    bulkShape.holes.push(win);
  }
  const bulkGeo = new THREE.ExtrudeGeometry(bulkShape, { depth: 0.10, bevelEnabled: false, curveSegments: 20 });
  bulkGeo.translate(0, 0, 0.20);
  addStatic(new THREE.Mesh(bulkGeo, woodMat));

  // Brass spectacle bezels & animated rain-on-glass panes
  const rainCanvas = document.createElement('canvas');
  rainCanvas.width = 256;
  rainCanvas.height = 256;
  const rainCtx = rainCanvas.getContext('2d')!;
  const rainTex = new THREE.CanvasTexture(rainCanvas);
  rainTex.colorSpace = THREE.SRGBColorSpace;
  const glassMat = new THREE.MeshBasicMaterial({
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

  for (const wx of [-0.78, 0.78]) {
    const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.37, 0.036, 8, 24), brassMat);
    bezel.scale.set(1.08, 0.92, 1);
    bezel.position.set(wx, 3.00, 0.31);
    addStatic(bezel);

    const pane = new THREE.Mesh(new THREE.CircleGeometry(0.365, 22), glassMat);
    pane.scale.set(1.07, 0.91, 1);
    pane.position.set(wx, 3.00, 0.302);
    g.add(pane);
  }

  // Boiler backhead plate & flush rounded Belpaire shoulder
  const backhead = new THREE.Mesh(new THREE.BoxGeometry(1.48, 1.32, 0.38), ironMat);
  backhead.position.set(0, 2.12, 0.42);
  const bhTopGeo = new THREE.CylinderGeometry(0.74, 0.74, 0.38, 22, 1, false, Math.PI * 0.5, Math.PI);
  bhTopGeo.rotateX(Math.PI / 2);
  const bhTop = new THREE.Mesh(bhTopGeo, ironMat);
  bhTop.position.set(0, 2.68, 0.42);
  addStatic(backhead);
  addStatic(bhTop);

  // Gleaming copper steam manifold & neatly routed pipes (clear of gauges & nameplate!)
  const manifold = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 1.72, 12), copperMat);
  manifold.rotation.z = Math.PI / 2;
  manifold.position.set(0, 2.68, 0.58);
  addStatic(manifold);
  for (const px of [-0.66, -0.38, 0.38, 0.66]) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.88, 8), copperMat);
    pipe.position.set(px, 2.24, 0.59);
    addStatic(pipe);
  }

  // Builder's brass nameplate
  const plateMat = new THREE.MeshStandardMaterial({ map: makeNameplateTex(), roughness: 0.35, metalness: 0.4 });
  const plate = new THREE.Mesh(
    new THREE.PlaneGeometry(0.62, 0.19),
    plateMat
  );
  plate.position.set(0, 2.48, 0.625);
  g.add(plate);

  // Rear coal tender doorway arch (behind driver looking back)
  for (const sx of [-0.52, 0.52]) {
    const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.6, 0.14), ironMat);
    jamb.position.set(sx, 2.24, 2.58);
    addStatic(jamb);
  }

  // ------------------------------------------------------------------
  // 2. Live 3D Brass Analog Dials & Animated Glass Water Sight Gauge
  // ------------------------------------------------------------------
  const gBoiler = createLive3DGauge('BOILER PSI', 220, 195);
  const gBrake = createLive3DGauge('BRAKE PSI', 90);
  const gSpeed = createLive3DGauge('SPEED MPH', 70, 58);

  for (const [gx, gy, gObj] of [
    [-0.14, 2.94, gBoiler],
    [0.24, 2.94, gBrake],
    [0.05, 3.22, gSpeed],
  ] as const) {
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.135, 0.06, 20), brassMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.set(gx, gy, 0.61);
    const face = new THREE.Mesh(
      new THREE.CircleGeometry(0.11, 20),
      new THREE.MeshBasicMaterial({ map: gObj.tex })
    );
    face.position.set(gx, gy, 0.642);
    addStatic(rim);
    g.add(face);
  }

  // Animated vertical glass water sight tube
  const wgHousing = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.46, 0.06), brassMat);
  wgHousing.position.set(-0.46, 2.66, 0.61);
  const wgWaterMat = new THREE.MeshBasicMaterial({ color: 0x5cc9ff });
  const wgWater = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.34, 0.04), wgWaterMat);
  wgWater.position.set(-0.46, 2.62, 0.635);
  addStatic(wgHousing);
  g.add(wgWater);

  // ------------------------------------------------------------------
  // 3. Hinged Cast-Iron Firebox Doors, Roaring Glowing Coal & 3D Shovel
  // ------------------------------------------------------------------
  const fireboxGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.36), coalMat);
  fireboxGlow.position.set(0, 1.88, 0.612);
  g.add(fireboxGlow);

  const doorL = new THREE.Group();
  doorL.position.set(-0.30, 1.88, 0.625);
  const dLM = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.36, 0.04), ironMat);
  dLM.position.set(0.15, 0, 0);
  doorL.add(dLM);

  const doorR = new THREE.Group();
  doorR.position.set(0.30, 1.88, 0.625);
  const dRM = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.36, 0.04), ironMat);
  dRM.position.set(-0.15, 0, 0);
  const dHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.14, 6), brassMat);
  dHandle.rotation.x = Math.PI / 2;
  dHandle.position.set(-0.26, 0, 0.07);
  doorR.add(dRM, dHandle);
  g.add(doorL, doorR);
  tagInteractive(doorL, 'firebox', 'Firebox Doors — Tap to swing open & shovel coal (F)', interactables);
  tagInteractive(doorR, 'firebox', 'Firebox Doors — Tap to swing open & shovel coal (F)', interactables);

  // 3D animated coal shovel (appears & scoops into firebox when stoking!)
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

  // Dynamic flickering firebox PointLight illuminating brass pipes & mahogany cab
  const fireLight = new THREE.PointLight(0xff7722, 1.8, 5.2, 1.6);
  fireLight.position.set(0, 1.96, 0.96);
  g.add(fireLight);

  // ------------------------------------------------------------------
  // 4. Raycast-Interactive 3D Controls
  // ------------------------------------------------------------------
  // 4a. Regulator lever (top center-right arching across quadrant)
  const regPivot = new THREE.Group();
  regPivot.position.set(0.05, 2.74, 0.68);
  const regArm = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.46, 0.035), brassMat);
  regArm.position.set(0, 0.22, 0);
  const regGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.14, 10), woodMat);
  regGrip.rotation.x = Math.PI / 2;
  regGrip.position.set(0, 0.46, 0.04);
  regPivot.add(regArm, regGrip);
  g.add(regPivot);
  tagInteractive(regPivot, 'regulator', 'Regulator — Drag right/left to open throttle (W/S)', interactables);

  // 4b. Reverser screw/handle (right flank beside driver)
  const revPivot = new THREE.Group();
  revPivot.position.set(1.06, 2.15, 1.15);
  const revRod = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.56, 0.045), brassMat);
  revRod.position.set(0, 0.24, 0);
  const revKnob = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 10), woodMat);
  revKnob.position.set(0, 0.54, 0);
  revPivot.add(revRod, revKnob);
  g.add(revPivot);
  tagInteractive(revPivot, 'reverser', 'Reverser / Cutoff — Drag to adjust -75% to +75% (R/T)', interactables);

  // 4c. Westinghouse Train Brake handle (crimson handle on brass valve column)
  const brkCol = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 0.85, 10), ironMat);
  brkCol.position.set(0.84, 1.92, 0.78);
  addStatic(brkCol);
  staticBatch.flushInto(g, 'cab_static');
  const brkPivot = new THREE.Group();
  brkPivot.position.set(0.84, 2.36, 0.78);
  const brkArm = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.28), brassMat);
  brkArm.position.set(0, 0, 0.14);
  const brkGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.12, 8), crimsonMat);
  brkGrip.position.set(0, 0.05, 0.28);
  brkPivot.add(brkArm, brkGrip);
  g.add(brkPivot);
  tagInteractive(brkPivot, 'brake', 'Westinghouse Brake — Drag Release / Lap / Apply (Space/B)', interactables);

  // 4d. Sander pull rod
  const sandPivot = new THREE.Group();
  sandPivot.position.set(0.56, 2.02, 0.68);
  const sandStem = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.26, 8), brassMat);
  sandStem.rotation.x = Math.PI / 2;
  const sandKnob = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 8), brassMat);
  sandKnob.position.set(0, 0, 0.14);
  sandPivot.add(sandStem, sandKnob);
  g.add(sandPivot);
  tagInteractive(sandPivot, 'sander', 'Sanders — Tap to sand rails & stop wheelslip (X)', interactables);

  // 4e. Damper lever
  const dmpPivot = new THREE.Group();
  dmpPivot.position.set(0.46, 2.26, 0.66);
  const dmpArm = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.28, 0.03), ironMat);
  dmpArm.position.set(0, 0.12, 0);
  const dmpTip = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 8), brassMat);
  dmpTip.position.set(0, 0.26, 0);
  dmpPivot.add(dmpArm, dmpTip);
  g.add(dmpPivot);
  tagInteractive(dmpPivot, 'damper', 'Firebox Damper — Drag to control air draft (C/V)', interactables);

  // 4f. Water Injector brass valve wheel
  const injWheel = new THREE.Group();
  injWheel.position.set(-0.56, 2.28, 0.68);
  const injRim = new THREE.Mesh(new THREE.TorusGeometry(0.10, 0.02, 8, 16), crimsonMat);
  const injHub = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.08, 8), brassMat);
  injHub.rotation.x = Math.PI / 2;
  injWheel.add(injRim, injHub);
  g.add(injWheel);
  tagInteractive(injWheel, 'injector', 'Water Injector — Tap to toggle boiler water refill (I)', interactables);

  // 4g. Overhead Whistle cord
  const whCord = new THREE.Group();
  whCord.position.set(0.92, 3.55, 0.62);
  const cordLine = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.68, 6), brassMat);
  cordLine.position.y = -0.34;
  const cordHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.025, 0.14, 8), crimsonMat);
  cordHandle.position.y = -0.70;
  whCord.add(cordLine, cordHandle);
  g.add(whCord);
  tagInteractive(whCord, 'whistle', 'Whistle Cord — Drag partway for soft quill, full down for chord (H)', interactables);

  // Dynamic state
  let fireboxOpen = false;
  let doorAng = 0;
  let shovelTimer = 0;
  let flickerT = 0;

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

  let whistlePullVis = 0;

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

    // Animated rain beads & streaks on spectacle glass (clears inside Ben Kestrel Spiral Tunnel!)
    const targetGlass = inTunnel ? 0 : rainAmount;
    rainGlassLevel = lerp(rainGlassLevel, targetGlass, Math.min(1, dt * (inTunnel ? 2.6 : 1.8)));
    glassMat.opacity = rainGlassLevel * 0.85;
    if (rainGlassLevel > 0.02) {
      rainCtx.clearRect(0, 0, 256, 256);
      // Subtle wet condensation tint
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
        // Streak tail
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
        // Leading water bead
        rainCtx.fillStyle = 'rgba(245, 252, 255, 0.88)';
        rainCtx.beginPath();
        rainCtx.arc(dr.x, dr.y, dr.r, 0, Math.PI * 2);
        rainCtx.fill();
      }
      rainTex.needsUpdate = true;
    }

    // Two-way sync of 3D levers with physics/controls!
    regPivot.rotation.z = lerp(regPivot.rotation.z, lerp(0.58, -0.72, phys.effRegulator), Math.min(1, dt * 10));
    revPivot.rotation.x = lerp(revPivot.rotation.x, (phys.effReverser / 0.75) * -0.62, Math.min(1, dt * 10));
    brkPivot.rotation.y = lerp(brkPivot.rotation.y, lerp(-0.65, 0.85, phys.effBrakeCmd), Math.min(1, dt * 10));
    sandPivot.position.z = lerp(sandPivot.position.z, sandersOn ? 0.80 : 0.68, Math.min(1, dt * 12));
    dmpPivot.rotation.z = lerp(dmpPivot.rotation.z, lerp(0.6, -0.6, phys.effDamper), Math.min(1, dt * 10));
    if (injectorOn) injWheel.rotation.z += dt * 3.8;
    if (!whistleOn) whistlePullVis = 0;
    const whDrop = whistleOn ? Math.max(0.14, whistlePullVis * 0.24) : 0;
    whCord.position.y = lerp(whCord.position.y, 3.55 - whDrop, Math.min(1, dt * 18));

    // Hinged firebox door animation
    const targetDoor = fireboxOpen ? 1.28 : 0;
    doorAng = lerp(doorAng, targetDoor, Math.min(1, dt * 6));
    doorL.rotation.y = -doorAng;
    doorR.rotation.y = doorAng;

    // 3D coal shovel scooping animation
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

    // Dynamic roaring firebox coal glow & flickering PointLight!
    const heatNorm = clamp((phys.fireboxTempF - 250) / 850, 0.15, 1.0);
    const flicker = 0.84 + 0.16 * Math.sin(flickerT * 17.3) * Math.cos(flickerT * 11.1);
    const doorBoost = fireboxOpen ? 3.6 : 0.6;
    const shovelBoost = shovelTimer > 0 ? 1.8 : 0;
    coalMat.emissiveIntensity = (0.7 + heatNorm * 1.9) * flicker;
    fireLight.intensity = (doorBoost + shovelBoost) * heatNorm * flicker;
    fireLight.distance = fireboxOpen ? 6.8 : 4.2;
    woodMat.emissiveIntensity = inTunnel ? 0.65 : 0.30;

    // Live 3D analog brass dials & water sight glass
    draw3DGauge(gBoiler, phys.boilerPSI);
    draw3DGauge(gBrake, phys.brakePipePSI);
    draw3DGauge(gSpeed, phys.absSpeedMPH);

    const wFrac = clamp(phys.waterGlassPct / 100, 0.04, 1);
    wgWater.scale.y = wFrac;
    wgWater.position.y = 2.45 + wFrac * 0.17;
    wgWaterMat.color.setHex(phys.lowWaterWarn || phys.waterGlassPct < 25 ? 0xff6b45 : 0x5cc9ff);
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
    update,
    hitTest,
    applyDrag,
    setWoodAndNameplate,
  };
}
