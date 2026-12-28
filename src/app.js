// ============================================
// 3MF Viewer: library, folders, trash and the model view
// ============================================

import { ModelViewer } from './viewer.js';
import { ColorPicker } from './color-picker.js';

const $ = (id) => document.getElementById(id);

// ─────────────────────────────────────
// Helpers
// ─────────────────────────────────────

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);

/** Stable id of a file, also used in links and in the saved layout. */
const idFor = (fileName) => 'file_' + encodeURIComponent(fileName).replace(/%/g, '_');

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const formatSize = (bytes) => `${(bytes / 1024 / 1024).toFixed(2)} MB`;

function formatDate(date) {
  return date.toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
}

async function api(url, options = {}) {
  if (options.body) options = { ...options, body: JSON.stringify(options.body), headers: { 'Content-Type': 'application/json' } };
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Server error ${response.status}`);
  return data;
}

const icon = (paths, size = 16) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;

const CUBE = '<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/>';
const ICONS = {
  cube: icon(CUBE, 48),
  cubeSmall: icon(CUBE, 14),
  download: icon('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>'),
  trash: icon('<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>'),
  home: icon('<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>'),
  restore: icon('<polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/>'),
  extract: icon('<path d="M18 15l-6-6-6 6"/>'),
  rename: icon('<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>', 15),
  clock: icon('<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>', 12),
};

class Toast {
  static show(message, type = 'success', duration = 3500) {
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    $('toast-container').append(toast);
    const close = () => {
      toast.classList.add('toast-out');
      setTimeout(() => toast.remove(), 300);
    };
    if (duration) setTimeout(close, duration);
    return { update: (text) => { toast.textContent = text; }, close };
  }

  static error(err, fallback) {
    console.error(fallback, err);
    // fetch reports a lost connection as a bare TypeError
    Toast.show(err instanceof TypeError ? `${fallback}: no connection to the server` : err.message || fallback, 'error', 5000);
  }
}

const openModal = (id) => $(id).classList.remove('hidden');
const closeModal = (id) => $(id).classList.add('hidden');
const isOpen = (id) => !$(id).classList.contains('hidden');

// Topmost first, so Escape closes them in the right order
const MODALS = ['rename-modal', 'folder-rename-modal', 'folder-delete-modal', 'delete-modal', 'settings-modal', 'folder-modal'];

// ─────────────────────────────────────
// Application
// ─────────────────────────────────────

class App {
  constructor() {
    this.projects = []; // top level of the library: models and folders
    this.trashFiles = [];
    this.currentView = 'library';
    this.currentProject = null;
    this.activeFolder = null;
    this.draggedId = null;
    this.viewer = null;
    this.settings = {
      gridColumns: localStorage.getItem('3mf_settings_gridColumns') || 'auto',
      folderGridColumns: localStorage.getItem('3mf_settings_folderGridColumns') || 'auto',
      autoRotate: localStorage.getItem('3mf_settings_autoRotate') !== 'false',
      trashDays: 90,
    };
  }

  async init() {
    this._applySettings();
    this._bindEvents();

    api('/api/settings').then((s) => { this.settings.trashDays = s.trashRetentionDays; }).catch(() => {});
    try {
      await this._refreshLibrary();
      // Older versions kept a second copy of every file in the browser
      indexedDB.deleteDatabase('3mf-viewer-db');
    } catch (err) {
      Toast.error(err, 'Could not load the library');
    }

    const hash = this._modelInHash();
    const project = this._findProject(hash ?? localStorage.getItem('3mf_active_project_id'));
    if (project) this._openProject(project);
  }

  // ── Library data ──

  /** Loads files and layout. Re-renders only when something changed on the server. */
  async _refreshLibrary() {
    const [files, layout] = await Promise.all([api('/api/files'), api('/api/layout')]);
    const signature = JSON.stringify([files, layout]);
    if (signature === this.signature) return;
    this.signature = signature;

    this._buildLibrary(files, this._withLocalLayout(layout));
    if (this.currentProject) this.currentProject = this._findProject(this.currentProject.id) ?? this.currentProject;
    if (this.currentView === 'library') this._renderGrid();

    if (this.activeFolder && isOpen('folder-modal')) {
      const folder = this.projects.find((p) => p.id === this.activeFolder.id);
      if (folder) this._openFolderModal(folder);
      else closeModal('folder-modal');
    }
  }

  /** Layouts used to live in localStorage. They still apply until one is saved on the server. */
  _withLocalLayout(layout) {
    if (layout.folders?.length || layout.order?.length) return layout;
    try {
      return {
        folders: JSON.parse(localStorage.getItem('3mf_folders_data')) || [],
        order: JSON.parse(localStorage.getItem('3mf_projects_order')) || [],
      };
    } catch {
      return { folders: [], order: [] };
    }
  }

  _buildLibrary(files, { folders = [], order = [] }) {
    const models = new Map(files.map((file) => {
      const project = {
        id: idFor(file.filename),
        fileName: file.filename,
        fileSize: file.size,
        dateAdded: new Date(file.modified),
        version: `${file.size}-${file.modified}`,
        meta: file.meta,
      };
      return [project.id, project];
    }));

    const topLevel = [];
    for (const folder of folders) {
      const ids = folder.fileNames?.length ? folder.fileNames.map(idFor) : folder.itemIds || [];
      const items = [];
      for (const id of ids) {
        if (!models.has(id)) continue;
        items.push(models.get(id));
        models.delete(id);
      }
      if (items.length) topLevel.push({ id: folder.id, isFolder: true, name: folder.name || 'New Folder', dateAdded: folder.dateAdded, items });
    }
    topLevel.push(...models.values());

    const position = new Map(order.map((id, i) => [id, i]));
    const rank = (p) => position.get(p.id) ?? position.get(p.fileName) ?? Infinity;
    this.projects = topLevel.sort((a, b) => {
      const [x, y] = [rank(a), rank(b)];
      return x === y ? 0 : x - y;
    });
  }

  get _allModels() {
    return this.projects.flatMap((p) => (p.isFolder ? p.items : [p]));
  }

  _findProject(query) {
    if (!query) return null;
    return this._allModels.find((p) => p.id === query || p.fileName === query || p.id === idFor(query)) ?? null;
  }

  _saveLayout() {
    const folders = this.projects.filter((p) => p.isFolder).map((f) => ({
      id: f.id,
      isFolder: true,
      name: f.name,
      dateAdded: f.dateAdded,
      itemIds: f.items.map((i) => i.id),
      fileNames: f.items.map((i) => i.fileName),
    }));
    const order = this.projects.map((p) => p.id);
    return api('/api/layout', { method: 'POST', body: { folders, order } }).catch((err) => Toast.error(err, 'Could not save the layout'));
  }

  // ── Events ──

  _bindEvents() {
    window.addEventListener('focus', () => {
      if (!this.draggedId) this._refreshLibrary().catch((err) => console.warn('Library sync failed', err));
    });

    window.addEventListener('hashchange', () => {
      const id = this._modelInHash();
      if (!id) { if (this.currentProject) this._showGridView(); return; }
      const project = this._findProject(id);
      if (project && project.id !== this.currentProject?.id) this._openProject(project);
    });

    document.querySelector('.header-left').addEventListener('click', () => this._showGridView());
    $('back-btn').addEventListener('click', () => this._showGridView());
    $('trash-view-btn').addEventListener('click', () => this._setView(this.currentView === 'library' ? 'trash' : 'library'));

    $('add-files-btn').addEventListener('click', () => $('file-upload').click());
    $('file-upload').addEventListener('change', async (e) => {
      const files = [...e.target.files];
      e.target.value = '';
      await this._uploadFiles(files);
    });

    // Viewer
    $('download-btn').addEventListener('click', () => this._download(this.currentProject));
    $('reset-camera-btn').addEventListener('click', () => this.viewer?.resetCamera());
    $('wireframe-btn').addEventListener('click', (e) => {
      if (this.viewer) e.currentTarget.classList.toggle('active', this.viewer.toggleWireframe());
    });
    $('autorotate-btn').addEventListener('click', () => this._setAutoRotate(!this.viewer?.controls.autoRotate));

    this.picker = new ColorPicker((hex) => this.viewer?.setColor(hex));

    // Modals
    for (const id of MODALS) {
      $(id).addEventListener('click', (e) => {
        if (e.target === e.currentTarget || e.target.closest('[data-close]')) closeModal(id);
      });
    }
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const modal = MODALS.find(isOpen);
      if (modal) closeModal(modal);
      else if (this.picker.isOpen) this.picker.close();
      else if (this.currentProject) this._showGridView();
    });
    const submitOnEnter = (input, button) => $(input).addEventListener('keydown', (e) => { if (e.key === 'Enter') $(button).click(); });
    submitOnEnter('rename-input', 'save-rename');
    submitOnEnter('folder-rename-input', 'save-folder-rename');

    $('rename-model-btn').addEventListener('click', () => {
      const input = $('rename-input');
      input.value = this.currentProject.fileName;
      openModal('rename-modal');
      input.focus();
      input.setSelectionRange(0, input.value.length - '.3mf'.length);
    });
    $('save-rename').addEventListener('click', () => this._renameCurrent($('rename-input').value.trim()));

    $('delete-confirm').addEventListener('click', () => {
      closeModal('delete-modal');
      this._deleteProject(this.deleteTarget);
    });
    $('folder-rename-btn').addEventListener('click', () => this._promptRenameFolder(this.activeFolder));
    $('save-folder-rename').addEventListener('click', () => {
      const name = $('folder-rename-input').value.trim();
      closeModal('folder-rename-modal');
      if (!name) return;
      this.folderTarget.name = name;
      if (this.activeFolder === this.folderTarget) $('folder-modal-title').textContent = name;
      this._saveLayout();
      this._renderGrid();
      Toast.show('Folder renamed');
    });
    $('folder-delete-confirm').addEventListener('click', () => {
      const folder = this.folderTarget;
      closeModal('folder-delete-modal');
      closeModal('folder-modal');
      this.projects.splice(this.projects.indexOf(folder), 1, ...folder.items);
      this._saveLayout();
      this._renderGrid();
      Toast.show(`Unpacked folder "${folder.name}"`);
    });

    this._bindSettings();
    this._bindFileDrop();
    this._bindCardDrag();
  }

  _bindSettings() {
    const values = {};
    const selects = { gridColumns: $('grid-columns-select'), folderGridColumns: $('folder-columns-select') };
    const closeAll = () => {
      for (const select of Object.values(selects)) {
        select.querySelector('.select-items').classList.add('select-hide');
        select.querySelector('.select-selected').classList.remove('select-arrow-active');
      }
    };
    const choose = (key, value) => {
      values[key] = value;
      selects[key].querySelector('.select-selected').textContent = selects[key].querySelector(`[data-value="${value}"]`).textContent;
    };

    for (const [key, select] of Object.entries(selects)) {
      const selected = select.querySelector('.select-selected');
      const items = select.querySelector('.select-items');
      selected.addEventListener('click', (e) => {
        e.stopPropagation();
        const show = items.classList.contains('select-hide');
        closeAll();
        items.classList.toggle('select-hide', !show);
        selected.classList.toggle('select-arrow-active', show);
      });
      items.addEventListener('click', (e) => { if (e.target.dataset.value) choose(key, e.target.dataset.value); });
    }
    document.addEventListener('click', closeAll);

    $('settings-btn').addEventListener('click', () => {
      choose('gridColumns', this.settings.gridColumns);
      choose('folderGridColumns', this.settings.folderGridColumns);
      $('trash-days-input').value = this.settings.trashDays;
      $('auto-rotate-input').checked = this.settings.autoRotate;
      openModal('settings-modal');
    });

    $('save-settings').addEventListener('click', async () => {
      try {
        const { settings } = await api('/api/settings', { method: 'POST', body: { trashRetentionDays: Number($('trash-days-input').value) } });
        this.settings.trashDays = settings.trashRetentionDays;
      } catch (err) {
        Toast.error(err, 'Could not save the settings');
        return;
      }
      Object.assign(this.settings, values, { autoRotate: $('auto-rotate-input').checked });
      localStorage.setItem('3mf_settings_gridColumns', this.settings.gridColumns);
      localStorage.setItem('3mf_settings_folderGridColumns', this.settings.folderGridColumns);
      localStorage.setItem('3mf_settings_autoRotate', this.settings.autoRotate);
      this._applySettings();
      closeModal('settings-modal');
      Toast.show('Settings saved');
    });
  }

  _applySettings() {
    const columns = (value, min) => (value === 'auto' ? `repeat(auto-fill, minmax(${min}px, 1fr))` : `repeat(${value}, minmax(0, 1fr))`);
    $('projects-grid').style.gridTemplateColumns = columns(this.settings.gridColumns, 220);
    $('folder-items-grid').style.setProperty('grid-template-columns', columns(this.settings.folderGridColumns, 210), 'important');
  }

  // ── Uploading ──

  _bindFileDrop() {
    const overlay = $('drop-overlay');
    const isFileDrag = (e) => !this.draggedId && [...(e.dataTransfer?.types || [])].includes('Files');
    let depth = 0;
    document.body.addEventListener('dragenter', (e) => {
      if (!isFileDrag(e)) return;
      e.preventDefault();
      depth++;
      overlay.classList.remove('hidden');
    });
    document.body.addEventListener('dragover', (e) => { if (isFileDrag(e)) e.preventDefault(); });
    document.body.addEventListener('dragleave', (e) => {
      if (isFileDrag(e) && --depth <= 0) { depth = 0; overlay.classList.add('hidden'); }
    });
    document.body.addEventListener('drop', (e) => {
      if (!isFileDrag(e)) return;
      e.preventDefault();
      depth = 0;
      overlay.classList.add('hidden');
      this._uploadFiles([...e.dataTransfer.files]);
    });
  }

  async _uploadFiles(fileList) {
    const files = fileList.filter((f) => /\.3mf$/i.test(f.name));
    if (!files.length) return Toast.show('No .3mf files found', 'error');

    const form = new FormData();
    files.forEach((file) => form.append('files', file));
    const label = `Uploading ${plural(files.length, 'file')}`;
    const toast = Toast.show(`${label}…`, 'info', 0);
    try {
      const { files: added, skipped } = await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest(); // fetch cannot report upload progress
        xhr.open('POST', '/upload');
        xhr.responseType = 'json';
        xhr.upload.onprogress = (e) => { if (e.lengthComputable) toast.update(`${label}: ${Math.round((e.loaded / e.total) * 100)}%`); };
        xhr.onload = () => (xhr.status === 200 ? resolve(xhr.response) : reject(new Error(xhr.response?.error || 'Upload failed')));
        xhr.onerror = () => reject(new Error('Upload failed: no connection to the server'));
        xhr.send(form);
      });
      if (this.currentView === 'trash') this._setView('library');
      await this._refreshLibrary();
      if (added.length) Toast.show(added.length === 1 ? `Added: ${added[0].filename}` : `Added ${added.length} files`);
      if (skipped.length) Toast.show(`Already in the library: ${skipped.join(', ')}`, 'error', 6000);
    } catch (err) {
      Toast.error(err, 'Upload failed');
    } finally {
      toast.close();
    }
  }

  // ── File actions ──

  _fileUrl(project) {
    return `/files/${encodeURIComponent(project.fileName)}?v=${project.version}`;
  }

  _download(project) {
    const a = document.createElement('a');
    a.href = this._fileUrl(project);
    a.download = project.fileName;
    a.click();
    Toast.show(`Downloading: ${project.fileName}`);
  }

  async _renameCurrent(name) {
    const project = this.currentProject;
    if (!name) return;
    if (!/\.3mf$/i.test(name)) name += '.3mf';
    if (name === project.fileName) return closeModal('rename-modal');
    try {
      await api(`/api/files/${encodeURIComponent(project.fileName)}/rename`, { method: 'POST', body: { newName: name } });
    } catch (err) {
      return Toast.error(err, 'Could not rename the model');
    }
    project.fileName = name;
    project.id = idFor(name);
    await this._saveLayout(); // keeps its place and folder under the new name
    this._rememberOpen(project, true);
    $('detail-title').textContent = name;
    this._renderGrid();
    closeModal('rename-modal');
    Toast.show('Model renamed');
  }

  _promptDelete(project) {
    this.deleteTarget = project;
    $('delete-modal-text').textContent = `Are you sure you want to move "${project.fileName}" to trash?`;
    openModal('delete-modal');
  }

  async _deleteProject(project) {
    try {
      await api(`/api/files/${encodeURIComponent(project.fileName)}`, { method: 'DELETE' });
    } catch (err) {
      return Toast.error(err, 'Could not move the model to trash');
    }
    this._detach(project);
    this._saveLayout();
    this._renderGrid();
    if (this.activeFolder && isOpen('folder-modal')) this._openFolderModal(this.activeFolder);
    Toast.show(`Moved "${project.fileName}" to trash`, 'info');
  }

  /** Removes a model from the library list or its folder. Empty folders disappear. */
  _detach(project) {
    for (const folder of this.projects.filter((p) => p.isFolder)) folder.items = folder.items.filter((i) => i !== project);
    this.projects = this.projects.filter((p) => p !== project && (!p.isFolder || p.items.length));
  }

  // ── Trash ──

  async _setView(view) {
    this.currentView = view;
    const button = $('trash-view-btn');
    button.innerHTML = view === 'trash' ? `${ICONS.home} Library` : `${ICONS.trash} Trash`;
    button.title = view === 'trash' ? 'Back to Library' : 'View Trash';
    button.classList.toggle('btn-primary', view === 'trash');
    button.classList.toggle('btn-ghost', view !== 'trash');
    if (view === 'trash') await this._loadTrash();
    else this._renderGrid();
  }

  async _loadTrash() {
    try {
      const files = await api('/api/trash');
      this.trashFiles = files
        .map((f) => ({ trashName: f.filename, fileName: f.originalName, fileSize: f.size, dateAdded: new Date(f.deletedAt ?? f.modified), version: `${f.size}-${f.modified}`, meta: f.meta }))
        .sort((a, b) => b.dateAdded - a.dateAdded);
    } catch (err) {
      Toast.error(err, 'Could not load the trash');
    }
    if (this.currentView === 'trash') this._renderGrid();
  }

  async _restore(item) {
    try {
      await api(`/api/trash/${encodeURIComponent(item.trashName)}/restore`, { method: 'POST' });
      Toast.show(`Restored "${item.fileName}"`);
      await Promise.all([this._loadTrash(), this._refreshLibrary()]);
    } catch (err) {
      Toast.error(err, 'Could not restore the model');
    }
  }

  async _deleteForever(item) {
    if (!confirm(`Are you sure you want to permanently delete "${item.fileName}"? This cannot be undone.`)) return;
    try {
      await api(`/api/trash/${encodeURIComponent(item.trashName)}`, { method: 'DELETE' });
      Toast.show('Project permanently deleted');
      await this._loadTrash();
    } catch (err) {
      Toast.error(err, 'Could not delete the model');
    }
  }

  // ── Grid ──

  _renderGrid() {
    const inTrash = this.currentView === 'trash';
    const items = inTrash ? this.trashFiles : this.projects;
    const empty = $('empty-state');
    $('projects-grid').classList.toggle('hidden', !items.length);
    empty.classList.toggle('hidden', items.length > 0);
    empty.querySelector('h2').textContent = inTrash ? 'Trash is empty' : 'No Projects';
    empty.querySelector('p').textContent = inTrash
      ? 'Deleted projects will appear here'
      : 'Drag & drop .3mf files here or click "Add Files" to get started';

    $('projects-grid').replaceChildren(...items.map((item) =>
      inTrash ? this._createTrashCard(item) : item.isFolder ? this._createFolderCard(item) : this._createModelCard(item)
    ));

    $('project-count').textContent = plural(items.length, inTrash ? 'item' : 'project');
  }

  /** `actions` is a list of [class suffix, title, icon, handler]. */
  _createCard({ id, className = '', title, thumbnail, badge = '', meta, actions, onOpen }) {
    const card = document.createElement('div');
    card.className = `project-card ${className}`;
    if (id) {
      card.dataset.id = id;
      card.draggable = true;
    }
    card.innerHTML = `
      <div class="card-thumbnail">${thumbnail}${badge}</div>
      <div class="card-info">
        <div class="card-title" title="${esc(title)}">${esc(title)}</div>
        <div class="card-meta">${meta}</div>
      </div>
      <div class="card-actions">
        ${actions.map(([name, label, svg]) => `<div class="card-action card-${name}" title="${label}">${svg}</div>`).join('')}
      </div>`;
    card.querySelectorAll('.card-action').forEach((button, i) => button.addEventListener('click', (e) => {
      e.stopPropagation();
      actions[i][3]();
    }));
    if (onOpen) card.addEventListener('click', onOpen);
    return card;
  }

  _thumbnail(project, base = `/api/files/${encodeURIComponent(project.fileName)}`) {
    if (!project.meta?.hasThumbnail) return `<div class="placeholder-icon">${ICONS.cube}</div>`;
    return `<img src="${esc(base)}/thumbnail?v=${project.version}" alt="" loading="lazy" decoding="async">`;
  }

  _createModelCard(project, folder = null) {
    return this._createCard({
      id: folder ? null : project.id, // cards inside a folder cannot be dragged
      title: project.fileName,
      thumbnail: this._thumbnail(project),
      meta: `<span class="card-size">${formatSize(project.fileSize)}</span><span class="card-date">${formatDate(project.dateAdded)}</span>`,
      actions: [
        ['download', 'Download', ICONS.download, () => this._download(project)],
        ...(folder ? [['extract', 'Extract from folder', ICONS.extract, () => this._extractFromFolder(folder, project)]] : []),
        ['delete', 'Move to Trash', ICONS.trash, () => this._promptDelete(project)],
      ],
      onOpen: () => {
        closeModal('folder-modal');
        this._openProject(project);
      },
    });
  }

  _createTrashCard(item) {
    const expires = item.dateAdded.getTime() + this.settings.trashDays * 86400000;
    const daysLeft = Math.max(0, Math.ceil((expires - Date.now()) / 86400000));
    return this._createCard({
      title: item.fileName,
      thumbnail: this._thumbnail(item, `/api/trash/${encodeURIComponent(item.trashName)}`),
      badge: `<div class="card-trash-badge" title="Deleted for good in ${plural(daysLeft, 'day')}">${ICONS.clock}<span>${plural(daysLeft, 'day')} left</span></div>`,
      meta: `<span class="card-size">${formatSize(item.fileSize)}</span><span class="card-date">${formatDate(item.dateAdded)}</span>`,
      actions: [
        ['restore', 'Restore', ICONS.restore, () => this._restore(item)],
        ['delete', 'Delete Permanently', ICONS.trash, () => this._deleteForever(item)],
      ],
    });
  }

  _createFolderCard(folder) {
    const thumbs = Array.from({ length: 4 }, (_, i) => {
      const item = folder.items[i];
      return `<div class="folder-mini-thumb">${item ? (item.meta?.hasThumbnail ? this._thumbnail(item) : ICONS.cubeSmall) : ''}</div>`;
    });
    return this._createCard({
      id: folder.id,
      className: 'folder-card',
      title: folder.name,
      thumbnail: `<div class="folder-thumbnail-grid">${thumbs.join('')}</div>`,
      meta: `<span class="folder-count">${plural(folder.items.length, 'model')}</span>`,
      actions: [
        ['rename-folder', 'Rename Folder', ICONS.rename, () => this._promptRenameFolder(folder)],
        ['delete-folder', 'Unpack Folder', ICONS.trash, () => {
          this.folderTarget = folder;
          $('folder-delete-modal-text').textContent = `Are you sure you want to unpack folder "${folder.name}"? All models will return to your main library.`;
          openModal('folder-delete-modal');
        }],
      ],
      onOpen: () => this._openFolderModal(folder),
    });
  }

  // ── Folders ──

  _openFolderModal(folder) {
    if (!folder.items.length) return closeModal('folder-modal');
    this.activeFolder = folder;
    $('folder-modal-title').textContent = folder.name;
    $('folder-items-grid').replaceChildren(...folder.items.map((item) => this._createModelCard(item, folder)));
    openModal('folder-modal');
  }

  _promptRenameFolder(folder) {
    this.folderTarget = folder;
    const input = $('folder-rename-input');
    input.value = folder.name;
    openModal('folder-rename-modal');
    input.focus();
    input.select();
  }

  _extractFromFolder(folder, project) {
    this._detach(project);
    this.projects.push(project);
    this._saveLayout();
    this._renderGrid();
    this._openFolderModal(folder);
    Toast.show(`Extracted "${project.fileName}" from folder`);
  }

  _addToFolder(sourceId, targetId) {
    const source = this.projects.find((p) => p.id === sourceId);
    const target = this.projects.find((p) => p.id === targetId);
    if (!source || !target || source === target || source.isFolder) return;

    if (target.isFolder) {
      target.items.push(source);
      Toast.show(`Added "${source.fileName}" to folder "${target.name}"`);
    } else {
      this.projects[this.projects.indexOf(target)] = {
        id: `folder_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        isFolder: true,
        name: 'New Folder',
        dateAdded: new Date().toISOString(),
        items: [target, source],
      };
      Toast.show('Created new folder');
    }
    this.projects = this.projects.filter((p) => p !== source);
    this._saveLayout();
    this._renderGrid();
  }

  /** Dragging a card over another one's edge reorders; holding it over the centre makes a folder. */
  _bindCardDrag() {
    const grid = $('projects-grid');
    let dragged = null;
    let hold = null; // { card, timer, ready }
    let lastSwap = 0;
    let dropped = false; // stays false when the drag is cancelled

    const clearHold = () => {
      if (!hold) return;
      clearTimeout(hold.timer);
      hold.card.classList.remove('card-folder-hover');
      hold = null;
    };

    grid.addEventListener('dragstart', (e) => {
      const card = e.target.closest?.('.project-card');
      if (!card) return;
      dragged = card;
      this.draggedId = card.dataset.id;
      dropped = false;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('application/x-3mf-card', card.dataset.id);
      requestAnimationFrame(() => card.classList.add('dragging'));
    });

    grid.addEventListener('dragover', (e) => {
      if (!this.draggedId) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const card = e.target.closest('.project-card');
      if (!card || card === dragged) return clearHold();

      const rect = card.getBoundingClientRect();
      const dx = e.clientX - rect.left - rect.width / 2;
      const dy = e.clientY - rect.top - rect.height / 2;
      const canJoin = !dragged.classList.contains('folder-card');
      if (canJoin && Math.hypot(dx, dy) < rect.width * 0.35) {
        if (hold?.card === card) return;
        clearHold();
        const current = (hold = { card, ready: false });
        current.timer = setTimeout(() => {
          current.ready = true;
          card.classList.add('card-folder-hover');
        }, 350);
        return;
      }
      clearHold();

      if (performance.now() - lastSwap < 160) return;
      const after = dx > 0 || (dy > 0 && Math.abs(dx) < rect.width * 0.25);
      const sibling = after ? card.nextSibling : card;
      if (sibling === dragged || dragged.nextSibling === sibling) return;
      lastSwap = performance.now();
      this._animateReorder(grid, dragged, sibling);
    });

    grid.addEventListener('drop', (e) => {
      if (!this.draggedId) return;
      e.preventDefault();
      dropped = true;
    });

    grid.addEventListener('dragend', () => {
      const target = dropped && hold?.ready ? hold.card.dataset.id : null;
      clearHold();
      dragged?.classList.remove('dragging');
      dragged = null;
      const id = this.draggedId;
      this.draggedId = null;

      const position = new Map([...grid.children].map((c, i) => [c.dataset.id, i]));
      const before = this.projects.map((p) => p.id).join();
      this.projects.sort((a, b) => position.get(a.id) - position.get(b.id));
      if (target) this._addToFolder(id, target);
      else if (before !== this.projects.map((p) => p.id).join()) this._saveLayout();
    });
  }

  /** Moves a card and slides the others to their new places (FLIP). */
  _animateReorder(grid, dragged, sibling) {
    const cards = [...grid.children].filter((c) => c !== dragged);
    const before = cards.map((c) => c.getBoundingClientRect());
    grid.insertBefore(dragged, sibling);
    const after = cards.map((c) => c.getBoundingClientRect());
    cards.forEach((card, i) => {
      const x = before[i].left - after[i].left;
      const y = before[i].top - after[i].top;
      if (x || y) card.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], { duration: 250, easing: 'cubic-bezier(0.2, 0, 0, 1)' });
    });
  }

  // ── Model view ──

  _modelInHash() {
    const match = /^#model=(.+)/.exec(location.hash);
    if (!match) return null;
    try { return decodeURIComponent(match[1]); } catch { return match[1]; }
  }

  _rememberOpen(project, replace = false) {
    localStorage.setItem('3mf_active_project_id', project.id);
    const hash = `#model=${encodeURIComponent(project.id)}`;
    if (location.hash === hash) return;
    if (replace) history.replaceState(null, '', hash);
    else location.hash = hash;
  }

  async _openProject(project) {
    this.currentProject = project;
    this._rememberOpen(project);
    this.picker.close();

    $('detail-title').textContent = project.fileName;
    $('grid-view').classList.add('hidden');
    $('detail-view').classList.remove('hidden');
    $('viewer-message').classList.add('hidden');
    $('viewer-loading').classList.remove('hidden');
    this._showProgress('download', 0);
    $('plate-bar').classList.add('hidden');

    try {
      if (!this.viewer) {
        this.viewer = new ModelViewer($('viewer-canvas'));
        // Stop turning once the user grabs the model. Zooming (wheel, middle button) keeps it turning.
        $('viewer-canvas').addEventListener('pointerdown', (e) => { if (e.button !== 1) this._setAutoRotate(false); });
      }
      this._setAutoRotate(this.settings.autoRotate);
      const plates = await this.viewer.load(this._fileUrl(project), {
        colors: project.meta?.colors ?? [],
        sourceBed: project.meta?.bed ?? null,
        onProgress: (stage, value) => this._showProgress(stage, value),
      });
      if (!plates) return; // another model was opened in the meantime

      const first = plates.findIndex((p) => p.instances.length);
      if (first === -1) this._showMessage('This file has no 3D model to show.');
      else this._showPlate(first);
    } catch (err) {
      console.error('Error loading 3D model:', err);
      this._showMessage(`Could not load this model. ${err.message}`);
    }
    $('viewer-loading').classList.add('hidden');
  }

  _showProgress(stage, value) {
    const text = { download: 'Downloading model…', unpack: 'Unpacking…', parse: 'Building 3D model…' }[stage];
    const percent = { download: 5 + value * 55, unpack: 65, parse: 85 }[stage];
    $('viewer-loading-text').textContent = text;
    $('viewer-progress-bar').style.transform = `scaleX(${percent / 100})`;
  }

  _showMessage(text) {
    const project = this.currentProject;
    const message = $('viewer-message');
    message.innerHTML = `${project.meta?.hasThumbnail ? this._thumbnail(project) : ''}<p>${esc(text)}</p>`;
    message.classList.remove('hidden');
  }

  _showGridView() {
    const wasOpen = this.currentProject !== null;
    this.picker.close();
    this.viewer?.clear();
    this.currentProject = null;
    $('detail-view').classList.add('hidden');
    $('grid-view').classList.remove('hidden');
    localStorage.removeItem('3mf_active_project_id');
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    // The logo leads back to the library from the trash as well
    if (!wasOpen && this.currentView === 'trash') this._setView('library');
  }

  _setAutoRotate(on) {
    this.viewer?.setAutoRotate(on);
    $('autorotate-btn').classList.toggle('active', on);
  }

  _showPlate(index) {
    this.picker.close();
    this.viewer.showPlate(index);
    this.picker.show(this.viewer.getColor());
    this._renderPlateBar(index);
  }

  /** Plate switcher, shown only for files with more than one plate. */
  _renderPlateBar(active) {
    const { plates } = this.viewer;
    const bar = $('plate-bar');
    bar.classList.toggle('hidden', plates.length < 2);
    bar.replaceChildren(...plates.map((plate, i) => {
      const { meta, fileName, version } = this.currentProject;
      const name = plate.name || `Plate ${plate.index}`;
      const button = document.createElement('button');
      button.className = `plate-btn${i === active ? ' active' : ''}`;
      button.disabled = !plate.instances.length;
      button.title = button.disabled ? `${name} (empty)` : name;
      button.innerHTML = `
        ${meta?.plateImages.includes(plate.index) ? `<img src="/api/files/${esc(encodeURIComponent(fileName))}/thumbnail?plate=${plate.index}&v=${version}" alt="" loading="lazy">` : ICONS.cubeSmall}
        <span>${esc(name)}</span>`;
      button.addEventListener('click', () => this._showPlate(i));
      return button;
    }));
  }
}

new App().init();
