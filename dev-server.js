'use strict';

// Local server: serves public/ and routes /api/* to the same handlers that run
// in production.

const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT) || 4618;
const { expireLocalReports } = require('./lib/store');
const purge = () => expireLocalReports().catch(() => console.error('Local report expiry failed'));
purge();
setInterval(purge, 60 * 60 * 1000).unref();

const PUBLIC = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.webp': 'image/webp' };
const API = {
  '/api/scan': require('./api/scan'),
  '/api/event': require('./api/event'),
  '/api/waitlist': require('./api/waitlist'),
  '/api/forget': require('./api/forget'),
};

http
  .createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');

    if (API[url.pathname]) {
      // Local only: lets index.html call the API when it is opened as a file
      // preview. The deployed site serves both from one address and needs none of this.
      res.setHeader('access-control-allow-origin', '*');
      res.setHeader('access-control-allow-headers', 'content-type');
      res.setHeader('access-control-allow-methods', 'POST, OPTIONS');
      if (req.method === 'OPTIONS') {
        res.statusCode = 204;
        return res.end();
      }
      return API[url.pathname](req, res);
    }

    let rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).replace(/^\/+/, '');
    if (!path.extname(rel)) rel += '.html';
    const file = path.join(PUBLIC, rel);
    if (!file.startsWith(PUBLIC + path.sep)) {
      res.statusCode = 403;
      return res.end('Forbidden');
    }
    fs.readFile(file, (err, data) => {
      if (err) {
        res.statusCode = 404;
        return res.end('Not found');
      }
      res.setHeader('content-type', TYPES[path.extname(file)] || 'application/octet-stream');
      res.end(data);
    });
  })
  .listen(PORT, '127.0.0.1', () => console.log(`Running at http://localhost:${PORT}`));
