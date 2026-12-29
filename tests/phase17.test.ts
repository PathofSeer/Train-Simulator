import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  CAREER_RUNS,
  CAREER_V2_KEY,
  LEGACY_CAREER_KEY,
  LEGACY_OPS_KEY,
  LEGACY_PROMPTS_KEY,
  MAX_LOG_ENTRIES,
  loadCareerSave,
  sanitizeCareerSave,
} from '../src/career/runs';
import { escapeHtml } from '../src/core/html';
import { GameSession } from '../src/app/session';
import { computeLevelRewards, scoreLevelRun } from '../src/game/scoring';
import { LevelRunner } from '../src/game/runner';
import { SPIRAL_ASCENT } from '../src/game/levels/spiralAscent';
import { SUMMIT_DESCENT } from '../src/game/levels/summitDescent';
import { GLENMORE_STOPPER } from '../src/game/levels/glenmoreStopper';
import { buildRoute } from '../src/world/routeData';
import { SteamPhysics, type PhysicsInput } from '../src/train/physics';
import { createAppServer, SECURITY_HEADERS } from '../server.mjs';

function makeMockStorage(): Storage & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    get length() { return store.size; },
    clear() { store.clear(); },
    getItem(k: string) { return store.has(k) ? store.get(k)! : null; },
    key(i: number) { return [...store.keys()][i] ?? null; },
    removeItem(k: string) { store.delete(k); },
    setItem(k: string, v: string) { store.set(k, String(v)); },
  };
}

function withMockStorage(fn: (s: Storage & { store: Map<string, string> }) => void): void {
  const prev = (globalThis as { localStorage?: Storage }).localStorage;
  const mock = makeMockStorage();
  Object.defineProperty(globalThis, 'localStorage', { value: mock, configurable: true, writable: true });
  try {
    fn(mock);
  } finally {
    if (prev === undefined) {
      delete (globalThis as { localStorage?: Storage }).localStorage;
    } else {
      Object.defineProperty(globalThis, 'localStorage', { value: prev, configurable: true, writable: true });
    }
  }
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  let len = 0;
  for (const c of chunks) len += c.byteLength;
  const out = new Uint8Array(len);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

function httpGet(
  port: number,
  reqPath: string,
  headers: Record<string, string> = {},
): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: Uint8Array }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, path: reqPath, method: 'GET', headers }, (res) => {
      const chunks: Uint8Array[] = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({
        status: res.statusCode ?? 0,
        headers: res.headers,
        body: concatBytes(chunks),
      }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end();
  });
}

