const { contextBridge, ipcRenderer } = require("electron");
const CHANNELS = require("../ipc/channels");

// Secure context-isolated bridge — never expose raw Node.js or ipcRenderer
contextBridge.exposeInMainWorld("zoonieDesktop", {
  getAppInfo: () => ipcRenderer.invoke(CHANNELS.APP_INFO),
  getBackendStatus: () => ipcRenderer.invoke(CHANNELS.BACKEND_STATUS),
  openStorageFolder: () => ipcRenderer.invoke(CHANNELS.OPEN_STORAGE_FOLDER),
  getStartupPreference: () => ipcRenderer.invoke(CHANNELS.GET_STARTUP_PREF),
  setStartupPreference: (enabled) =>
    ipcRenderer.invoke(CHANNELS.SET_STARTUP_PREF, Boolean(enabled)),
});
