import * as THREE from 'three';

export interface PBRSet {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
}

export interface AlbedoOnlySet {
  map: THREE.Texture;
}

export interface AlbedoNormalSet {
  map: THREE.Texture;
  normalMap: THREE.Texture;
}

export interface WorldTextures {
  grass: AlbedoOnlySet;
  peat: AlbedoOnlySet;
  rock: AlbedoNormalSet;
  snow: AlbedoOnlySet;
  ballast: PBRSet;
  masonry: PBRSet;
  sleeper: PBRSet;
  locoGreen: PBRSet;
  castIron: PBRSet;
  agedBrass: PBRSet;
  cabMahogany: PBRSet;
  coachCrimson: PBRSet;
  coachCream: PBRSet;
  coalPile: PBRSet;
  softSprite: THREE.CanvasTexture;
  smokeSprite: THREE.CanvasTexture;
}

const loader = new THREE.TextureLoader();

function createFallbackTexture(hex: string, isSRGB: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = hex;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return t;
}

function loadTex(url: string, isSRGB: boolean, fallbackHex: string, maxAniso: number): Promise<THREE.Texture> {
  return new Promise((resolve) => {
    loader.load(
      url,
      (tex) => {
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.anisotropy = Math.min(8, maxAniso);
        tex.needsUpdate = true;
        resolve(tex);
      },
      undefined,
      () => {
        console.warn(`[textures] Fallback used for ${url}`);
        resolve(createFallbackTexture(fallbackHex, isSRGB));
      }
    );
  });
}

async function loadPBRSet(baseName: string, fallbackHex: string, maxAniso: number): Promise<PBRSet> {
  const base = `${import.meta.env.BASE_URL}assets/textures/${baseName}`;
  const [map, normalMap, roughnessMap] = await Promise.all([
    loadTex(`${base}_albedo.png`, true, fallbackHex, maxAniso),
    loadTex(`${base}_normal.png`, false, '#8080ff', maxAniso),
    loadTex(`${base}_roughness.png`, false, '#d9d9d9', maxAniso),
  ]);
  return { map, normalMap, roughnessMap };
}

function makeSoftSprite(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,252,244,0.92)');
  g.addColorStop(0.45, 'rgba(232,228,220,0.52)');
  g.addColorStop(1, 'rgba(220,216,208,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeSmokeSprite(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const puffs = [
    [64, 64, 48, 0.72],
    [46, 56, 32, 0.50],
    [82, 58, 30, 0.48],
    [58, 44, 28, 0.45],
    [70, 80, 29, 0.44],
  ];
  for (const [px, py, pr, alpha] of puffs) {
    const g = ctx.createRadialGradient(px, py, 2, px, py, pr);
    g.addColorStop(0, `rgba(255,255,255,${alpha})`);
    g.addColorStop(0.55, `rgba(242,240,236,${alpha * 0.45})`);
    g.addColorStop(1, 'rgba(230,228,224,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

async function loadAlbedoOnly(baseName: string, fallbackHex: string, maxAniso: number): Promise<AlbedoOnlySet> {
  const base = `${import.meta.env.BASE_URL}assets/textures/${baseName}`;
  const map = await loadTex(`${base}_albedo.png`, true, fallbackHex, maxAniso);
  return { map };
}

async function loadAlbedoNormal(baseName: string, fallbackHex: string, maxAniso: number): Promise<AlbedoNormalSet> {
  const base = `${import.meta.env.BASE_URL}assets/textures/${baseName}`;
  const [map, normalMap] = await Promise.all([
    loadTex(`${base}_albedo.png`, true, fallbackHex, maxAniso),
    loadTex(`${base}_normal.png`, false, '#8080ff', maxAniso),
  ]);
  return { map, normalMap };
}

export async function loadWorldTextures(renderer: THREE.WebGLRenderer): Promise<WorldTextures> {
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const [
    grass, peat, rock, snow, ballast, masonry, sleeper,
    locoGreen, castIron, agedBrass, cabMahogany, coachCrimson, coachCream, coalPile,
  ] = await Promise.all([
    loadAlbedoOnly('grass_meadow', '#5b733f', maxAniso),
    loadAlbedoOnly('peat_moor', '#664a46', maxAniso),
    loadAlbedoNormal('granite_rock', '#7e786e', maxAniso),
    loadAlbedoOnly('snow_alpine', '#e5ecf2', maxAniso),
    loadPBRSet('ballast', '#635c54', maxAniso),
    loadPBRSet('stone_masonry', '#9f8e76', maxAniso),
    loadPBRSet('sleeper_wood', '#4a3423', maxAniso),
    loadPBRSet('loco_green', '#d8dad6', maxAniso),
    loadPBRSet('cast_iron', '#2d2f33', maxAniso),
    loadPBRSet('aged_brass', '#cfa042', maxAniso),
    loadPBRSet('cab_mahogany', '#5c2a15', maxAniso),
    loadPBRSet('coach_crimson', '#7a1f1a', maxAniso),
    loadPBRSet('coach_cream', '#eadcc0', maxAniso),
    loadPBRSet('coal_pile', '#26262a', maxAniso),
  ]);

  return {
    grass,
    peat,
    rock,
    snow,
    ballast,
    masonry,
    sleeper,
    locoGreen,
    castIron,
    agedBrass,
    cabMahogany,
    coachCrimson,
    coachCream,
    coalPile,
    softSprite: makeSoftSprite(),
    smokeSprite: makeSmokeSprite(),
  };
}

export function collectWorldTextures(textures: WorldTextures): Set<THREE.Texture> {
  const out = new Set<THREE.Texture>();
  const addSet = (obj: { map: THREE.Texture; normalMap?: THREE.Texture; roughnessMap?: THREE.Texture }) => {
    out.add(obj.map);
    if (obj.normalMap) out.add(obj.normalMap);
    if (obj.roughnessMap) out.add(obj.roughnessMap);
  };
  addSet(textures.grass);
  addSet(textures.peat);
  addSet(textures.rock);
  addSet(textures.snow);
  addSet(textures.ballast);
  addSet(textures.masonry);
  addSet(textures.sleeper);
  addSet(textures.locoGreen);
  addSet(textures.castIron);
  addSet(textures.agedBrass);
  addSet(textures.cabMahogany);
  addSet(textures.coachCrimson);
  addSet(textures.coachCream);
  addSet(textures.coalPile);
  out.add(textures.softSprite);
  out.add(textures.smokeSprite);
  return out;
}

export function disposeWorldTextures(textures: WorldTextures): void {
  for (const tex of collectWorldTextures(textures)) {
    tex.dispose();
  }
}
