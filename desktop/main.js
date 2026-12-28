const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, Notification, safeStorage, shell } = require('electron');
const path = require('path');
const fs = require('fs/promises');

let mainWindow = null;
let tray = null;
let isQuitting = false;

function assertTrustedSender(event) {
  if (!event.senderFrame?.url.startsWith('file://')) throw new Error('Untrusted IPC sender');
}

async function credentialsPath() {
  return path.join(app.getPath('userData'), 'credentials.enc');
}

// 16x16 indigo square PNG DataURL so Tray works without external icon assets
const TRAY_ICON_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAH0lEQVR42mNgGGjACMWMWPxfGhg1YNSAUQMGjBgAACY2AT9/V5lSAAAAAElFTkSuQmCC';

function createWindow() {
  Menu.setApplicationMenu(null);
  mainWindow = new BrowserWindow({
    width: 620,
    height: 760,
    minWidth: 540,
    minHeight: 640,
    resizable: true,
    autoHideMenuBar: true,
    title: 'HRMS Task Timer',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) event.preventDefault();
  });

  // Minimize to System Tray instead of closing so background timer keeps running
  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
}

function createTray() {
  const icon = nativeImage.createFromDataURL(TRAY_ICON_DATA_URL);
  tray = new Tray(icon);
  tray.setToolTip('HRMS Task Timer — Idle');

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Open Task Timer',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    { type: 'separator' },
    {
      label: 'Quit App',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);
  tray.on('double-click', () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

ipcMain.on('tray:update', (event, tooltipText) => {
  try { assertTrustedSender(event); } catch { return; }
  if (tray) {
    tray.setToolTip(String(tooltipText || 'HRMS Task Timer').slice(0, 120));
  }
});

ipcMain.on('notify', (event, { title, body } = {}) => {
  try { assertTrustedSender(event); } catch { return; }
  if (Notification.isSupported()) {
    new Notification({ title: String(title || '').slice(0, 100), body: String(body || '').slice(0, 300) }).show();
  }
});

ipcMain.handle('credentials:load', async (event) => {
  assertTrustedSender(event);
  try {
    if (!safeStorage.isEncryptionAvailable()) return null;
    const encrypted = await fs.readFile(await credentialsPath());
    return JSON.parse(safeStorage.decryptString(encrypted));
  } catch {
    return null;
  }
});

ipcMain.handle('credentials:save', async (event, credentials) => {
  assertTrustedSender(event);
  if (!safeStorage.isEncryptionAvailable()) throw new Error('OS credential encryption is unavailable');
  const safeCredentials = {
    accessToken: String(credentials?.accessToken || ''),
    refreshToken: String(credentials?.refreshToken || ''),
  };
  await fs.writeFile(await credentialsPath(), safeStorage.encryptString(JSON.stringify(safeCredentials)));
});

ipcMain.handle('credentials:clear', async (event) => {
  assertTrustedSender(event);
  await fs.rm(await credentialsPath(), { force: true });
});

ipcMain.handle('portal:open', async (event, targetUrl) => {
  assertTrustedSender(event);
  const parsed = new URL(String(targetUrl || ''));
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http/https portal URLs are allowed');
  }
  await shell.openExternal(parsed.toString());
});

app.whenReady().then(() => {
  createWindow();
  createTray();
});

app.on('before-quit', () => {
  isQuitting = true;
});
