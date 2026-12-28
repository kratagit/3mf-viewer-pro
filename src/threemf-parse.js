// ============================================
// 3MF geometry parser
// Works on raw bytes (no DOM), so it can run in a Web Worker and in Node tests.
// Understands Bambu Studio projects: production-extension paths, plates,
// per-part extruders, modifier volumes and multi-colour painting.
// ============================================

const LT = 60; // <
const GT = 62; // >
const SLASH = 47;
const EQ = 61;
const COLON = 58;

const UNIT_TO_MM = { micron: 0.001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 };

// Bambu Studio leaves a gap of 1/5 of the plate size between plates (PartPlate.cpp)
const PLATE_GAP = 1 / 5;

// Volumes that only steer the slicer and are never printed as solid parts
const HELPER_VOLUMES = new Set(['modifier_part', 'negative_part', 'support_enforcer', 'support_blocker']);

const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];

// ─────────────────────────────────────
// Growable typed arrays
// ─────────────────────────────────────

class Grow {
  constructor(Type, capacity = 1024) {
    this.Type = Type;
    this.data = new Type(capacity);
    this.length = 0;
  }

  push3(a, b, c) {
    if (this.length + 3 > this.data.length) {
      const next = new this.Type(this.data.length * 2);
      next.set(this.data);
      this.data = next;
    }
    const d = this.data;
    d[this.length++] = a;
    d[this.length++] = b;
    d[this.length++] = c;
  }

  view() {
    return this.data.subarray(0, this.length);
  }
}

// ─────────────────────────────────────
// Byte-level XML scanning
// ─────────────────────────────────────

const decoder = new TextDecoder();

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodeText(bytes, start, end) {
  const text = decoder.decode(bytes.subarray(start, end));
  if (!text.includes('&')) return text;
  return text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (match, code) => {
    if (code[0] !== '#') return ENTITIES[code] ?? match;
    const point = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return point <= 0x10ffff ? String.fromCodePoint(point) : match;
  });
}

const POW10 = Array.from({ length: 23 }, (_, i) => 10 ** i);

/** Parses the decimal number in bytes[i, end). */
function parseNumber(b, i, end) {
  let negative = false;
  if (b[i] === 45) { negative = true; i++; } else if (b[i] === 43) i++;

  let mantissa = 0;
  let digits = 0;
  let scale = 0;
  let seenDot = false;
  for (; i < end; i++) {
    const c = b[i];
    if (c >= 48 && c <= 57) {
      if (digits < 17) {
        mantissa = mantissa * 10 + (c - 48);
        if (mantissa !== 0) digits++;
        if (seenDot) scale--;
      } else if (!seenDot) scale++;
    } else if (c === 46) seenDot = true;
    else break;
  }
  if (i < end && (b[i] === 101 || b[i] === 69)) {
    i++;
    let expNegative = false;
    if (b[i] === 45) { expNegative = true; i++; } else if (b[i] === 43) i++;
    let exp = 0;
    for (; i < end && b[i] >= 48 && b[i] <= 57; i++) exp = exp * 10 + (b[i] - 48);
    scale += expNegative ? -exp : exp;
  }
  if (scale < 0) mantissa = scale >= -22 ? mantissa / POW10[-scale] : mantissa * 10 ** scale;
  else if (scale > 0) mantissa = scale <= 22 ? mantissa * POW10[scale] : mantissa * 10 ** scale;
  return negative ? -mantissa : mantissa;
}

function parseIndex(b, i, end) {
  let n = 0;
  for (; i < end; i++) {
    const c = b[i];
    if (c < 48 || c > 57) break;
    n = n * 10 + (c - 48);
  }
  return n;
}

// Position of the attribute the scanner has just read
const attr = { nameStart: 0, nameEnd: 0, valueStart: 0, valueEnd: 0 };

