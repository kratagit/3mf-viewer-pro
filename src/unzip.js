// Unpacks ZIP archives with the browser's native decompressor, which is several times faster than JavaScript.
// Throws for anything unusual (ZIP64, encryption, damaged files), so the caller can use a full ZIP library instead.

const END_OF_DIRECTORY = 0x06054b50;
const DIRECTORY_ENTRY = 0x02014b50;
const LOCAL_ENTRY = 0x04034b50;
const MAX_COMMENT = 0xffff;

function* readDirectory(bytes, view) {
  let end = bytes.length - 22;
  const limit = Math.max(0, end - MAX_COMMENT);
  while (end >= limit && view.getUint32(end, true) !== END_OF_DIRECTORY) end--;
  if (end < limit) throw new Error('Not a ZIP archive');

  const count = view.getUint16(end + 10, true);
  let p = view.getUint32(end + 16, true);
  for (let i = 0; i < count; i++) {
    if (view.getUint32(p, true) !== DIRECTORY_ENTRY) throw new Error('Unsupported ZIP directory');
    const nameLength = view.getUint16(p + 28, true);
    yield {
      name: new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLength)),
      encrypted: (view.getUint16(p + 8, true) & 1) === 1,
      method: view.getUint16(p + 10, true),
      packedSize: view.getUint32(p + 20, true),
      size: view.getUint32(p + 24, true),
      offset: view.getUint32(p + 42, true),
    };
    p += 46 + nameLength + view.getUint16(p + 30, true) + view.getUint16(p + 32, true);
  }
}

async function inflate(packed, size) {
  const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const out = new Uint8Array(size);
  let length = 0;
  for (let chunk; !(chunk = await reader.read()).done; length += chunk.value.length) out.set(chunk.value, length);
  if (length !== size) throw new Error('Unexpected end of data');
  return out;
}

/** Unpacks the entries accepted by `filter(name)` into { name: Uint8Array }. */
export async function unzip(bytes, filter) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entries = [...readDirectory(bytes, view)].filter((entry) => filter(entry.name));
  const contents = await Promise.all(entries.map((entry) => {
    const { encrypted, method, packedSize, size, offset } = entry;
    const isZip64 = [packedSize, size, offset].includes(0xffffffff);
    if (encrypted || isZip64 || (method !== 0 && method !== 8) || view.getUint32(offset, true) !== LOCAL_ENTRY) {
      throw new Error(`Unsupported ZIP entry: ${entry.name}`);
    }
    const start = offset + 30 + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true);
    const packed = bytes.subarray(start, start + packedSize);
    return method === 0 ? packed : inflate(packed, size);
  }));
  return Object.fromEntries(entries.map((entry, i) => [entry.name, contents[i]]));
}
