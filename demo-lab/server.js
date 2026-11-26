import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const PORT = process.env.PORT || 4180;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.ico': 'image/x-icon'
};

const server = http.createServer((req, res) => {
  let cleanUrl = req.url.split('?')[0];

  // Default route to lab switcher
  if (cleanUrl === '/' || cleanUrl === '') {
    cleanUrl = '/demo-lab/index.html';
  } else if (cleanUrl === '/good' || cleanUrl === '/good-dom') {
    cleanUrl = '/demo-lab/good-dom.html';
  } else if (cleanUrl === '/bad' || cleanUrl === '/bad-dom') {
    cleanUrl = '/demo-lab/bad-dom.html';
  } else if (!cleanUrl.startsWith('/apps/') && !cleanUrl.startsWith('/demo-lab/') && !cleanUrl.startsWith('/test-sites/')) {
    cleanUrl = '/demo-lab' + cleanUrl;
  }

  if (cleanUrl === '/favicon.ico') {
    res.writeHead(204);
    res.end();
    return;
  }

  const filePath = path.join(REPO_ROOT, cleanUrl);

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`404 Not Found: ${cleanUrl}\nAvailable pages:\n- http://localhost:${PORT}/\n- http://localhost:${PORT}/good-dom.html\n- http://localhost:${PORT}/bad-dom.html`);
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';

  res.writeHead(200, {
    'Content-Type': contentType,
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-cache'
  });

  fs.createReadStream(filePath).pipe(res);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('\n============================================================');
  console.log('  RAAWI X — LOCAL ACCESSIBILITY DEMONSTRATION LAB');
  console.log('============================================================');
  console.log(`  Lab Hub:     http://localhost:${PORT}/`);
  console.log(`  Page A (Good DOM): http://localhost:${PORT}/good-dom.html`);
  console.log(`  Page B (Bad DOM):  http://localhost:${PORT}/bad-dom.html`);
  console.log('------------------------------------------------------------');
  console.log('  Widget Build: /apps/widget/dist/widget.iife.js');
  console.log('  Press Ctrl+C to stop the server\n');
});