/** Reads the next attribute into `attr`. Returns the position after it, or -1 at the end of the tag. */
function nextAttr(b, i, len) {
  while (i < len && b[i] <= 32) i++;
  if (i >= len || b[i] === GT || b[i] === SLASH) return -1;
  attr.nameStart = i;
  while (i < len && b[i] !== EQ && b[i] > 32 && b[i] !== GT) i++;
  attr.nameEnd = i;
  while (i < len && b[i] <= 32) i++;
  if (b[i] !== EQ) return -1;
  i++;
  while (i < len && b[i] <= 32) i++;
  const quote = b[i++];
  attr.valueStart = i;
  while (i < len && b[i] !== quote) i++;
  attr.valueEnd = i;
  return i + 1;
}

function tagEnd(b, i, len) {
  let quote = 0;
  for (; i < len; i++) {
    const c = b[i];
    if (quote) { if (c === quote) quote = 0; }
    else if (c === 34 || c === 39) quote = c;
    else if (c === GT) return i;
  }
  return len;
}

/**
 * Walks every tag. `onOpen(name, attrs, contentStart)` may return a new position to skip ahead to.
 * Namespace prefixes are dropped from tag names but kept on attributes.
 */
function scanXml(b, onOpen, onClose) {
  const len = b.length;
  let i = 0;
  while ((i = b.indexOf(LT, i)) !== -1) {
    const c = b[i + 1];
    if (c === 33 && b[i + 2] === 45) { // <!-- comment -->
      i += 4;
      while (i < len && !(b[i] === 45 && b[i + 1] === 45 && b[i + 2] === GT)) i++;
      continue;
    }
    if (c === 63 || c === 33) { i += 2; continue; }

    const closing = c === SLASH;
    let start = i + (closing ? 2 : 1);
    let end = start;
    while (end < len && b[end] > 32 && b[end] !== GT && b[end] !== SLASH) {
      if (b[end] === COLON) start = end + 1;
      end++;
    }
    const name = decoder.decode(b.subarray(start, end));

    if (closing) {
      onClose?.(name, i);
      i = end;
      continue;
    }

    const attrs = {};
    let p = end;
    for (let n; (n = nextAttr(b, p, len)) !== -1; p = n) {
      attrs[decoder.decode(b.subarray(attr.nameStart, attr.nameEnd))] = decodeText(b, attr.valueStart, attr.valueEnd);
    }
    const close = tagEnd(b, p, len);
    const next = onOpen(name, attrs, close + 1);
    if (b[close - 1] === SLASH) onClose?.(name, i);
    i = next ?? close + 1;
  }
}

// ─────────────────────────────────────
// Mesh reading (hot path)
// ─────────────────────────────────────

/** Reads <vertex> tags starting at `i` until </vertices>. Returns the new position. */
function readVertices(b, i, out, scale) {
  const len = b.length;
  for (;;) {
    while (i < len && b[i] !== LT) i++;
    if (i >= len) return len;
    if (b[i + 1] === SLASH) {
      if (isTag(b, i + 2, 'vertices')) return i;
      i += 2;
      continue;
    }
    i++;
    while (i < len && b[i] > 32 && b[i] !== GT) i++;
    let x = 0, y = 0, z = 0;
    for (let n; (n = nextAttr(b, i, len)) !== -1; i = n) {
      if (attr.nameEnd - attr.nameStart !== 1) continue;
      const c = b[attr.nameStart];
      if (c === 120) x = parseNumber(b, attr.valueStart, attr.valueEnd);
      else if (c === 121) y = parseNumber(b, attr.valueStart, attr.valueEnd);
      else if (c === 122) z = parseNumber(b, attr.valueStart, attr.valueEnd);
    }
    out.push3(x * scale, y * scale, z * scale);
  }
}

function isTag(b, i, name) {
  // Skip a namespace prefix
  let start = i;
  for (let j = i; j < i + 24 && b[j] > 32 && b[j] !== GT; j++) if (b[j] === COLON) start = j + 1;
  for (let j = 0; j < name.length; j++) if (b[start + j] !== name.charCodeAt(j)) return false;
  return true;
}

