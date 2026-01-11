# Gemini Electron GUI

A modern, glassmorphic GUI wrapper for the Gemini CLI (and other shell commands).

## Features
- **Tunnel Mode**: Direct interface to a headless `powershell` (or `bash`) session.
- **Glassmorphic UI**: Sleek dark mode design.
- **Quick Actions**: Shortcuts for common commands.

## Setup
1.  **Install Dependencies**:
    ```bash
    npm install
    ```
2.  **Start Development Mode** (Hot Reload):
    ```bash
    npm start
    ```
3.  **Build for Production**:
    ```bash
    npm run dist
    ```
    The executable will be in the `dist` folder.

## Architecture
- **Main Process**: Electron + `child_process.spawn` (for robust shell integration).
- **Renderer**: React + Vite + Tailwind CSS.
- **Terminal**: `xterm.js` for high-fidelity output rendering.
