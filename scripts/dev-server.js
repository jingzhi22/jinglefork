// Local dev server for jinglefork.
//
// `npx serve` is static-only and doesn't support PUT, which the app needs
// to save dishes/friends to mock_data/*.csv when running on localhost (see
// app.js's IS_LOCALHOST branch). This server adds PUT support scoped to
// files under mock_data/, so local dev round-trips through the same CSVs
// the S3 bucket would use in production.
//
// Run with: node scripts/dev-server.js [port]  (default port 8000)

const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');

const ROOT = path.resolve(__dirname, '..');
const MOCK_DATA_DIR = path.join(ROOT, 'mock_data');
const PORT = Number(process.argv[2]) || 8000;

const MIME_TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.csv': 'text/csv',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

function handlePut(req, res, targetPath) {
  const resolved = path.resolve(targetPath);

  if (path.dirname(resolved) !== MOCK_DATA_DIR || !resolved.endsWith('.csv')) {
    res.writeHead(403);
    res.end('PUT only allowed for mock_data/*.csv');
    return;
  }

  const chunks = [];
  req.on('data', (chunk) => chunks.push(chunk));
  req.on('end', () => {
    fs.mkdirSync(MOCK_DATA_DIR, { recursive: true });
    fs.writeFileSync(resolved, Buffer.concat(chunks));
    res.writeHead(200);
    res.end();
  });
}

function handleGet(req, res, targetPath) {
  fs.readFile(targetPath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(targetPath);
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  res.setHeader('Cache-Control', 'no-store');

  const pathname = decodeURIComponent(url.parse(req.url).pathname);
  const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const targetPath = path.join(ROOT, relPath);

  if (req.method === 'PUT') {
    handlePut(req, res, targetPath);
  } else if (req.method === 'GET') {
    handleGet(req, res, targetPath);
  } else {
    res.writeHead(405);
    res.end('Method not allowed');
  }
});

server.listen(PORT, () => {
  console.log(`jinglefork dev server running at http://localhost:${PORT}/`);
});