/** Reads <triangle> tags until </triangles>, sorting faces into one index list per colour slot. */
function readTriangles(b, i, mesh, colorOf) {
  const len = b.length;
  const { positions, groups } = mesh;
  const base = groups.get(0);
  const count = () => positions.length / 3;

  for (;;) {
    while (i < len && b[i] !== LT) i++;
    if (i >= len) return len;
    if (b[i + 1] === SLASH) {
      if (isTag(b, i + 2, 'triangles')) return i;
      i += 2;
      continue;
    }
    i++;
    while (i < len && b[i] > 32 && b[i] !== GT) i++;

    let v1 = 0, v2 = 0, v3 = 0;
    let pid = -1, p1 = 0;
    let paintStart = 0, paintEnd = 0;
    for (let n; (n = nextAttr(b, i, len)) !== -1; i = n) {
      const s = attr.nameStart;
      const size = attr.nameEnd - s;
      if (size === 2 && b[s] === 118) { // v1 v2 v3
        const v = parseIndex(b, attr.valueStart, attr.valueEnd);
        if (b[s + 1] === 49) v1 = v;
        else if (b[s + 1] === 50) v2 = v;
        else v3 = v;
      } else if (size === 2 && b[s] === 112 && b[s + 1] === 49) p1 = parseIndex(b, attr.valueStart, attr.valueEnd);
      else if (size === 3 && b[s] === 112 && b[s + 1] === 105) pid = parseIndex(b, attr.valueStart, attr.valueEnd);
      else if (size > 10 && (isTag(b, s, 'paint_color') || isTag(b, s, 'mmu_segmentation'))) {
        paintStart = attr.valueStart;
        paintEnd = attr.valueEnd;
      }
    }

    const total = count();
    if (v1 >= total || v2 >= total || v3 >= total) continue; // corrupt face

    if (paintEnd > paintStart) {
      splitPainted(b, paintStart, paintEnd, mesh, v1, v2, v3);
    } else if (pid !== -1) {
      const slot = colorOf(pid, p1);
      (slot ? groupFor(groups, slot) : base).push3(v1, v2, v3);
    } else {
      base.push3(v1, v2, v3);
    }
  }
}

function groupFor(groups, slot) {
  let g = groups.get(slot);
  if (!g) groups.set(slot, (g = new Grow(Uint32Array, 384)));
  return g;
}

/**
 * Decodes one paint_color string. The string holds nibbles in reverse order: the low two bits are the
 * number of split sides, the high two bits the filament (leaf) or the special side (split triangle).
 * Mirrors TriangleSelector::deserialize / perform_split in Bambu Studio.
 */
function splitPainted(b, start, end, mesh, v1, v2, v3) {
  const { positions, groups } = mesh;
  let cursor = end - 1;
  let ok = true;

  const nibble = () => {
    if (cursor < start) { ok = false; return 0; }
    const c = b[cursor--];
    if (c >= 48 && c <= 57) return c - 48;
    if (c >= 65 && c <= 70) return c - 55;
    if (c >= 97 && c <= 102) return c - 87;
    ok = false;
    return 0;
  };

  const midpoint = (i, j) => {
    const p = positions.data;
    positions.push3(
      (p[i * 3] + p[j * 3]) / 2,
      (p[i * 3 + 1] + p[j * 3 + 1]) / 2,
      (p[i * 3 + 2] + p[j * 3 + 2]) / 2
    );
    return positions.length / 3 - 1;
  };

  const walk = (a, c, d) => {
    const code = nibble();
    const sides = code & 3;
    if (!ok || sides === 0) {
      let state = ok ? code >> 2 : 0;
      if (state === 3) {
        let extra = nibble();
        while (ok && extra === 15) { state += 15; extra = nibble(); }
        state += extra;
      }
      groupFor(groups, ok ? state : 0).push3(a, c, d);
      return;
    }

    const side = code >> 2;
    const tri = [a, c, d];
    const p0 = tri[side % 3];
    const p1 = tri[(side + 1) % 3];
    const p2 = tri[(side + 2) % 3];
    let children;
    if (sides === 1) {
      const m = midpoint(p1, p2);
      children = [[p0, p1, m], [m, p2, p0]];
    } else if (sides === 2) {
      const m = midpoint(p0, p1);
      const n = midpoint(p0, p2);
      children = [[p0, m, n], [m, p1, n], [p1, p2, n]];
    } else {
      const m = midpoint(p0, p1);
      const n = midpoint(p1, p2);
      const o = midpoint(p2, p0);
      children = [[p0, m, o], [m, p1, n], [n, p2, o], [m, n, o]];
    }
    // Children are stored last to first
    for (let k = children.length - 1; k >= 0; k--) walk(...children[k]);
  };

  walk(v1, v2, v3);
}

