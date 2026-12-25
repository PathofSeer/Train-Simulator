/**
 * Deterministic Hybrid Steam Audio Asset Generator (Zero External Deps)
 * Writes compact, seamless 16-bit PCM WAV loops & one-shots into public/assets/audio/
 * for guaranteed offline availability and CC0/Public Domain provenance.
 */
import fs from 'node:fs';
import path from 'node:path';

const OUT_DIR = path.resolve('public/assets/audio');
fs.mkdirSync(OUT_DIR, { recursive: true });

const SR = 22050;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function writeWav(filename, samples, sampleRate = SR) {
  const n = samples.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); // PCM chunk
  buf.writeUInt16LE(1, 20);  // PCM format
  buf.writeUInt16LE(1, 22);  // Mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 2, 40);

  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(samples[i]));
  const norm = peak > 1e-4 ? 0.92 / peak : 1;
  for (let i = 0; i < n; i++) {
    const v = Math.max(-1, Math.min(1, samples[i] * norm));
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  const full = path.join(OUT_DIR, filename);
  fs.writeFileSync(full, buf);
  console.log(`Generated ${filename}: ${(buf.length / 1024).toFixed(1)} KB (${(n / sampleRate).toFixed(2)}s)`);
}

function crossfadeLoop(samples, fadeSamples = 2200) {
  const n = samples.length;
  for (let i = 0; i < fadeSamples; i++) {
    const t = i / fadeSamples;
    const a = samples[i];
    const b = samples[n - fadeSamples + i];
    samples[i] = b * (1 - t) + a * t;
  }
  return samples.subarray(0, n - fadeSamples);
}

// 1. steam_chuff.wav — Punchy 4-6-0 cylinder exhaust bark (low thump + breathy blast)
{
  const rng = mulberry32(193601);
  const len = Math.floor(SR * 0.52);
  const s = new Float32Array(len);
  let lp = 0;
  let lp2 = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const env = Math.min(1, t / 0.018) * Math.exp(-t * 7.4);
    const bodyEnv = Math.exp(-t * 16.5);
    const n = rng() * 2 - 1;
    // Dual-pole filtered steam texture
    lp += (n - lp) * 0.24;
    lp2 += (lp - lp2) * 0.16;
    const blast = (n * 0.35 + lp * 0.85) * env;
    const thump = Math.sin(2 * Math.PI * (52 + 48 * Math.exp(-t * 24)) * t) * bodyEnv * 0.65;
    s[i] = blast * 0.85 + thump + lp2 * env * 0.45;
  }
  writeWav('steam_chuff.wav', s);
}

// 2. firebox_loop.wav — Warm roaring draft bed + glowing coal crackles
{
  const rng = mulberry32(193602);
  const rawLen = Math.floor(SR * 3.4);
  const s = new Float32Array(rawLen);
  let brown = 0;
  let lp = 0;
  for (let i = 0; i < rawLen; i++) {
    const n = rng() * 2 - 1;
    brown = (brown + 0.025 * n) / 1.025;
    lp += (n - lp) * 0.08;
    let crackle = 0;
    if (rng() > 0.9991) {
      crackle = (rng() * 2 - 1) * (0.4 + rng() * 0.5);
    }
    s[i] = brown * 1.9 + lp * 0.35 + crackle * 0.85;
  }
  // Softly extend crackle tails
  for (let i = 1; i < rawLen; i++) {
    if (Math.abs(s[i - 1]) > 0.45) s[i] += s[i - 1] * 0.32;
  }
  writeWav('firebox_loop.wav', crossfadeLoop(s, Math.floor(SR * 0.4)));
}

// 3. wind_highland_loop.wav — Swirling Highland moor & viaduct wind gusts
{
  const rng = mulberry32(193603);
  const rawLen = Math.floor(SR * 4.0);
  const s = new Float32Array(rawLen);
  let lp = 0;
  let bp = 0;
  for (let i = 0; i < rawLen; i++) {
    const t = i / SR;
    const gust = 0.55 + 0.35 * Math.sin(t * 1.7) + 0.18 * Math.sin(t * 4.1 + 1.1);
    const n = rng() * 2 - 1;
    lp += (n - lp) * (0.04 + 0.03 * gust);
    bp += (lp - bp) * 0.02;
    s[i] = (lp - bp * 0.85) * gust;
  }
  writeWav('wind_highland_loop.wav', crossfadeLoop(s, Math.floor(SR * 0.5)));
}

// 4. rail_clack.wav — Steel wheel hitting 60-ft rail joint + sleeper thud
{
  const rng = mulberry32(193604);
  const len = Math.floor(SR * 0.24);
  const s = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const click = (rng() * 2 - 1) * Math.exp(-t * 120) * 0.9;
    const ring = (Math.sin(2 * Math.PI * 1380 * t) * 0.4 + Math.sin(2 * Math.PI * 2460 * t) * 0.25) * Math.exp(-t * 42);
    const sleeper = Math.sin(2 * Math.PI * (88 + 45 * Math.exp(-t * 40)) * t) * Math.exp(-t * 28) * 0.85;
    s[i] = click + ring * 0.55 + sleeper;
  }
  writeWav('rail_clack.wav', s);
}

// 5. shovel_coal.wav — Metallic scoop scrape + clattering anthracite drop
{
  const rng = mulberry32(193605);
  const len = Math.floor(SR * 0.82);
  const s = new Float32Array(len);
  let hp = 0;
  let prev = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const n = rng() * 2 - 1;
    hp = n - prev * 0.85;
    prev = n;
    // Initial scrape (0..0.32s)
    const scrapeEnv = t < 0.36 ? Math.sin((t / 0.36) * Math.PI) : 0;
    const scrape = (hp * 0.45 + Math.sin(2 * Math.PI * 760 * t) * 0.08) * scrapeEnv;
    // Clatter drops (0.34..0.78s)
    let drop = 0;
    for (const dt0 of [0.36, 0.42, 0.49, 0.56, 0.64, 0.71]) {
      const u = t - dt0;
      if (u >= 0 && u < 0.14) {
        drop += (n * 0.4 + Math.sin(2 * Math.PI * (240 + dt0 * 320) * u) * 0.25) * Math.exp(-u * 48);
      }
    }
    s[i] = scrape + drop * 0.75;
  }
  writeWav('shovel_coal.wav', s);
}

// 6. lever_clank.wav — Oiled brass/cast-iron cab quadrant detent click
{
  const rng = mulberry32(193606);
  const len = Math.floor(SR * 0.14);
  const s = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const snap = (rng() * 2 - 1) * Math.exp(-t * 160) * 0.65;
    const brass = (Math.sin(2 * Math.PI * 520 * t) * 0.55 + Math.sin(2 * Math.PI * 1190 * t) * 0.32) * Math.exp(-t * 58);
    const body = Math.sin(2 * Math.PI * 145 * t) * Math.exp(-t * 45) * 0.5;
    s[i] = snap + brass * 0.6 + body;
  }
  writeWav('lever_clank.wav', s);
}
