'use strict';

/**
 * Everything around serving the app itself: compressed files, and the service worker that keeps
 * the app shell (pages, scripts, Three.js) on the player's phone.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const TYPES = { '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.html': 'text/html; charset=utf-8', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml' };

/** Serves text files from `dir` with Brotli or gzip (compressed once, kept in memory until the file changes). */
function compressed(dir, maxAge) {
  const cache = new Map(); // file|encoding -> { key, buf }
  const root = path.resolve(dir);
  return (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    let rel;
    try { rel = decodeURIComponent(req.path); } catch { return next(); }
    if (rel.endsWith('/')) rel += 'index.html';
    const type = TYPES[path.extname(rel)];
    const accept = String(req.headers['accept-encoding'] || '');
    const enc = /\bbr\b/.test(accept) ? 'br' : /\bgzip\b/.test(accept) ? 'gzip' : null;
    if (!type || !enc) return next();
    const file = path.resolve(root, `.${path.posix.normalize(rel)}`);
    if (!file.startsWith(root + path.sep)) return next();
    fs.stat(file, (err, st) => {
      if (err || !st.isFile() || st.size < 1024) return next();
      const etag = `W/"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
      res.set({ 'Content-Type': type, Vary: 'Accept-Encoding', ETag: etag, 'Cache-Control': type.startsWith('text/html') ? 'no-cache' : `public, max-age=${maxAge}` });
      if (req.fresh) return res.status(304).end();
      const id = `${file}|${enc}`;
      const hit = cache.get(id);
      const send = (buf) => { res.set('Content-Encoding', enc); res.send(buf); };
      if (hit && hit.key === etag) return send(hit.buf);
      return fs.readFile(file, (e, raw) => {
        if (e) return next();
        const done = (e2, buf) => { if (e2) return next(e2); cache.set(id, { key: etag, buf }); return send(buf); };
        if (enc === 'br') zlib.brotliCompress(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 7, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }, done);
        else zlib.gzip(raw, { level: 8 }, done);
      });
    });
  };
}

function walk(dir, base = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name), `${base}/${e.name}`) : [{ url: `${base}/${e.name}`, file: path.join(dir, e.name) }]));
}

/**
 * GET /sw.js: the service worker with the current file list and a version made from the files
 * themselves. Any change to a file gives a new version, and phones pick it up on the next visit.
 */
function serviceWorker({ root, shared, bundles = {} }) {
  const template = fs.readFileSync(path.join(__dirname, 'sw.template.js'), 'utf8');
  const three = path.join(root, 'node_modules/three');
  // The add-ons the game imports, and what those import in turn.
  const addons = () => {
    const found = new Set();
    const visit = (file) => {
      if (found.has(file) || !fs.existsSync(file)) return;
      found.add(file);
      for (const m of fs.readFileSync(file, 'utf8').matchAll(/from\s+['"](\.[^'"]+)['"]/g)) visit(path.resolve(path.dirname(file), m[1]));
    };
    const jsm = path.join(three, 'examples/jsm');
    walk(path.join(root, 'public/js')).forEach(({ file }) => {
      for (const m of fs.readFileSync(file, 'utf8').matchAll(/from\s+['"]three\/addons\/([^'"]+)['"]/g)) visit(path.join(jsm, m[1]));
    });
    return [...found].map((file) => ({ url: `/vendor/three/addons/${path.relative(jsm, file).split(path.sep).join('/')}`, file }));
  };
  let vendor = null;
  return (_req, res) => {
    vendor = vendor || [{ url: '/vendor/three/three.module.min.js', file: path.join(three, 'build/three.module.min.js') }, ...addons()];
    const files = [
      ...walk(path.join(root, 'public')).filter((f) => f.url !== '/index.html'),
      ...Object.entries(shared).map(([name, rel]) => ({ url: `/shared/${name}`, file: path.join(__dirname, rel) })),
      // A bundle is one address made of several files: a change in any of them counts.
      ...Object.entries(bundles).flatMap(([name, b]) => Object.values(b.files).map((rel) => ({ url: `/shared/${name}`, file: path.join(__dirname, rel) }))),
      { url: '/', file: path.join(root, 'public/index.html') },
      ...vendor,
    ];
    const hash = crypto.createHash('sha1');
    files.forEach(({ url, file }) => { const st = fs.statSync(file); hash.update(`${url}:${st.size}:${Math.floor(st.mtimeMs)};`); });
    const body = template
      .replace('__VERSION__', hash.digest('hex').slice(0, 12))
      .replace('__FILES__', JSON.stringify([...new Set(files.map((f) => f.url))]));
    res.type('application/javascript').set('Cache-Control', 'no-cache').send(body);
  };
}

module.exports = { compressed, serviceWorker };
