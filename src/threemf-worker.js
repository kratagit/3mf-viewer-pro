// Downloads, unpacks and parses a 3MF file off the main thread.
import { parseThreeMF } from './threemf-parse.js';
import { unzip } from './unzip.js';

// Import maps do not apply to workers, hence the full path
const FALLBACK_UNZIP = '/vendor/three/examples/jsm/libs/fflate.module.js';
const isNeeded = (name) => /\.(model|rels)$|model_settings\.config$/i.test(name);

const progress = (stage, value) => self.postMessage({ type: 'progress', stage, value });

async function download(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(response.status === 404 ? 'File not found on the server' : `Server error ${response.status}`);

  const total = Number(response.headers.get('content-length')) || 0;
  if (!total) return new Uint8Array(await response.arrayBuffer());

  const data = new Uint8Array(total);
  const reader = response.body.getReader();
  let loaded = 0;
  let reported = 0;
  for (let chunk; !(chunk = await reader.read()).done; ) {
    data.set(chunk.value, loaded);
    loaded += chunk.value.length;
    if (loaded - reported > total / 50) progress('download', (reported = loaded) / total);
  }
  return data;
}

async function unpack(archive) {
  try {
    return await unzip(archive, isNeeded);
  } catch {
    const { unzipSync } = await import(FALLBACK_UNZIP);
    try {
      return unzipSync(archive, { filter: (file) => isNeeded(file.name) });
    } catch {
      throw new Error('The file is damaged or is not a 3MF archive.');
    }
  }
}

self.onmessage = async ({ data: { url, options } }) => {
  try {
    const archive = await download(url);
    progress('unpack', 0);
    const files = await unpack(archive);
    progress('parse', 0);
    const result = parseThreeMF((path) => files[path] || null, options);
    const buffers = result.meshes.flatMap((mesh) => [mesh.positions.buffer, mesh.indices.buffer]);
    self.postMessage({ type: 'done', result }, buffers);
  } catch (err) {
    self.postMessage({ type: 'error', message: err?.message || String(err) });
  }
};
