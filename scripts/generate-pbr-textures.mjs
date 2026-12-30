/**
 * Deterministic Seamless PBR Texture Generator (Zero External Deps)
 * Outputs verified local 512x512 RGB/Grayscale PNGs (albedo, normal, roughness)
 * directly into public/assets/textures/ with true periodic tiling, domain warping,
 * multi-scale micro-grain, and crevice ambient occlusion.
 *
 * CLI flags:
 *   --preserve-custom    Skip files listed in custom-manifest.json or with a <file>.keep sidecar
 *   --out-dir=<path>     Override output directory (default: public/assets/textures)
 *   --only=<a,b,...>     Generate only the named material sets
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const argv = process.argv.slice(2);
const preserveCustom = argv.includes('--preserve-custom');
const outDirArg = argv.find((a) => a.startsWith('--out-dir='));
const onlyArg = argv.find((a) => a.startsWith('--only='));
const OUT_DIR = path.resolve(outDirArg ? outDirArg.slice('--out-dir='.length) : 'public/assets/textures');
const ONLY_SET = onlyArg
  ? new Set(onlyArg.slice('--only='.length).split(',').map((s) => s.trim()).filter(Boolean))
  : null;

fs.mkdirSync(OUT_DIR, { recursive: true });

// Load optional custom override manifest (array, { files: [...] }, or { preserve: [...] })
const preserveManifest = new Set();
if (preserveCustom) {
  const manifestPath = path.join(OUT_DIR, 'custom-manifest.json');
  if (fs.existsSync(manifestPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.files)
          ? parsed.files
          : Array.isArray(parsed?.preserve)
            ? parsed.preserve
            : [];
      for (const item of list) {
        if (typeof item === 'string' && item.trim()) preserveManifest.add(item.trim());
      }
    } catch (err) {
      console.warn(`Warning: could not parse ${manifestPath}: ${err.message}`);
    }
  }
}

function shouldPreserve(filename) {
  if (!preserveCustom) return false;
  const full = path.join(OUT_DIR, filename);
  if (!fs.existsSync(full)) return false;
  return preserveManifest.has(filename) || fs.existsSync(`${full}.keep`);
}

// ---- Minimal pure-Node PNG encoder (RGB 8-bit & Grayscale 8-bit) ----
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
  if (shouldPreserve(filename)) {
    console.log(`Preserved custom ${filename}`);
    return -1;
  }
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
  fs.writeFileSync(path.join(OUT_DIR, filename), png);
  return png.length;
}
function saveGrayPNG(filename, size, gray) {
  if (shouldPreserve(filename)) {
    console.log(`Preserved custom ${filename}`);
    return -1;
  }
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
  fs.writeFileSync(path.join(OUT_DIR, filename), png);
  return png.length;
}

// ---- Periodic tileable noise, domain warping & micro-grain helpers ----
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const clamp255 = (x) => Math.max(0, Math.min(255, Math.round(x)));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const wrap01 = (x) => ((x % 1) + 1) % 1;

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
function warpUV(u, v, freq, amp, seed) {
  const du = (tileFbm(u, v, freq, 3, seed) - 0.5) * amp;
  const dv = (tileFbm(u + 0.37, v + 0.71, freq, 3, seed + 101) - 0.5) * amp;
  return [wrap01(u + du), wrap01(v + dv)];
}
function highFreqGrain(u, v, seed) {
  return tileNoise(u, v, 128, seed) * 0.58 + tileNoise(u, v, 256, seed + 47) * 0.42;
}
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
  return { edge: Math.min(1, (f2 - f1) * 1.45), id: cellId, dist: Math.min(1, f1) };
}

function buildSet(name, size, strength, sampleFn, outputs = { normal: true, roughness: true }) {
  if (ONLY_SET && !ONLY_SET.has(name)) return;
  const writeNormal = outputs.normal !== false;
  const writeRough = outputs.roughness !== false;
  const albedoName = `${name}_albedo.png`;
  const normalName = `${name}_normal.png`;
  const roughName = `${name}_roughness.png`;

  const needAlbedo = !shouldPreserve(albedoName);
  const needNormal = writeNormal && !shouldPreserve(normalName);
  const needRough = writeRough && !shouldPreserve(roughName);

  if (!needAlbedo && !needNormal && !needRough) {
    console.log(`Preserved custom ${name} (all maps)`);
    return;
  }

  const albedo = needAlbedo ? Buffer.alloc(size * size * 3) : null;
  const rough = needRough ? Buffer.alloc(size * size) : null;
  const height = needNormal ? new Float32Array(size * size) : null;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const s = sampleFn(u, v);
      const pIdx = y * size + x;
      const i = pIdx * 3;
      if (albedo) {
        albedo[i] = clamp255(s.r);
        albedo[i + 1] = clamp255(s.g);
        albedo[i + 2] = clamp255(s.b);
      }
      if (rough) rough[pIdx] = clamp255(s.rough * 255);
      if (height) height[pIdx] = s.h;
    }
  }

  const aBytes = albedo ? savePNG(albedoName, size, albedo) : (shouldPreserve(albedoName) ? -1 : 0);
  if (!albedo && aBytes === -1) console.log(`Preserved custom ${albedoName}`);

  let nBytes = 0;
  if (needNormal && height) {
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
    nBytes = savePNG(normalName, size, normal);
  } else if (writeNormal && shouldPreserve(normalName)) {
    nBytes = -1;
    console.log(`Preserved custom ${normalName}`);
  }

  let rBytes = 0;
  if (needRough && rough) {
    rBytes = saveGrayPNG(roughName, size, rough);
  } else if (writeRough && shouldPreserve(roughName)) {
    rBytes = -1;
    console.log(`Preserved custom ${roughName}`);
  }

  const fmt = (b) => (b === -1 ? 'kept' : b ? `${(b / 1024).toFixed(1)}KB` : 'skip');
  console.log(`Generated ${name}: albedo=${fmt(aBytes)} normal=${fmt(nBytes)} rough=${fmt(rBytes)}`);
}

const SIZE = 512;

// 1. Highland Meadow Grass & Moss (albedo-only — preserves Phase 13 pruning)
buildSet('grass_meadow', SIZE, 4.2, (u, v) => {
  const [wu, wv] = warpUV(u, v, 6, 0.08, 13);
  const macro = tileFbm(wu, wv, 6, 4, 11);
  const clump = tileFbm(wu, wv, 24, 3, 29);
  const blade = highFreqGrain(u + (clump - 0.5) * 0.02, v + (macro - 0.5) * 0.02, 47);
  const mossPatch = smoothstep(0.55, 0.82, tileFbm(u, v, 10, 3, 61));
  const dryTip = smoothstep(0.62, 0.90, tileFbm(wu, wv, 18, 3, 67)) * blade;
  const ao = lerp(0.76, 1.04, clump * 0.65 + blade * 0.35);
  const h = macro * 0.30 + clump * 0.42 + blade * 0.28;
  let r = lerp(52, 108, macro * 0.55 + clump * 0.45) * ao;
  let g = lerp(74, 128, macro * 0.50 + clump * 0.50) * ao;
  let b = lerp(30, 56, macro * 0.60 + blade * 0.40) * ao;
  // Blend richer damp moss & crisp straw tips
  r = lerp(lerp(r, 44, mossPatch * 0.35), 144, dryTip * 0.28);
  g = lerp(lerp(g, 82, mossPatch * 0.35), 132, dryTip * 0.24);
  b = lerp(lerp(b, 32, mossPatch * 0.35), 62, dryTip * 0.20);
  return { r, g, b, h, rough: lerp(0.84, 0.98, 1 - blade * 0.35) };
}, { normal: false, roughness: false });

// 2. Peat Moor & Purple-Bronze Heather (albedo-only — preserves Phase 13 pruning)
buildSet('peat_moor', SIZE, 5.5, (u, v) => {
  const [wu, wv] = warpUV(u, v, 8, 0.09, 73);
  const n1 = tileFbm(wu, wv, 8, 4, 71);
  const n2 = tileFbm(wu, wv, 28, 3, 89);
  const twig = highFreqGrain(u, v, 97);
  const heatherPatch = smoothstep(0.42, 0.72, n1);
  const dampCrevice = smoothstep(0.32, 0.08, n2);
  const ao = lerp(1.0, 0.66, dampCrevice);
  const peatR = lerp(50, 88, n2 * 0.6 + twig * 0.4);
  const peatG = lerp(38, 64, n2 * 0.6 + twig * 0.4);
  const peatB = lerp(26, 42, n2 * 0.6 + twig * 0.4);
  const hR = lerp(94, 140, n2 * 0.55 + twig * 0.45);
  const hG = lerp(58, 86, n2 * 0.55 + twig * 0.45);
  const hB = lerp(76, 118, n2 * 0.55 + twig * 0.45);
  return {
    r: lerp(peatR, hR, heatherPatch) * ao,
    g: lerp(peatG, hG, heatherPatch) * ao,
    b: lerp(peatB, hB, heatherPatch) * ao,
    h: n1 * 0.40 + n2 * 0.38 + twig * 0.22,
    rough: lerp(0.88, 0.99, n2),
  };
}, { normal: false, roughness: false });

// 3. Weathered Scottish Granite Rock (albedo + normal — preserves Phase 13 pruning)
buildSet('granite_rock', SIZE, 10.5, (u, v) => {
  const [wu, wv] = warpUV(u, v, 6, 0.07, 137);
  const ridge = tileFbm(wu, wv, 6, 5, 131);
  const strata = tileFbm(wu, wv * 2.2, 12, 3, 149);
  const crack = Math.abs(tileFbm(wu, wv, 14, 3, 151) - 0.5) * 2.0;
  const crevice = 1.0 - smoothstep(0.0, 0.24, crack);
  const speck = highFreqGrain(u, v, 173);
  const mica = tileNoise(u, v, 256, 181) > 0.92 ? 1 : 0;
  const lichen = smoothstep(0.68, 0.88, tileFbm(u, v, 16, 3, 193)) * (1 - crevice);
  const ao = lerp(1.0, 0.56, crevice);
  const h = (ridge * 0.48 + strata * 0.24 + crack * 0.16 + speck * 0.12) * lerp(1.0, 0.55, crevice);
  const tone = lerp(70, 158, ridge * 0.52 + strata * 0.22 + speck * 0.26) * ao + mica * 28;
  return {
    r: lerp(tone * 1.03, 126, lichen * 0.28),
    g: lerp(tone * 0.99, 132, lichen * 0.28),
    b: lerp(tone * 0.94, 96, lichen * 0.28),
    h,
    rough: lerp(0.68, 0.96, 1 - speck * 0.3),
  };
}, { normal: true, roughness: false });

// 4. Wind-Rippled Alpine Snow (albedo-only — preserves Phase 13 pruning)
buildSet('snow_alpine', SIZE, 3.2, (u, v) => {
  const [wu, wv] = warpUV(u, v, 5, 0.08, 213);
  const drift = tileFbm(wu, wv, 5, 4, 211);
  const sastrugi = Math.sin((u * 10 + v * 5 + drift * 2.4) * Math.PI * 2) * 0.5 + 0.5;
  const iceGrain = highFreqGrain(u, v, 223);
  const glint = tileNoise(u, v, 256, 239) > 0.965 ? 1 : 0;
  const h = drift * 0.55 + sastrugi * 0.30 + iceGrain * 0.15;
  const lum = lerp(206, 246, h * 0.72 + iceGrain * 0.28) + glint * 10;
  return {
    r: Math.min(255, lum * 0.95),
    g: Math.min(255, lum * 0.985),
    b: Math.min(255, lum * 1.04),
    h,
    rough: lerp(0.55, 0.88, 1 - iceGrain * 0.4),
  };
}, { normal: false, roughness: false });

// 5. Fractured Double-Frequency Voronoi Crushed Granite Railway Ballast
buildSet('ballast', SIZE, 12.5, (u, v) => {
  const [wu, wv] = warpUV(u, v, 10, 0.014, 301);
  const c1 = tileWorley(wu, wv, 36, 307);
  const c2 = tileWorley(wu, wv, 64, 331);
  const micro = highFreqGrain(u, v, 359);
  const quartz = tileNoise(u, v, 256, 367) > 0.88 ? 1 : 0;
  const stain = tileFbm(u, v, 6, 3, 349);
  const bevel = Math.min(1, c1.edge * 2.2) * 0.62 + Math.min(1, c2.edge * 2.4) * 0.38;
  const voidAO = lerp(0.38, 1.05, smoothstep(0.02, 0.36, bevel));
  const h = bevel * 0.68 + c1.id * 0.14 + c2.id * 0.08 + micro * 0.10;
  const baseTone = lerp(70, 156, c1.id * 0.50 + c2.id * 0.26 + micro * 0.24) * voidAO * lerp(0.86, 1.06, stain);
  const hueShift = (c1.id - 0.5) * 26;

  // Feathered organic centerline oil/soot/rust stain along the track bed (u ~= 0.34..0.66)
  const stainWarp = (tileFbm(u * 1.5, v * 0.9, 6, 3, 373) - 0.5) * 0.09;
  const centerDist = Math.abs(u + stainWarp - 0.5);
  const centerMask = 1.0 - smoothstep(0.04, 0.21, centerDist);
  const oilVar = 0.58 + 0.42 * tileFbm(u * 2.2, v * 0.8, 8, 3, 379);
  const oil = centerMask * centerMask * oilVar * 0.50;
  const rust = centerMask * smoothstep(0.42, 0.72, tileFbm(u * 4, v * 1.5, 10, 3, 397)) * 0.58;

  const r = baseTone + hueShift + quartz * 18;
  const g = baseTone - 2 + quartz * 16;
  const b = baseTone - 7 - hueShift * 0.35 + quartz * 14;
  return {
    r: lerp(r * (1 - oil), 92, rust * 0.46),
    g: lerp(g * (1 - oil * 1.08), 54, rust * 0.46),
    b: lerp(b * (1 - oil * 1.15), 35, rust * 0.46),
    h,
    rough: lerp(lerp(0.74, 0.98, 1 - c2.id * 0.32), 0.56, oil * 0.65),
  };
});

// Precompute irregular coursed Scottish ashlar/rubble row layouts summing cleanly to periodic 1.0
const MASONRY_ROWS = 9;
const MASONRY_COURSES = Array.from({ length: MASONRY_ROWS }, (_, rowIdx) => {
  const count = 4 + (hash2(rowIdx, 3, 409) > 0.5 ? 1 : 0);
  const weights = Array.from({ length: count }, (_, i) => 0.65 + hash2(i, rowIdx, 419) * 0.85);
  const sum = weights.reduce((a, b) => a + b, 0);
  const edges = [0];
  let acc = 0;
  for (let i = 0; i < count; i++) {
    acc += weights[i] / sum;
    edges.push(acc);
  }
  edges[count] = 1.0;
  const offset = hash2(rowIdx, 11, 431);
  return { count, edges, offset };
});

// 6. Coursed Scottish Ashlar/Rubble Sandstone & Granite Masonry
buildSet('stone_masonry', SIZE, 11.5, (u, v) => {
  const [wu, wv] = warpUV(u, v, 10, 0.012, 439);
  const ry = wv * MASONRY_ROWS;
  const rowIdx = ((Math.floor(ry) % MASONRY_ROWS) + MASONRY_ROWS) % MASONRY_ROWS;
  const fy = ry - Math.floor(ry);
  const course = MASONRY_COURSES[rowIdx];

  const su = wrap01(wu + course.offset);
  let colIdx = 0;
  let u0 = 0;
  let u1 = 1;
  for (let i = 0; i < course.count; i++) {
    if (su >= course.edges[i] && su <= course.edges[i + 1]) {
      colIdx = i;
      u0 = course.edges[i];
      u1 = course.edges[i + 1];
      break;
    }
  }
  const spanU = Math.max(0.05, u1 - u0);
  const fx = (su - u0) / spanU;

  // Hand-dressed joint jitter
  const mortarY = 0.068;
  const mortarX = 0.016 / spanU;
  const distX = Math.min(fx, 1 - fx) - mortarX;
  const distY = Math.min(fy, 1 - fy) - mortarY;
  const inMortar = distX < 0 || distY < 0;

  const wear = tileFbm(u, v, 16, 4, 443);
  const chisel = highFreqGrain(u, v, 457);
  const mossNoise = tileFbm(u * 2.0, v * 0.7, 10, 4, 463);
  const drip = tileFbm(u * 5.0, v * 0.85, 8, 3, 479);
  const jointMoss = smoothstep(0.56, 0.80, mossNoise + (1 - fy) * 0.25 + (drip - 0.5) * 0.35);

  if (inMortar) {
    const m = lerp(64, 96, wear * 0.5 + chisel * 0.5);
    return {
      r: lerp(m * 1.01, 56, jointMoss * 0.45),
      g: lerp(m * 0.96, 72, jointMoss * 0.45),
      b: lerp(m * 0.86, 44, jointMoss * 0.45),
      h: 0.12 + chisel * 0.09,
      rough: 0.97,
    };
  }

  const edgeX = smoothstep(0, 0.11, distX * spanU * 4.5);
  const edgeY = smoothstep(0, 0.18, distY);
  const bevel = Math.min(edgeX, edgeY);
  const creviceAO = lerp(0.62, 1.02, bevel);
  const stoneSeed = hash2(colIdx, rowIdx, 487);
  const isWarm = hash2(colIdx, rowIdx, 491) > 0.36;
  const val = lerp(112, 174, stoneSeed * 0.52 + wear * 0.28 + chisel * 0.20) * creviceAO;

  // Alternate warm Highland sandstone with cool grey-granite blocks
  let r = val * (isWarm ? 1.07 : 0.94);
  let g = val * (isWarm ? 0.96 : 0.96);
  let b = val * (isWarm ? 0.80 : 0.99);

  // Subtle vertical damp moss & lichen streaks beneath joints
  const streak = smoothstep(0.60, 0.86, drip) * smoothstep(0.0, 0.45, 1 - fy) * 0.32;
  r = lerp(r, 64, Math.max(streak, jointMoss * 0.22));
  g = lerp(g, 78, Math.max(streak, jointMoss * 0.22));
  b = lerp(b, 48, Math.max(streak, jointMoss * 0.22));

  const pit = chisel < 0.16 ? -0.10 : 0;
  return {
    r, g, b,
    h: 0.42 + bevel * 0.38 + wear * 0.12 + chisel * 0.08 + pit,
    rough: lerp(0.74, 0.96, wear * 0.6 + jointMoss * 0.3 + (1 - bevel) * 0.2),
  };
});

// 7. Creosoted Sleeper Timber
buildSet('sleeper_wood', SIZE, 6.4, (u, v) => {
  const [wu, wv] = warpUV(u, v, 6, 0.04, 521);
  const streak = tileFbm(wu * 0.5, wv * 3.0, 12, 4, 541);
  const micro = highFreqGrain(u, v * 2.0, 563);
  const crack = smoothstep(0.10, 0.02, Math.abs(tileFbm(wu, wv * 2.5, 14, 3, 571) - 0.5));
  const ao = lerp(1.0, 0.62, crack);
  const h = (streak * 0.68 + micro * 0.32) * ao;
  return {
    r: lerp(46, 100, h) * ao,
    g: lerp(34, 70, h) * ao,
    b: lerp(22, 46, h) * ao,
    h,
    rough: lerp(0.76, 0.96, 1 - streak * 0.2 + crack * 0.15),
  };
});

// Helper: soft circular domed rivet height & dark halo grime AO
function sampleRivetField(u, v, panelCols, panelRows, rivetsPerEdge) {
  const px = (u * panelCols) % 1;
  const py = (v * panelRows) % 1;
  const edgeDistX = Math.min(px, 1 - px);
  const edgeDistY = Math.min(py, 1 - py);
  const seam = 1.0 - smoothstep(0.004, 0.015, Math.min(edgeDistX, edgeDistY));

  let dome = 0;
  let halo = 0;
  const checkLine = (dEdge, coordAlong) => {
    const offEdge = Math.abs(dEdge - 0.032) * rivetsPerEdge;
    const cellCoord = ((coordAlong * rivetsPerEdge) % 1) - 0.5;
    const r = Math.hypot(offEdge, cellCoord);
    const d = 1.0 - smoothstep(0.12, 0.26, r);
    const h = smoothstep(0.18, 0.36, r) * (1.0 - smoothstep(0.36, 0.56, r));
    dome = Math.max(dome, d * Math.sqrt(Math.max(0, 1 - (r / 0.28) * (r / 0.28))));
    halo = Math.max(halo, h);
  };
  if (edgeDistX < 0.065) checkLine(edgeDistX, v * panelRows);
  if (edgeDistY < 0.065) checkLine(edgeDistY, u * panelCols);
  return { seam, dome, halo };
}

// 8. Neutral Weathered Riveted Locomotive Steel (high-value tintable across all 4 Depot liveries!)
buildSet('loco_green', SIZE, 6.4, (u, v) => {
  const grime = tileFbm(u, v, 8, 4, 601);
  const streak = tileFbm(u * 4.0, v * 0.55, 10, 4, 619);
  const brush = tileNoise(u, v * 0.35, 128, 631) * 0.55 + tileNoise(u, v, 256, 643) * 0.45;
  const { seam, dome, halo } = sampleRivetField(u, v, 2, 2, 16);
  const soot = smoothstep(0.46, 0.84, streak) * (0.45 + 0.55 * (1 - v));
  const h = 0.5 - seam * 0.30 + dome * 0.38 + (brush - 0.5) * 0.05 + (grime - 0.5) * 0.08;
  const ao = (1 - seam * 0.32) * (1 - halo * 0.18);
  const lum = lerp(208, 248, grime * 0.65 + brush * 0.35) * ao * (1 + dome * 0.08) * (1 - soot * 0.22);
  return {
    r: lum, g: lum, b: lum,
    h,
    rough: lerp(0.24, 0.68, soot * 0.62 + halo * 0.22 + (1 - grime) * 0.25),
  };
});

// 9. Oily Hammered Dark Cast Iron (smokebox, cylinders, backhead, firebox doors)
buildSet('cast_iron', SIZE, 5.4, (u, v) => {
  const [wu, wv] = warpUV(u, v, 12, 0.02, 691);
  const pit = tileFbm(wu, wv, 14, 4, 701);
  const grain = highFreqGrain(u, v, 727);
  const sheen = tileFbm(u, v, 6, 3, 743);
  const h = pit * 0.52 + grain * 0.48;
  const base = lerp(28, 76, h) * lerp(0.84, 1.16, sheen);
  return {
    r: base * 1.02,
    g: base * 0.99,
    b: base * 0.96,
    h,
    rough: lerp(0.48, 0.88, 1 - sheen * 0.55),
  };
});

// 10. Aged Patinated Locomotive Brass (boiler bands, dome, whistles, gauges)
buildSet('aged_brass', SIZE, 3.8, (u, v) => {
  const polish = tileFbm(u, v, 10, 3, 809);
  const brush = tileFbm(u * 8, v * 0.6, 16, 2, 829) * 0.65 + tileNoise(u, v * 0.25, 256, 839) * 0.35;
  const patina = smoothstep(0.60, 0.88, tileFbm(u, v, 6, 3, 853));
  const h = 0.5 + (brush - 0.5) * 0.24 + (polish - 0.5) * 0.14;
  return {
    r: lerp(lerp(186, 238, polish), 110, patina),
    g: lerp(lerp(140, 194, polish), 90, patina),
    b: lerp(lerp(48, 86, polish), 36, patina),
    h,
    rough: lerp(0.16, 0.58, patina * 0.78 + (1 - polish) * 0.25),
  };
});

// 11. Varnished Weathered Highland Cab Mahogany (domain-warped pores & plank bevel AO)
buildSet('cab_mahogany', SIZE, 5.2, (u, v) => {
  const [wu, wv] = warpUV(u, v, 4, 0.055, 907);
  const ring = Math.sin((wu * 16 + tileFbm(wu, wv, 6, 3, 911) * 5.2) * Math.PI * 2) * 0.5 + 0.5;
  const fiber = tileFbm(wu * 10, wv * 1.1, 16, 3, 919);
  const pore = smoothstep(0.72, 0.94, tileNoise(wu * 4, wv * 0.7, 128, 929));
  const plankDist = Math.min((u * 4) % 1, 1 - ((u * 4) % 1));
  const bevel = smoothstep(0.008, 0.036, plankDist);
  const ao = lerp(0.56, 1.02, bevel) * (1 - pore * 0.28);
  const h = (ring * 0.38 + fiber * 0.48 - pore * 0.22) * lerp(0.65, 1.0, bevel);
  return {
    r: lerp(62, 138, clamp01(h)) * ao,
    g: lerp(24, 64, clamp01(h)) * ao,
    b: lerp(12, 30, clamp01(h)) * ao,
    h,
    rough: lerp(0.26, 0.64, pore * 0.55 + (1 - ring) * 0.32 + (1 - bevel) * 0.35),
  };
});

// 12. 1936 Crimson Lake Passenger Coach Panelling (brushed enamel, domed rivets, double gold/black waist lining)
buildSet('coach_crimson', SIZE, 4.8, (u, v) => {
  const wear = tileFbm(u, v, 8, 4, 967);
  const enamel = highFreqGrain(u, v, 983);
  const { seam, dome, halo } = sampleRivetField(u, v, 6, 1, 10);
  const streak = smoothstep(0.52, 0.86, tileFbm(u * 5.0, v * 0.6, 8, 3, 971)) * (1 - v) * 0.24;
  const goldLine = Math.abs(v - 0.10) < 0.012 || Math.abs(v - 0.16) < 0.008 || Math.abs(v - 0.88) < 0.011;
  const blackPin = Math.abs(v - 0.13) < 0.008 || Math.abs(v - 0.85) < 0.007;
  const skirtGrime = smoothstep(0.68, 1.0, v) * 0.34 * (0.6 + 0.4 * wear);
  const ao = (1 - seam * 0.28) * (1 - halo * 0.14);
  const h = 0.5 + (enamel - 0.5) * 0.06 + (wear - 0.5) * 0.07 - seam * 0.22 + dome * 0.18;
  if (goldLine) return { r: 226, g: 188, b: 92, h: h + 0.10, rough: 0.26 };
  if (blackPin) return { r: 28, g: 24, b: 22, h: h + 0.04, rough: 0.40 };
  const tone = ao * (1 - skirtGrime) * (1 - streak) * (1 + dome * 0.05);
  return {
    r: lerp(96, 140, wear * 0.72 + enamel * 0.28) * tone,
    g: lerp(20, 34, wear * 0.72 + enamel * 0.28) * tone,
    b: lerp(18, 30, wear * 0.72 + enamel * 0.28) * tone,
    h,
    rough: lerp(0.28, 0.64, skirtGrime + streak + (1 - wear) * 0.30),
  };
});

// 13. 1936 Weathered Cream Upper Coach Panelling (brushed lacquer, rain streaks, door seams & eaves AO)
buildSet('coach_cream', SIZE, 4.2, (u, v) => {
  const wear = tileFbm(u, v, 8, 3, 991);
  const enamel = highFreqGrain(u, v, 997);
  const doorDist = Math.min((u * 6) % 1, 1 - ((u * 6) % 1));
  const seam = 1.0 - smoothstep(0.005, 0.018, doorDist);
  const rainStreak = smoothstep(0.54, 0.88, tileFbm(u * 6.0, v * 0.7, 8, 3, 1009)) * smoothstep(0.55, 0.0, v) * 0.22;
  const eaveGrime = smoothstep(0.18, 0.0, v) * 0.26;
  const goldTrim = Math.abs(v - 0.94) < 0.012;
  const h = 0.5 + (enamel - 0.5) * 0.05 - seam * 0.24;
  if (goldTrim) return { r: 216, g: 176, b: 84, h: h + 0.08, rough: 0.30 };
  const tone = (1 - eaveGrime) * (1 - rainStreak) * (1 - seam * 0.24);
  return {
    r: lerp(222, 240, wear * 0.68 + enamel * 0.32) * tone,
    g: lerp(208, 226, wear * 0.68 + enamel * 0.32) * tone,
    b: lerp(176, 198, wear * 0.68 + enamel * 0.32) * tone,
    h,
    rough: lerp(0.30, 0.60, eaveGrime + rainStreak + (1 - wear) * 0.24),
  };
});

// 14. Faceted Matte Anthracite Coal Pile
buildSet('coal_pile', SIZE, 12.0, (u, v) => {
  const c1 = tileWorley(u, v, 24, 1013);
  const c2 = tileNoise(u, v, 56, 1031);
  const facet = Math.abs(tileFbm(u, v, 18, 3, 1049) - 0.5) * 2;
  const micro = highFreqGrain(u, v, 1051);
  const glint = tileNoise(u, v, 256, 1061) > 0.94 ? 1 : 0;
  const h = c1.edge * 0.42 + c2 * 0.32 + facet * 0.16 + micro * 0.10;
  const ao = lerp(0.55, 1.05, smoothstep(0.05, 0.35, c1.edge));
  const lum = lerp(16, 56, h) * ao + glint * 60;
  return {
    r: lum * 0.98,
    g: lum * 0.98,
    b: lum * 1.05,
    h,
    rough: glint ? 0.20 : lerp(0.70, 0.96, 1 - facet * 0.35),
  };
});
