# 3MF Viewer Pro

A modern, high-performance 3D WebGL viewer and library manager for 3MF (3D Manufacturing Format) files. View 3D models in real-time, extract slicer filament colors, customize model palettes, and manage your printing library within a sleek, dark-themed interface.

## Features

- **Interactive 3D WebGL Viewer**: Render 3MF files in real-time with Three.js `OrbitControls`, camera reset, wireframe overlay, and auto-rotation. Files are parsed in a background worker, so large models do not freeze the page.
- **Bambu Lab A1 Build Plate**: Models are shown on a 256 × 256 mm A1 plate, placed as in the project. Projects made for other bed sizes are centered.
- **Multi-Plate Projects**: Switch between the plates of a Bambu Studio project.
- **Filament Color Detection & Recoloring**: Shows the filament colors of Bambu Studio projects, including per-part and painted colors, and provides an `iro.js` color picker with HEX/RGB sliders and filament presets.
- **Drag & Drop Reordering**: Reorder model cards in your library with smooth FLIP animations and automatic layout persistence.
- **Smart Trash System**: Soft-delete files with configurable retention days (e.g., 90 days), countdown badges, and background auto-cleanup.
- **Deep Linking & Session Persistence**: URL hash routing (`#model=...`) restores your open model view on refresh (`F5`).
- **Dockerized & CI/CD Ready**: Ready to run with Docker Compose or pre-built images from GitHub Container Registry (GHCR).

## Tech Stack

- **Frontend**: Vanilla JavaScript, HTML5, Modern CSS, Three.js, iro.js.
- **Backend**: Node.js, Express.js, Multer, yauzl.
- **Storage**: Node.js File System, localStorage.
- **Deployment**: Docker, Docker Compose, GitHub Actions.

## Installation & Usage

You can run 3MF Viewer Pro using Docker (recommended) or manually via Node.js.

### Method 1: Using Docker (Recommended)

**Option A: Docker Compose**
1. Clone this repository.
2. Open your terminal in the project folder.
3. Run:
   ```bash
   docker compose up -d
   ```
4. Visit `http://localhost:3000` in your web browser.

**Option B: Docker Run**
Pull and run the latest image directly from GHCR:
```bash
docker run -d \
  -p 3000:3000 \
  -v $(pwd)/data:/app/data \
  -v $(pwd)/trash:/app/trash \
  --name 3mf-viewer-pro \
  ghcr.io/kratagit/3mf-viewer-pro:latest
```

### Method 2: Manual Installation (Node.js)

1. Clone this repository:
   ```bash
   git clone https://github.com/kratagit/3mf-viewer-pro.git
   cd 3mf-viewer-pro
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Start the server:
   ```bash
   node server.js
   ```
4. Open your web browser and go to `http://localhost:3000`.