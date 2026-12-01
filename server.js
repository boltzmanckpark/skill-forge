/**
 * 로컬 개발·검증 서버 (Vercel 배포에는 쓰이지 않는다).
 *   node server.js            → http://localhost:8793
 *   PORT=3000 node server.js
 * public/ 정적 파일과 api/*.js 핸들러를 같은 출처에서 제공한다.
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import skillsHandler from './api/skills.js';
import importHandler from './api/import.js';
import readmeHandler from './api/readme.js';
import zipHandler from './api/zip.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, 'public');

const ROUTES = {
  '/api/skills': skillsHandler,
  '/api/import': importHandler,
  '/api/readme': readmeHandler,
  '/api/zip': zipHandler,
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

function serveStatic(req, res) {
  const url = new URL(req.url, 'http://local');
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === '/' || pathname === '') pathname = '/index.html';
  if (!path.extname(pathname)) pathname = '/index.html'; // cleanUrls
  const filePath = path.normalize(path.join(PUBLIC_DIR, pathname));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.statusCode = 403;
    return res.end('forbidden');
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.end('not found');
    }
    res.statusCode = 200;
    res.setHeader('Content-Type', MIME[path.extname(filePath)] || 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.end(data);
  });
}

export function createServer() {
  return http.createServer((req, res) => {
    const url = new URL(req.url, 'http://local');
    const handler = ROUTES[url.pathname.replace(/\/$/, '')];
    if (handler) {
      Promise.resolve(handler(req, res)).catch((err) => {
        if (!res.headersSent) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ ok: false, error: err.message }));
        }
      });
      return;
    }
    if (url.pathname.startsWith('/api/')) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ ok: false, error: '알 수 없는 API 경로입니다.' }));
      return;
    }
    serveStatic(req, res);
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT) || 8793;
  createServer().listen(port, () => {
    console.log(`SkillForge 로컬 서버 → http://localhost:${port}`);
  });
}