// ─────────────────────────────────────
// Model files
// ─────────────────────────────────────

function parseTransform(text) {
  if (!text) return IDENTITY;
  const m = text.trim().split(/\s+/).map(Number);
  return m.length === 12 && m.every(Number.isFinite) ? m : IDENTITY;
}

/** Row-vector 4×3 matrices: applies `a` first, then `b`. */
function multiply(a, b) {
  if (a === IDENTITY) return b;
  if (b === IDENTITY) return a;
  const r = new Array(12);
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 3; col++) {
      r[row * 3 + col] =
        a[row * 3] * b[col] + a[row * 3 + 1] * b[3 + col] + a[row * 3 + 2] * b[6 + col] + (row === 3 ? b[9 + col] : 0);
    }
  }
  return r;
}

function normalizePath(path) {
  return path.replace(/^\/+/, '');
}

/** Parses one .model part. `palette` collects the colours defined by standard 3MF materials. */
function parseModel(bytes, palette) {
  const model = { objects: new Map(), items: [] };
  const colorGroups = new Map();
  let scale = 1;
  let object = null;
  let colors = null;

  const colorOf = (pid, index) => colorGroups.get(pid)?.[index] || 0;
  const paletteSlot = (hex) => {
    const m = /^#?([0-9a-f]{6})/i.exec(hex || '');
    if (!palette || !m) return 0;
    const color = `#${m[1].toUpperCase()}`;
    let slot = palette.indexOf(color);
    if (slot === -1) slot = palette.push(color) - 1;
    return slot + 1;
  };

  scanXml(
    bytes,
    (name, attrs, contentStart) => {
      switch (name) {
        case 'model':
          scale = UNIT_TO_MM[attrs.unit] ?? 1;
          break;
        case 'basematerials':
        case 'colorgroup':
          colorGroups.set(Number(attrs.id), (colors = []));
          break;
        case 'base':
          colors?.push(paletteSlot(attrs.displaycolor));
          break;
        case 'color':
          colors?.push(paletteSlot(attrs.color));
          break;
        case 'object':
          object = {
            slot: attrs.pid ? colorOf(Number(attrs.pid), Number(attrs.pindex) || 0) : 0,
            mesh: null,
            components: [],
          };
          model.objects.set(attrs.id, object);
          break;
        case 'component':
          object?.components.push({
            objectId: attrs.objectid,
            path: attrs['p:path'] ? normalizePath(attrs['p:path']) : null,
            transform: scaleOffset(parseTransform(attrs.transform), scale),
          });
          break;
        case 'item':
          model.items.push({
            objectId: attrs.objectid,
            path: attrs['p:path'] ? normalizePath(attrs['p:path']) : null,
            transform: scaleOffset(parseTransform(attrs.transform), scale),
          });
          break;
        case 'vertices':
          if (object) {
            object.mesh = { positions: new Grow(Float32Array, 3072), groups: new Map([[0, new Grow(Uint32Array, 6144)]]) };
            return readVertices(bytes, contentStart, object.mesh.positions, scale);
          }
          break;
        case 'triangles':
          if (object?.mesh) return readTriangles(bytes, contentStart, object.mesh, colorOf);
          break;
      }
    },
    (name) => {
      if (name === 'object') object = null;
      else if (name === 'basematerials' || name === 'colorgroup') colors = null;
    }
  );
  return model;
}

function scaleOffset(m, scale) {
  return scale === 1 ? m : [...m.slice(0, 9), m[9] * scale, m[10] * scale, m[11] * scale];
}

