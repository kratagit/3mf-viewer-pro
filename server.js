const express = require('express');
const compression = require('compression');
const multer = require('multer');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const fsp = require('fs/promises');
const { readMeta, readThumbnail } = require('./lib/threemf-meta');

const PORT = process.env.PORT || 3000;
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const TRASH_DIR = path.resolve(process.env.TRASH_DIR || path.join(__dirname, 'trash'));
const UPLOAD_DIR = path.join(DATA_DIR, '.uploads');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const LAYOUT_FILE = path.join(DATA_DIR, 'layout.json');

const DAY_MS = 24 * 60 * 60 * 1000;
const META_CONCURRENCY = 8;

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(TRASH_DIR, { recursive: true });

// ─────────────────────────────────────
// Files
// ─────────────────────────────────────

/** A bare .3mf file name: no folders and nothing the file system would reject or reinterpret. */
function isValidName(name) {
  return typeof name === 'string' && /^[^<>:"/\\|?*\x00-\x1f]+\.3mf$/i.test(name) && !name.startsWith('.');
}

async function writeJson(file, data) {
  const tmp = `${file}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(data, null, 2));
  await fsp.rename(tmp, file);
}

const exists = (file) => fsp.access(file).then(() => true, () => false);

/** Moves a file and keeps its modification time, also between volumes (Docker mounts). */
async function moveFile(source, target) {
  try {
    await fsp.rename(source, target);
  } catch (err) {
    if (err.code !== 'EXDEV') throw err;
    const { atime, mtime } = await fsp.stat(source);
    await fsp.copyFile(source, target);
    await fsp.utimes(target, atime, mtime);
    await fsp.unlink(source);
  }
}

/** Trashed files are called "<deletion timestamp>_<original name>". */
function parseTrashName(filename) {
  const match = /^(\d{10,})_(.+)$/.exec(filename);
  return match ? { deletedAt: Number(match[1]), originalName: match[2] } : { deletedAt: null, originalName: filename };
}

// Metadata is re-read only when a file changes
const metaCache = new Map();

async function getMeta(dir, filename, stats) {
  const key = path.join(dir, filename);
  const version = `${stats.size}-${Math.round(stats.mtimeMs)}`;
  const cached = metaCache.get(key);
  if (cached?.version === version) return cached.meta;

  const meta = await readMeta(key).catch((err) => {
    console.warn(`Could not read metadata of ${filename}: ${err.message}`);
    return null;
  });
  metaCache.set(key, { version, meta });
  return meta;
}

/** Lists the .3mf files of a folder with size, date and slicer metadata. */
async function listFiles(dir) {
  const names = (await fsp.readdir(dir)).filter((name) => /\.3mf$/i.test(name));
  const result = new Array(names.length);
  let next = 0;
  const worker = async () => {
    while (next < names.length) {
      const i = next++;
      try {
        const stats = await fsp.stat(path.join(dir, names[i]));
        if (!stats.isFile()) continue;
        const meta = await getMeta(dir, names[i], stats);
        result[i] = { filename: names[i], size: stats.size, modified: Math.round(stats.mtimeMs), meta };
      } catch (err) {
        if (err.code !== 'ENOENT') throw err; // removed while listing
      }
    }
  };
  await Promise.all(Array.from({ length: META_CONCURRENCY }, worker));

  const alive = new Set(names.map((name) => path.join(dir, name)));
  for (const key of metaCache.keys()) if (path.dirname(key) === dir && !alive.has(key)) metaCache.delete(key);
  return result.filter(Boolean);
}

// ─────────────────────────────────────
// Settings and trash cleanup
// ─────────────────────────────────────

let serverSettings = { trashRetentionDays: 90 };

const isValidRetention = (days) => Number.isInteger(days) && days >= 1 && days <= 365;

try {
  const saved = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
  if (isValidRetention(saved.trashRetentionDays)) serverSettings.trashRetentionDays = saved.trashRetentionDays;
} catch (err) {
  if (err.code !== 'ENOENT') console.error('Failed to load settings.json', err);
}

async function cleanupTrash() {
  const limit = Date.now() - serverSettings.trashRetentionDays * DAY_MS;
  for (const file of await fsp.readdir(TRASH_DIR)) {
    const filepath = path.join(TRASH_DIR, file);
    // The name holds the deletion time. mtime may still be the date the model was created.
    const deletedAt = parseTrashName(file).deletedAt ?? (await fsp.stat(filepath)).mtimeMs;
    if (deletedAt < limit) {
      await fsp.unlink(filepath);
      console.log(`Deleted expired trash file: ${file}`);
    }
  }
}

const runCleanup = () => cleanupTrash().catch((err) => console.error('Trash cleanup failed:', err));

// ─────────────────────────────────────
// App
// ─────────────────────────────────────

const app = express();
app.use(cors());
app.use(compression());
app.use(express.static(path.join(__dirname, 'src')));
// Libraries are served from node_modules, so the app also works without internet access
app.use('/vendor/three', express.static(path.join(__dirname, 'node_modules/three')));
app.use('/vendor/iro', express.static(path.join(__dirname, 'node_modules/@jaames/iro/dist')));
app.use(express.json({ limit: '50mb' }));

app.param('filename', (req, res, next, filename) => {
  if (!isValidName(filename)) return res.status(400).json({ error: 'Invalid filename' });
  next();
});

app.get('/api/settings', (req, res) => {
  res.json(serverSettings);
});

app.post('/api/settings', async (req, res) => {
  const days = Number(req.body?.trashRetentionDays);
  if (!isValidRetention(days)) return res.status(400).json({ error: 'Trash retention must be 1 to 365 days' });
  serverSettings = { ...serverSettings, trashRetentionDays: days };
  await writeJson(SETTINGS_FILE, serverSettings);
  res.json({ message: 'Settings saved successfully', settings: serverSettings });
});

// Folders and model order
app.get('/api/layout', async (req, res) => {
  try {
    res.json(JSON.parse(await fsp.readFile(LAYOUT_FILE, 'utf8')));
  } catch (err) {
    if (err.code !== 'ENOENT') console.error('Failed to read layout.json', err);
    res.json({ folders: [], order: [] });
  }
});

app.post('/api/layout', async (req, res) => {
  const { folders, order } = req.body ?? {};
  await writeJson(LAYOUT_FILE, {
    folders: Array.isArray(folders) ? folders : [],
    order: Array.isArray(order) ? order : [],
  });
  res.json({ message: 'Layout saved successfully' });
});

const upload = multer({
  dest: UPLOAD_DIR, // finished files are moved to the library, so half-uploaded ones never show up there
  defParamCharset: 'utf8', // keeps names such as "Śruba.3mf" intact
  fileFilter: (req, file, cb) => cb(null, /\.3mf$/i.test(file.originalname)),
});

app.post('/upload', upload.array('files'), async (req, res) => {
  if (!req.files?.length) return res.status(400).json({ error: 'No .3mf files uploaded.' });

  const files = [];
  const skipped = [];
  for (const file of req.files) {
    const name = path.basename(file.originalname).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/^\.+/, '');
    const target = path.join(DATA_DIR, name);
    if (!isValidName(name) || (await exists(target))) {
      await fsp.unlink(file.path);
      skipped.push(name);
    } else {
      await moveFile(file.path, target);
      files.push({ filename: name, size: file.size });
    }
  }
  res.json({ files, skipped });
});

app.get('/api/files', async (req, res) => {
  res.json(await listFiles(DATA_DIR));
});

app.get('/api/trash', async (req, res) => {
  const files = await listFiles(TRASH_DIR);
  res.json(files.map((file) => ({ ...file, ...parseTrashName(file.filename) })));
});

// URLs carry the file version (?v=…), so responses can be cached for good
const cacheHeaders = (req) => ({
  'Cache-Control': req.query.v ? 'private, max-age=31536000, immutable' : 'no-cache',
});

const sendFile = (dir) => (req, res, next) => {
  res.sendFile(req.params.filename, { root: dir, cacheControl: false, headers: cacheHeaders(req) }, (err) => {
    if (!err || res.headersSent) return;
    if (err.code === 'ENOENT' || err.status === 404) res.status(404).json({ error: 'File not found' });
    else next(err);
  });
};

const sendThumbnail = (dir) => async (req, res) => {
  const plate = /^\d+$/.test(req.query.plate || '') ? req.query.plate : null;
  const image = await readThumbnail(path.join(dir, req.params.filename), plate).catch(() => null);
  if (!image) return res.status(404).end();
  res.set(cacheHeaders(req)).type(image.type).send(image.data);
};

app.get('/files/:filename', sendFile(DATA_DIR));
app.get('/api/files/:filename/thumbnail', sendThumbnail(DATA_DIR));
app.get('/api/trash/:filename/thumbnail', sendThumbnail(TRASH_DIR));

app.post('/api/files/:filename/rename', async (req, res) => {
  const { filename } = req.params;
  const newName = req.body?.newName;
  if (!isValidName(newName)) return res.status(400).json({ error: 'This name is not a valid .3mf file name' });

  const source = path.join(DATA_DIR, filename);
  const target = path.join(DATA_DIR, newName);
  if (!(await exists(source))) return res.status(404).json({ error: 'File not found' });
  // Changing only the letter case hits the same file on Windows and macOS
  const sameFile = filename.toLowerCase() === newName.toLowerCase();
  if (!sameFile && (await exists(target))) return res.status(409).json({ error: 'A file with that name already exists' });

  await fsp.rename(source, target);
  res.json({ message: 'File renamed successfully', newName });
});

// Delete = move to trash
app.delete('/api/files/:filename', async (req, res) => {
  const { filename } = req.params;
  try {
    await moveFile(path.join(DATA_DIR, filename), path.join(TRASH_DIR, `${Date.now()}_${filename}`));
    res.json({ message: 'File moved to trash' });
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
    res.json({ message: 'File already deleted or missing' });
  }
});

app.post('/api/trash/:filename/restore', async (req, res) => {
  const { filename } = req.params;
  const { originalName } = parseTrashName(filename);
  const target = path.join(DATA_DIR, originalName);
  if (await exists(target)) {
    return res.status(409).json({ error: `"${originalName}" already exists in the library. Rename it first.` });
  }
  try {
    await moveFile(path.join(TRASH_DIR, filename), target);
    res.json({ message: 'File restored' });
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
    res.status(404).json({ error: 'File not found in trash' });
  }
});

app.delete('/api/trash/:filename', async (req, res) => {
  await fsp.rm(path.join(TRASH_DIR, req.params.filename), { force: true });
  res.json({ message: 'File permanently deleted' });
});

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  console.error(`${req.method} ${req.path} failed:`, err);
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Server error' });
});

if (require.main === module) {
  runCleanup();
  setInterval(runCleanup, DAY_MS);
  listFiles(DATA_DIR).catch((err) => console.error('Could not index the library:', err));

  app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
    console.log(`Library: ${DATA_DIR}`);
    console.log(`Trash: ${TRASH_DIR}`);
  });
}

module.exports = { app, cleanupTrash };
