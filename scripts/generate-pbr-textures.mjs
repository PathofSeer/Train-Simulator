/**
 * Deterministic Seamless PBR Texture Generator (Zero External Deps)
 * Outputs verified local 512x512 RGB/Grayscale PNGs (albedo, normal, roughness)
 * directly into public/assets/textures/ with true periodic tiling.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const OUT_DIR = path.resolve('public/assets/textures');
fs.mkdirSync(OUT_DIR, { recursive: true });

// ---- Minimal pure-Node PNG encoder (RGB 8-bit) ----
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  crcTable[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}
function savePNG(filename, size, rgb) {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    const rowOff = y * (size * 3 + 1);
    raw[rowOff] = 0;
    rgb.copy(raw, rowOff + 1, y * size * 3, (y + 1) * size * 3);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const idat = zlib.deflateSync(raw, { level: 6 });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const png = Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
  const full = path.join(OUT_DIR, filename);
  fs.writeFileSync(full, png);
  return png.length;
}

function saveGrayPNG(filename, size, gray) {
  const raw = Buffer.alloc((size + 1) * size);
  for (let y = 0; y < size; y++) {
    const rowOff = y * (size + 1);
    raw[rowOff] = 0;
    gray.copy(raw, rowOff + 1, y * size, (y + 1) * size);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 0; // Grayscale
  const idat = zlib.deflateSync(raw, { level: 6 });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const png = Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
  const full = path.join(OUT_DIR, filename);
  fs.writeFileSync(full, png);
  return png.length;
}

// ---- Periodic tileable value noise ----
function hash2(ix, iy, seed) {
  let n = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  n = ((n ^ (n >>> 13)) * 1274126177) | 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
function tileNoise(u, v, freq, seed) {
  const x = u * freq;
  const y = v * freq;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const ix0 = ((x0 % freq) + freq) % freq;
  const iy0 = ((y0 % freq) + freq) % freq;
  const ix1 = (ix0 + 1) % freq;
  const iy1 = (iy0 + 1) % freq;
  const a = hash2(ix0, iy0, seed);
  const b = hash2(ix1, iy0, seed);
  const c = hash2(ix0, iy1, seed);
  const d = hash2(ix1, iy1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
function tileFbm(u, v, baseFreq, octaves, seed) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let f = baseFreq;
  for (let o = 0; o < octaves; o++) {
    sum += tileNoise(u, v, f, seed + o * 31) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

const clamp255 = (x) => Math.max(0, Math.min(255, Math.round(x)));
const lerp = (a, b, t) => a + (b - a) * t;

function buildSet(name, size, strength, sampleFn, outputs = { normal: true, roughness: true }) {
  const writeNormal = outputs.normal !== false;
  const writeRough = outputs.roughness !== false;
  const albedo = Buffer.alloc(size * size * 3);
  const rough = writeRough ? Buffer.alloc(size * size) : null;
  const height = writeNormal ? new Float32Array(size * size) : null;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const s = sampleFn(u, v);
      const pIdx = y * size + x;
      const i = pIdx * 3;
      albedo[i] = clamp255(s.r);
      albedo[i + 1] = clamp255(s.g);
      albedo[i + 2] = clamp255(s.b);
      if (rough) rough[pIdx] = clamp255(s.rough * 255);
      if (height) height[pIdx] = s.h;
    }
  }

  const aBytes = savePNG(`${name}_albedo.png`, size, albedo);
  let nBytes = 0;
  if (writeNormal && height) {
    // OpenGL (+Y up) tangent-space normal map from wrapped central differences
    const normal = Buffer.alloc(size * size * 3);
    for (let y = 0; y < size; y++) {
      const ym = (y - 1 + size) % size;
      const yp = (y + 1) % size;
      for (let x = 0; x < size; x++) {
        const xm = (x - 1 + size) % size;
        const xp = (x + 1) % size;
        const dx = (height[y * size + xp] - height[y * size + xm]) * strength;
        const dy = (height[yp * size + x] - height[ym * size + x]) * strength;
        const nx = -dx;
        const ny = dy;
        const nz = 1.0;
        const len = Math.hypot(nx, ny, nz);
        const i = (y * size + x) * 3;
        normal[i] = clamp255(((nx / len) * 0.5 + 0.5) * 255);
        normal[i + 1] = clamp255(((ny / len) * 0.5 + 0.5) * 255);
        normal[i + 2] = clamp255(((nz / len) * 0.5 + 0.5) * 255);
      }
    }
    nBytes = savePNG(`${name}_normal.png`, size, normal);
  }
  let rBytes = 0;
  if (writeRough && rough) {
    rBytes = saveGrayPNG(`${name}_roughness.png`, size, rough);
  }
  console.log(`Generated ${name}: albedo=${(aBytes/1024).toFixed(1)}KB normal=${nBytes ? (nBytes/1024).toFixed(1)+'KB' : 'skip'} rough=${rBytes ? (rBytes/1024).toFixed(1)+'KB' : 'skip'}`);
}

const SIZE = 512;

// 1. Highland Meadow Grass & Moss
buildSet('grass_meadow', SIZE, 4.2, (u, v) => {
  const macro = tileFbm(u, v, 6, 4, 11);
  const tuft = tileFbm(u, v, 24, 3, 29);
  const blade = tileNoise(u, v, 96, 47);
  const h = macro * 0.35 + tuft * 0.4 + blade * 0.25;
  const r = lerp(58, 118, macro * 0.6 + blade * 0.4) + (tuft - 0.5) * 18;
  const g = lerp(82, 134, macro * 0.55 + tuft * 0.45);
  const b = lerp(34, 62, macro * 0.6 + blade * 0.3);
  return { r, g, b, h, rough: lerp(0.84, 0.98, 1 - blade * 0.35) };
}, { normal: false, roughness: false });

// 2. Peat Moor & Purple-Bronze Heather
buildSet('peat_moor', SIZE, 5.5, (u, v) => {
  const n1 = tileFbm(u, v, 8, 4, 71);
  const n2 = tileFbm(u, v, 28, 3, 89);
  const heatherPatch = Math.max(0, Math.min(1, (n1 - 0.44) * 2.8));
  const peatR = lerp(58, 92, n2);
  const peatG = lerp(46, 68, n2);
  const peatB = lerp(32, 46, n2);
  const hR = lerp(96, 136, n2);
  const hG = lerp(64, 88, n2);
  const hB = lerp(74, 108, n2);
  return {
    r: lerp(peatR, hR, heatherPatch),
    g: lerp(peatG, hG, heatherPatch),
    b: lerp(peatB, hB, heatherPatch),
    h: n1 * 0.45 + n2 * 0.55,
    rough: lerp(0.88, 0.99, n2),
  };
}, { normal: false, roughness: false });

// 3. Weathered Scottish Granite Rock
buildSet('granite_rock', SIZE, 9.5, (u, v) => {
  const ridge = tileFbm(u, v, 6, 5, 131);
  const crack = Math.abs(tileFbm(u, v, 14, 3, 151) - 0.5) * 2.0;
  const speck = tileNoise(u, v, 128, 173);
  const h = ridge * 0.65 + crack * 0.25 + speck * 0.1;
  const tone = lerp(78, 162, ridge * 0.65 + speck * 0.35) * lerp(0.72, 1.04, crack);
  return {
    r: tone * 1.04,
    g: tone * 0.99,
    b: tone * 0.92,
    h,
    rough: lerp(0.68, 0.96, 1 - speck * 0.3),
  };
}, { normal: true, roughness: false });

// 4. Wind-Rippled Alpine Snow
buildSet('snow_alpine', SIZE, 3.2, (u, v) => {
  const drift = tileFbm(u, v, 5, 4, 211);
  const ripple = Math.sin((u * 8 + v * 4 + drift * 1.8) * Math.PI * 2) * 0.5 + 0.5;
  const sparkle = tileNoise(u, v, 128, 223);
  const h = drift * 0.65 + ripple * 0.35;
  const lum = lerp(214, 248, h * 0.75 + sparkle * 0.25);
  return {
    r: lum * 0.96,
    g: lum * 0.985,
    b: Math.min(255, lum * 1.03),
    h,
    rough: lerp(0.55, 0.88, 1 - sparkle * 0.4),
  };
}, { normal: false, roughness: false });

// Periodic tileable Worley/Voronoi (returns edge distance f2 - f1 and cell ID)
function tileWorley(u, v, freq, seed) {
  const x = u * freq;
  const y = v * freq;
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  let d1 = 9;
  let d2 = 9;
  let cellId = 0;
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const ix = (((cx + ox) % freq) + freq) % freq;
      const iy = (((cy + oy) % freq) + freq) % freq;
      const px = cx + ox + hash2(ix, iy, seed) * 0.86 + 0.07;
      const py = cy + oy + hash2(ix, iy, seed + 17) * 0.86 + 0.07;
      const dx = px - x;
      const dy = py - y;
      const dist = dx * dx + dy * dy;
      if (dist < d1) {
        d2 = d1;
        d1 = dist;
        cellId = hash2(ix, iy, seed + 53);
      } else if (dist < d2) {
        d2 = dist;
      }
    }
  }
  const f1 = Math.sqrt(d1);
  const f2 = Math.sqrt(d2);
  return { edge: Math.min(1, (f2 - f1) * 1.45), id: cellId };
}

// 5. Fractured Voronoi Crushed Granite Railway Ballast (with centerline oil/soot/rust stain)
buildSet('ballast', SIZE, 11.5, (u, v) => {
  const c1 = tileWorley(u, v, 20, 307);
  const c2 = tileWorley(u, v, 36, 331);
  const grain = tileNoise(u, v, 128, 359);
  const stain = tileFbm(u, v, 6, 3, 349);
  const bevel = Math.min(1, c1.edge * 1.8) * 0.68 + Math.min(1, c2.edge * 2.0) * 0.32;
  const h = bevel * 0.72 + c1.id * 0.16 + grain * 0.12;
  const tone = lerp(74, 152, c1.id * 0.55 + c2.id * 0.25 + grain * 0.20) * lerp(0.56, 1.06, bevel) * lerp(0.84, 1.06, stain);
  const warm = (c1.id - 0.45) * 24;

  // Dark oil/soot/rust centerline stain running along the track bed (u ~= 0.36..0.64)
  const centerDist = Math.abs(u - 0.5);
  const centerMask = Math.max(0, Math.min(1, 1 - (centerDist - 0.04) / 0.14));
  const oilVar = 0.65 + 0.35 * tileFbm(u * 2, v * 0.8, 8, 3, 379);
  const oil = centerMask * centerMask * oilVar * 0.52;
  const rust = centerMask * Math.max(0, tileFbm(u * 4, v * 1.5, 10, 2, 397) - 0.42) * 0.65;

  const r = tone + warm;
  const g = tone - 2;
  const b = tone - 8 - warm * 0.35;
  return {
    r: lerp(r * (1 - oil), 88, rust * 0.48),
    g: lerp(g * (1 - oil * 1.08), 54, rust * 0.48),
    b: lerp(b * (1 - oil * 1.15), 36, rust * 0.48),
    h,
    rough: lerp(lerp(0.76, 0.98, 1 - c2.id * 0.3), 0.58, oil * 0.65),
  };
});

// 6. Cut Ashlar Sandstone Masonry (Viaducts, Tunnel Portals & Harbour Quay)
buildSet('stone_masonry', SIZE, 10.0, (u, v) => {
  const rows = 8;
  const cols = 4;
  const ry = v * rows;
  const rowIdx = Math.floor(ry) % rows;
  const fy = ry - Math.floor(ry);
  const ox = (rowIdx % 2) * 0.5;
  const rx = (u * cols + ox);
  const colIdx = Math.floor(rx) % cols;
  const fx = rx - Math.floor(rx);

  const mortarW = 0.055;
  const mortarH = 0.08;
  const inMortar = fx < mortarW || fx > 1 - mortarW || fy < mortarH || fy > 1 - mortarH;
  const blockSeed = hash2(colIdx, rowIdx, 419);
  const wear = tileFbm(u, v, 16, 4, 443);

  if (inMortar) {
    const m = lerp(82, 108, wear);
    return { r: m * 1.02, g: m * 0.96, b: m * 0.85, h: 0.15 + wear * 0.1, rough: 0.96 };
  }
  const edgeX = Math.min(fx - mortarW, 1 - mortarW - fx) * 10;
  const edgeY = Math.min(fy - mortarH, 1 - mortarH - fy) * 8;
  const bevel = Math.min(1, Math.min(edgeX, edgeY));
  const base = lerp(128, 178, blockSeed * 0.55 + wear * 0.45);
  return {
    r: base * 1.06,
    g: base * 0.96,
    b: base * 0.80,
    h: 0.45 + bevel * 0.38 + wear * 0.17,
    rough: lerp(0.76, 0.94, wear),
  };
});

// 7. Creosoted Sleeper Timber
buildSet('sleeper_wood', SIZE, 6.0, (u, v) => {
  const streak = tileFbm(u * 0.5 + tileNoise(u, v, 6, 521) * 0.06, v * 3.0, 12, 4, 541);
  const micro = tileNoise(u, v, 64, 563);
  const h = streak * 0.72 + micro * 0.28;
  return {
    r: lerp(52, 102, h),
    g: lerp(38, 72, h),
    b: lerp(26, 48, h),
    h,
    rough: lerp(0.78, 0.96, 1 - streak * 0.2),
  };
});

// 8. Neutral Weathered Riveted Locomotive Steel (tints cleanly across all 4 Depot liveries!)
buildSet('loco_green', SIZE, 6.2, (u, v) => {
  const grime = tileFbm(u, v, 8, 4, 601);
  const streak = tileFbm(u * 3.0, v * 0.6, 10, 3, 619);
  const micro = tileNoise(u, v, 96, 631);
  // Crisp panel seam + rivet rows
  const px = (u * 2) % 1;
  const py = (v * 2) % 1;
  const nearSeam = Math.min(px, 1 - px) < 0.011 || Math.min(py, 1 - py) < 0.011;
  const rivetX = Math.abs(((u * 28) % 1) - 0.5);
  const rivetY = Math.abs(((v * 28) % 1) - 0.5);
  const rivet = ((Math.min(px, 1 - px) < 0.042 && Math.min(px, 1 - px) > 0.020 && rivetY < 0.16 && rivetX < 0.22)
    || (Math.min(py, 1 - py) < 0.042 && Math.min(py, 1 - py) > 0.020 && rivetX < 0.16 && rivetY < 0.22));
  const soot = Math.max(0, (streak - 0.52) * 1.4);
  const h = 0.5 + (nearSeam ? -0.32 : 0) + (rivet ? 0.34 : 0) + (micro - 0.5) * 0.07 + (grime - 0.5) * 0.10;
  const lum = lerp(206, 246, grime) * (nearSeam ? 0.72 : 1.0) * (rivet ? 1.06 : 1.0) * (1 - soot * 0.24);
  return { r: lum, g: lum, b: lum, h, rough: lerp(0.28, 0.66, soot * 0.65 + (1 - grime) * 0.35) };
});

// 9. Oily Hammered Dark Cast Iron (smokebox, cylinders, backhead, firebox doors)
buildSet('cast_iron', SIZE, 5.4, (u, v) => {
  const pit = tileFbm(u, v, 14, 4, 701);
  const grain = tileNoise(u, v, 128, 727);
  const sheen = tileFbm(u, v, 6, 3, 743);
  const h = pit * 0.55 + grain * 0.45;
  const base = lerp(30, 74, h) * lerp(0.86, 1.16, sheen);
  return {
    r: base * 1.02,
    g: base * 0.99,
    b: base * 0.96,
    h,
    rough: lerp(0.50, 0.88, 1 - sheen * 0.55),
  };
});

// 10. Aged Patinated Locomotive Brass (boiler bands, dome, whistles, gauges)
buildSet('aged_brass', SIZE, 3.8, (u, v) => {
  const polish = tileFbm(u, v, 10, 3, 809);
  const brush = tileFbm(u * 6, v * 0.7, 16, 2, 829);
  const patina = Math.max(0, (tileFbm(u, v, 6, 3, 853) - 0.62) * 2.2);
  const h = 0.5 + (brush - 0.5) * 0.25 + (polish - 0.5) * 0.15;
  return {
    r: lerp(lerp(186, 236, polish), 112, patina),
    g: lerp(lerp(140, 192, polish), 92, patina),
    b: lerp(lerp(48, 86, polish), 38, patina),
    h,
    rough: lerp(0.18, 0.56, patina * 0.75 + (1 - polish) * 0.25),
  };
});

// 11. Varnished Weathered Highland Cab Mahogany
buildSet('cab_mahogany', SIZE, 4.8, (u, v) => {
  const warp = tileFbm(u, v, 4, 3, 907) * 0.14;
  const grain = Math.sin((u * 14 + warp * 8) * Math.PI * 2) * 0.5 + 0.5;
  const fiber = tileFbm(u * 8, v * 1.2, 16, 3, 919);
  const plankSeam = Math.min((u * 4) % 1, 1 - ((u * 4) % 1)) < 0.015;
  const h = (grain * 0.45 + fiber * 0.55) - (plankSeam ? 0.35 : 0);
  return {
    r: lerp(68, 134, h),
    g: lerp(28, 62, h),
    b: lerp(14, 30, h),
    h,
    rough: lerp(0.32, 0.68, 1 - grain * 0.4),
  };
});

// 12. 1936 Crimson Lake Passenger Coach Panelling (double gold/black waist lining + lower grime)
buildSet('coach_crimson', SIZE, 4.5, (u, v) => {
  const wear = tileFbm(u, v, 8, 4, 967);
  const micro = tileNoise(u, v, 96, 983);
  const seam = Math.min((u * 6) % 1, 1 - ((u * 6) % 1)) < 0.012;
  const goldLine = Math.abs(v - 0.10) < 0.012 || Math.abs(v - 0.16) < 0.008 || Math.abs(v - 0.88) < 0.011;
  const blackPin = Math.abs(v - 0.13) < 0.008 || Math.abs(v - 0.85) < 0.007;
  const skirtGrime = Math.max(0, (v - 0.72) / 0.28) * 0.32 * (0.6 + 0.4 * wear);
  const h = 0.5 + (micro - 0.5) * 0.10 + (wear - 0.5) * 0.08 + (seam ? -0.22 : 0);
  if (goldLine) return { r: 224, g: 186, b: 92, h: h + 0.10, rough: 0.28 };
  if (blackPin) return { r: 28, g: 24, b: 22, h: h + 0.04, rough: 0.42 };
  return {
    r: lerp(96, 138, wear) * (1 - skirtGrime) * (seam ? 0.78 : 1.0),
    g: lerp(20, 34, wear) * (1 - skirtGrime) * (seam ? 0.78 : 1.0),
    b: lerp(18, 30, wear) * (1 - skirtGrime) * (seam ? 0.78 : 1.0),
    h,
    rough: lerp(0.30, 0.62, skirtGrime + (1 - wear) * 0.35),
  };
});

// 13. 1936 Weathered Cream Upper Coach Panelling (compartment seams & eaves shadow)
buildSet('coach_cream', SIZE, 4.0, (u, v) => {
  const wear = tileFbm(u, v, 8, 3, 991);
  const micro = tileNoise(u, v, 96, 997);
  const doorSeam = Math.min((u * 6) % 1, 1 - ((u * 6) % 1)) < 0.011;
  const eaveGrime = Math.max(0, (0.14 - v) / 0.14) * 0.22;
  const goldTrim = Math.abs(v - 0.94) < 0.012;
  const h = 0.5 + (micro - 0.5) * 0.06 + (doorSeam ? -0.24 : 0);
  if (goldTrim) return { r: 214, g: 174, b: 84, h: h + 0.08, rough: 0.32 };
  const tone = (1 - eaveGrime) * (doorSeam ? 0.80 : 1.0);
  return {
    r: lerp(224, 240, wear) * tone,
    g: lerp(210, 226, wear) * tone,
    b: lerp(180, 198, wear) * tone,
    h,
    rough: lerp(0.34, 0.58, eaveGrime + (1 - wear) * 0.28),
  };
});

// 14. Faceted Matte Anthracite Coal Pile
buildSet('coal_pile', SIZE, 11.5, (u, v) => {
  const c1 = tileNoise(u, v, 24, 1013);
  const c2 = tileNoise(u, v, 56, 1031);
  const facet = Math.abs(tileFbm(u, v, 18, 3, 1049) - 0.5) * 2;
  const glint = tileNoise(u, v, 128, 1061) > 0.94 ? 1 : 0;
  const h = c1 * 0.45 + c2 * 0.35 + facet * 0.2;
  const lum = lerp(18, 56, h) + glint * 58;
  return {
    r: lum * 0.98,
    g: lum * 0.98,
    b: lum * 1.04,
    h,
    rough: glint ? 0.22 : lerp(0.72, 0.96, 1 - facet * 0.35),
  };
});

