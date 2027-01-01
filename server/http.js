'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');

const ALLOWED_PUBLIC_FILES = new Set([
  'index.html',
  'styles.css',
  'engine.js',
  'bot.js',
  'audio.js',
  'tutorial.js',
  'online.js',
  'app.js',
  'ui-render.js',
  'ui-online.js',
  'privacy.html',
  'manifest.json',
  'service-worker.js'
]);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2'
};

const COMPRESSIBLE_EXTS = new Set(['.html', '.css', '.js', '.json', '.svg']);

const BASE_SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin'
};

function buildSecurityHeaders(opts) {
  const wsOrigin = (opts && typeof opts.publicWsOrigin === 'string') ? opts.publicWsOrigin.trim() : '';
  const hasPinnedWs = /^wss?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(wsOrigin);
  const connectSrc = hasPinnedWs
    ? `'self' ${wsOrigin}`
    : "'self' ws: wss: http://127.0.0.1:* http://localhost:*";

  const headers = Object.assign({
    'Content-Security-Policy': `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src ${connectSrc}; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none';`
  }, BASE_SECURITY_HEADERS);

  if (opts && opts.isProduction) {
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }
  return headers;
}

function createStaticServer(rootDir, opts) {
  const securityHeaders = buildSecurityHeaders(opts);
  const staticCache = new Map();

  function loadStaticAsset(rel) {
    const fullPath = path.resolve(rootDir, rel);
    if (!fullPath.startsWith(rootDir + path.sep)) return null;
    let raw;
    try {
      raw = fs.readFileSync(fullPath);
    } catch (e) {
      return null;
    }
    const ext = path.extname(fullPath).toLowerCase();
    const compressible = COMPRESSIBLE_EXTS.has(ext);
    const etag = '"' + crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16) + '"';
    const entry = {
      raw,
      gzip: compressible ? zlib.gzipSync(raw, { level: 6 }) : null,
      br: compressible ? zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }) : null,
      etag,
      contentType: MIME_TYPES[ext] || 'application/octet-stream',
      cacheControl: ext === '.woff2'
        ? 'public, max-age=86400'
        : ((ext === '.html' || ext === '.js' || ext === '.css') ? 'no-cache' : 'public, max-age=300')
    };
    staticCache.set(rel, entry);
    return entry;
  }

  for (const rel of ALLOWED_PUBLIC_FILES) loadStaticAsset(rel);
  loadStaticAsset('icons/icon-192.png');
  loadStaticAsset('icons/icon-512.png');
  loadStaticAsset('textures/linen.jpg');
  loadStaticAsset('textures/walnut.jpg');
  loadStaticAsset('textures/card-back.svg');
  loadStaticAsset('fonts/lora-latin.woff2');
  loadStaticAsset('fonts/lora-latin-ext.woff2');

  return http.createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405);
      res.end('Method Not Allowed');
      return;
    }

    let reqPath = '/';
    try {
      reqPath = new URL(req.url, 'http://localhost').pathname;
    } catch (e) {
      res.writeHead(400);
      res.end('Bad Request');
      return;
    }

    if (reqPath === '/health') {
      const payload = Buffer.from(JSON.stringify({ ok: true, uptimeSec: Math.floor(process.uptime()) }));
      res.writeHead(200, Object.assign({
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': payload.length,
        'Cache-Control': 'no-store'
      }, BASE_SECURITY_HEADERS));
      if (req.method === 'HEAD') res.end();
      else res.end(payload);
      return;
    }

    if (reqPath === '/') reqPath = '/index.html';
    const rel = reqPath.replace(/^\/+/, '');

    const isIcon = /^icons\/[a-z0-9_-]+\.png$/i.test(rel);
    const isTexture = /^textures\/[a-z0-9_-]+\.(?:jpg|svg|png|webp)$/i.test(rel);
    const isFont = /^fonts\/[a-z0-9_-]+\.woff2$/i.test(rel);
    if (!ALLOWED_PUBLIC_FILES.has(rel) && !isIcon && !isTexture && !isFont) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }

    const asset = staticCache.get(rel) || loadStaticAsset(rel);
    if (!asset) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }

    const baseHeaders = Object.assign({
      'ETag': asset.etag,
      'Cache-Control': asset.cacheControl,
      'Vary': 'Accept-Encoding'
    }, securityHeaders);

    if (req.headers['if-none-match'] === asset.etag) {
      res.writeHead(304, baseHeaders);
      res.end();
      return;
    }

    const ae = String(req.headers['accept-encoding'] || '');
    let body = asset.raw;
    if (asset.br && /\bbr\b/i.test(ae)) {
      body = asset.br;
      baseHeaders['Content-Encoding'] = 'br';
    } else if (asset.gzip && /\bgzip\b/i.test(ae)) {
      body = asset.gzip;
      baseHeaders['Content-Encoding'] = 'gzip';
    }
    baseHeaders['Content-Type'] = asset.contentType;
    baseHeaders['Content-Length'] = body.length;

    res.writeHead(200, baseHeaders);
    if (req.method === 'HEAD') res.end();
    else res.end(body);
  });
}

module.exports = {
  createStaticServer,
  ALLOWED_PUBLIC_FILES
};
