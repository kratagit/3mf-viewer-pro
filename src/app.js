// ============================================
// 3MF Viewer — Main Application
// IndexedDB Storage · .3mf Parsing · Three.js 3D · Settings Panel
// ============================================

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { ThreeMFLoader } from 'three/addons/loaders/3MFLoader.js';

// ─────────────────────────────────────
// Constants
// ─────────────────────────────────────

const DB_NAME = '3mf-viewer-db';
const DB_VERSION = 1;
const STORE_PROJECTS = 'projects';
const STORE_FILES = 'files';

// Settings categories — matching Bambu Studio layout (English)
const SETTINGS_CATEGORIES = [
  {
    id: 'quality',
    icon: '🔧',
    label: 'Quality',
    keys: [
      'layer_height', 'initial_layer_print_height', 'line_width',
      'initial_layer_line_width', 'outer_wall_line_width', 'inner_wall_line_width',
      'top_surface_line_width', 'infill_line_width', 'support_line_width',
      'resolution', 'slice_closing_radius', 'nozzle_diameter',
      'seam_position', 'wall_generator',
    ],
  },
  {
    id: 'strength',
    icon: '🛡️',
    label: 'Strength',
    keys: [
      'wall_loops', 'top_shell_layers', 'bottom_shell_layers',
      'top_shell_thickness', 'bottom_shell_thickness',
      'sparse_infill_density', 'sparse_infill_pattern',
      'infill_direction', 'infill_combination',
      'top_surface_pattern', 'bottom_surface_pattern',
      'internal_solid_infill_pattern',
      'detect_thin_wall', 'only_one_wall_top',
      'ensure_vertical_shell_thickness', 'wall_infill_order',
      'minimum_sparse_infill_area', 'infill_wall_overlap',
      'infill_anchor', 'infill_anchor_max',
    ],
  },
  {
    id: 'speed',
    icon: '⚡',
    label: 'Speed',
    keys: [
      'outer_wall_speed', 'inner_wall_speed', 'sparse_infill_speed',
      'internal_solid_infill_speed', 'top_surface_speed', 'gap_infill_speed',
      'support_speed', 'support_interface_speed', 'travel_speed',
      'initial_layer_speed', 'initial_layer_infill_speed', 'bridge_speed',
      'enable_overhang_speed', 'overhang_1_4_speed', 'overhang_2_4_speed',
      'overhang_3_4_speed', 'overhang_4_4_speed',
      'slow_down_for_layer_cooling', 'slow_down_min_speed',
      'default_acceleration', 'outer_wall_acceleration', 'inner_wall_acceleration',
      'initial_layer_acceleration', 'top_surface_acceleration',
      'travel_acceleration', 'default_jerk', 'outer_wall_jerk', 'inner_wall_jerk',
    ],
  },
  {
    id: 'temperature',
    icon: '🌡️',
    label: 'Temperature',
    keys: [
      'nozzle_temperature', 'nozzle_temperature_initial_layer',
      'nozzle_temperature_range_low', 'nozzle_temperature_range_high',
      'bed_temperature', 'bed_temperature_initial_layer',
      'chamber_temperatures',
      'hot_plate_temp', 'hot_plate_temp_initial_layer',
      'cool_plate_temp', 'cool_plate_temp_initial_layer',
      'eng_plate_temp', 'eng_plate_temp_initial_layer',
      'textured_plate_temp', 'textured_plate_temp_initial_layer',
    ],
  },
  {
    id: 'cooling',
    icon: '💨',
    label: 'Cooling',
    keys: [
      'fan_min_speed', 'fan_max_speed', 'overhang_fan_speed',
      'overhang_fan_threshold', 'close_fan_the_first_x_layers',
      'full_fan_speed_layer', 'fan_cooling_layer_time',
      'slow_down_layer_time', 'additional_cooling_fan_speed',
      'reduce_fan_stop_start_freq', 'auxiliary_fan',
    ],
  },
  {
    id: 'retraction',
    icon: '🔄',
    label: 'Retraction',
    keys: [
      'retraction_length', 'retract_length_toolchange', 'retraction_speed',
      'deretraction_speed', 'retract_when_changing_layer',
      'retraction_minimum_travel', 'retract_before_wipe',
      'wipe', 'wipe_distance', 'wipe_speed',
      'z_hop', 'z_hop_types',
      'retract_restart_extra', 'retract_restart_extra_toolchange',
      'long_retractions_when_cut', 'retraction_distances_when_cut',
    ],
  },
  {
    id: 'support',
    icon: '🏗️',
    label: 'Support',
    keys: [
      'enable_support', 'support_type', 'support_threshold_angle',
      'support_base_pattern', 'support_base_pattern_spacing',
      'support_interface_top_layers', 'support_interface_bottom_layers',
      'support_interface_pattern', 'support_interface_spacing',
      'support_object_xy_distance', 'support_top_z_distance', 'support_bottom_z_distance',
      'support_on_build_plate_only', 'support_critical_regions_only',
      'support_expansion', 'support_style',
      'tree_support_branch_angle', 'tree_support_branch_diameter',
      'tree_support_branch_distance', 'tree_support_wall_count',
      'independent_support_layer_height',
    ],
  },
  {
    id: 'filament',
    icon: '🧵',
    label: 'Filament',
    keys: [
      'filament_type', 'filament_diameter', 'filament_density',
      'filament_cost', 'filament_colour', 'filament_flow_ratio',
      'filament_max_volumetric_speed', 'filament_vendor',
      'filament_settings_id', 'temperature_vitrification',
    ],
  },
  {
    id: 'other',
    icon: '📋',
    label: 'Others',
    keys: [
      'print_sequence', 'timelapse_type', 'bed_type',
      'brim_type', 'brim_width', 'brim_object_gap',
      'skirt_loops', 'skirt_distance', 'skirt_height',
      'ironing_type', 'ironing_speed', 'ironing_flow',
      'ooze_prevention', 'prime_tower_enable', 'prime_tower_width',
      'flush_into_objects', 'flush_into_infill', 'flush_into_support',
      'gcode_flavor', 'reduce_infill_retraction_mode',
    ],
  },
];

// Human-readable labels (English, matching Bambu Studio)
const SETTING_LABELS = {
  layer_height: 'Layer Height',
  initial_layer_print_height: 'Initial Layer Height',
  line_width: 'Line Width',
  initial_layer_line_width: 'Initial Layer Line Width',
  outer_wall_line_width: 'Outer Wall Line Width',
  inner_wall_line_width: 'Inner Wall Line Width',
  top_surface_line_width: 'Top Surface Line Width',
  infill_line_width: 'Infill Line Width',
  support_line_width: 'Support Line Width',
  nozzle_diameter: 'Nozzle Diameter',
  wall_loops: 'Wall Loops',
  top_shell_layers: 'Top Shell Layers',
  bottom_shell_layers: 'Bottom Shell Layers',
  top_shell_thickness: 'Top Shell Thickness',
  bottom_shell_thickness: 'Bottom Shell Thickness',
  sparse_infill_density: 'Infill Density',
  sparse_infill_pattern: 'Infill Pattern',
  infill_direction: 'Infill Direction',
  top_surface_pattern: 'Top Surface Pattern',
  bottom_surface_pattern: 'Bottom Surface Pattern',
  internal_solid_infill_pattern: 'Internal Solid Infill Pattern',
  detect_thin_wall: 'Detect Thin Walls',
  only_one_wall_top: 'Only One Wall on Top',
  ensure_vertical_shell_thickness: 'Ensure Vertical Shell Thickness',
  wall_infill_order: 'Wall / Infill Order',
  outer_wall_speed: 'Outer Wall Speed',
  inner_wall_speed: 'Inner Wall Speed',
  sparse_infill_speed: 'Infill Speed',
  internal_solid_infill_speed: 'Internal Solid Infill Speed',
  top_surface_speed: 'Top Surface Speed',
  gap_infill_speed: 'Gap Infill Speed',
  support_speed: 'Support Speed',
  support_interface_speed: 'Support Interface Speed',
  travel_speed: 'Travel Speed',
  initial_layer_speed: 'Initial Layer Speed',
  initial_layer_infill_speed: 'Initial Layer Infill Speed',
  bridge_speed: 'Bridge Speed',
  enable_overhang_speed: 'Enable Overhang Speed',
  overhang_1_4_speed: 'Overhang Speed (10~25%)',
  overhang_2_4_speed: 'Overhang Speed (25~50%)',
  overhang_3_4_speed: 'Overhang Speed (50~75%)',
  overhang_4_4_speed: 'Overhang Speed (75~100%)',
  slow_down_for_layer_cooling: 'Slow Down for Cooling',
  slow_down_min_speed: 'Min Print Speed (Cooling)',
  default_acceleration: 'Normal Acceleration',
  outer_wall_acceleration: 'Outer Wall Acceleration',
  inner_wall_acceleration: 'Inner Wall Acceleration',
  initial_layer_acceleration: 'Initial Layer Acceleration',
  top_surface_acceleration: 'Top Surface Acceleration',
  travel_acceleration: 'Travel Acceleration',
  default_jerk: 'Normal Jerk',
  outer_wall_jerk: 'Outer Wall Jerk',
  inner_wall_jerk: 'Inner Wall Jerk',
  nozzle_temperature: 'Nozzle Temperature',
  nozzle_temperature_initial_layer: 'Nozzle Temp (Initial Layer)',
  nozzle_temperature_range_low: 'Nozzle Temp Range Low',
  nozzle_temperature_range_high: 'Nozzle Temp Range High',
  bed_temperature: 'Bed Temperature',
  bed_temperature_initial_layer: 'Bed Temp (Initial Layer)',
  chamber_temperatures: 'Chamber Temperature',
  hot_plate_temp: 'Hot Plate Temp',
  cool_plate_temp: 'Cool Plate Temp',
  eng_plate_temp: 'Engineering Plate Temp',
  textured_plate_temp: 'Textured Plate Temp',
  fan_min_speed: 'Min Fan Speed',
  fan_max_speed: 'Max Fan Speed',
  overhang_fan_speed: 'Overhang Fan Speed',
  overhang_fan_threshold: 'Overhang Fan Threshold',
  close_fan_the_first_x_layers: 'Close Fan for Initial Layers',
  full_fan_speed_layer: 'Full Fan Speed Layer',
  additional_cooling_fan_speed: 'Aux Fan Speed',
  retraction_length: 'Retraction Length',
  retract_length_toolchange: 'Retraction Length (Toolchange)',
  retraction_speed: 'Retraction Speed',
  deretraction_speed: 'Deretraction Speed',
  retract_when_changing_layer: 'Retract When Changing Layer',
  retraction_minimum_travel: 'Retraction Min Travel',
  retract_before_wipe: 'Retract Before Wipe',
  wipe_distance: 'Wipe Distance',
  wipe_speed: 'Wipe Speed',
  z_hop: 'Z Hop Height',
  z_hop_types: 'Z Hop Type',
  long_retractions_when_cut: 'Long Retraction When Cut',
  retraction_distances_when_cut: 'Retraction Distance When Cut',
  enable_support: 'Enable Support',
  support_type: 'Support Type',
  support_threshold_angle: 'Support Threshold Angle',
  support_base_pattern: 'Support Base Pattern',
  support_base_pattern_spacing: 'Support Base Spacing',
  support_interface_top_layers: 'Support Interface Top Layers',
  support_interface_bottom_layers: 'Support Interface Bottom Layers',
  support_interface_pattern: 'Support Interface Pattern',
  support_interface_spacing: 'Support Interface Spacing',
  support_object_xy_distance: 'Support XY Distance',
  support_top_z_distance: 'Support Top Z Distance',
  support_bottom_z_distance: 'Support Bottom Z Distance',
  support_on_build_plate_only: 'Support on Build Plate Only',
  support_critical_regions_only: 'Support Critical Regions Only',
  support_expansion: 'Support Expansion',
  support_style: 'Support Style',
  tree_support_branch_angle: 'Tree Support Branch Angle',
  tree_support_branch_diameter: 'Tree Support Branch Diameter',
  tree_support_branch_distance: 'Tree Support Branch Distance',
  tree_support_wall_count: 'Tree Support Wall Count',
  independent_support_layer_height: 'Independent Support Layer Height',
  filament_type: 'Filament Type',
  filament_diameter: 'Filament Diameter',
  filament_density: 'Filament Density',
  filament_cost: 'Filament Cost',
  filament_colour: 'Filament Color',
  filament_flow_ratio: 'Flow Ratio',
  filament_max_volumetric_speed: 'Max Volumetric Speed',
  filament_vendor: 'Filament Vendor',
  filament_settings_id: 'Filament Preset',
  temperature_vitrification: 'Vitrification Temperature',
  print_sequence: 'Print Sequence',
  timelapse_type: 'Timelapse Type',
  bed_type: 'Bed Type',
  brim_type: 'Brim Type',
  brim_width: 'Brim Width',
  brim_object_gap: 'Brim Object Gap',
  skirt_loops: 'Skirt Loops',
  skirt_distance: 'Skirt Distance',
  skirt_height: 'Skirt Height',
  ironing_type: 'Ironing',
  ironing_speed: 'Ironing Speed',
  ironing_flow: 'Ironing Flow',
  prime_tower_enable: 'Prime Tower',
  prime_tower_width: 'Prime Tower Width',
  flush_into_objects: 'Flush Into Objects',
  flush_into_infill: 'Flush Into Infill',
  flush_into_support: 'Flush Into Support',
  gcode_flavor: 'G-Code Flavor',
  seam_position: 'Seam Position',
  resolution: 'Resolution',
  reduce_infill_retraction_mode: 'Reduce Infill Retraction',
};

// ─────────────────────────────────────
// IndexedDB Storage Manager
// ─────────────────────────────────────

class StorageManager {
  constructor() {
    this.db = null;
  }

