import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { buildRoute, LOCH_CENTER, SEA_CENTER } from '../src/world/routeData';
import {
  computeHeightFogFactor,
  computeShadowFrustumFade,
  computeWaterShoreline,
} from '../src/world/terrainMath';
import {
  GROUND_COVER_MIN_DIST_M,
  GROUND_COVER_MAX_DIST_M,
  isGroundCoverAllowed,
} from '../src/world/vegetation';

test('computeHeightFogFactor pools mist in lochs/gorges, clears peaks, and suppresses inside tunnel', () => {
  const peak = computeHeightFogFactor(180, 400, 16, 0.028, 0.78);
  const loch = computeHeightFogFactor(8, 400, 16, 0.028, 0.78);
  const gorge = computeHeightFogFactor(16, 400, 16, 0.028, 0.78);
  const tunnel = computeHeightFogFactor(16, 400, 16, 0.028, 0);

  assert.ok(peak < 0.03, `Expected peak height fog < 0.03, got ${peak}`);
  assert.ok(loch > 0.30, `Expected loch height fog > 0.30, got ${loch}`);
  assert.ok(gorge > 0.30, `Expected gorge height fog > 0.30, got ${gorge}`);
  assert.equal(tunnel, 0, 'Expected tunnel height fog to be suppressed to 0');
});

test('computeWaterShoreline fades shore alpha to 0, foams shallow band, and drops foam in deep water', () => {
  const dry = computeWaterShoreline(0);
  const neg = computeWaterShoreline(-1.2);
  assert.equal(dry.alpha, 0);
  assert.equal(dry.foam, 0);
  assert.equal(neg.alpha, 0);
  assert.equal(neg.foam, 0);

  for (const d of [0.25, 0.5, 0.72]) {
    const s = computeWaterShoreline(d, 0.4);
    assert.ok(s.alpha > 0, `depth=${d}: expected positive alpha, got ${s.alpha}`);
    assert.ok(s.foam > 0, `depth=${d}: expected positive shoreline foam, got ${s.foam}`);
  }

  const deep = computeWaterShoreline(6.0, 0.4);
  assert.equal(deep.foam, 0, `Expected zero shoreline foam at depth 6.0 m, got ${deep.foam}`);
  assert.equal(deep.depthFactor, 1, `Expected full depth absorption at depth 6.0 m, got ${deep.depthFactor}`);
});

test('computeShadowFrustumFade returns 1.0 in center, 0.0 at outer border, and smoothly ramps at edges', () => {
  assert.equal(computeShadowFrustumFade(0.5, 0.5, 0.5), 1.0);
  assert.equal(computeShadowFrustumFade(0.01, 0.5, 0.5), 0.0);
  assert.equal(computeShadowFrustumFade(0.99, 0.5, 0.5), 0.0);
  assert.equal(computeShadowFrustumFade(0.5, 0.015, 0.5), 0.0);
  assert.equal(computeShadowFrustumFade(0.5, 0.985, 0.5), 0.0);
  assert.equal(computeShadowFrustumFade(0.5, 0.5, -0.05), 0.0);
  assert.equal(computeShadowFrustumFade(0.5, 0.5, 1.05), 0.0);

  const ramp = computeShadowFrustumFade(0.04, 0.5, 0.5);
  assert.ok(ramp > 0 && ramp < 1, `Expected smooth ramp value between 0 and 1, got ${ramp}`);
});

