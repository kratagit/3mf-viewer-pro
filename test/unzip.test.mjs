import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, zipSync, strToU8 } from 'three/addons/libs/fflate.module.js';
import { unzip } from '../src/unzip.js';
import { bambuProject, sphereMesh, move } from './helpers/make-3mf.mjs';

const all = () => true;
const END_SIZE = 22;

test('gives the same result as the ZIP library', async () => {
  const archive = new Uint8Array(bambuProject({
    objects: [{ id: 1, parts: [{ id: 2, mesh: sphereMesh(20, 5000) }] }],
    items: [{ object: 1, transform: move(50, 50) }],
  }));
  assert.deepEqual(await unzip(archive, all), { ...unzipSync(archive) });
});

test('handles stored entries, empty files, non-ASCII names, comments and the filter', async () => {
  const zip = zipSync({ 'Śruba.model': [strToU8('stored'), { level: 0 }], 'empty.model': new Uint8Array(), 'skip.png': strToU8('x') });
  const archive = new Uint8Array(zip.length + 5);
  archive.set(zip);
  archive.set(strToU8('hello'), zip.length);
  new DataView(archive.buffer).setUint16(zip.length - 2, 5, true); // comment length
  const files = await unzip(archive, (name) => name.endsWith('.model'));
  assert.deepEqual(files, { 'Śruba.model': strToU8('stored'), 'empty.model': new Uint8Array() });
});

test('rejects what it cannot read, so the fallback takes over', async () => {
  await assert.rejects(unzip(strToU8('not a zip'), all));
  const zip = zipSync({ 'a.model': strToU8('some text '.repeat(500)) });
  await assert.rejects(unzip(zip.subarray(0, zip.length - 30), all));

  const directory = new DataView(zip.buffer).getUint32(zip.length - END_SIZE + 16, true);
  const patched = (offset, value) => {
    const copy = zip.slice();
    new DataView(copy.buffer).setUint32(directory + offset, value, true);
    return copy;
  };
  await assert.rejects(unzip(patched(24, 0xffffffff), all), /Unsupported/); // ZIP64
  await assert.rejects(unzip(patched(24, 10), all)); // wrong size
  await assert.rejects(unzip(patched(24, 999999), all));
});
