export interface IElectronAPI {
  sendInput: (data: string) => void;
  stopSession: () => void;
  onData: (callback: (data: string) => void) => () => void;
  onLog: (callback: (data: string) => void) => () => void;
  onStatus: (callback: (status: 'idle' | 'processing') => void) => () => void;
  resize: (cols: number, rows: number) => void;
}

declare global {
  interface Window {
    electron: IElectronAPI;
  }
}
