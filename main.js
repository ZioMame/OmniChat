const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, shell, Menu } = require('electron');
const { startBackendServer } = require('./server/index');

let mainWindow = null;
let backendHandle = null;

// Permette ai suoni di notifica Web Audio API di funzionare subito senza dover prima cliccare nella finestra
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

function resolveThemesDir() {
  // In modalità packaged (.exe), usa la cartella userData/themes così l'utente può aggiungere temi .css facilmente
  const userThemes = path.join(app.getPath('userData'), 'themes');
  if (!fs.existsSync(userThemes)) {
    fs.mkdirSync(userThemes, { recursive: true });
  }

  // Copia eventuali temi di esempio inclusi nell'app se la cartella è vuota
  const bundledThemes = app.isPackaged
    ? path.join(process.resourcesPath, 'themes')
    : path.join(__dirname, 'themes');

  if (fs.existsSync(bundledThemes)) {
    const files = fs.readdirSync(bundledThemes).filter((f) => f.endsWith('.css'));
    files.forEach((file) => {
      const dest = path.join(userThemes, file);
      if (!fs.existsSync(dest)) {
        fs.copyFileSync(path.join(bundledThemes, file), dest);
      }
    });
  }

  return userThemes;
}

async function createWindow(port) {
  Menu.setApplicationMenu(null);

  mainWindow = new BrowserWindow({
    width: 460,
    height: 820,
    minWidth: 280,
    minHeight: 360,
    backgroundColor: '#0b0d14',
    icon: path.join(__dirname, 'assets', 'icon.ico'),
    title: 'OmniChat v3.3 — Multi-Platform Chat, Reply & Mod',
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  await mainWindow.loadURL(`http://127.0.0.1:${port}/?client=desktop`);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  const dataDir = app.getPath('userData');
  const themesDir = resolveThemesDir();

  backendHandle = await startBackendServer({
    port: 17420,
    dataDir,
    themesDir,
    publicDir: path.join(__dirname, 'public'),
    openFolder: (dirPath) => shell.openPath(dirPath),
    openExternal: (url) => shell.openExternal(url)
  });

  await createWindow(backendHandle.port);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0 && backendHandle) {
      createWindow(backendHandle.port);
    }
  });
});

app.on('window-all-closed', async () => {
  if (backendHandle && typeof backendHandle.stop === 'function') {
    await backendHandle.stop();
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
