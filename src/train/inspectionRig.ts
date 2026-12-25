import * as THREE from 'three';

/**
 * Temporary Milestone 1 Inspection Locomotive Silhouette Proxy
 * Gives accurate 1:1 scale reference for Cab, Chase, Trackside, and Drone cameras.
 * Will be replaced by the detailed articulated 3D locomotive + valve gear in Milestone 3.
 */
export function createInspectionLocoProxy(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'inspection_loco_proxy';

  const green = new THREE.MeshStandardMaterial({ color: 0x163d28, roughness: 0.42, metalness: 0.28 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xd8a846, roughness: 0.26, metalness: 0.88 });
  const iron = new THREE.MeshStandardMaterial({ color: 0x202226, roughness: 0.62, metalness: 0.58 });
  const crimson = new THREE.MeshStandardMaterial({ color: 0x9c261b, roughness: 0.42, metalness: 0.22 });
  const mahogany = new THREE.MeshStandardMaterial({ color: 0x4b2411, roughness: 0.68 });

  // Underframe & footplate (forward = -Z)
  const frame = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.72, 10.6), iron);
  frame.position.set(0, 0.82, -1.6);
  g.add(frame);

  const footplate = new THREE.Mesh(new THREE.BoxGeometry(2.85, 0.16, 11.2), crimson);
  footplate.position.set(0, 1.24, -1.6);
  g.add(footplate);

  // Driver wheels (3 pairs 0-6-0 placeholder)
  const wheelGeo = new THREE.CylinderGeometry(0.76, 0.76, 0.18, 20);
  wheelGeo.rotateZ(Math.PI / 2);
  for (const wz of [-4.6, -2.5, -0.4]) {
    for (const wx of [-0.74, 0.74]) {
      const w = new THREE.Mesh(wheelGeo, crimson);
      w.position.set(wx, 0.76, wz);
      g.add(w);
    }
  }

  // Boiler barrel & smokebox (slimmer proportions for clear forward Cab sightline)
  const boilerGeo = new THREE.CylinderGeometry(0.62, 0.62, 5.4, 20);
  boilerGeo.rotateX(Math.PI / 2);
  const boiler = new THREE.Mesh(boilerGeo, green);
  boiler.position.set(0, 1.92, -3.5);
  g.add(boiler);

  for (const bz of [-1.4, -3.0, -4.6, -6.0]) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.63, 0.025, 8, 24), brass);
    band.position.set(0, 1.92, bz);
    g.add(band);
  }

  const smokeboxGeo = new THREE.CylinderGeometry(0.66, 0.66, 1.5, 20);
  smokeboxGeo.rotateX(Math.PI / 2);
  const smokebox = new THREE.Mesh(smokeboxGeo, iron);
  smokebox.position.set(0, 1.92, -6.7);
  g.add(smokebox);

  // Chimney & brass steam dome
  const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.19, 1.25, 16), iron);
  chimney.position.set(0, 3.06, -6.6);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.036, 8, 20), brass);
  rim.rotation.x = Math.PI / 2;
  rim.position.set(0, 3.66, -6.6);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.36, 16, 12), brass);
  dome.position.set(0, 2.58, -3.4);
  g.add(chimney, rim, dome);

  // Cab frame with solid header brow sealing upper corners
  const cabFloor = new THREE.Mesh(new THREE.BoxGeometry(2.96, 0.16, 2.75), mahogany);
  cabFloor.position.set(0, 1.34, 0.55);
  const cabLower = new THREE.Mesh(new THREE.BoxGeometry(2.96, 0.88, 0.16), green);
  cabLower.position.set(0, 1.82, -0.76);
  const cabHeader = new THREE.Mesh(new THREE.BoxGeometry(3.04, 0.34, 0.18), mahogany);
  cabHeader.position.set(0, 3.74, -0.76);
  const cabRoof = new THREE.Mesh(new THREE.BoxGeometry(3.22, 0.22, 3.22), iron);
  cabRoof.position.set(0, 3.92, 0.55);
  for (const sx of [-1.42, 1.42]) {
    const pF = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.6, 0.18), mahogany);
    pF.position.set(sx, 2.62, -0.74);
    const pR = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.6, 0.18), mahogany);
    pR.position.set(sx, 2.62, 1.84);
    g.add(pF, pR);
  }
  g.add(cabFloor, cabLower, cabHeader, cabRoof);

  // Warm brass headlamp
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 10), new THREE.MeshBasicMaterial({ color: 0xffe4a1 }));
  lamp.position.set(0, 2.68, -7.45);
  g.add(lamp);

  // Short coal tender silhouette
  const tenderMat = new THREE.MeshStandardMaterial({ color: 0x2c724b, roughness: 0.44, metalness: 0.18 });
  const tender = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.95, 5.2), tenderMat);
  tender.position.set(0, 2.15, 5.4);
  const coalMat = new THREE.MeshStandardMaterial({ color: 0x34363b, roughness: 0.88, metalness: 0.12 });
  const coal = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.45, 4.4), coalMat);
  coal.position.set(0, 3.2, 5.4);
  g.add(tender, coal);

  return g;
}