test('v1 saves migrate losslessly into v2 and sanitizeCareerSave clamps invalid/corrupt payloads', () => {
  withMockStorage((storage) => {
    storage.setItem(LEGACY_CAREER_KEY, JSON.stringify({
      reputation: 245,
      medals: { glenmore_stopper: 'gold' },
      bestScores: { glenmore_stopper: 94 },
      discoveredMoments: ['deer', 'aurora'],
      logEntries: ['Signed on', 'Beat Leg 1'],
      upgrades: { boiler: 2, brakes: 1, firebox: 0, superheater: 3 },
      ownedLocos: ['highland42', 'caledonian123'],
      activeLocoId: 'caledonian123',
    }));
    storage.setItem(LEGACY_OPS_KEY, JSON.stringify({
      pounds: 640,
      completedStops: 7,
      bestSmoothScore: 98,
      violations: 2,
    }));
    storage.setItem(LEGACY_PROMPTS_KEY, JSON.stringify(['start', 'brake']));

    const migrated = loadCareerSave();
    assert.equal(migrated.version, 2);
    assert.equal(migrated.pounds, 640);
    assert.equal(migrated.completedStops, 7);
    assert.equal(migrated.bestSmoothScore, 98);
    assert.equal(migrated.violations, 2);
    assert.equal(migrated.reputation, 245);
    assert.equal(migrated.medals.glenmore_stopper, 'gold');
    assert.equal(migrated.bestScores.glenmore_stopper, 94);
    assert.deepEqual(migrated.discoveredMoments, ['deer', 'aurora']);
    assert.deepEqual(migrated.upgrades, { boiler: 2, brakes: 1, firebox: 0, superheater: 3 });
    assert.deepEqual(migrated.ownedLocos, ['highland42', 'caledonian123']);
    assert.equal(migrated.activeLocoId, 'caledonian123');
    assert.deepEqual(migrated.seenPrompts, ['start', 'brake']);
    assert.ok(storage.getItem(CAREER_V2_KEY), 'v2 save key must be persisted on migration');
  });

  const manyLogs = Array.from({ length: 55 }, (_, i) => `Run #${i + 1}`);
  const clean = sanitizeCareerSave({
    pounds: -200,
    completedStops: Number.NaN,
    bestSmoothScore: 999,
    violations: -5,
    reputation: 4500,
    medals: { good: 'silver', bad: 'platinum' },
    bestScores: { good: 140, nan: Number.NaN },
    completionCounts: { good: 3, neg: -2 },
    masteryBadges: { good: 'manual', invalid: 'wizard' },
    discoveredMoments: ['deer', 'deer', 'fake_moment'],
    logEntries: manyLogs,
    upgrades: { boiler: 9, brakes: -1, firebox: 2, superheater: Number.POSITIVE_INFINITY },
    ownedLocos: ['ghost_loco'],
    activeLocoId: 'ghost_loco',
    seenPrompts: ['start', 'start', '   ', 42],
  });

  assert.equal(clean.pounds, 0);
  assert.equal(clean.completedStops, 0);
  assert.equal(clean.bestSmoothScore, 100);
  assert.equal(clean.violations, 0);
  assert.equal(clean.reputation, 1000);
  assert.deepEqual(clean.medals, { good: 'silver' });
  assert.deepEqual(clean.bestScores, { good: 100 });
  assert.deepEqual(clean.completionCounts, { good: 3 });
  assert.deepEqual(clean.masteryBadges, { good: 'manual' });
  assert.deepEqual(clean.discoveredMoments, ['deer']);
  assert.equal(clean.logEntries.length, MAX_LOG_ENTRIES);
  assert.equal(clean.logEntries[0], 'Run #16');
  assert.equal(clean.logEntries[MAX_LOG_ENTRIES - 1], 'Run #55');
  assert.deepEqual(clean.upgrades, { boiler: 3, brakes: 0, firebox: 2, superheater: 0 });
  assert.deepEqual(clean.ownedLocos, ['highland42']);
  assert.equal(clean.activeLocoId, 'highland42');
  assert.deepEqual(clean.seenPrompts, ['start']);
});

test('escapeHtml neutralizes XSS characters for Logbook rendering', () => {
  const raw = `<script>alert("xss")</script> & <img src=x onerror='bad'>`;
  const escaped = escapeHtml(raw);
  assert.equal(
    escaped,
    '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; &lt;img src=x onerror=&#39;bad&#39;&gt;',
  );
  assert.ok(!escaped.includes('<script>'));
  assert.ok(!escaped.includes('<img'));
});

