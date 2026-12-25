import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRoute } from '../src/world/routeData';
import { sampleTerrainHeight } from '../src/world/terrainMath';

test('every route sample has |grade| <= 3.5%', () => {
  const route = buildRoute();
  let worst = 0;
  let worstS = 0;
  for (const smp of route.samples) {
    const absG = Math.abs(smp.grade);
    if (absG > worst) {
      worst = absG;
      worstS = smp.s;
    }
    assert.ok(
      absG <= 0.035,
      `sample at s=${smp.s.toFixed(1)} (${smp.biome}) exceeds 3.5% grade: ${(smp.grade * 100).toFixed(2)}%`,
    );
  }
  assert.ok(worst <= 0.035, `max |grade| ${(worst * 100).toFixed(2)}% at s=${worstS.toFixed(0)}`);
});

test('every station platform sample has |grade| <= 0.5% and Kestrel Falls sits near 76 m', () => {
  const route = buildRoute();
  for (const st of route.stations) {
    const half = st.platformLen * 0.5;
    for (let ds = -half; ds <= half; ds += 1) {
      const smp = route.sampleAtS(st.s + ds);
      assert.ok(
        Math.abs(smp.grade) <= 0.005,
        `${st.name} at ds=${ds}m exceeds 0.5% grade: ${(smp.grade * 100).toFixed(2)}%`,
      );
    }
  }
  const kestrel = route.stations.find((s) => s.id === 'kestrel_falls')!;
  const kPos = route.sampleAtS(kestrel.s).pos;
  assert.ok(
    kPos.y >= 74 && kPos.y <= 78,
    `expected Kestrel Falls around 76 m, got ${kPos.y.toFixed(2)} m`,
  );
});

test('spiral tunnel geometry and elevations remain unchanged', () => {
  const route = buildRoute();
  const { sStart, sEnd } = route.tunnel;
  const tunnelLen = sEnd - sStart;
  assert.ok(tunnelLen > 1450 && tunnelLen < 1700, `unexpected tunnel length ${tunnelLen}`);

  const lowerY = route.sampleAtS(sStart).pos.y;
  const upperY = route.sampleAtS(sEnd).pos.y;
  assert.ok(Math.abs(lowerY - 96) < 2.5, `expected lower portal ~96 m, got ${lowerY.toFixed(2)} m`);
  assert.ok(Math.abs(upperY - 130) < 2.5, `expected upper portal ~130 m, got ${upperY.toFixed(2)} m`);

  let maxSpiralG = 0;
  for (const smp of route.samples) {
    if (smp.inTunnel && Math.abs(smp.grade) > maxSpiralG) maxSpiralG = Math.abs(smp.grade);
  }
  assert.ok(maxSpiralG > 0.024 && maxSpiralG <= 0.028, `unexpected spiral max grade ${(maxSpiralG * 100).toFixed(2)}%`);
});

test('no non-tunnel route sample is buried or floating above terrain', () => {
  const route = buildRoute();
  for (const smp of route.samples) {
    if (smp.inTunnel) continue;
    const h = sampleTerrainHeight(route, smp.pos.x, smp.pos.z);
    // Track must always sit cleanly above terrain (zero buried track)
    assert.ok(
      h <= smp.pos.y - 0.5,
      `buried track at s=${smp.s.toFixed(0)} (${smp.biome}): terrain=${h.toFixed(2)} track=${smp.pos.y.toFixed(2)}`,
    );
    // On solid non-bridge track, terrain must support the trackbed closely (no floating track)
    const nearBridge = route.viaducts.some((v) => smp.s >= v.sStart - 45 && smp.s <= v.sEnd + 45);
    if (!nearBridge && !smp.onBridge && smp.bridgeDepth < 0.25) {
      assert.ok(
        h >= smp.pos.y - 1.5,
        `floating track at s=${smp.s.toFixed(0)} (${smp.biome}): terrain=${h.toFixed(2)} track=${smp.pos.y.toFixed(2)}`,
      );
    }
  }
});
