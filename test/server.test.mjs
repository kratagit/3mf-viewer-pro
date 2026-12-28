import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bambuProject, boxMesh, move } from './helpers/make-3mf.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), '3mf-viewer-'));
const dataDir = (process.env.DATA_DIR = path.join(root, 'data'));
const trashDir = (process.env.TRASH_DIR = path.join(root, 'trash'));
const { app, cleanupTrash } = (await import('../server.js')).default;

const model = bambuProject({
  objects: [{ id: 1, parts: [{ id: 2, mesh: boxMesh(10, 10, 10) }] }],
  items: [{ object: 1, transform: move(50, 50) }],
  plates: [{ items: [[1, 0]] }, { items: [] }],
});
let server;
let base;
before(() => new Promise((resolve) => {
  server = app.listen(0, '127.0.0.1', () => { base = `http://127.0.0.1:${server.address().port}`; resolve(); });
}));
after(() => {
  server.closeAllConnections();
  server.close();
  fs.rmSync(root, { recursive: true, force: true });
});

const call = async (method, url, body) => {
  const res = await fetch(base + url, { method, body: body && JSON.stringify(body), headers: body && { 'Content-Type': 'application/json' } });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const upload = async (...files) => {
  const form = new FormData();
  for (const [name, data] of files) form.append('files', new Blob([data]), name);
  return (await fetch(`${base}/upload`, { method: 'POST', body: form })).json();
};
const names = async () => (await call('GET', '/api/files')).body.map((f) => f.filename).sort();

test('upload keeps Polish names, refuses other types and never overwrites', async () => {
  const first = await upload(['Śruba żółta.3mf', model], ['settings.json', '{}']);
  assert.deepEqual(first.files.map((f) => f.filename), ['Śruba żółta.3mf']);
  const second = await upload(['Śruba żółta.3mf', 'other content']);
  assert.deepEqual(second, { files: [], skipped: ['Śruba żółta.3mf'] });
  assert.equal(fs.statSync(path.join(dataDir, 'Śruba żółta.3mf')).size, model.length);
  assert.deepEqual(await names(), ['Śruba żółta.3mf']);
  assert.deepEqual(fs.readdirSync(path.join(dataDir, '.uploads')), []);
});

test('the list carries colours, bed size and plate images', async () => {
  const [file] = (await call('GET', '/api/files')).body;
  assert.deepEqual(file.meta, { colors: ['#00AE42', '#C12E1F'], bed: [256, 256], plateImages: [1, 2], hasThumbnail: true });
});

test('thumbnails and files are cached by version', async () => {
  const url = `/api/files/${encodeURIComponent('Śruba żółta.3mf')}/thumbnail`;
  const image = await fetch(`${base}${url}?plate=1&v=1`);
  assert.equal(image.headers.get('content-type'), 'image/png');
  assert.match(image.headers.get('cache-control'), /immutable/);
  assert.equal((await fetch(`${base}${url}?plate=9`)).status, 404);
  const file = await fetch(`${base}/files/${encodeURIComponent('Śruba żółta.3mf')}`);
  assert.equal(file.headers.get('cache-control'), 'no-cache');
  assert.equal((await file.arrayBuffer()).byteLength, model.length);
});

test('a broken file is listed without metadata', async () => {
  await upload(['broken.3mf', 'not a zip']);
  const file = (await call('GET', '/api/files')).body.find((f) => f.filename === 'broken.3mf');
  assert.equal(file.meta, null);
  await call('DELETE', '/api/files/broken.3mf');
});

test('rename validates names and refuses to replace another file', async () => {
  await upload(['a.3mf', model], ['b.3mf', model]);
  assert.equal((await call('POST', '/api/files/a.3mf/rename', { newName: 'b.3mf' })).status, 409);
  assert.equal((await call('POST', '/api/files/a.3mf/rename', { newName: '../x.3mf' })).status, 400);
  assert.equal((await call('POST', '/api/files/a.3mf/rename', { newName: 'A.3mf' })).status, 200);
  assert.ok((await names()).includes('A.3mf'));
});

test('restore does not overwrite a newer file with the same name', async () => {
  await call('DELETE', '/api/files/b.3mf');
  await upload(['b.3mf', model]);
  const trashed = (await call('GET', '/api/trash')).body.find((f) => f.originalName === 'b.3mf');
  assert.equal((await call('POST', `/api/trash/${trashed.filename}/restore`)).status, 409);
  await call('DELETE', '/api/files/b.3mf');
  assert.equal((await call('POST', `/api/trash/${trashed.filename}/restore`)).status, 200);
  assert.ok((await names()).includes('b.3mf'));
});

test('cleanup goes by deletion date, not by the age of the model', async () => {
  const day = 86400000;
  const recent = path.join(trashDir, `${Date.now() - day}_old-model.3mf`);
  const expired = path.join(trashDir, `${Date.now() - 100 * day}_expired.3mf`);
  for (const file of [recent, expired]) fs.writeFileSync(file, model);
  const yearAgo = new Date(Date.now() - 365 * day);
  fs.utimesSync(recent, yearAgo, yearAgo);
  await cleanupTrash();
  assert.ok(fs.existsSync(recent));
  assert.ok(!fs.existsSync(expired));
});

test('settings and names are validated, private files are not served', async () => {
  assert.equal((await call('POST', '/api/settings', { trashRetentionDays: -5 })).status, 400);
  assert.equal((await call('POST', '/api/settings', { trashRetentionDays: 30 })).status, 200);
  assert.equal((await call('GET', '/api/settings')).body.trashRetentionDays, 30);
  assert.equal((await fetch(`${base}/files/settings.json`)).status, 400);
  assert.equal((await fetch(`${base}/files/..%5Csecret.3mf`)).status, 400);
  assert.equal((await fetch(`${base}/files/missing.3mf`)).status, 404);
});
