const { app, BrowserWindow, dialog, shell } = require('electron');
const path = require('path');
const os = require('os');

let mainWindow = null;
const PORT = 3000;

function getLocalIP() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return 'localhost';
}

function startExpressServer() {
  return new Promise((resolve, reject) => {
    const isPackaged = app.isPackaged;
    const appRoot = isPackaged
      ? path.join(process.resourcesPath, 'app')
      : path.join(__dirname, '..');

    // Set env vars before requiring the server bundle
    process.env.NODE_ENV = 'production';
    process.env.DISABLE_HMR = 'true';
    process.env.DB_PATH = path.join(app.getPath('userData'), 'fm_stats.db');

    // Change working directory so relative paths in the server work
    process.chdir(appRoot);

    try {
      // Load the server bundle directly in the main process
      const serverPath = path.join(appRoot, 'electron', 'server-bundle.cjs');
      require(serverPath);

      // Wait a moment for the server to bind the port
      setTimeout(() => resolve(), 2000);
    } catch (err) {
      reject(new Error(`Failed to load server: ${err.message}`));
    }
  });
}

function createWindow() {
  const localIP = getLocalIP();

  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 800,
    minHeight: 600,
    title: 'FM Stats Tracker',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
    autoHideMenuBar: true,
  });

  mainWindow.loadURL(`http://localhost:${PORT}`);

  mainWindow.webContents.on('did-finish-load', () => {
    mainWindow.setTitle(`FM Stats Tracker — Mobile: http://${localIP}:${PORT}`);
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  try {
    await startExpressServer();
    createWindow();

    const localIP = getLocalIP();
    console.log(`\nFM Stats Tracker is running!`);
    console.log(`Desktop: http://localhost:${PORT}`);
    console.log(`Mobile:  http://${localIP}:${PORT}\n`);
  } catch (err) {
    dialog.showErrorBox('Startup Error', `Failed to start the server:\n${err.message}`);
    app.quit();
  }
});

app.on('window-all-closed', () => {
  app.quit();
});

app.on('activate', () => {
  if (mainWindow === null) {
    createWindow();
  }
});