  async init() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
          db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_FILES)) {
          db.createObjectStore(STORE_FILES, { keyPath: 'id' });
        }
      };

      request.onsuccess = (e) => {
        this.db = e.target.result;
        resolve();
      };

      request.onerror = (e) => reject(e.target.error);
    });
  }

  async saveProject(project, fileData) {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction([STORE_PROJECTS, STORE_FILES], 'readwrite');
      tx.objectStore(STORE_PROJECTS).put(project);
      tx.objectStore(STORE_FILES).put({ id: project.id, data: fileData });
      tx.oncomplete = () => resolve();
      tx.onerror = (e) => reject(e.target.error);
    });
  }

  async saveProjects(projects) {
    if (!this.db) return;
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction([STORE_PROJECTS], 'readwrite');
      const store = tx.objectStore(STORE_PROJECTS);
      projects.forEach((p, idx) => {
        p.order = idx;
        store.put(p);
      });
      tx.oncomplete = () => resolve();
      tx.onerror = (e) => reject(e.target.error);
    });
  }

  async getAllProjects() {
    return new Promise((resolve, reject) => {
      const store = this.db.transaction(STORE_PROJECTS).objectStore(STORE_PROJECTS);
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = (e) => reject(e.target.error);
    });
  }

  async getFileData(id) {
    return new Promise((resolve, reject) => {
      const store = this.db.transaction(STORE_FILES).objectStore(STORE_FILES);
      const req = store.get(id);
      req.onsuccess = () => resolve(req.result?.data || null);
      req.onerror = (e) => reject(e.target.error);
    });
  }

  async deleteProject(id) {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction([STORE_PROJECTS, STORE_FILES], 'readwrite');
      tx.objectStore(STORE_PROJECTS).delete(id);
      tx.objectStore(STORE_FILES).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = (e) => reject(e.target.error);
    });
  }
}

// ─────────────────────────────────────
// 3MF File Parser
// ─────────────────────────────────────

class ThreeMFParser {
  static async parse(file) {
    const arrayBuffer = await file.arrayBuffer();
    const zip = await JSZip.loadAsync(arrayBuffer);

    const thumbnail = await this._extractThumbnail(zip);
    const { settings, profiles } = await this._extractSettings(zip);

    return { thumbnail, settings, profiles, arrayBuffer };
  }

  static async _extractThumbnail(zip) {
    const allPaths = Object.keys(zip.files).filter(
      (p) => /\.(png|jpg|jpeg)$/i.test(p) && !zip.files[p].dir
    );

    // Prefer plate thumbnails, then metadata thumbnails, then Auxiliaries thumbnails
    const prioritized = [
      ...allPaths.filter((p) => /plate_\d+\./i.test(p) && !/small/i.test(p) && !/no_light/i.test(p)),
      ...allPaths.filter((p) => /thumbnail_middle/i.test(p) || /thumbnail_3mf/i.test(p)),
      ...allPaths.filter((p) => /thumbnail/i.test(p)),
      ...allPaths,
    ];

    // Deduplicate
    const seen = new Set();
    for (const path of prioritized) {
      if (seen.has(path)) continue;
      seen.add(path);
      try {
        const blob = await zip.files[path].async('blob');
        if (blob.size > 200) return blob;
      } catch { /* skip */ }
    }
    return null;
  }

  static async _extractSettings(zip) {
    const settings = {};
    const profiles = {
      printProfile: '',
      printerProfile: '',
      filamentProfile: '',
      title: '',
      designer: '',
    };

    // 1. Parse from 3D/3dmodel.model metadata
    const modelFile = zip.file('3D/3dmodel.model');
    if (modelFile) {
      try {
        const xml = await modelFile.async('string');
        const doc = new DOMParser().parseFromString(xml, 'text/xml');
        const metaElements = doc.querySelectorAll('metadata');

        for (const meta of metaElements) {
          const name = meta.getAttribute('name') || '';
          const value = meta.textContent.trim();

          if (name === 'Title') profiles.title = value;
          else if (name === 'Designer') profiles.designer = value;
          else if (name === 'ProfileTitle') profiles.printProfile = profiles.printProfile || value;
          else if (name.includes('print_profile') || name === 'slic3rpe:print_profile') {
            profiles.printProfile = profiles.printProfile || value;
          } else if (name.includes('printer_profile') || name === 'slic3rpe:printer_profile') {
            profiles.printerProfile = value;
          } else if (name.includes('filament_profile') || name === 'slic3rpe:filament_profile') {
            profiles.filamentProfile = value;
          }

          // Config block (slic3rpe:config)
          if (name.includes('config') || name.includes('Config')) {
            this._parseConfigBlock(value, settings);
          }
        }
      } catch (e) { console.warn('Error parsing model metadata:', e); }
    }

    // 2. Parse Metadata/project_settings.config (JSON in Bambu Studio)
    const projectConfig = zip.file('Metadata/project_settings.config');
    if (projectConfig) {
      const raw = await projectConfig.async('string');
      try {
        const json = JSON.parse(raw);
        this._flattenJsonSettings(json, settings);
      } catch {
        // Fallback: try key=value
        this._parseConfigBlock(raw, settings);
      }
    }

    // 3. Parse plate JSON files for nozzle/bed info
    for (const [path, file] of Object.entries(zip.files)) {
      if (/Metadata\/plate_\d+\.json$/i.test(path)) {
        try {
          const json = JSON.parse(await file.async('string'));
          if (json.nozzle_diameter) settings.nozzle_diameter = String(json.nozzle_diameter);
          if (json.bed_type) settings.bed_type = json.bed_type;
        } catch { /* skip */ }
      }
    }

    // 4. Parse filament_settings configs
    const allColors = [];
    for (const [path, file] of Object.entries(zip.files)) {
      if (/Metadata\/filament_settings_\d+\.config$/i.test(path)) {
        try {
          const raw = await file.async('string');
          try {
            const json = JSON.parse(raw);
            if (json.filament_settings_id && !profiles.filamentProfile) {
              profiles.filamentProfile = Array.isArray(json.filament_settings_id)
                ? json.filament_settings_id.join(', ')
                : json.filament_settings_id;
            }
            if (json.filament_colour) {
              const fcStr = Array.isArray(json.filament_colour) ? json.filament_colour.join(',') : String(json.filament_colour);
              fcStr.split(',').forEach(c => {
                if (c.trim()) allColors.push(c.trim());
              });
            }
          } catch { /* not JSON */ }
        } catch { /* skip */ }
      }
    }

    if (allColors.length > 0) {
      const isBoring = (c) => {
        const u = c.toUpperCase();
        return u.startsWith('#FFFFFF') || u.startsWith('#000000') || u.startsWith('FFFFFF') || u.startsWith('000000');
      };
      const vibrant = allColors.find(c => !isBoring(c));
      profiles.color = (vibrant || allColors[0]).slice(0, 7);
      if (!profiles.color.startsWith('#')) profiles.color = '#' + profiles.color;
    }

    return { settings, profiles };
  }

  static _flattenJsonSettings(json, settings) {
    const SKIP_KEYS = new Set([
      'change_filament_gcode', 'machine_start_gcode', 'machine_end_gcode',
      'before_layer_change_gcode', 'layer_change_gcode', 'time_lapse_gcode',
      'template_custom_gcode', 'printing_by_object_gcode',
      'bed_exclude_area', 'thumbnails_format',
      'machine_start_gcode_nc', 'machine_end_gcode_nc',
    ]);

    for (const [key, value] of Object.entries(json)) {
      if (SKIP_KEYS.has(key)) continue;
      if (value === null || value === undefined) continue;

      let displayValue;
      if (Array.isArray(value)) {
        const filtered = value.filter((v) => v !== 'nil' && v !== null && v !== undefined);
        if (filtered.length === 0) continue;
        displayValue = filtered.join(', ');
      } else if (typeof value === 'object') {
        continue;
      } else {
        displayValue = String(value);
      }

      if (displayValue.length > 200) continue;
      if (!displayValue || displayValue === 'nil') continue;

      settings[key] = displayValue;
    }
  }

  static _parseConfigBlock(text, settings) {
    const lines = text.split('\n');
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith(';') || trimmed.startsWith('#')) continue;
      const eqIndex = trimmed.indexOf('=');
      if (eqIndex === -1) continue;
      const key = trimmed.substring(0, eqIndex).trim();
      const value = trimmed.substring(eqIndex + 1).trim();
      if (key && value) settings[key] = value;
    }
  }
}

// ─────────────────────────────────────
// 3D Model Viewer
// ─────────────────────────────────────

class ModelViewer {
  constructor(canvas) {
    this.canvas = canvas;
    this.scene = null;
    this.camera = null;
    this.renderer = null;
    this.controls = null;
    this.model = null;
    this.animationId = null;
    this.wireframe = false;
    this.autoRotate = false;
    this.targetAutoRotateSpeed = 2.0;
  }

  init() {
    const container = this.canvas.parentElement;
    const w = container.clientWidth;
    const h = container.clientHeight;

    // Scene
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x181822);

