const { app, BrowserWindow, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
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
    const appRoot = app.getAppPath();

    // Verify dist/ exists before starting
    const distPath = path.join(appRoot, 'dist');
    const distExists = fs.existsSync(distPath);
    const indexExists = fs.existsSync(path.join(distPath, 'index.html'));

    if (!distExists || !indexExists) {
      // Show diagnostic info
      let appContents = [];
      try { appContents = fs.readdirSync(appRoot); } catch (e) {}
      let distContents = [];
      try { distContents = fs.readdirSync(distPath); } catch (e) {}

      const details = [
        `appRoot: ${appRoot}`,
        `distPath: ${distPath}`,
        `dist exists: ${distExists}`,
        `index.html exists: ${indexExists}`,
        `appRoot contents: ${appContents.join(', ')}`,
        `dist contents: ${distContents.join(', ')}`,
      ].join('\n');

      dialog.showErrorBox('Missing Files', `The dist/ folder is missing or incomplete:\n${details}`);
    }

    // Set env vars before requiring the server bundle
    process.env.NODE_ENV = 'production';
    process.env.DISABLE_HMR = 'true';
    process.env.DB_PATH = path.join(app.getPath('userData'), 'fm_stats.db');
    // Pass the app root so the server bundle can find dist/
    process.env.APP_ROOT = appRoot;

    // Determine where the server bundle file is
    let serverPath = path.join(appRoot, 'electron', 'server-bundle.cjs');

    try {
      require(serverPath);
      setTimeout(() => resolve(), 2000);
    } catch (err) {
      const details = [
        `appRoot: ${appRoot}`,
        `serverPath: ${serverPath}`,
        `exists: ${fs.existsSync(serverPath)}`,
        `resourcesPath: ${process.resourcesPath || 'N/A'}`,
        `error: ${err.message}`,
      ].join('\n');
      reject(new Error(details));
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