/** Metadata/model_settings.config: extruders, volume types and plates. */
function parseModelSettings(bytes) {
  const objects = new Map();
  const plates = [];
  if (!bytes) return { objects, plates };

  let object = null;
  let part = null;
  let plate = null;
  let instance = null;
  scanXml(
    bytes,
    (name, attrs) => {
      if (name === 'object') objects.set(attrs.id, (object = { extruder: 0, parts: [] }));
      else if (name === 'part') object?.parts.push((part = { id: attrs.id, subtype: attrs.subtype || 'normal_part', extruder: 0 }));
      else if (name === 'plate') plates.push((plate = { name: '', instances: [] }));
      else if (name === 'model_instance') plate?.instances.push((instance = { objectId: '', instanceId: 0 }));
      else if (name === 'metadata') {
        const { key, value } = attrs;
        if (instance) {
          if (key === 'object_id') instance.objectId = value;
          else if (key === 'instance_id') instance.instanceId = Number(value) || 0;
        } else if (plate) {
          if (key === 'plater_name') plate.name = value;
        } else if (part) {
          if (key === 'extruder') part.extruder = Number(value) || 0;
        } else if (object) {
          if (key === 'extruder') object.extruder = Number(value) || 0;
        }
      }
    },
    (name) => {
      if (name === 'object') object = null;
      else if (name === 'part') part = null;
      else if (name === 'plate') plate = null;
      else if (name === 'model_instance') instance = null;
    }
  );
  return { objects, plates };
}

function rootModelPath(getEntry) {
  let path = null;
  const rels = getEntry('_rels/.rels');
  if (rels) {
    scanXml(rels, (name, attrs) => {
      if (name === 'Relationship' && /3dmodel$/i.test(attrs.Type || '')) path ??= normalizePath(attrs.Target || '');
    });
  }
  return path && getEntry(path) ? path : '3D/3dmodel.model';
}

// ─────────────────────────────────────
// Bounds
// ─────────────────────────────────────

const emptyBounds = () => [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];

function growBounds(bounds, positions, m) {
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2];
    const px = x * m[0] + y * m[3] + z * m[6] + m[9];
    const py = x * m[1] + y * m[4] + z * m[7] + m[10];
    const pz = x * m[2] + y * m[5] + z * m[8] + m[11];
    if (px < bounds[0]) bounds[0] = px;
    if (py < bounds[1]) bounds[1] = py;
    if (pz < bounds[2]) bounds[2] = pz;
    if (px > bounds[3]) bounds[3] = px;
    if (py > bounds[4]) bounds[4] = py;
    if (pz > bounds[5]) bounds[5] = pz;
  }
}

function mergeBounds(a, b) {
  for (let k = 0; k < 3; k++) {
    a[k] = Math.min(a[k], b[k]);
    a[k + 3] = Math.max(a[k + 3], b[k + 3]);
  }
}

// ─────────────────────────────────────
// Public API
// ─────────────────────────────────────

/** Where Bambu Studio puts plate `index` out of `count` in its shared coordinate space. */
export function plateOrigin(index, count, [width, depth]) {
  const root = Math.sqrt(count);
  const rounded = Math.round(root);
  const cols = root > rounded ? rounded + 1 : rounded;
  return [(index % cols) * width * (1 + PLATE_GAP), -Math.floor(index / cols) * depth * (1 + PLATE_GAP)];
}

/**
 * @param getEntry      (path) => Uint8Array | null
 * @param filamentCount filaments in the project; 0 means "use the standard 3MF colours"
 * @param sourceBed     [width, depth] of the printer the project was made for, if known
 * @param bed           [width, depth] of the bed to place the plates on
 */
