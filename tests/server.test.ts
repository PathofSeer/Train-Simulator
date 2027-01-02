import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { escapeHtml } from '../src/core/html';
import { createAppServer, SECURITY_HEADERS } from '../server.mjs';

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  let len = 0;
  for (const c of chunks) len += c.byteLength;
  const out = new Uint8Array(len);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.byteLength; }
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
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: concatBytes(chunks) }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end();
  });
}

test('escapeHtml neutralizes XSS characters for Logbook rendering', () => {
  const raw = `<script>alert("xss")</script> & <img src=x onerror='bad'>`;
  const escaped = escapeHtml(raw);
  assert.equal(escaped, '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; &lt;img src=x onerror=&#39;bad&#39;&gt;');
  assert.ok(!escaped.includes('<script>'));
  assert.ok(!escaped.includes('<img'));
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
    assert.match(new TextDecoder().decode(zlib.brotliDecompressSync(brRes.body)), /<title>Highland Steam/);

    const gzRes = await httpGet(port, '/', { 'Accept-Encoding': 'gzip' });
    assert.equal(gzRes.status, 200);
    assert.equal(gzRes.headers['content-encoding'], 'gzip');
    assert.match(new TextDecoder().decode(zlib.gunzipSync(gzRes.body)), /<title>Highland Steam/);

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

test('generate-pbr-textures.mjs --preserve-custom keeps manifest & .keep files and writes valid grayscale PNGs', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tex-preserve-'));
  try {
    const sentinelManifest = 'CUSTOM-CC0-ALBEDO-SENTINEL';
    const sentinelKeep = 'CUSTOM-CC0-NORMAL-SENTINEL';
    fs.writeFileSync(path.join(tmpDir, 'stone_masonry_albedo.png'), sentinelManifest);
    fs.writeFileSync(path.join(tmpDir, 'custom-manifest.json'), JSON.stringify(['stone_masonry_albedo.png']));
    fs.writeFileSync(path.join(tmpDir, 'stone_masonry_normal.png'), sentinelKeep);
    fs.writeFileSync(path.join(tmpDir, 'stone_masonry_normal.png.keep'), '');

    execFileSync(
      process.execPath,
      [path.resolve('scripts/generate-pbr-textures.mjs'), '--preserve-custom', `--out-dir=${tmpDir}`, '--only=stone_masonry'],
      { cwd: process.cwd(), encoding: 'utf8' },
    );

    assert.equal(fs.readFileSync(path.join(tmpDir, 'stone_masonry_albedo.png'), 'utf8'), sentinelManifest);
    assert.equal(fs.readFileSync(path.join(tmpDir, 'stone_masonry_normal.png'), 'utf8'), sentinelKeep);

    const roughBuf = fs.readFileSync(path.join(tmpDir, 'stone_masonry_roughness.png'));
    const sig = [137, 80, 78, 71, 13, 10, 26, 10];
    for (let i = 0; i < sig.length; i++) assert.equal(roughBuf[i], sig[i]);
    const readU32BE = (b: Uint8Array, off: number) => ((b[off] << 24) | (b[off + 1] << 16) | (b[off + 2] << 8) | b[off + 3]) >>> 0;
    assert.equal(readU32BE(roughBuf, 16), 512);
    assert.equal(readU32BE(roughBuf, 20), 512);
    assert.equal(roughBuf[25], 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