test('isGroundCoverAllowed rejects tunnels, viaducts, station platforms, water basins, and steep slopes', () => {
  const route = buildRoute();

  // Tunnel interior & portal mouth
  const midTun = route.sampleAtS((route.tunnel.sStart + route.tunnel.sEnd) * 0.5);
  assert.equal(
    isGroundCoverAllowed(route, midTun.pos.x + midTun.flatRight.x * 8, midTun.pos.z + midTun.flatRight.z * 8).ok,
    false,
    'Ground cover must not spawn inside Spiral Tunnel',
  );
  const p0 = route.sampleAtS(route.tunnel.lowerPortalS);
  assert.equal(
    isGroundCoverAllowed(route, p0.pos.x + p0.flatRight.x * 8, p0.pos.z + p0.flatRight.z * 8).ok,
    false,
    'Ground cover must not spawn right at tunnel portal',
  );

  // Viaduct decks
  for (const v of route.viaducts) {
    const midV = route.sampleAtS((v.sStart + v.sEnd) * 0.5);
    assert.equal(
      isGroundCoverAllowed(route, midV.pos.x + midV.flatRight.x * 8, midV.pos.z + midV.flatRight.z * 8).ok,
      false,
      `Ground cover must not spawn on viaduct ${v.name}`,
    );
  }

  // All 5 station platforms
  for (const st of route.stations) {
    const sp = route.sampleAtS(st.s);
    assert.equal(
      isGroundCoverAllowed(route, sp.pos.x + sp.flatRight.x * 8, sp.pos.z + sp.flatRight.z * 8).ok,
      false,
      `Ground cover must not spawn at station ${st.id}`,
    );
  }

  // Water basins & steep slope rejection
  assert.equal(isGroundCoverAllowed(route, LOCH_CENTER.x, LOCH_CENTER.y, 4.0, 0.05).ok, false);
  assert.equal(isGroundCoverAllowed(route, SEA_CENTER.x, SEA_CENTER.y, 1.0, 0.05).ok, false);

  // Verify open embankment shoulder accepts valid placements & rejects steep slope override
  let accepted = 0;
  for (let s = 2200; s < 3500; s += 80) {
    const sp = route.sampleAtS(s);
    if (sp.inTunnel || sp.onBridge || sp.isStation) continue;
    const tx = sp.pos.x + sp.flatRight.x * 9.0;
    const tz = sp.pos.z + sp.flatRight.z * 9.0;
    const chk = isGroundCoverAllowed(route, tx, tz);
    if (chk.ok) {
      accepted++;
      assert.equal(
        isGroundCoverAllowed(route, tx, tz, chk.y, 0.85).ok,
        false,
        'Ground cover must reject steep slope > 0.65',
      );
      assert.equal(
        isGroundCoverAllowed(route, sp.pos.x + sp.flatRight.x * (GROUND_COVER_MIN_DIST_M - 1.2), sp.pos.z + sp.flatRight.z * (GROUND_COVER_MIN_DIST_M - 1.2)).ok,
        false,
        'Ground cover must clear track ballast center',
      );
      assert.equal(
        isGroundCoverAllowed(route, sp.pos.x + sp.flatRight.x * (GROUND_COVER_MAX_DIST_M + 8.0), sp.pos.z + sp.flatRight.z * (GROUND_COVER_MAX_DIST_M + 8.0)).ok,
        false,
        'Ground cover must stay inside embankment shoulder max distance',
      );
    }
  }
  assert.ok(accepted >= 4, `Expected >= 4 valid embankment shoulder samples, got ${accepted}`);
});

test('generate-pbr-textures.mjs --preserve-custom keeps manifest & .keep files and writes valid grayscale PNGs', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'phase18-tex-'));
  try {
    const sentinelManifest = 'CUSTOM-CC0-ALBEDO-SENTINEL';
    const sentinelKeep = 'CUSTOM-CC0-NORMAL-SENTINEL';
    fs.writeFileSync(path.join(tmpDir, 'stone_masonry_albedo.png'), sentinelManifest);
    fs.writeFileSync(path.join(tmpDir, 'custom-manifest.json'), JSON.stringify(['stone_masonry_albedo.png']));
    fs.writeFileSync(path.join(tmpDir, 'stone_masonry_normal.png'), sentinelKeep);
    fs.writeFileSync(path.join(tmpDir, 'stone_masonry_normal.png.keep'), '');

    execFileSync(
      process.execPath,
      [
        path.resolve('scripts/generate-pbr-textures.mjs'),
        '--preserve-custom',
        `--out-dir=${tmpDir}`,
        '--only=stone_masonry',
      ],
      { cwd: process.cwd(), encoding: 'utf8' },
    );

    assert.equal(
      fs.readFileSync(path.join(tmpDir, 'stone_masonry_albedo.png'), 'utf8'),
      sentinelManifest,
      'custom-manifest.json file must be preserved untouched',
    );
    assert.equal(
      fs.readFileSync(path.join(tmpDir, 'stone_masonry_normal.png'), 'utf8'),
      sentinelKeep,
      '.keep sidecar file must be preserved untouched',
    );

    const roughBuf = fs.readFileSync(path.join(tmpDir, 'stone_masonry_roughness.png'));
    const sig = [137, 80, 78, 71, 13, 10, 26, 10];
    for (let i = 0; i < sig.length; i++) {
      assert.equal(roughBuf[i], sig[i], `PNG signature mismatch at byte ${i}`);
    }
    const readU32BE = (b: Uint8Array, off: number) =>
      ((b[off] << 24) | (b[off + 1] << 16) | (b[off + 2] << 8) | b[off + 3]) >>> 0;
    assert.equal(readU32BE(roughBuf, 16), 512, 'Expected 512px PNG width');
    assert.equal(readU32BE(roughBuf, 20), 512, 'Expected 512px PNG height');
    assert.equal(roughBuf[25], 0, 'Expected 8-bit grayscale roughness PNG (colorType 0)');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