export function parseThreeMF(getEntry, { filamentCount = 0, sourceBed = null, bed = [256, 256] } = {}) {
  const palette = filamentCount ? null : [];
  const models = new Map();
  const loadModel = (path) => {
    if (!models.has(path)) {
      const bytes = getEntry(path);
      models.set(path, bytes ? parseModel(bytes, palette) : null);
    }
    return models.get(path);
  };

  const rootPath = rootModelPath(getEntry);
  const root = loadModel(rootPath);
  if (!root) throw new Error('This archive has no 3D model inside');
  const config = parseModelSettings(getEntry('Metadata/model_settings.config'));

  const meshes = [];
  const meshIndex = new Map(); // mesh → index in `meshes`

  const addMesh = (mesh) => {
    let index = meshIndex.get(mesh);
    if (index === undefined) {
      index = meshes.length;
      meshIndex.set(mesh, index);
      const lists = [...mesh.groups].filter(([, list]) => list.length > 0);
      const total = lists.reduce((sum, [, list]) => sum + list.length, 0);
      const indices = new Uint32Array(total);
      const groups = [];
      let offset = 0;
      for (const [slot, list] of lists) {
        indices.set(list.view(), offset);
        groups.push({ slot, start: offset, count: list.length });
        offset += list.length;
      }
      meshes.push({ positions: mesh.positions.view().slice(), indices, groups });
    }
    return index;
  };

  // Collects every printed mesh below an object
  const collect = (path, objectId, transform, slot, out, depth = 0) => {
    const object = loadModel(path)?.objects.get(objectId);
    if (!object || depth > 16) return;
    if (object.mesh?.positions.length) {
      out.push({ mesh: addMesh(object.mesh), matrix: transform, slot: slot || object.slot || 0 });
    }
    const settings = depth === 0 ? config.objects.get(objectId) : null;
    object.components.forEach((c, i) => {
      const part = settings?.parts.find((p) => p.id === c.objectId) ?? settings?.parts[i];
      if (part && HELPER_VOLUMES.has(part.subtype)) return;
      collect(c.path || path, c.objectId, multiply(c.transform, transform), part?.extruder || slot || object.slot, out, depth + 1);
    });
  };

  const seen = new Map();
  const items = root.items.map((item) => {
    const instanceId = seen.get(item.objectId) ?? 0;
    seen.set(item.objectId, instanceId + 1);
    const settings = config.objects.get(item.objectId);
    const parts = [];
    const extruder = settings?.extruder || settings?.parts.find((p) => p.extruder)?.extruder || 0;
    collect(item.path || rootPath, item.objectId, item.transform, extruder, parts);

    const bounds = emptyBounds();
    for (const part of parts) growBounds(bounds, meshes[part.mesh].positions, part.matrix);
    return { key: `${item.objectId}#${instanceId}`, parts, bounds };
  }).filter((item) => item.parts.length > 0);

  // Group the items by plate
  const byKey = new Map(items.map((item) => [item.key, item]));
  let groups = config.plates.map((p, i) => ({
    index: i + 1,
    name: p.name,
    origin: sourceBed ? plateOrigin(i, config.plates.length, sourceBed) : null,
    items: p.instances.map((n) => byKey.get(`${n.objectId}#${n.instanceId}`)).filter(Boolean),
  }));
  const placed = new Set(groups.flatMap((g) => g.items));
  const loose = items.filter((item) => !placed.has(item));
  if (placed.size === 0) groups = items.length ? [{ index: 1, name: '', origin: null, items }] : [];
  else if (loose.length) groups.push({ index: 0, name: 'Outside plates', origin: null, items: loose });

  const sameBed = sourceBed && Math.abs(sourceBed[0] - bed[0]) < 1 && Math.abs(sourceBed[1] - bed[1]) < 1;
  const plates = groups.map(({ index, name, origin, items: plateItems }) => {
    const instances = plateItems.flatMap((item) => item.parts);
    if (!instances.length) return { index, name, instances, slots: [], bounds: null, offset: [0, 0, 0] };

    const bounds = emptyBounds();
    plateItems.forEach((item) => mergeBounds(bounds, item.bounds));
    const cx = (bounds[0] + bounds[3]) / 2;
    const cy = (bounds[1] + bounds[4]) / 2;
    // Keep the designer's placement when it was made for the same bed, otherwise centre it
    const [ox, oy] = origin ?? [0, 0];
    const keep = sameBed && origin && cx - ox > 0 && cx - ox < bed[0] && cy - oy > 0 && cy - oy < bed[1];
    const offset = keep ? [-ox, -oy, -bounds[2]] : [bed[0] / 2 - cx, bed[1] / 2 - cy, -bounds[2]];

    const slots = new Set(instances.flatMap((part) => meshes[part.mesh].groups.map((g) => g.slot || part.slot || 1)));
    return {
      index,
      name,
      instances,
      slots: [...slots].sort((a, b) => a - b),
      bounds: bounds.map((v, k) => v + offset[k % 3]),
      offset,
    };
  });

  return { meshes, plates, palette: palette || [] };
}
