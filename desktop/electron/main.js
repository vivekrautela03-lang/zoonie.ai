const { app, BrowserWindow, ipcMain, shell } = require("electron");
const path = require("path");
const http = require("http");
const { spawn } = require("child_process");
const CHANNELS = require("../ipc/channels");

const ROOT_DIR = path.resolve(__dirname, "..", "..");
const BACKEND_HOST = "127.0.0.1";
const BACKEND_PORT = 8765;
const FRONTEND_URL = process.env.ZOONIE_FRONTEND_URL || "http://127.0.0.1:3001";

let mainWindow = null;
let backendProcess = null;

function checkBackendHealth() {
  return new Promise((resolve) => {
    const req = http.get(`http://${BACKEND_HOST}:${BACKEND_PORT}/api/health`, (res) => {
      resolve(res.statusCode === 200);
    });
    req.on("error", () => resolve(false));
    req.setTimeout(1500, () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function ensureLocalBackend() {
  if (await checkBackendHealth()) return true;

  const isWin = process.platform === "win32";
  const venvPython = isWin
    ? path.join(ROOT_DIR, "backend", ".venv", "Scripts", "python.exe")
    : path.join(ROOT_DIR, "backend", ".venv", "bin", "python");

  backendProcess = spawn(
    venvPython,
    ["-m", "uvicorn", "backend.main:app", "--host", BACKEND_HOST, "--port", String(BACKEND_PORT)],
    {
      cwd: ROOT_DIR,
      env: { ...process.env, PYTHONPATH: ROOT_DIR },
      stdio: "ignore",
      windowsHide: true,
    }
  );

  for (let i = 0; i < 30; i++) {
    if (await checkBackendHealth()) return true;
    await new Promise((r) => setTimeout(r, 350));
  }
  return false;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: "ZOONIE — Your Offline AI Assistant",
    backgroundColor: "#fafafb",
    icon: path.join(ROOT_DIR, "frontend", "public", "zoonie-mark-dark.png"),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  // Restrict navigation strictly to local ZOONIE origins
  mainWindow.webContents.on("will-navigate", (event, url) => {
    const allowed =
      url.startsWith("http://127.0.0.1:3000") ||
      url.startsWith("http://localhost:3000") ||
      url.startsWith("http://127.0.0.1:3001") ||
      url.startsWith("http://localhost:3001");
    if (!allowed) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.loadURL(FRONTEND_URL);
}

ipcMain.handle(CHANNELS.APP_INFO, () => ({
  name: "ZOONIE",
  version: app.getVersion(),
  platform: process.platform,
  offlineFirst: true,
}));

ipcMain.handle(CHANNELS.BACKEND_STATUS, async () => ({
  running: await checkBackendHealth(),
  url: `http://${BACKEND_HOST}:${BACKEND_PORT}`,
}));

ipcMain.handle(CHANNELS.OPEN_STORAGE_FOLDER, async () => {
  await shell.openPath(path.join(ROOT_DIR, "storage"));
  return true;
});

ipcMain.handle(CHANNELS.GET_STARTUP_PREF, () => {
  return app.getLoginItemSettings().openAtLogin;
});

ipcMain.handle(CHANNELS.SET_STARTUP_PREF, (_evt, enabled) => {
  app.setLoginItemSettings({ openAtLogin: Boolean(enabled) });
  return Boolean(enabled);
});

app.whenReady().then(async () => {
  await ensureLocalBackend();
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (backendProcess) {
    backendProcess.kill();
    backendProcess = null;
  }
  if (process.platform !== "darwin") app.quit();
});
