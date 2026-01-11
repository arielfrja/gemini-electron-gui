import { app, BrowserWindow, ipcMain, shell, dialog } from 'electron';
import path from 'path';
import { GeminiAdapter } from './gemini-adapter';

let mainWindow: BrowserWindow | null = null;
let geminiAdapter: GeminiAdapter | null = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    backgroundColor: '#171717',
    webPreferences: {
      preload: path.join(__dirname, '../../main/preload/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
    titleBarStyle: 'hiddenInset',
    title: 'Gemini GUI',
    show: false,
  });

  const startUrl = 'http://localhost:3000';
  
  mainWindow.loadURL(startUrl).catch(() => {
     mainWindow?.loadFile(path.join(__dirname, '../../renderer/index.html'));
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
    mainWindow?.webContents.send('terminal-status', 'idle');
  });

  // Open links in external browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Initialize Gemini Adapter
  geminiAdapter = new GeminiAdapter();
  
  // Confirmation Handling
  // Store pending confirmations: requestId -> resolve function
  const pendingConfirmations = new Map<string, (result: 'allow' | 'deny' | 'always') => void>();

  geminiAdapter.on('confirmation-request', (data) => {
      const requestId = Math.random().toString(36).substring(7);
      pendingConfirmations.set(requestId, data.resolve);
      
      if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('tool-confirm-request', {
              requestId,
              toolName: data.toolName,
              args: data.args
          });
      }
  });

  geminiAdapter.on('log', (message) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('terminal-log', message + '\n');
      }
  });

  ipcMain.handle('tool-confirm-response', (event, { requestId, response }) => {
      const resolve = pendingConfirmations.get(requestId);
      if (resolve) {
          resolve(response);
          pendingConfirmations.delete(requestId);
      }
  });

  geminiAdapter.initialize().then(() => {
     console.log("Gemini Adapter initialized");
     if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('terminal-log', '[System] Core initialized.\n');
     }
  }).catch(err => {
     console.error("Gemini Adapter init error:", err);
     if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('terminal-log', `[Error] Init failed: ${err.message}\n`);
     }
  });
}

app.on('ready', createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (mainWindow === null) {
    createWindow();
  }
});

ipcMain.on('terminal-input', async (event: any, data: string) => {
  if (!geminiAdapter) return;

  const input = data.trim();
  if (!input) return;

  if (mainWindow) mainWindow.webContents.send('terminal-status', 'processing');

  try {
    await geminiAdapter.sendMessage(input, (chunk) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        // Send raw text chunk. The frontend's ansi-to-html might not be needed for raw text,
        // but react-markdown will handle it fine.
        mainWindow.webContents.send('terminal-incoming', chunk);
      }
    });
  } catch (err: any) {
    console.error("Send error:", err);
    if (mainWindow && !mainWindow.isDestroyed()) {
       mainWindow.webContents.send('terminal-incoming', `\n[Error: ${err.message}]\n`);
    }
  } finally {
    if (mainWindow && !mainWindow.isDestroyed()) {
       mainWindow.webContents.send('terminal-status', 'idle');
    }
  }
});

ipcMain.on('session-stop', () => {
  if (geminiAdapter) {
    geminiAdapter.stop();
    if (mainWindow) mainWindow.webContents.send('terminal-status', 'idle');
  }
});

ipcMain.on('session-restart', () => {
   // Re-init adapter
   if (geminiAdapter) {
     geminiAdapter = new GeminiAdapter();
     geminiAdapter.initialize().then(() => {
         if (mainWindow) mainWindow.webContents.send('terminal-log', '[System] Session restarted.\n');
     });
   }
});

ipcMain.on('set-yolo-mode', (event, enabled: boolean) => {
    if (geminiAdapter) {
        geminiAdapter.setYoloMode(enabled);
    }
});

ipcMain.handle('select-directory', async () => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory']
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  
  return result.filePaths[0]; // Just return path, let renderer handle confirmation logic then call change-directory
});

ipcMain.handle('change-directory', async (event, newDir) => {
    if (geminiAdapter) {
        await geminiAdapter.changeDirectory(newDir);
        if (mainWindow) mainWindow.webContents.send('terminal-log', `[System] Changed directory to: ${newDir}\n`);
        return true;
    }
    return false;
});

ipcMain.handle('session-list', async () => {
    if (geminiAdapter) {
        return await geminiAdapter.listSessions();
    }
    return [];
});

ipcMain.handle('session-save', async (event, name) => {
    if (geminiAdapter) {
        return await geminiAdapter.saveSession(name);
    }
    return false;
});

ipcMain.handle('session-load', async (event, name) => {
    if (geminiAdapter) {
        return await geminiAdapter.loadSession(name);
    }
    return null;
});

ipcMain.handle('run-shell', async (event, command) => {
    if (geminiAdapter) {
        return await geminiAdapter.runShell(command);
    }
    return { stdout: '', stderr: 'Adapter not initialized' };
});

ipcMain.handle('get-commands', async () => {
    if (geminiAdapter) {
        return geminiAdapter.getAvailableCommands();
    }
    return [];
});

ipcMain.handle('workspace-list', async () => {
    if (geminiAdapter) {
        return await geminiAdapter.listWorkspaceDirectories();
    }
    return [];
});

ipcMain.handle('workspace-add', async (event, path) => {
    if (geminiAdapter) {
        return await geminiAdapter.addWorkspaceDirectory(path);
    }
    return [];
});

ipcMain.handle('workspace-remove', async (event, path) => {
    if (geminiAdapter) {
        return await geminiAdapter.removeWorkspaceDirectory(path);
    }
    return [];
});

ipcMain.handle('get-all-files', async () => {
    if (geminiAdapter) {
        return await geminiAdapter.getAllFiles();
    }
    return [];
});

ipcMain.handle('set-model', async (event, model) => {
    if (geminiAdapter) {
        return geminiAdapter.setModel(model);
    }
    return false;
});

ipcMain.handle('get-model', async () => {
    if (geminiAdapter) {
        return geminiAdapter.getModel();
    }
    return 'auto';
});

ipcMain.on('terminal-resize', () => {});