test('Mastery bonus, diminishing repeat payouts, medal-upgrade floor, and firing/blow-off discipline work correctly', () => {
  const lvl = { ...GLENMORE_STOPPER, rewardBonus: 200 };

  // 3-arg legacy parity
  const base = computeLevelRewards(lvl, 'gold', false);
  assert.equal(base.poundsAwarded, 200);
  assert.equal(base.masteryBonusPounds, 0);
  assert.equal(base.repeatMultiplier, 1);

  // Mastery +25% bonus
  const drv = computeLevelRewards(lvl, 'gold', false, { masteryTier: 'driver', priorCompletions: 0 });
  const man = computeLevelRewards(lvl, 'gold', false, { masteryTier: 'manual', priorCompletions: 0 });
  assert.equal(drv.poundsAwarded, 250);
  assert.equal(drv.masteryBonusPounds, 50);
  assert.equal(man.poundsAwarded, 250);

  // Diminishing repeat payouts: 100% -> 50% -> 25%
  const r2 = computeLevelRewards(lvl, 'gold', false, { priorCompletions: 1, prevMedal: 'gold' });
  const r3 = computeLevelRewards(lvl, 'gold', false, { priorCompletions: 2, prevMedal: 'gold' });
  assert.equal(r2.repeatMultiplier, 0.5);
  assert.equal(r2.poundsAwarded, 100);
  assert.equal(r3.repeatMultiplier, 0.25);
  assert.equal(r3.poundsAwarded, 50);

  // Medal-upgrade floor: repeat Bronze -> Gold still pays full (1.0 - 0.35) delta even on 3rd completion
  const upg = computeLevelRewards(lvl, 'gold', false, { priorCompletions: 2, prevMedal: 'bronze' });
  assert.equal(upg.poundsAwarded, 130);

  // Discipline penalties for overfire and open-damper blow-off > 6 s
  const cleanRun = scoreLevelRun({
    level: lvl, failed: false, stopOffsetM: 1, elapsedSec: lvl.bookedTimeSec,
    comfortPct: 100, overspeedSec: 0, spadCount: 0, deerHit: false,
    shovelsUsed: 8, overfireCount: 0, blowOffSec: 0,
  });
  const badFire = scoreLevelRun({
    level: lvl, failed: false, stopOffsetM: 1, elapsedSec: lvl.bookedTimeSec,
    comfortPct: 100, overspeedSec: 0, spadCount: 0, deerHit: false,
    shovelsUsed: 12, overfireCount: 2, blowOffSec: 16,
  });
  assert.ok(badFire.discipline < cleanRun.discipline, 'Overfire and open-damper blow-off must reduce discipline');
  assert.ok(badFire.total < cleanRun.total);

  // Verify LevelRunner ignores closed-damper blow-off and counts open-damper blow-off
  const route = buildRoute();
  const runner = new LevelRunner(GLENMORE_STOPPER, route);
  const phys = new SteamPhysics(runner.startS);
  phys.state.distanceDrivenM = 5;
  phys.state.absSpeedMPH = 10;
  phys.state.safetyValveActive = true;
  phys.state.effDamper = 0.25;
  const noop = { onCallumSay() {}, onPromptSeen() {}, onFinish() {} };
  for (let i = 0; i < 60; i++) runner.step(1 / 60, phys.state, noop);
  assert.equal(runner.blowOffSec, 0, 'Trimmed damper (<= 0.5) must not accumulate avoidable blowOffSec');
  phys.state.effDamper = 0.8;
  for (let i = 0; i < 60; i++) runner.step(1 / 60, phys.state, noop);
  assert.ok(Math.abs(runner.blowOffSec - 1.0) < 0.05, `Expected ~1.0s open-damper blowOffSec, got ${runner.blowOffSec}`);
});

test('Special Service keys stay separate from base legs and whisky/mail are differentiated', () => {
  const whisky = CAREER_RUNS.find((r) => r.id === 'whisky')!;
  const mail = CAREER_RUNS.find((r) => r.id === 'mail')!;
  assert.ok(
    whisky.timePreset !== SPIRAL_ASCENT.timePreset
    || whisky.season !== SPIRAL_ASCENT.season
    || whisky.weather !== SPIRAL_ASCENT.weather
    || whisky.massTons !== SPIRAL_ASCENT.massTons,
  );
  assert.equal(whisky.timePreset, 'dusk');
  assert.equal(whisky.season, 'autumn');
  assert.equal(whisky.weather, 'rain');
  assert.equal(whisky.massTons, 380);

  assert.equal(mail.massTons, 340);
  assert.equal(mail.punctualityWeight, 1.4);
  assert.equal(mail.bookedTimeSec, 250);
  assert.ok(mail.bookedTimeSec! < SUMMIT_DESCENT.bookedTimeSec);

  withMockStorage(() => {
    const route = buildRoute();
    const session = new GameSession(route);
    session.beginLevel({ ...SPIRAL_ASCENT, careerRunId: 'whisky', title: whisky.title });
    const fakeRes = scoreLevelRun({
      level: SPIRAL_ASCENT, failed: false, stopOffsetM: 1, elapsedSec: SPIRAL_ASCENT.bookedTimeSec,
      comfortPct: 100, overspeedSec: 0, spadCount: 0, deerHit: false,
      shovelsUsed: 10, overfireCount: 0, masteryTier: 'manual',
    });
    session.persistLevelResult(fakeRes, () => {}, () => {});

    assert.equal(session.careerSave.medals.whisky, 'gold');
    assert.equal(session.careerSave.masteryBadges.whisky, 'manual');
    assert.equal(session.careerSave.completionCounts.whisky, 1);
    assert.equal(session.careerSave.medals.spiral_ascent, undefined, 'Special Service must not overwrite base leg medal');
    assert.equal(session.careerSave.bestScores.spiral_ascent, undefined, 'Special Service must not overwrite base leg best score');
  });
});