    // Camera
    this.camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 10000);
    this.camera.position.set(80, 80, 80);

    // Renderer
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
    });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.6;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    // Controls
    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.autoRotateSpeed = 0;
    this.controls.minDistance = 5;
    this.controls.maxDistance = 3000;

    // Lighting — bright studio setup
    this._setupLights();

    // Build plate grid
    this._addBuildPlateGrid();

    // Render loop
    this._animate();

    // Setup Color Picker
    this.defaultColor = '#00AE42';
    this._initCustomColorPicker();

    // Resize handler
    this._resizeHandler = () => this._onResize();
    window.addEventListener('resize', this._resizeHandler);
  }



  _setupLights() {
    // Miękkie oświetlenie otoczenia
    const hemiLight = new THREE.HemisphereLight(0xffffff, 0x444444, 0.6);
    this.scene.add(hemiLight);

    // Główne światło rzucające mocne cienie - kluczowe dla białych obiektów!
    const key = new THREE.DirectionalLight(0xffffff, 1.2);
    key.position.set(100, 200, 150);
    key.castShadow = true;
    key.shadow.mapSize.width = 2048;
    key.shadow.mapSize.height = 2048;
    key.shadow.bias = -0.0005;
    this.scene.add(key);

    // Światło wypełniające z przeciwnej strony (niebieskawe)
    const fill = new THREE.DirectionalLight(0xb0c4ff, 0.6);
    fill.position.set(-150, 100, -100);
    this.scene.add(fill);

    // Światło od tyłu (ciepłe)
    const rim = new THREE.DirectionalLight(0xffcc88, 0.5);
    rim.position.set(0, 150, -250);
    this.scene.add(rim);

  }

  _addBuildPlateGrid() {
    const gridSize = 256;
    const grid = new THREE.GridHelper(gridSize, 16, 0x2a2a3e, 0x1e1e2e);
    grid.material.opacity = 0.5;
    grid.material.transparent = true;
    grid.position.y = -0.01;
    this.scene.add(grid);

    // Plate outline
    const half = gridSize / 2;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
      -half, 0, -half, half, 0, -half, half, 0, half, -half, 0, half, -half, 0, -half,
    ]), 3));
    this.scene.add(new THREE.Line(geo, new THREE.LineBasicMaterial({
      color: 0x00d4ff, opacity: 0.3, transparent: true,
    })));
  }

  async loadModel(arrayBuffer, projectColor = null) {
    const progressBar = document.getElementById('viewer-progress-bar');
    const progressText = document.getElementById('viewer-loading-text');

    const updateProgress = async (text, percent, transition = 'transform 0.6s cubic-bezier(0.1, 0.7, 0.1, 1)') => {
      if (progressText) progressText.textContent = text;
      if (progressBar) {
        progressBar.style.transition = transition;
        progressBar.style.transform = `scaleX(${percent / 100})`;
      }
      // Double requestAnimationFrame ensures the compositor thread picks up the style change
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    };

    await updateProgress('Extracting metadata...', 5);

    if (!projectColor) {
      try {
        const zip = await JSZip.loadAsync(arrayBuffer);
        const allColors = [];
        for (const [path, file] of Object.entries(zip.files)) {
          if (/Metadata\/filament_settings_\d+\.config$/i.test(path)) {
            const raw = await file.async('string');
            try {
              const json = JSON.parse(raw);
              if (json.filament_colour) {
                const fcStr = Array.isArray(json.filament_colour) ? json.filament_colour.join(',') : String(json.filament_colour);
                fcStr.split(',').forEach(c => {
                  if (c.trim()) allColors.push(c.trim());
                });
              }
            } catch { /* skip */ }
          }
        }
        if (allColors.length > 0) {
          const isBoring = (c) => {
            const u = c.toUpperCase();
            return u.startsWith('#FFFFFF') || u.startsWith('#000000') || u.startsWith('FFFFFF') || u.startsWith('000000');
          };
          const vibrant = allColors.find(c => !isBoring(c));
          projectColor = (vibrant || allColors[0]).slice(0, 7);
        }
      } catch (e) {
        console.warn('Could not extract color:', e);
      }
    }

    if (projectColor) {
      if (!projectColor.startsWith('#')) projectColor = '#' + projectColor;
      this.defaultColor = projectColor;
    } else {
      this.defaultColor = '#00AE42';
    }
    this._updateCustomColorSwatch(this.defaultColor);

    await updateProgress('Preprocessing 3MF...', 10);

    // Cleanup previous
    if (this.model) {
      this.scene.remove(this.model);
      this.model.traverse((child) => {
        if (child.isMesh) {
          child.geometry.dispose();
          const mats = Array.isArray(child.material) ? child.material : [child.material];
          mats.forEach((m) => m.dispose());
        }
      });
      this.model = null;
    }

    // Preprocess Bambu Studio 3MF format to fix ThreeMFLoader limitations
    const processedBuffer = await this._preprocessBambu3MF(arrayBuffer, (percent) => {
      const globalPercent = 10 + (percent / 100) * 45; // Maps 0-100% JSZip to 10-55% global
      if (progressBar) {
        progressBar.style.transition = 'none';
        progressBar.style.transform = `scaleX(${globalPercent / 100})`;
      }
      if (progressText) {
        progressText.textContent = `Preprocessing 3MF... ${Math.round(percent)}%`;
      }
    });

    await updateProgress('Parsing 3D geometry...', 55, 'transform 10s cubic-bezier(0.1, 0.7, 0.1, 1)');
    // We set progress to 95% with a long transition, then immediately block the thread.
    // The CSS animation will run in the compositor thread.
    if (progressBar) progressBar.style.transform = 'scaleX(0.95)';
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); // ensure transition starts

    // Parse with ThreeMFLoader (Synchronous - blocks thread)
    const loader = new ThreeMFLoader();
    let group;
    try {
      group = loader.parse(processedBuffer);
    } catch (err) {
      console.error('ThreeMFLoader.parse() error:', err);
      // Pokaż błąd w UI
      const viewerContainer = document.getElementById('viewer-container');
      const errorDiv = document.createElement('div');
      errorDiv.style.position = 'absolute';
      errorDiv.style.top = '50%';
      errorDiv.style.left = '50%';
      errorDiv.style.transform = 'translate(-50%, -50%)';
      errorDiv.style.color = '#ff6b6b';
      errorDiv.style.background = 'rgba(0,0,0,0.8)';
      errorDiv.style.padding = '20px';
      errorDiv.style.borderRadius = '8px';
      errorDiv.style.textAlign = 'center';
      errorDiv.innerHTML = `<h3>Error loading 3D model</h3><p style="margin-top:10px;font-family:monospace;font-size:0.9em;">${err.message || String(err)}</p>`;
      viewerContainer.appendChild(errorDiv);
      throw err;
    }

    // 3MF is Z-up → rotate to Y-up
    group.rotation.set(-Math.PI / 2, 0, 0);
    group.updateMatrixWorld(true);

    // Center model on plate and sit on y=0
    const box = new THREE.Box3().setFromObject(group);
    const center = box.getCenter(new THREE.Vector3());
    group.position.set(
      group.position.x - center.x,
      group.position.y - box.min.y,
      group.position.z - center.z
    );

    // Bezpieczny materiał Standardowy (Physical bez envMap czasami sprawia problemy w r170)
    if (!this.modelMaterial) {
      this.modelMaterial = new THREE.MeshStandardMaterial({
        color: this.defaultColor || '#00AE42',
        metalness: 0.1,
        roughness: 0.5,
        side: THREE.DoubleSide,
      });
    } else {
      this.modelMaterial.color.set(this.defaultColor || '#00AE42');
    }

    group.traverse((child) => {
      if (child.isMesh) {
        // 1. Wymuś obliczenie normalnych, jeśli ich brakuje (bez nich światło nie działa i model jest czarny)
        if (!child.geometry.attributes.normal) {
          child.geometry.computeVertexNormals();
        }
        
        // 2. Napraw czarne vertex colors z Bambu Studio, zostawiając te prawdziwe (pomalowane modele)
        if (child.geometry.attributes.color) {
          const colors = child.geometry.attributes.color.array;
          let isAllBlack = true;
          for (let i = 0; i < colors.length; i++) {
            if (colors[i] > 0) { isAllBlack = false; break; }
          }
          if (isAllBlack) {
            child.geometry.deleteAttribute('color');
            if (child.material) {
              const fixMat = m => { m.vertexColors = false; };
              Array.isArray(child.material) ? child.material.forEach(fixMat) : fixMat(child.material);
            }
          }
        }

        // 3. Użyj materiałów z 3MF (wspiera wielokolorowość), lub zablokowanego domyślnego
        let assignedColor = null;
        let current = child;
        
        while(current) {
          if (current.name && current.name.includes('BAMBU_EXTRUDER_')) {
            const match = current.name.match(/BAMBU_EXTRUDER_(\d+)/);
            if (match) {
              const extruderIdx = parseInt(match[1]);
              if (this.filamentColors && this.filamentColors[extruderIdx]) {
                assignedColor = this.filamentColors[extruderIdx];
              }
            }
            break;
          }
          current = current.parent;
        }

        const applySettings = (m, index) => {
          m.metalness = 0.1;
          m.roughness = 0.7; // Wyższa szorstkość dla lepszego wyglądu plastiku
          m.side = THREE.DoubleSide;
          
          if (assignedColor && !m.vertexColors) {
            m.color.set(assignedColor);
          } else if (!m.vertexColors && m.color && m.color.getHexString() === 'ffffff' && this.defaultColor) {
            m.color.set(this.defaultColor);
          }
        };

        if (child.material) {
          Array.isArray(child.material) ? child.material.forEach((m, i) => applySettings(m, i)) : applySettings(child.material, 0);
        } else {
          child.material = this.modelMaterial;
          console.log(`[Material] Fallback to modelMaterial for mesh '${child.name}'`);
        }

        // 4. Włącz cienie dla widoczności krawędzi
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });

    // Zaktualizuj próbnik koloru na podstawie pierwszego faktycznego koloru modelu
    let firstColor = null;
    group.traverse((child) => {
      if (child.isMesh && child.material && !firstColor) {
        const mat = Array.isArray(child.material) ? child.material[0] : child.material;
        if (mat && mat.color) {
          firstColor = '#' + mat.color.getHexString();
        }
      }
    });
    if (firstColor) {
      this.defaultColor = firstColor;
      this._updateCustomColorSwatch(firstColor);
    }

    this.model = group;
    this.scene.add(group);
    this._fitCameraToModel();

    if (progressBar) {
      progressBar.style.transition = 'transform 0.2s ease-out';
      progressBar.style.transform = 'scaleX(1)';
    }
    if (progressText) {
      progressText.textContent = 'Done!';
    }
    // We let the UI finish before hiding the loading div (handled in _openProject)
    await new Promise(r => setTimeout(r, 200));
  }

  /**
   * Pre-process Bambu Studio 3MF files to inject external references directly into
   * the main 3dmodel.model file. This bypasses the ThreeMFLoader limitation
   * that doesn't support the p:path production extension.
   */
  async _preprocessBambu3MF(arrayBuffer, onProgress = null) {
    try {
      const zip = await JSZip.loadAsync(arrayBuffer);
      const modelFile = zip.file('3D/3dmodel.model');
      if (!modelFile) return arrayBuffer;

      const modelXml = await modelFile.async('string');
      const doc = new DOMParser().parseFromString(modelXml, 'text/xml');
      const resources = doc.querySelector('resources');
      if (!resources) return arrayBuffer;

      let needsRepack = false;

      // --- WSTRZYKIWANIE KOLORÓW DO 3DMODEL.MODEL ---
      const allColors = [];
      for (const [path, file] of Object.entries(zip.files)) {
        if (/Metadata\/filament_settings_\d+\.config$/i.test(path)) {
          try {
            const json = JSON.parse(await file.async('string'));
            if (json.filament_colour) {
              const fcStr = Array.isArray(json.filament_colour) ? json.filament_colour.join(',') : String(json.filament_colour);
              fcStr.split(',').forEach(c => {
                let hex = c.trim();
                if (hex) {
                  if (!hex.startsWith('#')) hex = '#' + hex;
                  if (hex.length === 7) hex += 'FF';
                  allColors.push(hex.toUpperCase());
                }
              });
            }
          } catch {}
        }
      }

      const extruderMap = {};
      const modelSettingsFile = zip.file('Metadata/model_settings.config');
      if (modelSettingsFile) {
        const msRaw = await modelSettingsFile.async('string');
        const msDoc = new DOMParser().parseFromString(msRaw, 'text/xml');
        
        msDoc.querySelectorAll('object').forEach(msObj => {
           const objId = msObj.getAttribute('id');
           const modelObj = doc.querySelector(`object[id="${objId}"]`);
           if (!modelObj) return;

           const objMetaArray = Array.from(msObj.children).filter(n => n.tagName === 'metadata' && n.getAttribute('key') === 'extruder');
           let baseExtruder = 0;
           if (objMetaArray.length > 0) baseExtruder = parseInt(objMetaArray[0].getAttribute('value')) - 1;

           extruderMap[objId] = baseExtruder;

           const msParts = Array.from(msObj.children).filter(n => n.tagName === 'part');
           const componentsNode = Array.from(modelObj.children).find(n => n.tagName === 'components');
           if (componentsNode) {
              const compArray = Array.from(componentsNode.children).filter(n => n.tagName === 'component');
              msParts.forEach((part, idx) => {
                 if (idx < compArray.length) {
                    const compId = compArray[idx].getAttribute('objectid');
                    let partExtruder = baseExtruder;
                    const partMeta = Array.from(part.children).filter(n => n.tagName === 'metadata' && n.getAttribute('key') === 'extruder');
                    if (partMeta.length > 0) partExtruder = parseInt(partMeta[0].getAttribute('value')) - 1;
                    
                    extruderMap[compId] = partExtruder;
                 }
              });
           }
        });
      }

      // --- WSTRZYKIWANIE NAZW EXTRUDERÓW DO OBIEKTÓW ---
      if (Object.keys(extruderMap).length > 0) {
        needsRepack = true;
        doc.querySelectorAll('object, component').forEach(obj => {
           const id = obj.getAttribute('id') || obj.getAttribute('objectid');
           if (extruderMap[id] !== undefined) {
              const extruderIdx = extruderMap[id];
              const oldName = obj.getAttribute('name') || '';
              obj.setAttribute('name', `BAMBU_EXTRUDER_${extruderIdx}_${oldName}`);
           }
        });
      }
      // --- KONIEC WSTRZYKIWANIA ---
      const components = doc.querySelectorAll('component');
      const pathsToLoad = new Set();

      components.forEach((c) => {
        const path = c.getAttribute('p:path');
        if (path) {
          needsRepack = true;
          pathsToLoad.add(path.startsWith('/') ? path.substring(1) : path);
          c.removeAttribute('p:path'); // Force local reference
        }
      });

      if (!needsRepack) return arrayBuffer;

      for (const path of pathsToLoad) {
        const extFile = zip.file(path);
        if (extFile) {
          const extXml = await extFile.async('string');
          const extDoc = new DOMParser().parseFromString(extXml, 'text/xml');
          const extObjects = extDoc.querySelectorAll('resources > object');
          extObjects.forEach((obj) => {
            const imported = doc.importNode(obj, true);
            const id = imported.getAttribute('id');
            if (extruderMap && extruderMap[id] !== undefined) {
               const extruderIdx = extruderMap[id];
               const oldName = imported.getAttribute('name') || '';
               imported.setAttribute('name', `BAMBU_EXTRUDER_${extruderIdx}_${oldName}`);
            }
            resources.appendChild(imported);
          });
        }
      }

      const newXml = new XMLSerializer().serializeToString(doc);
      zip.file('3D/3dmodel.model', newXml);
      return await zip.generateAsync({ type: 'arraybuffer' }, (meta) => {
        if (onProgress) onProgress(meta.percent);
      });
    } catch (err) {
      console.warn('Failed to preprocess 3MF for Bambu Studio compatibility:', err);
      return arrayBuffer; // Return original on error
    }
  }

  _fitCameraToModel() {
    if (!this.model) return;
    const box = new THREE.Box3().setFromObject(this.model);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z);
    const fov = this.camera.fov * (Math.PI / 180);
    const distance = maxDim / (2 * Math.tan(fov / 2)) * 1.8;

    this.camera.position.set(
      center.x + distance * 0.6,
      center.y + distance * 0.5,
      center.z + distance * 0.6
    );
    this.controls.target.copy(center);
    this.controls.update();
  }

  resetCamera() { this._fitCameraToModel(); }

  toggleWireframe() {
    this.wireframe = !this.wireframe;
    if (this.model) {
      this.model.traverse((child) => {
        if (child.isMesh) child.material.wireframe = this.wireframe;
      });
    }
    return this.wireframe;
  }

  toggleAutoRotate() {
    this.setAutoRotate(!this.autoRotate);
    return this.autoRotate;
  }

  setAutoRotate(state) {
    this.autoRotate = state;
    this.controls.autoRotate = state;
    if (state) {
      this.controls.autoRotateSpeed = 0;
    }
    const btn = document.getElementById('autorotate-btn');
    if (btn) btn.classList.toggle('active', state);
  }

  _animate() {
    this.animationId = requestAnimationFrame(() => this._animate());
    
    if (this.autoRotate && this.controls.autoRotate) {
      if (this.controls.autoRotateSpeed < this.targetAutoRotateSpeed) {
        this.controls.autoRotateSpeed += (this.targetAutoRotateSpeed - this.controls.autoRotateSpeed) * 0.005;
        if (this.targetAutoRotateSpeed - this.controls.autoRotateSpeed < 0.01) {
          this.controls.autoRotateSpeed = this.targetAutoRotateSpeed;
        }
      }
    }
    
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  _onResize() {
    const container = this.canvas.parentElement;
    const w = container.clientWidth;
    const h = container.clientHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  _initCustomColorPicker() {
    const btn = document.getElementById('custom-color-btn');
    const popup = document.getElementById('color-palette-popup');
    const pickerContainer = document.getElementById('iro-color-picker');
    const hexInput = document.getElementById('color-hex-input');
    const rInput = document.getElementById('color-r-input');
    const gInput = document.getElementById('color-g-input');
    const bInput = document.getElementById('color-b-input');
    const eyeBtn = document.getElementById('eyedropper-btn');
    const nativePicker = document.getElementById('native-color-picker');

    if (!btn || !popup) return;

    popup.classList.add('hidden');
    btn.classList.remove('active');

    // Prevent OrbitControls from capturing pointer/wheel events inside popup & button
    const stopProp = (e) => e.stopPropagation();
    popup.onpointerdown = stopProp;
    popup.onmousedown = stopProp;
    popup.onwheel = stopProp;
    btn.onpointerdown = stopProp;
    btn.onmousedown = stopProp;

    this._isProgrammaticColorUpdate = false;

    // Build preset swatches
    this._initPresetSwatches();

    // Eyedropper API
    if (eyeBtn && 'EyeDropper' in window) {
      eyeBtn.style.display = 'inline-flex';
      eyeBtn.onclick = async (e) => {
        e.stopPropagation();
        try {
          const eyeDropper = new EyeDropper();
          const result = await eyeDropper.open();
          if (result && result.sRGBHex) {
            this.setColor(result.sRGBHex);
          }
        } catch (err) {
          // Eyedropper canceled or unavailable
        }
      };
    } else if (eyeBtn) {
      eyeBtn.style.display = 'none';
    }

    // Initial swatch and input values
    this._updateCustomColorSwatch(this.defaultColor);

    // Toggle button handler
    // Clean any prior click listeners on the shared btn element from previous ModelViewer instances
    if (btn._colorBtnListener) {
      btn.removeEventListener('click', btn._colorBtnListener);
      btn._colorBtnListener = null;
    }
    this._onColorBtnClick = (e) => {
      e.stopPropagation();
      const isHidden = popup.classList.contains('hidden');
      if (isHidden) {
        // First show the popup so container has valid DOM bounds
        popup.classList.remove('hidden');
        btn.classList.add('active');

        // Create iro picker if not yet created (now that container is visible)
        if (!this.colorPickerWidget && pickerContainer && typeof iro !== 'undefined') {
          this._createIroPicker(pickerContainer);
        }

        this._updateCustomColorSwatch(this.defaultColor);
      } else {
        popup.classList.add('hidden');
        btn.classList.remove('active');
      }
    };
    btn._colorBtnListener = this._onColorBtnClick;
    btn.addEventListener('click', this._onColorBtnClick);

    // Click outside listener
    if (document._colorDocClickListener) {
      document.removeEventListener('click', document._colorDocClickListener);
      document._colorDocClickListener = null;
    }
    this._onDocClickColor = (e) => {
      if (!e.target.closest('.color-picker-wrapper')) {
        popup.classList.add('hidden');
        btn.classList.remove('active');
      }
    };
    document._colorDocClickListener = this._onDocClickColor;
    document.addEventListener('click', this._onDocClickColor);

    // Keyboard listener (Escape to close)
    if (document._colorKeydownListener) {
      document.removeEventListener('keydown', document._colorKeydownListener);
      document._colorKeydownListener = null;
    }
    this._onKeydownColor = (e) => {
      if (e.key === 'Escape' && !popup.classList.contains('hidden')) {
        popup.classList.add('hidden');
        btn.classList.remove('active');
      }
    };
    document._colorKeydownListener = this._onKeydownColor;
    document.addEventListener('keydown', this._onKeydownColor);

    // HEX input handlers (input + change)
    if (hexInput) {
      const handleHexInput = (e) => {
        let val = e.target.value.trim();
        if (!val.startsWith('#')) val = '#' + val;
        if (/^#([0-9A-F]{3}){1,2}$/i.test(val)) {
          this.setColor(val);
        }
      };
      hexInput.oninput = handleHexInput;
      hexInput.onchange = handleHexInput;
    }

    // RGB input handlers (input + change)
    const handleRgbInput = () => {
      const r = Math.min(255, Math.max(0, parseInt(rInput?.value) || 0));
      const g = Math.min(255, Math.max(0, parseInt(gInput?.value) || 0));
      const b = Math.min(255, Math.max(0, parseInt(bInput?.value) || 0));
      const hex = '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
      this.setColor(hex);
    };

    [rInput, gInput, bInput].forEach(inp => {
      if (inp) {
        inp.oninput = handleRgbInput;
        inp.onchange = handleRgbInput;
      }
    });

    // Native color input fallback
    if (nativePicker) {
      nativePicker.oninput = (e) => this.setColor(e.target.value);
    }
  }

  _createIroPicker(container) {
    if (!container || typeof iro === 'undefined') return;
    container.innerHTML = '';
    try {
      this.colorPickerWidget = new iro.ColorPicker(container, {
        width: 150,
        color: this.defaultColor,
        borderWidth: 1,
        borderColor: '#444',
        layout: [
          { component: iro.ui.Box, options: {} },
          { component: iro.ui.Slider, options: { sliderType: 'hue' } }
        ]
      });

      this.colorPickerWidget.on('color:change', (color) => {
        if (this._isProgrammaticColorUpdate) return;
        const hex = color.hexString;
        this.defaultColor = hex;

        const swatch = document.getElementById('current-color-swatch');
        if (swatch) swatch.style.background = hex;

        this._updateInputFields(color);
        this.applyColorToModel(hex);
      });
    } catch (err) {
      console.warn('Failed to initialize iro color picker:', err);
      this.colorPickerWidget = null;
    }
  }

  _initPresetSwatches() {
    const container = document.getElementById('preset-swatches');
    if (!container) return;
    container.innerHTML = '';
    const presets = [
      { name: 'White', hex: '#FFFFFF' },
      { name: 'Black', hex: '#1E1E1E' },
      { name: 'Slate Blue', hex: '#5A657B' },
      { name: 'Grey', hex: '#757575' }
    ];

    presets.forEach(p => {
      const btn = document.createElement('button');
      btn.className = 'swatch-btn';
      btn.title = p.name;
      btn.style.background = p.hex;
      btn.onclick = (e) => {
        e.stopPropagation();
        this.setColor(p.hex);
      };
      container.appendChild(btn);
    });
  }

  setColor(hex) {
    if (!hex) return;
    if (!hex.startsWith('#')) hex = '#' + hex;
    this.defaultColor = hex;

    this._updateCustomColorSwatch(hex);
    this.applyColorToModel(hex);
  }

  applyColorToModel(hex) {
    if (!hex) return;
    if (this.modelMaterial) {
      this.modelMaterial.color.set(hex);
    }
    if (this.model) {
      this.model.traverse((child) => {
        if (child.isMesh && child.material) {
          const updateMat = (m) => {
            if (!m) return;
            if (!m.vertexColors) {
              m.color.set(hex);
              m.needsUpdate = true;
            }
          };
          if (Array.isArray(child.material)) {
            child.material.forEach(updateMat);
          } else {
            updateMat(child.material);
          }
        }
      });
    }
  }

  _updateCustomColorSwatch(color) {
    const swatch = document.getElementById('current-color-swatch');
    if (swatch) swatch.style.background = color;

    const nativePicker = document.getElementById('native-color-picker');
    if (nativePicker) nativePicker.value = color;

    if (this.colorPickerWidget && this.colorPickerWidget.color) {
      const curHex = this.colorPickerWidget.color.hexString;
      if (curHex.toLowerCase() !== color.toLowerCase()) {
        this._isProgrammaticColorUpdate = true;
        try {
          this.colorPickerWidget.color.set(color);
        } catch (err) {
        } finally {
          this._isProgrammaticColorUpdate = false;
        }
      }
      this._updateInputFields(this.colorPickerWidget.color);
    } else {
      this._updateInputFieldsFromHex(color);
    }
  }

  _updateInputFields(color, skipActive = true) {
    const hexInput = document.getElementById('color-hex-input');
    const rInput = document.getElementById('color-r-input');
    const gInput = document.getElementById('color-g-input');
    const bInput = document.getElementById('color-b-input');

    const hexStr = typeof color === 'string' ? color : (color.hexString || '#00AE42');
    const rgb = typeof color === 'object' && color.rgb ? color.rgb : this._hexToRgb(hexStr);

    if (hexInput && (!skipActive || document.activeElement !== hexInput)) {
      hexInput.value = hexStr;
    }
    if (rgb) {
      if (rInput && (!skipActive || document.activeElement !== rInput)) rInput.value = rgb.r;
      if (gInput && (!skipActive || document.activeElement !== gInput)) gInput.value = rgb.g;
      if (bInput && (!skipActive || document.activeElement !== bInput)) bInput.value = rgb.b;
    }
  }

  _updateInputFieldsFromHex(hex) {
    this._updateInputFields(hex, false);
  }

  _hexToRgb(hex) {
    if (!hex) return { r: 0, g: 0, b: 0 };
    let c = hex.replace('#', '');
    if (c.length === 3) c = c.split('').map(x => x + x).join('');
    const num = parseInt(c, 16);
    return isNaN(num) ? { r: 0, g: 0, b: 0 } : {
      r: (num >> 16) & 255,
      g: (num >> 8) & 255,
      b: num & 255
    };
  }

  destroy() {
    this.colorPickerWidget = null;
    const pickerContainer = document.getElementById('iro-color-picker');
    if (pickerContainer) pickerContainer.innerHTML = '';
    const popup = document.getElementById('color-palette-popup');
    if (popup) popup.classList.add('hidden');
    const btn = document.getElementById('custom-color-btn');
    if (btn) {
      btn.classList.remove('active');
      if (btn._colorBtnListener) {
        btn.removeEventListener('click', btn._colorBtnListener);
        btn._colorBtnListener = null;
      }
    }

    if (document._colorDocClickListener) {
      document.removeEventListener('click', document._colorDocClickListener);
      document._colorDocClickListener = null;
    }
    if (document._colorKeydownListener) {
      document.removeEventListener('keydown', document._colorKeydownListener);
      document._colorKeydownListener = null;
    }
    if (this.animationId) cancelAnimationFrame(this.animationId);
    window.removeEventListener('resize', this._resizeHandler);
    if (this.model) {
      this.model.traverse((child) => {
        if (child.isMesh) {
          child.geometry.dispose();
          const mats = Array.isArray(child.material) ? child.material : [child.material];
          mats.forEach((m) => m.dispose());
        }
      });
    }
    if (this.renderer) this.renderer.dispose();
  }
}


// ─────────────────────────────────────
// Toast Notifications
// ─────────────────────────────────────

class Toast {
  static show(message, type = 'success', duration = 3500) {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = `<span>${message}</span>`;
    container.appendChild(toast);
    setTimeout(() => {
      toast.classList.add('toast-out');
      setTimeout(() => toast.remove(), 300);
    }, duration);
  }
}

// ─────────────────────────────────────
// Utility
// ─────────────────────────────────────

function generateId() {
  return `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
}

function formatFileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(dateStr) {
  const d = new Date(dateStr);
  return d.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' });
}

// ─────────────────────────────────────
// Main Application
// ─────────────────────────────────────

class App {
  constructor() {
    this.storage = new StorageManager();
    this.viewer = null;
    this.projects = [];
    this.currentProject = null;
    this.deleteTargetId = null;
    this.thumbnailUrls = new Map();
    this.currentView = 'library'; // 'library' or 'trash'
    this.trashFiles = [];
    this.layoutOrder = [];
    this.settings = {
      gridColumns: 'auto',
      folderGridColumns: 'auto',
      autoRotate: true,
      tileGlow: true
    };
  }

  _findProject(query) {
    if (!query) return null;
    const cleanQuery = String(query).trim();
    const formattedQuery = cleanQuery.startsWith('file_') ? cleanQuery : 'file_' + encodeURIComponent(cleanQuery).replace(/%/g, '_');

    const searchPool = [];
    this.projects.forEach(p => {
      if (p && p.isFolder && Array.isArray(p.items)) {
        searchPool.push(...p.items);
      } else if (p) {
        searchPool.push(p);
      }
    });

    return searchPool.find(p => 
      p.id === cleanQuery || 
      p.id === formattedQuery || 
      p.fileName === cleanQuery ||
      ('file_' + encodeURIComponent(p.fileName).replace(/%/g, '_')) === formattedQuery ||
      ('file_' + encodeURIComponent(p.fileName).replace(/%/g, '_')) === cleanQuery
    ) || null;
  }

  _reconstructFoldersFromLayout(foldersToUse) {
    if (!Array.isArray(foldersToUse)) return;

    // Collect all projects into a unique pool by fileName
    const uniquePoolMap = new Map();
    this.projects.forEach(p => {
      if (p && p.isFolder && Array.isArray(p.items)) {
        p.items.forEach(item => {
          if (item && item.fileName) uniquePoolMap.set(item.fileName, item);
        });
      } else if (p && !p.isFolder && p.fileName) {
        uniquePoolMap.set(p.fileName, p);
      }
    });

    const flatProjects = Array.from(uniquePoolMap.values());
    const folderizedFileNames = new Set();
    const reconstructedProjects = [];

    foldersToUse.forEach(sf => {
      const folderItems = [];
      const seenFileNamesInFolder = new Set();
      const idsToMatch = new Set(sf.itemIds || []);
      const namesToMatch = new Set(sf.fileNames || sf.filenames || []);

      flatProjects.forEach(p => {
        if (!p || !p.fileName) return;
        if (seenFileNamesInFolder.has(p.fileName)) return;

        const canonicalId = 'file_' + encodeURIComponent(p.fileName).replace(/%/g, '_');
        if (idsToMatch.has(p.id) || idsToMatch.has(canonicalId) || namesToMatch.has(p.fileName)) {
          folderItems.push(p);
          seenFileNamesInFolder.add(p.fileName);
          folderizedFileNames.add(p.fileName);
        }
      });

      if (folderItems.length > 0) {
        reconstructedProjects.push({
          id: sf.id || ('folder_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5)),
          isFolder: true,
          name: sf.name || 'New Folder',
          dateAdded: sf.dateAdded ? new Date(sf.dateAdded) : new Date(),
          items: folderItems
        });
      }
    });

    flatProjects.forEach(p => {
      if (p && p.fileName && !folderizedFileNames.has(p.fileName)) {
        reconstructedProjects.push(p);
      }
    });

    this.projects = reconstructedProjects;
  }

  async init() {
    await this.storage.init();
    const allStored = await this.storage.getAllProjects();
    
    // Flatten stored projects from IndexedDB
    const rawProjects = [];
    allStored.forEach(p => {
      if (p && p.isFolder && Array.isArray(p.items)) {
        rawProjects.push(...p.items);
      } else if (p && !p.isFolder) {
        rawProjects.push(p);
      }
    });

    // Deduplicate by fileName and set canonical ID
    const uniqueProjectsMap = new Map();
    rawProjects.forEach(p => {
      if (p && p.fileName) {
        p.id = 'file_' + encodeURIComponent(p.fileName).replace(/%/g, '_');
        if (!uniqueProjectsMap.has(p.fileName)) {
          uniqueProjectsMap.set(p.fileName, p);
        }
      }
    });

    this.projects = Array.from(uniqueProjectsMap.values());

    // 1. Sync files with server & cleanup trash/deleted files
    try {
      const response = await fetch('/api/files');
      const trashResponse = await fetch('/api/trash');

      if (response.ok) {
        const serverFiles = await response.json();
        const serverFilenames = new Set(serverFiles.map(sf => sf.filename));

        let trashFilenames = new Set();
        if (trashResponse.ok) {
          const trashFiles = await trashResponse.json();
          trashFiles.forEach(tf => {
            if (tf.originalName) trashFilenames.add(tf.originalName);
          });
        }

        // Clean up local projects that are in trash or missing from server /api/files
        const activeProjects = [];
        for (const p of this.projects) {
          if (p && !p.isFolder) {
            const isTrash = trashFilenames.has(p.fileName);
            const isActiveOnServer = serverFilenames.has(p.fileName);

            if (isActiveOnServer && !isTrash) {
              activeProjects.push(p);
            } else {
              // Delete from IndexedDB so trashed/deleted projects don't linger
              await this.storage.deleteProject(p.id);
              const canonicalId = 'file_' + encodeURIComponent(p.fileName).replace(/%/g, '_');
              if (p.id !== canonicalId) {
                await this.storage.deleteProject(canonicalId);
              }
            }
          }
        }
        this.projects = activeProjects;

        // Download any server files missing locally
        for (const sf of serverFiles) {
          const exists = this._findProject(sf.filename);
          if (!exists) {
            try {
              const fRes = await fetch(sf.url);
              if (fRes.ok) {
                const blob = await fRes.blob();
                const file = new File([blob], sf.filename, { type: 'application/octet-stream' });
                const parsed = await ThreeMFParser.parse(file);
                const project = {
                  id: 'file_' + encodeURIComponent(file.name).replace(/%/g, '_'),
                  fileName: file.name,
                  fileSize: file.size,
                  dateAdded: new Date().toISOString(),
                  thumbnail: parsed.thumbnail,
                  settings: parsed.settings,
                  profiles: parsed.profiles,
                };
                await this.storage.saveProject(project, parsed.arrayBuffer);
                this.projects.push(project);
              }
            } catch (err) {
              console.error('Error downloading missing file:', sf.filename, err);
            }
          }
        }
      }
    } catch (err) {
      console.error('Failed to sync files from server', err);
    }

    // 2. Fetch layout (folders & order) from server data/layout.json, fallback to localStorage
    let layoutData = null;
    try {
      const layoutRes = await fetch('/api/layout');
      if (layoutRes.ok) {
        layoutData = await layoutRes.json();
      }
    } catch (e) {
      console.warn('Could not fetch server layout', e);
    }

    // Fallback to localStorage if server layout is missing or empty
    if (!layoutData || (!layoutData.folders?.length && !layoutData.order?.length)) {
      const localFoldersStr = localStorage.getItem('3mf_folders_data');
      const localOrderStr = localStorage.getItem('3mf_projects_order');
      if (localFoldersStr || localOrderStr) {
        layoutData = {
          folders: localFoldersStr ? JSON.parse(localFoldersStr) : [],
          order: localOrderStr ? JSON.parse(localOrderStr) : []
        };
      }
    }

    if (layoutData) {
      if (Array.isArray(layoutData.folders) && layoutData.folders.length > 0) {
        this._reconstructFoldersFromLayout(layoutData.folders);
      }

      if (Array.isArray(layoutData.order) && layoutData.order.length > 0) {
        this.layoutOrder = layoutData.order;
        localStorage.setItem('3mf_projects_order', JSON.stringify(layoutData.order));
      }
    }

    // 3. Load frontend & backend settings
    const storedCols = localStorage.getItem('3mf_settings_gridColumns');
    if (storedCols) this.settings.gridColumns = storedCols;
    const storedFolderCols = localStorage.getItem('3mf_settings_folderGridColumns');
    if (storedFolderCols) this.settings.folderGridColumns = storedFolderCols;
    const storedRotate = localStorage.getItem('3mf_settings_autoRotate');
    if (storedRotate !== null) this.settings.autoRotate = storedRotate === 'true';
    const storedTileGlow = localStorage.getItem('3mf_settings_tileGlow');
    if (storedTileGlow !== null) this.settings.tileGlow = storedTileGlow === 'true';
    this._applySettings();

    try {
      const settingsRes = await fetch('/api/settings');
      if (settingsRes.ok) {
        const sData = await settingsRes.json();
        this.settings.trashDays = sData.trashRetentionDays || 90;
      }
    } catch (e) {
      this.settings.trashDays = 90;
    }

    this._bindEvents();
    this._renderGrid();
    this._updateCounter();

    // Restore open model view if page was refreshed
    const hashMatch = window.location.hash.match(/#model=(.+)/);
    const activeId = hashMatch ? decodeURIComponent(hashMatch[1]) : localStorage.getItem('3mf_active_project_id');
    if (activeId) {
      this._openProject(activeId);
    }
  }

  _applySettings() {
    document.body.classList.toggle('tile-glow', this.settings.tileGlow !== false);

    const grid = document.getElementById('projects-grid');
    if (grid) {
      if (this.settings.gridColumns === 'auto') {
        grid.style.gridTemplateColumns = 'repeat(auto-fill, minmax(220px, 1fr))';
      } else {
        grid.style.gridTemplateColumns = `repeat(${this.settings.gridColumns}, 1fr)`;
      }
    }
  }

  async _syncLayoutWithServer() {
    try {
      const layoutRes = await fetch('/api/layout');
      if (layoutRes.ok) {
        const layoutData = await layoutRes.json();
        let changed = false;

        if (Array.isArray(layoutData.order)) {
          this.layoutOrder = layoutData.order;
          localStorage.setItem('3mf_projects_order', JSON.stringify(layoutData.order));
          changed = true;
        }

        if (Array.isArray(layoutData.folders)) {
          this._reconstructFoldersFromLayout(layoutData.folders);
          changed = true;
        }

        if (changed && this.currentView === 'library') {
          this._renderGrid();
          this._updateCounter();
        }
      }
    } catch (e) {
      console.warn('Sync layout check failed', e);
    }
  }

  _bindEvents() {
    this._initTileGlow();

    window.addEventListener('focus', () => {
      this._syncLayoutWithServer();
    });

    window.addEventListener('hashchange', () => {
      const hashMatch = window.location.hash.match(/#model=(.+)/);
      if (hashMatch) {
        const id = decodeURIComponent(hashMatch[1]);
        if (!this.currentProject || (this.currentProject.id !== id && this.currentProject.fileName !== id)) {
          const p = this._findProject(id);
          if (p) this._openProject(p.id);
        }
      } else if (this.currentProject) {
        this._showGridView();
      }
    });

    const addFilesBtn = document.getElementById('add-files-btn');
    const fileUpload = document.getElementById('file-upload');
    if (addFilesBtn && fileUpload) {
      addFilesBtn.addEventListener('click', () => {
        fileUpload.click();
      });
      
      fileUpload.addEventListener('change', async (e) => {
        if (e.target.files && e.target.files.length > 0) {
          await this._uploadFiles(e.target.files);
        }
      });
    }

    // Settings Modal
    const settingsBtn = document.getElementById('settings-btn');
    const settingsModal = document.getElementById('settings-modal');
    const closeSettings = document.getElementById('close-settings');
    const saveSettings = document.getElementById('save-settings');
    
    // Custom Select Logic
    let currentGridColsVal = this.settings.gridColumns || 'auto';
    let currentFolderColsVal = this.settings.folderGridColumns || 'auto';

    const setupCustomSelect = (containerId, setVal) => {
      const container = document.getElementById(containerId);
      if (!container) return;
      const selected = container.querySelector('.select-selected');
      const itemsContainer = container.querySelector('.select-items');
      if (!selected || !itemsContainer) return;

      selected.addEventListener('click', (e) => {
        e.stopPropagation();
        document.querySelectorAll('.select-items').forEach(el => {
          if (el !== itemsContainer) el.classList.add('select-hide');
        });
        document.querySelectorAll('.select-selected').forEach(el => {
          if (el !== selected) el.classList.remove('select-arrow-active');
        });
        selected.classList.toggle('select-arrow-active');
        itemsContainer.classList.toggle('select-hide');
      });

      itemsContainer.querySelectorAll('div').forEach(item => {
        item.addEventListener('click', (e) => {
          e.stopPropagation();
          selected.innerHTML = item.innerHTML;
          setVal(item.getAttribute('data-value'));
          selected.classList.remove('select-arrow-active');
          itemsContainer.classList.add('select-hide');
        });
      });
    };

    setupCustomSelect('grid-columns-select', (val) => { currentGridColsVal = val; });
    setupCustomSelect('folder-columns-select', (val) => { currentFolderColsVal = val; });

    document.addEventListener('click', () => {
      document.querySelectorAll('.select-selected').forEach(el => el.classList.remove('select-arrow-active'));
      document.querySelectorAll('.select-items').forEach(el => el.classList.add('select-hide'));
    });

    if (settingsBtn && settingsModal) {
      settingsBtn.addEventListener('click', () => {
        currentGridColsVal = this.settings.gridColumns || 'auto';
        currentFolderColsVal = this.settings.folderGridColumns || 'auto';

        const activeGridItem = document.querySelector(`#grid-columns-select .select-items div[data-value="${currentGridColsVal}"]`);
        if (activeGridItem) {
          const sel = document.querySelector('#grid-columns-select .select-selected');
          if (sel) sel.innerHTML = activeGridItem.innerHTML;
        }

        const activeFolderItem = document.querySelector(`#folder-columns-select .select-items div[data-value="${currentFolderColsVal}"]`);
        if (activeFolderItem) {
          const sel = document.querySelector('#folder-columns-select .select-selected');
          if (sel) sel.innerHTML = activeFolderItem.innerHTML;
        }
        
        const trashDaysInput = document.getElementById('trash-days-input');
        if (trashDaysInput) {
          trashDaysInput.value = this.settings.trashDays || 90;
        }
        
        const autoRotateInput = document.getElementById('auto-rotate-input');
        if (autoRotateInput) {
          autoRotateInput.checked = !!this.settings.autoRotate;
        }

        const tileGlowInput = document.getElementById('tile-glow-input');
        if (tileGlowInput) {
          tileGlowInput.checked = this.settings.tileGlow !== false;
        }

        settingsModal.classList.remove('hidden');
      });
      closeSettings.addEventListener('click', () => settingsModal.classList.add('hidden'));
      saveSettings.addEventListener('click', async () => {
        this.settings.gridColumns = currentGridColsVal === 'auto' ? 'auto' : (parseInt(currentGridColsVal) || 3);
        this.settings.folderGridColumns = currentFolderColsVal === 'auto' ? 'auto' : (parseInt(currentFolderColsVal) || 3);

        const tileGlowInput = document.getElementById('tile-glow-input');
        if (tileGlowInput) {
          this.settings.tileGlow = tileGlowInput.checked;
          localStorage.setItem('3mf_settings_tileGlow', this.settings.tileGlow);
        }

        localStorage.setItem('3mf_settings_gridColumns', this.settings.gridColumns);
        localStorage.setItem('3mf_settings_folderGridColumns', this.settings.folderGridColumns);
        this._applySettings();
        
        // Refresh open folder grid layout if folder modal is open
        if (this.activeFolder && !document.getElementById('folder-modal')?.classList.contains('hidden')) {
          this._openFolderModal(this.activeFolder);
        }

        const autoRotateInput = document.getElementById('auto-rotate-input');
        if (autoRotateInput) {
          this.settings.autoRotate = autoRotateInput.checked;
          localStorage.setItem('3mf_settings_autoRotate', this.settings.autoRotate);
          if (this.viewer) {
            this.viewer.setAutoRotate(this.settings.autoRotate);
          }
        }
        
        const trashDaysInput = document.getElementById('trash-days-input');
        if (trashDaysInput) {
          let tDays = parseInt(trashDaysInput.value);
          if (isNaN(tDays) || tDays < 1) tDays = 90;
          this.settings.trashDays = tDays;
          
          try {
            await fetch('/api/settings', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ trashRetentionDays: this.settings.trashDays })
            });
          } catch(e) {
            console.error('Failed to save backend settings', e);
          }
        }
        
        settingsModal.classList.add('hidden');
        Toast.show('Settings saved', 'success', 3500);
      });
      settingsModal.addEventListener('click', (e) => {
        if (e.target === settingsModal) settingsModal.classList.add('hidden');
      });
    }

    // Rename model
    const renameModelBtn = document.getElementById('rename-model-btn');
    const renameModal = document.getElementById('rename-modal');
    const renameInput = document.getElementById('rename-input');
    const closeRenameBtn = document.getElementById('close-rename');
    const saveRenameBtn = document.getElementById('save-rename');

    if (renameModelBtn && renameModal && renameInput && closeRenameBtn && saveRenameBtn) {
      renameModelBtn.addEventListener('click', () => {
        if (!this.currentProject) return;
        renameInput.value = this.currentProject.fileName;
        renameModal.classList.remove('hidden');
        renameInput.focus();
        
        const extIndex = renameInput.value.toLowerCase().lastIndexOf('.3mf');
        if (extIndex > 0) {
          renameInput.setSelectionRange(0, extIndex);
        } else {
          renameInput.select();
        }
      });

      const closeRename = () => {
        renameModal.classList.add('hidden');
      };

      closeRenameBtn.addEventListener('click', closeRename);
      renameModal.addEventListener('click', (e) => {
        if (e.target === renameModal) closeRename();
      });

      const executeRename = async () => {
        if (!this.currentProject) return;
        let newName = renameInput.value.trim();
        if (!newName) return;
        if (!newName.toLowerCase().endsWith('.3mf')) {
          newName += '.3mf';
        }
        
        if (newName === this.currentProject.fileName) {
          closeRename();
          return;
        }
        
        try {
          const res = await fetch(`/api/files/${encodeURIComponent(this.currentProject.fileName)}/rename`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ newName })
          });
          
          if (!res.ok) {
            const data = await res.json();
            throw new Error(data.error || 'Failed to rename file');
          }
          
          this.currentProject.fileName = newName;
          document.getElementById('detail-title').textContent = newName;
          Toast.show('Model renamed', 'success');
          closeRename();
        } catch (err) {
          console.error(err);
          Toast.show(err.message, 'error');
        }
      };

      saveRenameBtn.addEventListener('click', executeRename);
      renameInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') executeRename();
        if (e.key === 'Escape') closeRename();
      });
    }

    // Folder modal listeners
    const closeFolderBtn = document.getElementById('close-folder');
    const folderModal = document.getElementById('folder-modal');
    if (closeFolderBtn && folderModal) {
      closeFolderBtn.addEventListener('click', () => {
        folderModal.classList.add('hidden');
      });
      folderModal.addEventListener('click', (e) => {
        if (e.target === folderModal) folderModal.classList.add('hidden');
      });
    }

    const folderRenameBtn = document.getElementById('folder-rename-btn');
    if (folderRenameBtn) {
      folderRenameBtn.addEventListener('click', () => {
        if (this.activeFolder) {
          this._renameFolder(this.activeFolder);
        }
      });
    }

    // Folder Rename modal listeners
    const folderRenameModal = document.getElementById('folder-rename-modal');
    const closeFolderRenameBtn = document.getElementById('close-folder-rename');
    const saveFolderRenameBtn = document.getElementById('save-folder-rename');
    const folderRenameInput = document.getElementById('folder-rename-input');

    const closeFolderRename = () => {
      folderRenameModal?.classList.add('hidden');
      this.folderRenameTarget = null;
    };

    if (closeFolderRenameBtn && folderRenameModal) {
      closeFolderRenameBtn.addEventListener('click', closeFolderRename);
      folderRenameModal.addEventListener('click', (e) => {
        if (e.target === folderRenameModal) closeFolderRename();
      });
    }

    const executeFolderRename = () => {
      if (this.folderRenameTarget && folderRenameInput) {
        const newName = folderRenameInput.value.trim();
        if (newName) {
          this.folderRenameTarget.name = newName;
          const modalTitle = document.getElementById('folder-modal-title');
          if (modalTitle && this.activeFolder === this.folderRenameTarget) {
            modalTitle.textContent = newName;
          }
          this._saveFoldersAndProjects();
          this._renderGrid();
          Toast.show('Zmieniono nazwę folderu', 'success');
        }
      }
      closeFolderRename();
    };

    saveFolderRenameBtn?.addEventListener('click', executeFolderRename);
    folderRenameInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') executeFolderRename();
      if (e.key === 'Escape') closeFolderRename();
    });

    // Folder Delete/Unpack modal listeners
    const folderDeleteModal = document.getElementById('folder-delete-modal');
    const folderDeleteCancelBtn = document.getElementById('folder-delete-cancel');
    const folderDeleteConfirmBtn = document.getElementById('folder-delete-confirm');

    const closeFolderDelete = () => {
      folderDeleteModal?.classList.add('hidden');
      this.folderDeleteTarget = null;
    };

    if (folderDeleteCancelBtn && folderDeleteModal) {
      folderDeleteCancelBtn.addEventListener('click', closeFolderDelete);
      folderDeleteModal.addEventListener('click', (e) => {
        if (e.target === folderDeleteModal) closeFolderDelete();
      });
    }

    folderDeleteConfirmBtn?.addEventListener('click', () => {
      if (this.folderDeleteTarget) {
        const folder = this.folderDeleteTarget;
        const items = folder.items || [];
        this.projects = this.projects.filter(p => p.id !== folder.id).concat(items);
        document.getElementById('folder-modal')?.classList.add('hidden');
        this._saveFoldersAndProjects();
        this._renderGrid();
        Toast.show(`Rozpakowano folder "${folder.name}"`, 'success');
      }
      closeFolderDelete();
    });

    const trashBtn = document.getElementById('trash-view-btn');
    if (trashBtn) {
      trashBtn.addEventListener('click', async () => {
        if (this.currentView === 'library') {
          this.currentView = 'trash';
          trashBtn.innerHTML = `
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path>
              <polyline points="9 22 9 12 15 12 15 22"></polyline>
            </svg>
            Library
          `;
          trashBtn.classList.remove('btn-ghost');
          trashBtn.classList.add('btn-primary');
          await this._loadTrash();
        } else {
          this.currentView = 'library';
          trashBtn.innerHTML = `
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="3 6 5 6 21 6"></polyline>
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
            </svg>
            Trash
          `;
          trashBtn.classList.remove('btn-primary');
          trashBtn.classList.add('btn-ghost');
          this._renderGrid();
          this._updateCounter();
        }
      });
    }

    // Drag & drop (external files vs internal cards)
    let dragCounter = 0;
    const overlay = document.getElementById('drop-overlay');

    const isExternalFileDrag = (e) => {
      if (this.isDraggingCard) return false;
      const types = e.dataTransfer ? Array.from(e.dataTransfer.types || []) : [];
      if (types.includes('application/x-3mf-card')) return false;
      return types.includes('Files');
    };

    document.body.addEventListener('dragenter', (e) => {
      if (!isExternalFileDrag(e)) return;
      e.preventDefault();
      dragCounter++;
      overlay.classList.remove('hidden');
    });

    document.body.addEventListener('dragleave', (e) => {
      if (!isExternalFileDrag(e)) return;
      e.preventDefault();
      dragCounter--;
      if (dragCounter <= 0) { dragCounter = 0; overlay.classList.add('hidden'); }
    });

    document.body.addEventListener('dragover', (e) => {
      if (!isExternalFileDrag(e)) return;
      e.preventDefault();
    });

    document.body.addEventListener('drop', (e) => {
      if (!isExternalFileDrag(e)) return;
      e.preventDefault();
      dragCounter = 0;
      overlay.classList.add('hidden');
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        this._handleFiles(e.dataTransfer.files);
      }
    });

    // Logo click → back to grid
    document.querySelector('.logo').addEventListener('click', () => this._showGridView());
    document.querySelector('.header-left').addEventListener('click', () => this._showGridView());
    document.querySelector('.header-left').style.cursor = 'pointer';

    // Back button
    document.getElementById('back-btn').addEventListener('click', () => this._showGridView());

    // Download
    document.getElementById('download-btn').addEventListener('click', () => this._downloadCurrent());

    // Viewer controls
    document.getElementById('reset-camera-btn').addEventListener('click', () => {
      if (this.viewer) this.viewer.resetCamera();
    });
    document.getElementById('wireframe-btn').addEventListener('click', (e) => {
      if (this.viewer) e.currentTarget.classList.toggle('active', this.viewer.toggleWireframe());
    });
    document.getElementById('autorotate-btn').addEventListener('click', (e) => {
      if (this.viewer) this.viewer.toggleAutoRotate();
    });

    // Delete modal
    document.getElementById('delete-cancel').addEventListener('click', () => {
      document.getElementById('delete-modal').classList.add('hidden');
      this.deleteTargetId = null;
    });
    document.getElementById('delete-confirm').addEventListener('click', async () => {
      if (this.deleteTargetId) {
        await this._deleteProject(this.deleteTargetId);
        this.deleteTargetId = null;
      }
      document.getElementById('delete-modal').classList.add('hidden');
    });
    document.getElementById('delete-modal').addEventListener('click', (e) => {
      if (e.target === e.currentTarget) {
        e.currentTarget.classList.add('hidden');
        this.deleteTargetId = null;
      }
    });

    // Escape
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const modal = document.getElementById('delete-modal');
        if (!modal.classList.contains('hidden')) {
          modal.classList.add('hidden');
          this.deleteTargetId = null;
        } else if (!document.getElementById('detail-view').classList.contains('hidden')) {
          this._showGridView();
        }
      }
    });
  }

  async _uploadFiles(fileList) {
    const files = Array.from(fileList).filter((f) => f.name.toLowerCase().endsWith('.3mf'));
    if (files.length === 0) {
      Toast.show('No .3mf files found', 'error');
      return;
    }

    const formData = new FormData();
    files.forEach(file => formData.append('files', file));

    try {
      Toast.show('Uploading files...', 'info', 2000);
      const response = await fetch('/upload', {
        method: 'POST',
        body: formData
      });
      if (!response.ok) throw new Error('Upload failed');
      
      // After successful upload, parse and add to local display
      for (const file of files) {
        try {
          await this._addFile(file);
        } catch (err) {
          console.error('Error parsing file:', file.name, err);
          Toast.show(`Error parsing: ${file.name}`, 'error');
        }
      }
      
      const fileInput = document.getElementById('file-upload');
      if (fileInput) fileInput.value = '';
    } catch (err) {
      console.error('Error uploading:', err);
      Toast.show('Upload failed', 'error');
    }
  }

  async _handleFiles(fileList) {
    await this._uploadFiles(fileList);
  }

  async _addFile(file) {
    const existing = this.projects.find((p) => p.fileName === file.name);
    if (existing) {
      Toast.show(`"${file.name}" already exists`, 'error');
      return;
    }

    Toast.show(`Importing: ${file.name}...`, 'info', 2000);

    const parsed = await ThreeMFParser.parse(file);
    const project = {
      id: 'file_' + encodeURIComponent(file.name).replace(/%/g, '_'),
      fileName: file.name,
      fileSize: file.size,
      dateAdded: new Date().toISOString(),
      thumbnail: parsed.thumbnail,
      settings: parsed.settings,
      profiles: parsed.profiles,
    };

    await this.storage.saveProject(project, parsed.arrayBuffer);
    this.projects.push(project);
    this._renderGrid();
    this._updateCounter();
    Toast.show(`Added: ${file.name}`, 'success');
  }

  async _deleteProject(id) {
    const project = this._findProject(id);
    if (!project) return;

    const fn = project.fileName;

    // 1. Delete on server (moves to trash folder)
    try {
      await fetch(`/api/files/${encodeURIComponent(fn)}`, { method: 'DELETE' });
    } catch (err) {
      console.error('Failed to delete from server:', err);
    }

    // 2. Delete from IndexedDB
    if (project.id) {
      await this.storage.deleteProject(project.id);
    }
    const canonicalId = 'file_' + encodeURIComponent(fn).replace(/%/g, '_');
    if (project.id !== canonicalId) {
      await this.storage.deleteProject(canonicalId);
    }

    // 3. Remove project from state (both top-level and folders)
    this.projects = this.projects.filter(p => {
      if (p.isFolder && Array.isArray(p.items)) {
        p.items = p.items.filter(i => i.fileName !== fn && i.id !== project.id);
        return p.items.length > 0;
      }
      return p.fileName !== fn && p.id !== project.id;
    });

    // 4. Save updated layout
    this._saveFoldersAndProjects();
    this._renderGrid();
    this._updateCounter();
    Toast.show(`Moved "${fn}" to trash`, 'info');

    // 5. Close detail view if currently open
    if (this.currentProject && (this.currentProject.fileName === fn || this.currentProject.id === project.id)) {
      this._showGridView();
    }
  }

  _reorderProjects(draggedId, targetId) {
    const fromIdx = this.projects.findIndex(p => p.id === draggedId);
    const toIdx = this.projects.findIndex(p => p.id === targetId);

    if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return;

    const [moved] = this.projects.splice(fromIdx, 1);
    this.projects.splice(toIdx, 0, moved);

    const orderIds = this.projects.map(p => p.id);
    localStorage.setItem('3mf_projects_order', JSON.stringify(orderIds));
    this.storage.saveProjects(this.projects);

    this._renderGrid();
  }

  _renderGrid() {
    const grid = document.getElementById('projects-grid');
    const empty = document.getElementById('empty-state');

    const listToRender = this.currentView === 'trash' ? this.trashFiles : this.projects;

    if (listToRender.length === 0) {
      grid.classList.add('hidden');
      empty.classList.remove('hidden');
      if (this.currentView === 'trash') {
        empty.querySelector('h2').textContent = 'Trash is empty';
        empty.querySelector('p').textContent = 'Deleted projects will appear here';
      } else {
        empty.querySelector('h2').textContent = 'No Projects';
        empty.querySelector('p').textContent = 'Drag & drop .3mf files here or click "Add Files" to get started';
      }
      return;
    }

    empty.classList.add('hidden');
    grid.classList.remove('hidden');
    grid.innerHTML = '';

    let sorted = [...listToRender];
    if (this.currentView === 'trash') {
      sorted.sort((a, b) => new Date(b.dateAdded || 0) - new Date(a.dateAdded || 0));
    } else {
      const savedOrderStr = localStorage.getItem('3mf_projects_order');
      if (savedOrderStr) {
        try {
          const savedOrder = JSON.parse(savedOrderStr);
          const getOrderIndex = (item) => {
            if (!item) return -1;
            let idx = savedOrder.indexOf(item.id);
            if (idx !== -1) return idx;

            if (!item.isFolder && item.fileName) {
              const canonicalId = 'file_' + encodeURIComponent(item.fileName).replace(/%/g, '_');
              idx = savedOrder.indexOf(canonicalId);
              if (idx !== -1) return idx;

              idx = savedOrder.indexOf(item.fileName);
              if (idx !== -1) return idx;

              idx = savedOrder.findIndex(savedId => {
                if (typeof savedId !== 'string') return false;
                return savedId.includes(item.fileName) || item.fileName.includes(savedId);
              });
              if (idx !== -1) return idx;
            }

            return -1;
          };

          sorted.sort((a, b) => {
            const idxA = getOrderIndex(a);
            const idxB = getOrderIndex(b);
            if (idxA !== -1 && idxB !== -1) return idxA - idxB;
            if (idxA !== -1) return -1;
            if (idxB !== -1) return 1;
            return 0;
          });
        } catch (e) {
          console.error('Failed to sort grid order', e);
        }
      }
    }

    for (const item of sorted) {
      const card = this._createCard(item);
      this._addGlowLayers(card);
      grid.appendChild(card);
    }
  }

  /**
   * Border-glow hover effect (React Bits "BorderGlow").
   * Three stacked layers: mesh-gradient border, soft inner wash, outer halo.
   * Styling lives in styles.css; only the geometry is computed here.
   */
  _addGlowLayers(card) {
    if (!card || card.querySelector(':scope > .cg-edge')) return;
    for (const cls of ['cg-border', 'cg-fill', 'cg-edge']) {
      const layer = document.createElement('span');
      layer.className = cls;
      layer.setAttribute('aria-hidden', 'true');
      card.appendChild(layer);
    }
  }

  _initTileGlow() {
    const grid = document.getElementById('projects-grid');
    if (!grid || grid._glowBound) return;
    grid._glowBound = true;

    let frame = null;
    let pending = null;

    const apply = () => {
      frame = null;
      const { card, x, y } = pending;
      const rect = card.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      const cx = rect.width / 2;
      const cy = rect.height / 2;
      const dx = x - rect.left - cx;
      const dy = y - rect.top - cy;

      // 0 in the middle of the tile, 100 right at its edge
      const kx = dx === 0 ? Infinity : cx / Math.abs(dx);
      const ky = dy === 0 ? Infinity : cy / Math.abs(dy);
      const proximity = Math.min(Math.max(1 / Math.min(kx, ky), 0), 1);

      let angle = 0;
      if (dx !== 0 || dy !== 0) {
        angle = Math.atan2(dy, dx) * (180 / Math.PI) + 90;
        if (angle < 0) angle += 360;
      }

      card.style.setProperty('--edge-proximity', (proximity * 100).toFixed(2));
      card.style.setProperty('--cursor-angle', `${angle.toFixed(2)}deg`);
    };

    grid.addEventListener('pointermove', (e) => {
      const card = e.target.closest ? e.target.closest('.project-card') : null;
      if (!card || card.parentElement !== grid || this.isDraggingCard) return;

      pending = { card, x: e.clientX, y: e.clientY };
      if (!frame) frame = requestAnimationFrame(apply);
    }, { passive: true });
  }

  _createCard(item, isInsideModal = false) {
    if (item.isFolder) {
      return this._createFolderCard(item);
    }

    const project = item;
    const card = document.createElement('div');
    card.className = 'project-card';
    card.dataset.id = project.id;

    let thumbnailHtml;
    if (project.thumbnail) {
      let url = this.thumbnailUrls.get(project.id);
      if (!url) {
        url = URL.createObjectURL(project.thumbnail);
        this.thumbnailUrls.set(project.id, url);
      }
      thumbnailHtml = `<img src="${url}" alt="${project.fileName}" loading="lazy">`;
    } else {
      thumbnailHtml = `
        <div class="placeholder-icon">
          <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2">
            <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/>
            <polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/>
          </svg>
        </div>`;
    }

    const dateAdded = project.dateAdded ? new Date(project.dateAdded) : new Date();
    const dateStr = dateAdded.toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });

    let trashBadgeHtml = '';
    let daysLeftText = '';
    if (this.currentView === 'trash') {
      const retentionDays = this.settings.trashDays || 90;
      const expirationDate = new Date(dateAdded.getTime() + retentionDays * 24 * 60 * 60 * 1000);
      const now = new Date();
      const diffMs = expirationDate.getTime() - now.getTime();
      const daysLeft = Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
      daysLeftText = daysLeft === 1 ? '1 day left' : `${daysLeft} days left`;

      trashBadgeHtml = `
        <div class="card-trash-badge" title="${daysLeft} days left until auto-deletion">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="10"></circle>
            <polyline points="12 6 12 12 16 14"></polyline>
          </svg>
          <span>${daysLeftText}</span>
        </div>
      `;
    }

    card.innerHTML = `
      <div class="card-thumbnail">
        ${thumbnailHtml}
        ${trashBadgeHtml}
      </div>
      <div class="card-info">
        <div class="card-title" title="${project.fileName}">${project.fileName}</div>
        <div class="card-meta">
          <span class="card-size">${(project.fileSize ? (project.fileSize / 1024 / 1024).toFixed(2) : '0.00')} MB</span>
          <span class="card-date">${dateStr}</span>
        </div>
      </div>
      <div class="card-actions">
        ${this.currentView === 'trash' ? `
          <div class="card-action card-restore" title="Restore" data-filename="${project.filename}">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="9 14 4 9 9 4"></polyline>
              <path d="M20 20v-7a4 4 0 0 0-4-4H4"></path>
            </svg>
          </div>
          <div class="card-action card-delete" title="Delete Permanently" data-filename="${project.filename}">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M3 6h18"></path>
              <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"></path>
              <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"></path>
            </svg>
          </div>
        ` : `
          <div class="card-action card-download" title="Download" data-filename="${project.fileName}">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
              <polyline points="7 10 12 15 17 10"></polyline>
              <line x1="12" y1="15" x2="12" y2="3"></line>
            </svg>
          </div>
          <div class="card-action card-delete" title="Delete" data-id="${project.id}">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M3 6h18"></path>
              <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"></path>
              <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"></path>
            </svg>
          </div>
        `}
      </div>
    `;

    // Events
    if (this.currentView === 'library') {
      if (!isInsideModal) {
        this._makeCardInteractive(card, project);
      }
      card.querySelector('.card-download').addEventListener('click', (e) => {
        e.stopPropagation();
        const a = document.createElement('a');
        a.href = `/files/${encodeURIComponent(project.fileName)}`;
        a.download = project.fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        Toast.show(`Downloading: ${project.fileName}`, 'success');
      });
      card.querySelector('.card-delete').addEventListener('click', (e) => {
        e.stopPropagation();
        this.deleteTargetId = project.id;
        document.getElementById('delete-modal-text').textContent =
          `Are you sure you want to move "${project.fileName}" to trash?`;
        document.getElementById('delete-modal').classList.remove('hidden');
      });
    } else {
      // Trash events
      card.querySelector('.card-restore').addEventListener('click', async (e) => {
        e.stopPropagation();
        try {
          const res = await fetch(`/api/trash/${encodeURIComponent(project.filename)}/restore`, { method: 'POST' });
          if (res.ok) {
            Toast.show('Project restored', 'success');
            await this._loadTrash();
            this.init();
          } else {
            Toast.show('Failed to restore project', 'error');
          }
        } catch(err) { console.error(err); }
      });
      card.querySelector('.card-delete').addEventListener('click', async (e) => {
        e.stopPropagation();
        if (confirm(`Are you sure you want to permanently delete "${project.fileName}"? This cannot be undone.`)) {
          try {
            const res = await fetch(`/api/trash/${encodeURIComponent(project.filename)}`, { method: 'DELETE' });
            if (res.ok) {
              if (project.id) {
                await this.storage.deleteProject(project.id);
                if (this.thumbnailUrls.has(project.id)) {
                  URL.revokeObjectURL(this.thumbnailUrls.get(project.id));
                  this.thumbnailUrls.delete(project.id);
                }
              }
              Toast.show('Project permanently deleted', 'success');
              await this._loadTrash();
            } else {
              Toast.show('Failed to delete project', 'error');
            }
          } catch(err) { console.error(err); }
        }
      });
    }

    return card;
  }

  _createFolderCard(folder) {
    const card = document.createElement('div');
    card.className = 'project-card folder-card';
    card.dataset.id = folder.id;

    let miniThumbs = '';
    const items = folder.items || [];
    for (let i = 0; i < 4; i++) {
      const sub = items[i];
      if (sub && sub.thumbnail) {
        let url = this.thumbnailUrls.get(sub.id);
        if (!url) {
          url = URL.createObjectURL(sub.thumbnail);
          this.thumbnailUrls.set(sub.id, url);
        }
        miniThumbs += `<div class="folder-mini-thumb"><img src="${url}"></div>`;
      } else if (sub) {
        miniThumbs += `<div class="folder-mini-thumb"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/></svg></div>`;
      } else {
        miniThumbs += `<div class="folder-mini-thumb"></div>`;
      }
    }

    card.innerHTML = `
      <div class="card-thumbnail">
        <div class="folder-thumbnail-grid">${miniThumbs}</div>
      </div>
      <div class="card-info">
        <div class="card-title" title="${folder.name}">${folder.name}</div>
        <div class="card-meta">
          <span class="card-size" style="color: var(--accent-cyan, #00AE42); font-weight: 600;">${items.length} ${items.length === 1 ? 'model' : 'models'}</span>
        </div>
      </div>
      <div class="card-actions">
        <div class="card-action card-rename-folder" title="Rename Folder">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
          </svg>
        </div>
        <div class="card-action card-delete-folder" title="Unpack / Delete Folder">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M3 6h18"></path>
            <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"></path>
            <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"></path>
          </svg>
        </div>
      </div>
    `;

    this._makeCardInteractive(card, folder);

    card.querySelector('.card-rename-folder').addEventListener('click', (e) => {
      e.stopPropagation();
      this._renameFolder(folder);
    });

    card.querySelector('.card-delete-folder').addEventListener('click', (e) => {
      e.stopPropagation();
      this._promptDeleteFolder(folder);
    });

    return card;
  }

  _makeCardInteractive(card, item) {
    card.draggable = true;
    let isDraggingThis = false;

    card.addEventListener('dragstart', (e) => {
      if (e.target.closest('.card-action')) {
        e.preventDefault();
        return;
      }
      this.isDraggingCard = true;
      isDraggingThis = true;
      card.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', item.id);
      e.dataTransfer.setData('application/x-3mf-card', item.id);
    });

    card.addEventListener('dragover', (e) => {
      if (!this.isDraggingCard && !e.dataTransfer.types.includes('application/x-3mf-card')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';

      const rect = card.getBoundingClientRect();
      const relativeX = e.clientX - rect.left;
      const relativeY = e.clientY - rect.top;

      const centerX = rect.width / 2;
      const centerY = rect.height / 2;
      const distFromCenter = Math.hypot(relativeX - centerX, relativeY - centerY);

      // Android-style center hover-hold check to trigger folder creation/combination
      if (distFromCenter < rect.width * 0.35) {
        if (!card._folderHoldTimer) {
          card._folderHoldTimer = setTimeout(() => {
            card.classList.add('card-folder-hover');
            this._pendingFolderTarget = item;
          }, 350);
        }
        return;
      } else {
        if (card._folderHoldTimer) {
          clearTimeout(card._folderHoldTimer);
          card._folderHoldTimer = null;
        }
        card.classList.remove('card-folder-hover');
        if (this._pendingFolderTarget === item) {
          this._pendingFolderTarget = null;
        }
      }

      // Normal swap logic if mouse is near edges
      const now = Date.now();
      if (now - (this._lastSwapTime || 0) < 160) return;

      const grid = document.getElementById('projects-grid');
      const draggingCard = grid ? grid.querySelector('.project-card.dragging') : null;
      if (!draggingCard || draggingCard === card) return;

      const isNext = (relativeX > rect.width * 0.5) || (relativeY > rect.height * 0.5 && Math.abs(relativeX - rect.width * 0.5) < rect.width * 0.25);
      const targetSibling = isNext ? card.nextSibling : card;
      if (draggingCard.nextSibling === targetSibling || draggingCard === targetSibling) return;

      const allCards = Array.from(grid.children).filter(c => c.classList.contains('project-card'));
      const firstPositions = new Map();
      allCards.forEach(c => firstPositions.set(c, c.getBoundingClientRect()));

      grid.insertBefore(draggingCard, targetSibling);
      this._lastSwapTime = now;

      allCards.forEach(c => {
        if (c === draggingCard) return;
        const first = firstPositions.get(c);
        const last = c.getBoundingClientRect();
        if (!first || !last) return;

        const deltaX = first.left - last.left;
        const deltaY = first.top - last.top;

        if (deltaX !== 0 || deltaY !== 0) {
          c.style.transition = 'none';
          c.style.transform = `translate3d(${deltaX}px, ${deltaY}px, 0)`;
          void c.offsetWidth;
          c.style.transition = 'transform 0.25s cubic-bezier(0.2, 0, 0, 1)';
          c.style.transform = '';
        }
      });
    });

    const finalizeDrop = (e) => {
      if (card._folderHoldTimer) {
        clearTimeout(card._folderHoldTimer);
        card._folderHoldTimer = null;
      }
      document.querySelectorAll('.project-card.card-folder-hover').forEach(el => {
        if (el._folderHoldTimer) clearTimeout(el._folderHoldTimer);
        el.classList.remove('card-folder-hover');
      });

      if (this._pendingFolderTarget) {
        const draggedId = e.dataTransfer ? (e.dataTransfer.getData('application/x-3mf-card') || e.dataTransfer.getData('text/plain')) : null;
        const targetItem = this._pendingFolderTarget;
        this._pendingFolderTarget = null;

        if (draggedId) {
          this._createOrAddToFolder(draggedId, targetItem);
          return;
        }
      }

      this._saveFoldersAndProjects();
    };

    card.addEventListener('drop', (e) => {
      if (!this.isDraggingCard && !e.dataTransfer.types.includes('application/x-3mf-card')) return;
      e.preventDefault();
      e.stopPropagation();
      finalizeDrop(e);
    });

    card.addEventListener('dragend', (e) => {
      card.classList.remove('dragging');
      this.isDraggingCard = false;
      setTimeout(() => { isDraggingThis = false; }, 50);
      finalizeDrop(e);
    });

    card.addEventListener('click', (e) => {
      if (isDraggingThis || this.isDraggingCard) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (item.isFolder) {
        this._openFolderModal(item);
      } else {
        this._openProject(item.id);
      }
    });
  }

  _saveGridOrderFromDOM() {
    const grid = document.getElementById('projects-grid');
    if (!grid) return;

    const newDomIds = Array.from(grid.children)
      .map(child => child.dataset.id)
      .filter(Boolean);

    this.projects.sort((a, b) => {
      const idxA = newDomIds.indexOf(a.id);
      const idxB = newDomIds.indexOf(b.id);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return 0;
    });

    const canonicalOrder = this.projects.map(p => {
      if (p.isFolder) return p.id;
      return 'file_' + encodeURIComponent(p.fileName).replace(/%/g, '_');
    });

    localStorage.setItem('3mf_projects_order', JSON.stringify(canonicalOrder));
    this.storage.saveProjects(this.projects);

    // Sync updated order and folders to server data/layout.json
    const foldersData = this.projects
      .filter(p => p.isFolder)
      .map(f => ({
        id: f.id,
        isFolder: true,
        name: f.name,
        dateAdded: f.dateAdded,
        itemIds: (f.items || []).map(i => i.id || ('file_' + encodeURIComponent(i.fileName).replace(/%/g, '_'))),
        fileNames: (f.items || []).map(i => i.fileName)
      }));

    fetch('/api/layout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folders: foldersData, order: canonicalOrder })
    }).catch(err => console.error('Failed to sync layout to server', err));
  }

  _createOrAddToFolder(sourceId, targetItem) {
    const sourceIdx = this.projects.findIndex(p => p.id === sourceId);
    if (sourceIdx === -1) return;

    const sourceItem = this.projects[sourceIdx];
    if (!sourceItem || sourceItem.id === targetItem.id) return;

    if (targetItem.isFolder) {
      targetItem.items.push(sourceItem);
      this.projects.splice(sourceIdx, 1);
      Toast.show(`Added "${sourceItem.fileName}" to folder "${targetItem.name}"`, 'success');
    } else {
      const targetIdx = this.projects.findIndex(p => p.id === targetItem.id);
      if (targetIdx === -1) return;

      const newFolder = {
        id: 'folder_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
        isFolder: true,
        name: 'New Folder',
        dateAdded: new Date(),
        items: [ targetItem, sourceItem ]
      };

      const itemsToRemove = new Set([sourceId, targetItem.id]);
      this.projects = this.projects.filter(p => !itemsToRemove.has(p.id));
      const insertIndex = Math.min(targetIdx, this.projects.length);
      this.projects.splice(insertIndex, 0, newFolder);
      Toast.show('Created new folder', 'success');
    }

    this._saveFoldersAndProjects();
    this._renderGrid();
  }

  _openFolderModal(folder) {
    this.activeFolder = folder;
    const modal = document.getElementById('folder-modal');
    const title = document.getElementById('folder-modal-title');
    const grid = document.getElementById('folder-items-grid');

    if (!modal || !grid || !title) return;

    title.textContent = folder.name || 'New Folder';
    grid.innerHTML = '';

    if (this.settings.folderGridColumns && this.settings.folderGridColumns !== 'auto') {
      grid.style.setProperty('grid-template-columns', `repeat(${this.settings.folderGridColumns}, 1fr)`, 'important');
    } else {
      grid.style.setProperty('grid-template-columns', 'repeat(auto-fill, minmax(210px, 1fr))', 'important');
    }

    (folder.items || []).forEach((item) => {
      const card = this._createCard(item, true);
      const cardActions = card.querySelector('.card-actions');
      if (cardActions) {
        cardActions.innerHTML = `
          <div class="card-action card-download" title="Download model" data-filename="${item.fileName}">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
              <polyline points="7 10 12 15 17 10"></polyline>
              <line x1="12" y1="15" x2="12" y2="3"></line>
            </svg>
          </div>
          <div class="card-action card-extract" title="Extract from folder">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M18 15l-6-6-6 6"></path>
            </svg>
          </div>
          <div class="card-action card-delete" title="Move to Trash">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M3 6h18"></path>
              <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"></path>
              <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"></path>
            </svg>
          </div>
        `;

        card.querySelector('.card-download')?.addEventListener('click', (e) => {
          e.stopPropagation();
          const a = document.createElement('a');
          a.href = `/files/${encodeURIComponent(item.fileName)}`;
          a.download = item.fileName;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          Toast.show(`Downloading: ${item.fileName}`, 'success');
        });

        card.querySelector('.card-extract')?.addEventListener('click', (e) => {
          e.stopPropagation();
          this._removeModelFromFolder(folder, item.id);
        });

        card.querySelector('.card-delete')?.addEventListener('click', (e) => {
          e.stopPropagation();
          this.deleteTargetId = item.id;
          document.getElementById('delete-modal-text').textContent =
            `Are you sure you want to move "${item.fileName}" to trash?`;
          document.getElementById('delete-modal').classList.remove('hidden');
        });
      }

      card.addEventListener('click', () => {
        modal.classList.add('hidden');
        this._openProject(item.id);
      });

      grid.appendChild(card);
    });

    modal.classList.remove('hidden');
  }

  _removeModelFromFolder(folder, itemId) {
    const idx = folder.items.findIndex(i => i.id === itemId);
    if (idx === -1) return;

    const [extracted] = folder.items.splice(idx, 1);
    this.projects.push(extracted);

    if (folder.items.length === 0) {
      this.projects = this.projects.filter(p => p.id !== folder.id);
      document.getElementById('folder-modal').classList.add('hidden');
    } else {
      this._openFolderModal(folder);
    }

    this._saveFoldersAndProjects();
    this._renderGrid();
    Toast.show(`Extracted "${extracted.fileName}" from folder`, 'success');
  }

  _renameFolder(folder) {
    this.folderRenameTarget = folder;
    const modal = document.getElementById('folder-rename-modal');
    const input = document.getElementById('folder-rename-input');
    if (modal && input) {
      input.value = folder.name || 'New Folder';
      modal.classList.remove('hidden');
      setTimeout(() => {
        input.focus();
        input.select();
      }, 50);
    }
  }

  _promptDeleteFolder(folder) {
    this.folderDeleteTarget = folder;
    const modal = document.getElementById('folder-delete-modal');
    const text = document.getElementById('folder-delete-modal-text');
    if (modal) {
      if (text) {
        text.textContent = `Are you sure you want to unpack folder "${folder.name}"? All models will return to your main library.`;
      }
      modal.classList.remove('hidden');
    }
  }

  _saveFoldersAndProjects() {
    const foldersData = this.projects
      .filter(p => p.isFolder)
      .map(f => ({
        id: f.id,
        isFolder: true,
        name: f.name,
        dateAdded: f.dateAdded,
        itemIds: (f.items || []).map(i => i.id),
        fileNames: (f.items || []).map(i => i.fileName)
      }));
    localStorage.setItem('3mf_folders_data', JSON.stringify(foldersData));
    this._saveGridOrderFromDOM();

    // Persist layout (folders & order) to server
    const currentOrder = this.projects.map(p => p.isFolder ? p.id : (p.id || ('file_' + p.fileName)));
    fetch('/api/layout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folders: foldersData, order: currentOrder })
    }).catch(err => console.error('Failed to sync layout to server', err));
  }

  async _loadTrash() {
    try {
      const allStored = await this.storage.getAllProjects();
      const res = await fetch('/api/trash');
      if (res.ok) {
        const list = await res.json();
        this.trashFiles = list.map(item => {
          const local = allStored.find(p => p.fileName === item.originalName);
          return {
            id: local ? local.id : null,
            thumbnail: local ? local.thumbnail : null,
            filename: item.filename, // the server ID
            fileName: item.originalName, // for UI
            fileSize: local ? local.fileSize : item.size,
            dateAdded: new Date(parseInt(item.filename.split('_')[0]) || Date.now()) // from timestamp
          };
        });
        this._renderGrid();
        this._updateCounter();
      }
    } catch(err) {
      console.error('Failed to load trash:', err);
    }
  }

  _updateCounter() {
    if (this.currentView === 'trash') {
      const n = this.trashFiles.length;
      document.getElementById('project-count').textContent =
        n === 0 ? 'Trash empty' : n === 1 ? '1 item' : `${n} items`;
    } else {
      const n = this.projects.length;
      document.getElementById('project-count').textContent =
        n === 0 ? '0 projects' : n === 1 ? '1 project' : `${n} projects`;
    }
  }

  async _openProject(id) {
    let project = this._findProject(id);
    if (!project) return;

    this.currentProject = project;
    localStorage.setItem('3mf_active_project_id', id);
    if (window.location.hash !== `#model=${encodeURIComponent(id)}`) {
      window.location.hash = `model=${encodeURIComponent(id)}`;
    }

    document.getElementById('detail-title').textContent = project.fileName;
    document.getElementById('grid-view').classList.add('hidden');
    document.getElementById('detail-view').classList.remove('hidden');
    document.getElementById('viewer-loading').classList.remove('hidden');
    document.getElementById('wireframe-btn').classList.remove('active');
    document.getElementById('autorotate-btn').classList.remove('active');

    // Init 3D viewer
    if (this.viewer) this.viewer.destroy();
    const canvas = document.getElementById('viewer-canvas');
    this.viewer = new ModelViewer(canvas);

    try {
      this.viewer.init();
      this.viewer.setAutoRotate(this.settings.autoRotate);
    } catch (err) {
      console.error('Viewer init error:', err);
      Toast.show('Error initializing 3D viewer', 'error');
      document.getElementById('viewer-loading').classList.add('hidden');
      return;
    }

    // Load model
    try {
      const progressBar = document.getElementById('viewer-progress-bar');
      const progressText = document.getElementById('viewer-loading-text');
      if (progressBar) {
        progressBar.style.transition = 'none';
        progressBar.style.transform = 'scaleX(0)';
        void progressBar.offsetWidth;
      }

      let fileData = await this.storage.getFileData(project.id);
      if (!fileData && project.fileName) {
        const canonicalId = 'file_' + encodeURIComponent(project.fileName).replace(/%/g, '_');
        fileData = await this.storage.getFileData(canonicalId);
      }

      if (!fileData) {
        if (progressText) progressText.textContent = 'Downloading model...';

        let response = await fetch(`/files/${encodeURIComponent(project.fileName)}`);
        if (!response.ok) {
          response = await fetch(`/files/${encodeURIComponent(project.fileName).replace(/%2B/g, '+')}`);
        }
        if (!response.ok) {
          response = await fetch(`/files/${project.fileName}`);
        }
        if (!response.ok) throw new Error(`File "${project.fileName}" not found on server`);

        const contentLength = response.headers.get('content-length');
        const total = parseInt(contentLength, 10);
        let loaded = 0;

        const reader = response.body.getReader();
        const chunks = [];

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          loaded += value.length;
          if (total) {
            const downloadPercent = (loaded / total) * 100;
            const globalPercent = downloadPercent * 0.10;
            if (progressBar) {
               progressBar.style.transition = 'transform 0.3s linear';
               progressBar.style.transform = `scaleX(${globalPercent / 100})`;
            }
            if (progressText) progressText.textContent = `Downloading model... ${Math.round(downloadPercent)}%`;
          }
        }

        fileData = await new Blob(chunks).arrayBuffer();
        if (fileData) {
          await this.storage.saveProject(project, fileData);
        }
      }

      if (progressText) progressText.textContent = 'Processing 3D model...';

      if (fileData && fileData.byteLength > 0) {
        let color = project.profiles?.color;
        if (!color && project.settings && project.settings.filament_colour) {
          const fcStr = Array.isArray(project.settings.filament_colour) 
            ? project.settings.filament_colour.join(',') 
            : String(project.settings.filament_colour);
          const fc = fcStr.split(',').map(s => s.trim()).filter(Boolean);
          const isBoring = (c) => {
            const u = c.toUpperCase();
            return u.startsWith('#FFFFFF') || u.startsWith('#000000') || u.startsWith('FFFFFF') || u.startsWith('000000');
          };
          const vibrant = fc.find(c => c && !isBoring(c));
          const c = vibrant || fc[0];
          if (c) color = c.slice(0, 7);
          
          this.viewer.filamentColors = fc.map(col => {
             let hex = col;
             if (hex && !hex.startsWith('#')) hex = '#' + hex;
             return hex ? hex.slice(0, 7) : null;
          });
        }
        await this.viewer.loadModel(fileData, color);
      } else {
        throw new Error('3D model data is empty');
      }
    } catch (err) {
      console.error('Error loading 3D model:', err);
      Toast.show(`Failed to load "${project.fileName}": ${err.message || String(err)}`, 'error');
    } finally {
      document.getElementById('viewer-loading').classList.add('hidden');
    }
  }

  _showGridView() {
    document.getElementById('detail-view').classList.add('hidden');
    document.getElementById('grid-view').classList.remove('hidden');
    if (this.viewer) { this.viewer.destroy(); this.viewer = null; }
    this.currentProject = null;
    localStorage.removeItem('3mf_active_project_id');
    if (window.location.hash.startsWith('#model=')) {
      history.replaceState('', document.title, window.location.pathname + window.location.search);
    }

    if (this.currentView === 'trash') {
      this.currentView = 'library';
      const trashBtn = document.getElementById('trash-view-btn');
      if (trashBtn) {
        trashBtn.innerHTML = `
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="3 6 5 6 21 6"></polyline>
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
          </svg>
          Trash
        `;
        trashBtn.classList.remove('btn-primary');
        trashBtn.classList.add('btn-ghost');
      }
      this._renderGrid();
      this._updateCounter();
    }
  }

  async _downloadCurrent() {
    if (!this.currentProject) return;
    try {
      const a = document.createElement('a');
      a.href = `/files/${encodeURIComponent(this.currentProject.fileName)}`;
      a.download = this.currentProject.fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      Toast.show(`Downloaded: ${this.currentProject.fileName}`, 'success');
    } catch (err) {
      console.error('Download error:', err);
      Toast.show('Download error', 'error');
    }
  }
}

// ─────────────────────────────────────
// Bootstrap
// ─────────────────────────────────────

const app = new App();
app.init().catch((err) => {
  console.error('App initialization error:', err);
});
