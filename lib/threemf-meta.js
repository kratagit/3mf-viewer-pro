// Reads what the library and viewer need from a .3mf without unpacking its geometry.
const yauzl = require('yauzl');

const MIN_THUMBNAIL_BYTES = 200;

/** Opens the archive, passes `read(name)` and the entries to `fn`, then closes it. */
async function withZip(filePath, fn) {
  const zip = await yauzl.openPromise(filePath, { lazyEntries: true, autoClose: false });
  try {
    const entries = new Map();
    for await (const entry of zip.eachEntry()) entries.set(entry.fileName, entry);

    const read = async (name) => {
      const entry = entries.get(name);
      if (!entry) return null;
      const chunks = [];
      for await (const chunk of await zip.openReadStreamPromise(entry)) chunks.push(chunk);
      return Buffer.concat(chunks);
    };
    return await fn(read, entries);
  } finally {
    zip.close();
  }
}

const toList = (value) => (Array.isArray(value) ? value : value ? [value] : []);

function normalizeColor(value) {
  const match = /^#?([0-9a-f]{6})/i.exec(String(value || '').trim());
  return match ? `#${match[1].toUpperCase()}` : '#808080';
}

/** "0x0", "256x0", "256x256", "0x256" → [256, 256] */
function parseBed(area) {
  const points = toList(area).map((p) => String(p).split('x').map(Number));
  if (points.length < 3 || points.some((p) => p.length !== 2 || !p.every(Number.isFinite))) return null;
  const span = (axis) => Math.max(...points.map((p) => p[axis])) - Math.min(...points.map((p) => p[axis]));
  return [span(0), span(1)];
}

const isImage = (entry) => entry?.uncompressedSize > MIN_THUMBNAIL_BYTES && /\.(png|jpe?g)$/i.test(entry.fileName);
const plateImage = (plate) => `Metadata/plate_${plate}.png`;

function pickThumbnail(entries) {
  const names = [...entries.values()].filter(isImage).map((e) => e.fileName)
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const preferred = [/plate_\d+\.png$/i, /thumbnail_(middle|3mf)/i, /thumbnail/i, /./];
  for (const pattern of preferred) {
    const name = names.find((n) => pattern.test(n));
    if (name) return name;
  }
  return null;
}

/**
 * colors:       filament colours of a Bambu/Orca project, in slot order
 * bed:          [width, depth] of the printer the project was made for
 * plateImages:  numbers of the plates that have a preview image
 * hasThumbnail: whether the archive has any image to show on the card
 */
async function readMeta(filePath) {
  return withZip(filePath, async (read, entries) => {
    let project = {};
    try {
      project = JSON.parse((await read('Metadata/project_settings.config'))?.toString('utf8') || '{}');
    } catch { /* PrusaSlicer and others use a different format */ }

    const plateImages = [];
    for (let plate = 1; entries.has(plateImage(plate)); plate++) if (isImage(entries.get(plateImage(plate)))) plateImages.push(plate);

    return {
      colors: toList(project.filament_colour).map(normalizeColor),
      bed: parseBed(project.printable_area),
      plateImages,
      hasThumbnail: pickThumbnail(entries) !== null,
    };
  });
}

/** Returns one image from the archive: a plate preview, or the main thumbnail. */
async function readThumbnail(filePath, plate) {
  return withZip(filePath, async (read, entries) => {
    const name = plate ? plateImage(plate) : pickThumbnail(entries);
    const data = name && (await read(name));
    return data ? { data, type: /\.png$/i.test(name) ? 'image/png' : 'image/jpeg' } : null;
  });
}

module.exports = { readMeta, readThumbnail };
