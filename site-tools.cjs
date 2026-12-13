const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const imageExtensions = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif', '.gif']);
const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.wav': 'audio/wav'
};

function scanGallery(root) {
  return fs.readdirSync(path.join(root, 'gallery'), { withFileTypes: true })
    .filter(entry => entry.isFile() && imageExtensions.has(path.extname(entry.name).toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name, 'en'))
    .map(entry => ({
      src: `gallery/${encodeURIComponent(entry.name)}`,
      alt: path.parse(entry.name).name.replace(/[-_]+/g, ' ')
    }));
}

function galleryManifest(root) {
  return `window.moduloakGallery = ${JSON.stringify(scanGallery(root), null, 2)};\n`;
}

function buildGallery(root) {
  const manifest = galleryManifest(root);
  fs.writeFileSync(path.join(root, 'gallery-manifest.js'), manifest);
  return manifest;
}

function createPreviewServer(root) {
  const base = fs.realpathSync(root);
  return http.createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    if (!['GET', 'HEAD'].includes(request.method)) {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    } catch {
      response.writeHead(400).end('Invalid URL.');
      return;
    }
    if (pathname.includes('\0')) {
      response.writeHead(400).end('Invalid URL.');
      return;
    }
    if (pathname.includes('\\')) {
      response.writeHead(403).end('Not allowed.');
      return;
    }
    if (pathname === '/gallery-manifest.js') {
      try {
        const manifest = galleryManifest(base);
        response.writeHead(200, { 'Content-Type': mimeTypes['.js'] });
        response.end(request.method === 'HEAD' ? undefined : manifest);
      } catch (error) {
        console.error('Could not scan gallery:', error);
        response.writeHead(500).end('Could not read the gallery folder.');
      }
      return;
    }
    const filename = path.resolve(base, `.${pathname === '/' ? '/index.html' : pathname}`);
    const withinRoot = filename.startsWith(base + path.sep);
    if (!withinRoot || !mimeTypes[path.extname(filename).toLowerCase()]) {
      response.writeHead(403).end('Not allowed.');
      return;
    }
    let stat;
    try {
      const real = fs.realpathSync(filename);
      if (!real.startsWith(base + path.sep)) {
        response.writeHead(403).end('Not allowed.');
        return;
      }
      stat = fs.statSync(real);
      if (!stat.isFile()) {
        response.writeHead(404).end('File not found.');
        return;
      }
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
        response.writeHead(404).end('File not found.');
      } else {
        console.error('Could not read preview file:', error);
        response.writeHead(500).end('Could not read this file.');
      }
      return;
    }
    const headers = {
      'Content-Type': mimeTypes[path.extname(filename).toLowerCase()],
      'Accept-Ranges': 'bytes',
      'Content-Length': stat.size
    };
    let start = 0;
    let end = stat.size - 1;
    let status = 200;
    if (request.headers.range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range);
      if (match && (match[1] || match[2])) {
        start = match[1] ? Number(match[1]) : Math.max(0, stat.size - Number(match[2]));
        end = match[1] && match[2] ? Math.min(Number(match[2]), end) : end;
      } else {
        start = -1;
      }
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
          start < 0 || start > end || start >= stat.size) {
        response.writeHead(416, { 'Content-Range': `bytes */${stat.size}` }).end();
        return;
      }
      status = 206;
      headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`;
      headers['Content-Length'] = end - start + 1;
    }
    response.writeHead(status, headers);
    if (request.method === 'HEAD' || stat.size === 0) {
      response.end();
      return;
    }
    const stream = fs.createReadStream(filename, { start, end });
    response.on('close', () => stream.destroy());
    stream.on('error', error => {
      console.error('Could not stream preview file:', error);
      response.destroy(error);
    });
    stream.pipe(response);
  });
}

if (require.main === module) {
  const command = process.argv[2];
  if (command === 'build') {
    try {
      buildGallery(__dirname);
      console.log('Updated gallery-manifest.js from the gallery folder.');
    } catch (error) {
      console.error('Gallery build failed:', error);
      process.exitCode = 1;
    }
  } else if (command === 'serve') {
    const port = Number(process.argv[3] || 4173);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      console.error('Choose a port from 1 to 65535.');
      process.exitCode = 1;
    } else {
      const server = createPreviewServer(__dirname);
      server.on('error', error => {
        console.error('Local preview failed:', error);
        process.exitCode = 1;
      });
      server.listen(port, '127.0.0.1', () => {
        console.log(`Local preview: http://127.0.0.1:${port}/textures.html`);
      });
    }
  } else {
    console.error('Usage: node site-tools.cjs build | serve [port]');
    process.exitCode = 1;
  }
}

module.exports = { scanGallery, galleryManifest, buildGallery, createPreviewServer };
