// ============================================
// 3D viewer: shows one plate at a time on a Bambu Lab A1 bed.
// Uses printer coordinates: millimetres, Z up, origin at the front-left corner.
// ============================================

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const A1_BED = [256, 256];
const DEFAULT_COLOR = '#00AE42';

const AUTO_ROTATE_SPEED = 2;
const AUTO_ROTATE_RAMP_SECONDS = 3;

const CONTROLS_IDLE = -1; // OrbitControls state when nothing is being dragged

export class ModelViewer {
  constructor(canvas) {
    this.canvas = canvas;
    this.wireframe = false;
    this.plates = [];
    this.plateGroups = [];
    this.geometries = [];
    this.materials = new Map(); // filament slot → material
    this.worker = null;
    this.frame = 0;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x1c1d21);

    this.camera = new THREE.PerspectiveCamera(45, 1, 1, 5000);
    this.camera.up.set(0, 0, 1);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 5;
    this.controls.maxDistance = 2000;
    // Frames are drawn only when something changes
    this.controls.addEventListener('change', () => this.invalidate());
    canvas.addEventListener('wheel', (e) => this._zoomWhileDragging(e), { capture: true, passive: false });

    this.clock = new THREE.Clock();
    this._addLights();
    this._addBed();
    this.resetCamera();