test('Superheater Lv 3 imposes genuine < 0.90x low-speed lag while keeping >= 4.5 m/s boost', () => {
  const route = buildRoute();
  const sample = { ...route.sampleAtS(route.stations[0].s), grade: 0 };

  const runProbe = (superheaterLvl: number, speedMs: number): number => {
    const phys = new SteamPhysics(route.stations[0].s, { superheaterLvl });
    phys.state.speedMs = speedMs;
    phys.state.absSpeedMPH = speedMs * 2.23693629;
    phys.state.boilerPSI = 185;
    phys.state.waterLevel = 80;
    const input: PhysicsInput = {
      mode: 'driver', easyLever: 0, regulator: 0.45, reverser: 0.65,
      brakeCmd: 0, damper: 0.55, injector: false, sanders: true,
      emergencyBrake: false, whistle: false,
    };
    phys.step(1 / 60, input, sample, route.totalLength, 0, 0);
    return phys.state.tractiveForceKN;
  };

  const stockStart = runProbe(0, 0.2);
  const superStart = runProbe(3, 0.2);
  assert.ok(superStart / stockStart < 0.90, `Expected Lv 3 start ratio < 0.90, got ${(superStart / stockStart).toFixed(3)}`);

  const stockCruise = runProbe(0, 18);
  const superCruise = runProbe(3, 18);
  assert.ok(superCruise / stockCruise > 1.20, `Expected Lv 3 cruise ratio > 1.20, got ${(superCruise / stockCruise).toFixed(3)}`);
});

test('server.mjs serves br/gzip compression, Vary, security headers, and immutable split chunks', async () => {
  const distDir = path.resolve(process.cwd(), 'dist');
  const assetsDir = path.join(distDir, 'assets');
  assert.ok(fs.existsSync(assetsDir), 'dist/assets must exist (run npm run build before npm test)');
  const files = fs.readdirSync(assetsDir);
  const threeFile = files.find((f) => /^three-.+\.js$/.test(f));
  const indexFile = files.find((f) => /^index-.+\.js$/.test(f));
  assert.ok(threeFile, `Expected dedicated three-*.js vendor chunk in ${files.join(', ')}`);
  assert.ok(indexFile, `Expected index-*.js app chunk in ${files.join(', ')}`);

  const server = createAppServer(distDir);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const port = addr.port;

    const brRes = await httpGet(port, '/', { 'Accept-Encoding': 'br, gzip' });
    assert.equal(brRes.status, 200);
    assert.equal(brRes.headers['cache-control'], 'no-cache');
    assert.equal(brRes.headers['vary'], 'Accept-Encoding');
    assert.equal(brRes.headers['content-encoding'], 'br');
    assert.equal(brRes.headers['x-content-type-options'], SECURITY_HEADERS['X-Content-Type-Options']);
    assert.equal(brRes.headers['x-frame-options'], SECURITY_HEADERS['X-Frame-Options']);
    assert.equal(brRes.headers['referrer-policy'], SECURITY_HEADERS['Referrer-Policy']);
    assert.match(String(brRes.headers['content-security-policy']), /default-src 'self'/);
    const htmlBr = new TextDecoder().decode(zlib.brotliDecompressSync(brRes.body));
    assert.match(htmlBr, /<title>Highland Steam/);

    const gzRes = await httpGet(port, '/', { 'Accept-Encoding': 'gzip' });
    assert.equal(gzRes.status, 200);
    assert.equal(gzRes.headers['content-encoding'], 'gzip');
    const htmlGz = new TextDecoder().decode(zlib.gunzipSync(gzRes.body));
    assert.match(htmlGz, /<title>Highland Steam/);

    for (const chunk of [threeFile, indexFile]) {
      const cRes = await httpGet(port, `/assets/${chunk}`, { 'Accept-Encoding': 'gzip' });
      assert.equal(cRes.status, 200);
      assert.equal(cRes.headers['cache-control'], 'public, max-age=31536000, immutable');
      assert.equal(cRes.headers['content-encoding'], 'gzip');
      assert.ok(zlib.gunzipSync(cRes.body).byteLength > 10_000);
    }
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
