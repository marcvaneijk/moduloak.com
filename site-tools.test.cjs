const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { scanGallery, buildGallery, createPreviewServer } = require('./site-tools.cjs');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'moduloak-gallery-test-'));
  fs.mkdirSync(path.join(root, 'gallery'));
  t.after(() => fs.rmSync(root, { recursive: true }));
  return root;
}

test('discovers supported images and reflects additions/removals without code changes', t => {
  const root = fixture(t);
  fs.writeFileSync(path.join(root, 'gallery', 'Clouds #1.JPG'), 'image');
  fs.writeFileSync(path.join(root, 'gallery', 'notes.txt'), 'not an image');
  fs.mkdirSync(path.join(root, 'gallery', 'nested.jpg'));
  assert.deepEqual(scanGallery(root), [
    { src: 'gallery/Clouds%20%231.JPG', alt: 'Clouds #1' }
  ]);
  fs.unlinkSync(path.join(root, 'gallery', 'Clouds #1.JPG'));
  fs.writeFileSync(path.join(root, 'gallery', 'new-photo.webp'), 'image');
  assert.deepEqual(scanGallery(root), [
    { src: 'gallery/new-photo.webp', alt: 'new photo' }
  ]);
});

test('build emits a standalone script, including an empty gallery', t => {
  const root = fixture(t);
  const context = { window: {} };
  vm.runInNewContext(buildGallery(root), context);
  assert.equal(context.window.moduloakGallery.length, 0);
  fs.writeFileSync(path.join(root, 'gallery', 'lake.png'), 'image');
  vm.runInNewContext(buildGallery(root), context);
  assert.equal(context.window.moduloakGallery[0].src, 'gallery/lake.png');
  assert.equal(fs.readFileSync(path.join(root, 'gallery-manifest.js'), 'utf8'), buildGallery(root));
});

test('missing gallery fails explicitly instead of producing an empty successful build', t => {
  const root = fixture(t);
  fs.rmdirSync(path.join(root, 'gallery'));
  assert.throws(() => buildGallery(root), { code: 'ENOENT' });
  assert.equal(fs.existsSync(path.join(root, 'gallery-manifest.js')), false);
});

test('preview rescans the gallery per request and serves encoded filenames', async t => {
  const root = fixture(t);
  const server = createPreviewServer(root);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  let response = await fetch(`${base}/gallery-manifest.js`);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.match(await response.text(), /\[\]/);
  fs.writeFileSync(path.join(root, 'gallery', 'Lake #1.png'), 'example image');
  response = await fetch(`${base}/gallery-manifest.js?v=2`);
  assert.match(await response.text(), /Lake%20%231\.png/);
  assert.equal(await (await fetch(`${base}/gallery/Lake%20%231.png`)).text(), 'example image');
  fs.unlinkSync(path.join(root, 'gallery', 'Lake #1.png'));
  assert.match(await (await fetch(`${base}/gallery-manifest.js`)).text(), /\[\]/);
  assert.equal((await fetch(`${base}/gallery/Lake%20%231.png`)).status, 404);
});

test('preview preserves audio byte ranges and rejects invalid requests', async t => {
  const root = fixture(t);
  fs.writeFileSync(path.join(root, 'preview.wav'), '0123456789');
  const server = createPreviewServer(root);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const response = await fetch(`${base}/preview.wav`, { headers: { Range: 'bytes=2-5' } });
  assert.equal(response.status, 206);
  assert.equal(response.headers.get('content-range'), 'bytes 2-5/10');
  assert.equal(await response.text(), '2345');
  assert.equal((await fetch(`${base}/preview.wav`, { headers: { Range: 'bytes=90-' } })).status, 416);
  assert.equal((await fetch(`${base}/%00.png`)).status, 400);
  assert.equal((await fetch(`${base}/..%5c..%5coutside.html`)).status, 403);
});