    new ResizeObserver(() => this._resize()).observe(canvas.parentElement);
    this._resize();
  }

  // ── Scene ──

  _addLights() {
    const sky = new THREE.HemisphereLight(0xffffff, 0x8a8a90, 1.7);
    sky.position.set(0, 0, 1);
    // The key light and its target follow the camera, so the side you look at is never in the dark
    const key = new THREE.DirectionalLight(0xffffff, 1.7);
    key.position.set(-0.5, 0.7, 1);
    this.camera.add(key, key.target);
    this.scene.add(sky, this.camera);
  }

  _addBed() {
    const [w, d] = A1_BED;
    const bed = new THREE.Group();

    const plate = new THREE.Mesh(
      new THREE.PlaneGeometry(w, d),
      new THREE.MeshBasicMaterial({ color: 0x2b2c31, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 })
    );
    plate.position.set(w / 2, d / 2, -0.05);
    bed.add(plate);

    const minor = [];
    const major = [];
    for (let v = 0; v <= w; v += 10) {
      const target = v % 50 === 0 ? major : minor;
      target.push(v, 0, 0, v, d, 0, 0, v, 0, w, v, 0);
    }
    bed.add(lines(minor, 0x36373d), lines(major, 0x4a4b53));

    bed.add(lines([0, 0, 0, w, 0, 0, w, 0, 0, w, d, 0, w, d, 0, 0, d, 0, 0, d, 0, 0, 0, 0], 0x00ae42));

    const label = textPlane('Bambu Lab A1', 60);
    label.position.set(w / 2, -9, 0);
    bed.add(label);
    this.scene.add(bed);
  }

  _resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas.parentElement;
    if (!w || !h) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    // Draw right away: resizing clears the canvas
    this.renderer.render(this.scene, this.camera);
  }

  // ── Rendering on demand ──

  invalidate() {
    if (!this.frame) this.frame = requestAnimationFrame(() => this._render());
  }

  _render() {
    this.frame = 0;
    if (!this.canvas.offsetParent) return; // view is closed
    const delta = Math.min(this.clock.getDelta(), 0.1);
    if (this.controls.autoRotate) {
      this.controls.autoRotateSpeed = Math.min(AUTO_ROTATE_SPEED, this.controls.autoRotateSpeed + (AUTO_ROTATE_SPEED * delta) / AUTO_ROTATE_RAMP_SECONDS);
    }
    this.controls.update(delta); // fires "change" while the camera is moving
    this.renderer.render(this.scene, this.camera);
    if (this.controls.autoRotate) this.invalidate();
  }

  // ── Loading ──

  /**
   * Loads a file and resolves with the parsed plates, or with null when another load replaced this one.
   * `colors` lists the project's filament colours.
   */
  async load(url, { colors = [], sourceBed = null, onProgress } = {}) {
    this.clear();
    const worker = new Worker(new URL('./threemf-worker.js', import.meta.url), { type: 'module' });
    this.worker = worker;

    const result = await new Promise((resolve, reject) => {
      this.cancelLoad = () => resolve(null);
      worker.onmessage = ({ data }) => {
        if (data.type === 'progress') onProgress?.(data.stage, data.value);
        else if (data.type === 'done') resolve(data.result);
        else reject(new Error(data.message));
      };
      worker.onerror = (e) => reject(new Error(e.message || 'The model parser could not start'));
      worker.postMessage({ url, options: { filamentCount: colors.length, sourceBed, bed: A1_BED } });
    }).finally(() => worker.terminate());

    if (!result || this.worker !== worker) return null;
    this.worker = null;
    this._build(result, colors.length ? colors : result.palette);
    return this.plates;
  }

  _build({ meshes, plates }, colors) {
    this.geometries = meshes.map((mesh) => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
      geometry.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
      mesh.groups.forEach((g, i) => geometry.addGroup(g.start, g.count, i));
      return geometry;
    });

    this.plates = plates;
    this.plateGroups = plates.map((plate) => {
      const group = new THREE.Group();
      group.position.fromArray(plate.offset);
      for (const part of plate.instances) {
        const materials = meshes[part.mesh].groups.map((g) => this._material(g.slot || part.slot || 1, colors));
        const object = new THREE.Mesh(this.geometries[part.mesh], materials.length === 1 ? materials[0] : materials);
        const m = part.matrix;
        object.matrix.set(m[0], m[3], m[6], m[9], m[1], m[4], m[7], m[10], m[2], m[5], m[8], m[11], 0, 0, 0, 1);
        object.matrixAutoUpdate = false;
        group.add(object);
      }
      group.visible = false;
      this.scene.add(group);
      return group;
    });
  }

  _material(slot, colors) {
    let material = this.materials.get(slot);
    if (!material) {
      material = new THREE.MeshStandardMaterial({
        color: colors[slot - 1] || DEFAULT_COLOR,
        roughness: 0.65,
        metalness: 0,
        flatShading: true, // crisp edges, and no normals to compute or store
        side: THREE.DoubleSide,
        wireframe: this.wireframe,
      });
      this.materials.set(slot, material);
    }
    return material;
  }

  /** Drops the current model and stops a running load. */
  clear() {
    this.worker?.terminate();
    this.worker = null;
    this.cancelLoad?.();
    this.cancelLoad = null;
    this.plateGroups.forEach((group) => this.scene.remove(group));
    this.geometries.forEach((geometry) => geometry.dispose());
    this.materials.forEach((material) => material.dispose());
    this.plates = [];
    this.plateGroups = [];
    this.geometries = [];
    this.materials.clear();
    this.invalidate();
  }

  // ── Controls ──

  /** OrbitControls ignores the wheel while a mouse button is held, so the drag is set aside for that one event. */
  _zoomWhileDragging(event) {
    const { state } = this.controls;
    if (state === CONTROLS_IDLE) return;
    event.stopImmediatePropagation();
    this.controls.state = CONTROLS_IDLE;
    this.controls._onMouseWheel(event);
    this.controls.state = state;
  }

  showPlate(index) {
    this.activePlate = this.plates[index] || null;
    this.plateGroups.forEach((group, i) => { group.visible = i === index; });
    this.resetCamera();
  }

  resetCamera() {
    this._frameBox(this.activePlate?.bounds ?? [0, 0, 0, ...A1_BED, 0]);
  }

  _frameBox([x0, y0, z0, x1, y1, z1]) {
    const center = new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    const radius = Math.max(15, Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2);
    const fov = THREE.MathUtils.degToRad(this.camera.fov);
    const fit = Math.min(1, this.camera.aspect); // portrait screens need more distance
    const distance = (radius / Math.sin(fov / 2) / fit) * 1.15;
    const direction = new THREE.Vector3(0.45, -1, 0.65).normalize();
    this.camera.position.copy(center).addScaledVector(direction, distance);
    this.controls.target.copy(center);
    this.controls.update();
    this.invalidate();
  }

  toggleWireframe() {
    this.wireframe = !this.wireframe;
    this.materials.forEach((material) => { material.wireframe = this.wireframe; });
    this.invalidate();
    return this.wireframe;
  }

  setAutoRotate(on) {
    this.controls.autoRotate = on;
    this.controls.autoRotateSpeed = 0;
    this.invalidate();
  }

  setColor(hex) {
    this.materials.forEach((material) => material.color.set(hex));
    this.invalidate();
  }

  /** Main colour of the plate on screen. */
  getColor() {
    const material = this.materials.get(this.activePlate?.slots[0]);
    return material ? `#${material.color.getHexString()}` : DEFAULT_COLOR;
  }
}

function lines(points, color) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  return new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color }));
}

function textPlane(text, width) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 80;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#8E9297';
  ctx.font = '600 52px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 42);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return new THREE.Mesh(
    new THREE.PlaneGeometry(width, (width * canvas.height) / canvas.width),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false })
  );
}
