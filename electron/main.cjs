const { app, BrowserWindow, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

let mainWindow = null;
const PORT = 3000;
let APP_VERSION = 'unknown';
try { APP_VERSION = require(path.join(__dirname, '..', 'package.json')).version; } catch { /* fallback */ }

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
    const logFile = path.join(app.getPath('userData'), 'fm-debug.log');

    function log(msg) {
      const line = `[${new Date().toISOString()}] ${msg}\n`;
      fs.appendFileSync(logFile, line);
    }

    log(`=== FM Stats Tracker Starting ===`);
    log(`appRoot: ${appRoot}`);

    // Verify dist/ exists before starting
    const distPath = path.join(appRoot, 'dist');
    const distExists = fs.existsSync(distPath);
    const indexExists = fs.existsSync(path.join(distPath, 'index.html'));

    log(`distPath: ${distPath}`);
    log(`dist exists: ${distExists}`);
    log(`index.html exists: ${indexExists}`);

    if (distExists) {
      try {
        const contents = fs.readdirSync(distPath);
        log(`dist contents: ${contents.join(', ')}`);
      } catch (e) {
        log(`dist readdir error: ${e.message}`);
      }
    }

    try {
      const appContents = fs.readdirSync(appRoot);
      log(`appRoot contents: ${appContents.join(', ')}`);
    } catch (e) {
      log(`appRoot readdir error: ${e.message}`);
    }

    if (!distExists || !indexExists) {
      dialog.showErrorBox('Missing Files',
        `dist/ folder is missing or incomplete.\nSee log: ${logFile}`);
    }

    // Set env vars before requiring the server bundle
    process.env.NODE_ENV = 'production';
    process.env.DISABLE_HMR = 'true';
    process.env.DB_PATH = path.join(app.getPath('userData'), 'fm_stats.db');
    process.env.APP_ROOT = appRoot;

    let serverPath = path.join(appRoot, 'electron', 'server-bundle.cjs');
    log(`serverPath: ${serverPath}`);
    log(`serverPath exists: ${fs.existsSync(serverPath)}`);

    try {
      require(serverPath);
      log(`Server bundle loaded successfully`);
      setTimeout(() => {
        log(`Server should be ready on port ${PORT}`);
        resolve();
      }, 2000);
    } catch (err) {
      log(`Server bundle error: ${err.message}\n${err.stack}`);
      const details = [
        `appRoot: ${appRoot}`,
        `serverPath: ${serverPath}`,
        `exists: ${fs.existsSync(serverPath)}`,
        `error: ${err.message}`,
        `\nSee full log: ${logFile}`,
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
    title: `FM Stats Tracker v${APP_VERSION}`,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
    autoHideMenuBar: true,
  });

  mainWindow.loadURL(`http://localhost:${PORT}`);

  mainWindow.webContents.on('did-finish-load', () => {
    mainWindow.setTitle(`FM Stats Tracker v${APP_VERSION} — Mobile: http://${localIP}:${PORT}`);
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
