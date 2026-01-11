import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('electron', {
  sendInput: (data: string) => ipcRenderer.send('terminal-input', data),
  stopSession: () => ipcRenderer.send('session-stop'),
  onData: (callback: (data: string) => void) => {
    const subscription = (_event: any, data: string) => callback(data);
    ipcRenderer.on('terminal-incoming', subscription);
    return () => ipcRenderer.removeListener('terminal-incoming', subscription);
  },
  onLog: (callback: (data: string) => void) => {
    const subscription = (_event: any, data: string) => callback(data);
    ipcRenderer.on('terminal-log', subscription);
    return () => ipcRenderer.removeListener('terminal-log', subscription);
  },
  onStatus: (callback: (status: 'idle' | 'processing') => void) => {
    const subscription = (_event: any, status: 'idle' | 'processing') => callback(status);
    ipcRenderer.on('terminal-status', subscription);
    return () => ipcRenderer.removeListener('terminal-status', subscription);
  },
  resize: (cols: number, rows: number) => ipcRenderer.send('terminal-resize', { cols, rows }),
  
  // New API for Tool Confirmation & YOLO
  setYoloMode: (enabled: boolean) => ipcRenderer.send('set-yolo-mode', enabled),
  onToolConfirmRequest: (callback: (request: { requestId: string, toolName: string, args: any }) => void) => {
      const subscription = (_event: any, request: any) => callback(request);
      ipcRenderer.on('tool-confirm-request', subscription);
      return () => ipcRenderer.removeListener('tool-confirm-request', subscription);
  },
  sendToolConfirmResponse: (requestId: string, response: 'allow' | 'deny' | 'always') => 
      ipcRenderer.invoke('tool-confirm-response', { requestId, response }),
  
  selectDirectory: () => ipcRenderer.invoke('select-directory'),
  changeDirectory: (path: string) => ipcRenderer.invoke('change-directory', path),
  
  // Session Management
  listSessions: () => ipcRenderer.invoke('session-list'),
  saveSession: (name: string) => ipcRenderer.invoke('session-save', name),
  loadSession: (name: string) => ipcRenderer.invoke('session-load', name),
  
  // CLI Commands
  runShell: (cmd: string) => ipcRenderer.invoke('run-shell', cmd),
  getCommands: () => ipcRenderer.invoke('get-commands'),
  
  // Workspace Management
  listWorkspace: () => ipcRenderer.invoke('workspace-list'),
  addWorkspace: (path: string) => ipcRenderer.invoke('workspace-add', path),
  removeWorkspace: (path: string) => ipcRenderer.invoke('workspace-remove', path),
  
  // Files
  getAllFiles: () => ipcRenderer.invoke('get-all-files'),
  
  // Model
  setModel: (model: string) => ipcRenderer.invoke('set-model', model),
  getModel: () => ipcRenderer.invoke('get-model'),
});
