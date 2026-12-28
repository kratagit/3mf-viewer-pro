// Builds small, Bambu Studio-style 3MF archives for the tests.
import { zipSync, strToU8 } from 'three/addons/libs/fflate.module.js';

const NS =
  'unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" ' +
  'xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06"';

// 1×1 transparent PNG padded past the "too small to be a thumbnail" limit
export const PNG = Buffer.concat([
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64'
  ),
  Buffer.alloc(300),
]);

/** Axis-aligned box with its base centred on the origin. `paint` maps a triangle index to a paint_color string. */
export function boxMesh(w, d, h, paint = {}) {
  const x = w / 2;
  const y = d / 2;
  const v = [
    [-x, -y, 0], [x, -y, 0], [x, y, 0], [-x, y, 0],
    [-x, -y, h], [x, -y, h], [x, y, h], [-x, y, h],
  ];
  const t = [
    [0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4],
    [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7],
  ];
  return meshXml(v, t, paint);
}

/** Bumpy sphere with roughly `triangles` faces, used for load tests. */
export function sphereMesh(radius, triangles) {
  const rows = Math.max(3, Math.round(Math.sqrt(triangles / 4)));
  const cols = rows * 2;
  const v = [];
  const t = [];
  for (let i = 0; i <= rows; i++) {
    const phi = (Math.PI * i) / rows;
    for (let j = 0; j < cols; j++) {
      const th = (2 * Math.PI * j) / cols;
      const r = radius * (1 + 0.03 * Math.sin(12 * th) * Math.sin(9 * phi));
      v.push([r * Math.sin(phi) * Math.cos(th), r * Math.sin(phi) * Math.sin(th), radius * 1.03 + r * Math.cos(phi)]);
    }
  }
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const a = i * cols + j;
      const b = i * cols + ((j + 1) % cols);
      t.push([a, a + cols, b], [b, a + cols, b + cols]);
    }
  }
  return meshXml(v, t);
}

function meshXml(vertices, triangles, paint = {}) {
  const f = (n) => String(+n.toFixed(6));
  return (
    '<mesh><vertices>\n' +
    vertices.map(([x, y, z]) => `<vertex x="${f(x)}" y="${f(y)}" z="${f(z)}"/>`).join('\n') +
    '\n</vertices><triangles>\n' +
    triangles
      .map(([a, b, c], i) => `<triangle v1="${a}" v2="${b}" v3="${c}"${paint[i] ? ` paint_color="${paint[i]}"` : ''}/>`)
      .join('\n') +
    '\n</triangles></mesh>'
  );
}

export const move = (x, y, z = 0) => `1 0 0 0 1 0 0 0 1 ${x} ${y} ${z}`;

/**
 * objects:  [{ id, name, extruder, parts: [{ id, mesh, subtype, extruder, transform }] }]
 * items:    [{ object, transform }]            (build order)
 * plates:   [{ name, items: [[objectId, instanceId]] }]
 * settings: project_settings.config overrides, or null to leave the file out
 * sliceInfo: raw slice_info.config XML
 */
export function bambuProject({ title = 'Test', objects, items, plates = [], settings = {}, sliceInfo, level = 1 }) {
  const files = {
    '_rels/.rels': strToU8(
      '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'
    ),
  };
  const parents = objects.map((o) => {
    const path = `3D/Objects/object_${o.id}.model`;
    files[path] = strToU8(
      `<?xml version="1.0" encoding="UTF-8"?>\n<model ${NS}><resources>` +
        o.parts.map((p) => `<object id="${p.id}" type="model">${p.mesh}</object>`).join('') +
        '</resources><build/></model>'
    );
    return (
      `<object id="${o.id}" type="model"><components>` +
      o.parts
        .map((p) => `<component p:path="/${path}" objectid="${p.id}" transform="${p.transform || move(0, 0)}"/>`)
        .join('') +
      '</components></object>'
    );
  });

  files['3D/3dmodel.model'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8"?>\n<model ${NS} requiredextensions="p">` +
      `<metadata name="Application">BambuStudio-02.00.02.01</metadata><metadata name="Title">${title}</metadata>` +
      `<metadata name="Designer">Jan &amp; Ola</metadata><resources>${parents.join('')}</resources><build>` +
      items.map((i) => `<item objectid="${i.object}" transform="${i.transform}" printable="1"/>`).join('') +
      '</build></model>'
  );

  const meta = (k, v) => `<metadata key="${k}" value="${v}"/>`;
  files['Metadata/model_settings.config'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8"?>\n<config>' +
      objects
        .map(
          (o) =>
            `<object id="${o.id}">${meta('name', o.name || `Object ${o.id}`)}${meta('extruder', o.extruder || 1)}` +
            o.parts
              .map(
                (p) =>
                  `<part id="${p.id}" subtype="${p.subtype || 'normal_part'}">${meta('name', `Part ${p.id}`)}` +
                  `${p.extruder ? meta('extruder', p.extruder) : ''}</part>`
              )
              .join('') +
            '</object>'
        )
        .join('') +
      plates
        .map(
          (p, i) =>
            `<plate>${meta('plater_id', i + 1)}${meta('plater_name', p.name || '')}` +
            p.items
              .map(([o, n]) => `<model_instance>${meta('object_id', o)}${meta('instance_id', n)}</model_instance>`)
              .join('') +
            '</plate>'
        )
        .join('') +
      '</config>'
  );

  if (settings) {
    files['Metadata/project_settings.config'] = strToU8(
      JSON.stringify({
        printer_model: 'Bambu Lab A1',
        printer_settings_id: 'Bambu Lab A1 0.4 nozzle',
        print_settings_id: '0.20mm Standard @BBL A1',
        printable_area: ['0x0', '256x0', '256x256', '0x256'],
        nozzle_diameter: ['0.4'],
        layer_height: '0.2',
        wall_loops: '2',
        sparse_infill_density: '15%',
        enable_support: '0',
        curr_bed_type: 'Textured PEI Plate',
        filament_type: ['PLA', 'PLA'],
        filament_colour: ['#00AE42', '#C12E1F'],
        filament_vendor: ['Bambu Lab', 'Bambu Lab'],
        filament_settings_id: ['Bambu PLA Basic @BBL A1', 'Bambu PLA Basic @BBL A1'],
        nozzle_temperature: ['220', '220'],
        textured_plate_temp: ['65', '65'],
        required_nozzle_HRC: ['3', '3'],
        ...settings,
      })
    );
  }
  if (sliceInfo) files['Metadata/slice_info.config'] = strToU8(sliceInfo);
  (plates.length ? plates : [{}]).forEach((_, i) => {
    files[`Metadata/plate_${i + 1}.png`] = new Uint8Array(PNG);
  });
  return Buffer.from(zipSync(files, { level }));
}
