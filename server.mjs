import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.resolve(__dirname, 'dist');
const PORT = Number(process.env.PORT) || 8080;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

const COMPRESSIBLE_EXTS = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg']);
const HASHED_ASSET_RE = /^\/assets\/.+-[A-Za-z0-9_-]{6,}\.(js|css)$/;

export const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'",
};

function pickEncoding(reqHeaders) {
  const ae = String(reqHeaders['accept-encoding'] || '');
  if (/\bbr\b/i.test(ae)) return 'br';
  if (/\bgzip\b/i.test(ae)) return 'gzip';
  return null;
}

export function createAppServer(distDir = DIST_DIR) {
  const resolvedDist = path.resolve(distDir);
  return http.createServer((req, res) => {
    const method = req.method || 'GET';
    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method Not Allowed');
      return;
    }

    let reqPath = '/';
    try {
      const u = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      reqPath = decodeURIComponent(u.pathname);
    } catch {
      res.writeHead(400, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
      return;
    }

    const filePath = path.resolve(resolvedDist, '.' + (reqPath === '/' ? '/index.html' : reqPath));
    if (!filePath.startsWith(resolvedDist + path.sep) && filePath !== path.join(resolvedDist, 'index.html')) {
      res.writeHead(403, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    fs.stat(filePath, (statErr, stats) => {
      const serveFile = (targetPath, isIndexFallback) => {
        const ext = path.extname(targetPath).toLowerCase();
        const contentType = MIME_TYPES[ext] || 'application/octet-stream';
        const isImmutable = !isIndexFallback && HASHED_ASSET_RE.test(reqPath);
        const cacheControl =
          isIndexFallback || ext === '.html'
            ? 'no-cache'
            : isImmutable
              ? 'public, max-age=31536000, immutable'
              : 'public, max-age=3600';

        const headers = {
          ...SECURITY_HEADERS,
          'Content-Type': contentType,
          'Cache-Control': cacheControl,
        };

        const compressible = COMPRESSIBLE_EXTS.has(ext);
        const encoding = compressible ? pickEncoding(req.headers) : null;
        if (compressible) {
          headers['Vary'] = 'Accept-Encoding';
        }
        if (encoding) {
          headers['Content-Encoding'] = encoding;
        }

        res.writeHead(200, headers);
        if (method === 'HEAD') {
          res.end();
          return;
        }

        const stream = fs.createReadStream(targetPath);
        const onStreamError = () => {
          if (!res.headersSent) {
            res.writeHead(500, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
          }
          res.end('Internal Server Error');
        };
        stream.on('error', onStreamError);

        if (encoding === 'br') {
          const br = zlib.createBrotliCompress();
          br.on('error', onStreamError);
          stream.pipe(br).pipe(res);
        } else if (encoding === 'gzip') {
          const gz = zlib.createGzip();
          gz.on('error', onStreamError);
          stream.pipe(gz).pipe(res);
        } else {
          stream.pipe(res);
        }
      };

      if (!statErr && stats.isFile()) {
        serveFile(filePath, false);
      } else if (path.extname(reqPath) === '') {
        serveFile(path.join(resolvedDist, 'index.html'), true);
      } else {
        res.writeHead(404, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
      }
    });
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const server = createAppServer(DIST_DIR);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Highland Steam 1936 serving dist/ on http://0.0.0.0:${PORT}`);
  });
}
