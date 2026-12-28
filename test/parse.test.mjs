import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strToU8 } from 'three/addons/libs/fflate.module.js';
import { parseThreeMF, plateOrigin } from '../src/threemf-parse.js';
import { bambuProject, boxMesh, move } from './helpers/make-3mf.mjs';

const A1 = [256, 256];
const parse = (options, parseOptions = { filamentCount: 2, sourceBed: A1 }) => {
  const files = unzipSync(bambuProject(options));
  return parseThreeMF((path) => files[path] || null, parseOptions);
};
const near = (actual, expected) => {
  assert.equal(actual.length, expected.length);
  actual.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) < 0.01, `${actual} is not close to ${expected}`));
};
const box = (id, extra = {}) => ({ id, parts: [{ id: id + 100, mesh: boxMesh(20, 20, 10), ...extra }] });

test('plates are laid out in a grid like in Bambu Studio', () => {
  near(plateOrigin(0, 1, A1), [0, 0]);
  near(plateOrigin(1, 2, A1), [307.2, 0]);
  near(plateOrigin(2, 4, A1), [0, -307.2]);
  near(plateOrigin(4, 5, A1), [307.2, -307.2]); // 5 plates → 3 columns
});

test('every plate keeps its own placement on the A1 bed', () => {
  const { plates } = parse({
    objects: [box(1)],
    items: [{ object: 1, transform: move(50, 60) }, { object: 1, transform: move(307.2 + 200, 100) }],
    plates: [{ name: 'Lid', items: [[1, 0]] }, { items: [[1, 1]] }, { items: [] }],
  });
  assert.deepEqual(plates.map((p) => [p.index, p.name, p.instances.length]), [[1, 'Lid', 1], [2, '', 1], [3, '', 0]]);
  near(plates[0].bounds, [40, 50, 0, 60, 70, 10]);
  near(plates[1].bounds, [190, 90, 0, 210, 110, 10]);
});

test('projects made for another bed size are centred', () => {
  const project = {
    objects: [box(1)],
    items: [{ object: 1, transform: move(300, 300, 5) }],
    plates: [{ items: [[1, 0]] }],
  };
  near(parse(project, { filamentCount: 2, sourceBed: [350, 320] }).plates[0].bounds, [118, 118, 0, 138, 138, 10]);
  near(parse(project, { filamentCount: 2, sourceBed: null }).plates[0].bounds, [118, 118, 0, 138, 138, 10]);
});

test('objects outside every plate stay visible', () => {
  const { plates } = parse({
    objects: [box(1)],
    items: [{ object: 1, transform: move(50, 50) }, { object: 1, transform: move(-200, 50) }],
    plates: [{ items: [[1, 0]] }],
  });
  assert.deepEqual(plates.map((p) => [p.index, p.instances.length]), [[1, 1], [0, 1]]);
});

test('modifier volumes are not drawn and part extruders win over the object', () => {
  const { plates } = parse({
    objects: [{
      id: 1,
      extruder: 1,
      parts: [
        { id: 2, mesh: boxMesh(10, 10, 10), extruder: 2 },
        { id: 3, mesh: boxMesh(90, 90, 90), subtype: 'modifier_part' },
        { id: 4, mesh: boxMesh(10, 10, 10), transform: move(20, 0) },
      ],
    }],
    items: [{ object: 1, transform: move(100, 100) }],
  });
  assert.deepEqual(plates[0].instances.map((i) => i.slot), [2, 1]);
  near(plates[0].bounds.slice(3), [143, 133, 10]);
});

test('painted triangles are split per filament without changing the surface', () => {
  const area = ({ positions, indices }, { start, count }) => {
    let sum = 0;
    for (let i = start; i < start + count; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => positions.subarray(indices[i + k] * 3, indices[i + k] * 3 + 3));
      const u = b.map((v, k) => v - a[k]);
      const w = c.map((v, k) => v - a[k]);
      sum += Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2;
    }
    return Math.round(sum * 100) / 100;
  };
  // Face area is 50. "8" = filament 2, "0C" = filament 3. The low digit 3/1/2 splits a face
  // into 4/2/3 parts; children are read from the end of the string.
  const paint = { 0: '8', 1: '0C', 2: '88483', 4: '481', 6: '8482' };
  const { meshes } = parse({ objects: [{ id: 1, parts: [{ id: 2, mesh: boxMesh(10, 10, 10, paint) }] }], items: [{ object: 1, transform: move(0, 0) }] });
  const areas = Object.fromEntries(meshes[0].groups.map((g) => [g.slot, area(meshes[0], g)]));
  assert.deepEqual(Object.keys(areas), ['0', '1', '2', '3']);
  assert.equal(areas[3], 50);
  assert.equal(Object.values(areas).reduce((a, b) => a + b), 600);
  assert.equal(areas[1] % 12.5, 0);
});

test('malformed paint falls back to the base filament', () => {
  const { meshes } = parse({ objects: [{ id: 1, parts: [{ id: 2, mesh: boxMesh(10, 10, 10, { 0: 'ZZ', 1: '3' }) }] }], items: [{ object: 1, transform: move(0, 0) }] });
  assert.deepEqual(meshes[0].groups.map((g) => g.slot), [0]);
});

test('plain 3MF files: units, comments, exponents, colours and prefixed tags', () => {
  const xml = `<?xml version="1.0"?><!-- <object id="9"> --><model unit="centimeter" xmlns:m="x"><resources>
    <m:colorgroup id="5"><m:color color="#ff0000FF"/><m:color color="#0000FF"/></m:colorgroup>
    <object id="1" pid="5" pindex="1"><mesh><vertices>
      <vertex x="0" y='0' z="0"/><vertex z="0" y="0" x="1e0"></vertex><vertex x="-0.5E+1" y=".25" z="+2" />
    </vertices><triangles><triangle v1="0" v2="1" v3="2"/><triangle v1="0" v2="1" v3="2" pid="5" p1="0"/><triangle v1="0" v2="1" v3="99"/></triangles></mesh></object>
    </resources><build><item objectid="1" transform="1 0 0 0 1 0 0 0 1 2 0 0"/></build></model>`;
  const files = { '3D/3dmodel.model': strToU8(xml) };
  const { meshes, plates, palette } = parseThreeMF((p) => files[p] || null);
  near([...meshes[0].positions], [0, 0, 0, 10, 0, 0, -50, 2.5, 20]);
  assert.deepEqual(palette, ['#FF0000', '#0000FF']);
  assert.deepEqual(meshes[0].groups.map((g) => [g.slot, g.count]), [[0, 3], [1, 3]]);
  assert.equal(plates[0].instances[0].slot, 2);
  near(plates[0].bounds, [98, 126.75, 0, 158, 129.25, 20]);
});

test('archives without a model give a clear error, sliced-only ones an empty plate', () => {
  assert.throws(() => parseThreeMF(() => null), /no 3D model/);
  const { plates } = parse({ objects: [], items: [], plates: [{ items: [] }] });
  assert.ok(plates.every((p) => p.instances.length === 0));
});
