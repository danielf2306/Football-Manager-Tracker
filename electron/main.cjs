const { app, BrowserWindow, dialog, shell } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const os = require('os');

let mainWindow = null;
let serverProcess = null;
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

    const env = {
      ...process.env,
      NODE_ENV: 'production',
      DISABLE_HMR: 'true',
      DB_PATH: path.join(app.getPath('userData'), 'fm_stats.db'),
    };

    // Use the pre-bundled server JS file
    const serverPath = path.join(appRoot, 'electron', 'server-bundle.cjs');

    // Use Electron's bundled Node to run the compiled server
    const nodePath = isPackaged
      ? path.join(path.dirname(process.execPath), 'resources', 'node')
      : process.execPath;

    // Fork the server as a child process using Node
    serverProcess = spawn(process.execPath, ['--no-warnings', serverPath], {
      cwd: appRoot,
      env: { ...env, ELECTRON_RUN_AS_NODE: '1' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    serverProcess.stdout.on('data', (data) => {
      const output = data.toString();
      console.log('[server]', output);
      if (output.includes('Server running')) {
        resolve();
      }
    });

    serverProcess.stderr.on('data', (data) => {
      console.error('[server error]', data.toString());
    });

    serverProcess.on('error', (err) => {
      reject(new Error(`Failed to start server: ${err.message}`));
    });

    serverProcess.on('exit', (code) => {
      if (code !== null && code !== 0) {
        reject(new Error(`Server exited with code ${code}`));
      }
    });

    // Fallback timeout - server should start within 15 seconds
    setTimeout(() => resolve(), 15000);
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
    // Show mobile access info in the title bar
    mainWindow.setTitle(`FM Stats Tracker — Mobile: http://${localIP}:${PORT}`);
  });

  // Open external links in the default browser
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
  if (serverProcess) {
    serverProcess.kill();
    serverProcess = null;
  }
  app.quit();
});

app.on('before-quit', () => {
  if (serverProcess) {
    serverProcess.kill();
    serverProcess = null;
  }
});

app.on('activate', () => {
  if (mainWindow === null) {
    createWindow();
  }
});
