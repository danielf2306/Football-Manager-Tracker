const { app, BrowserWindow, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const { exec } = require('child_process');

let mainWindow = null;
const PORT = 3000;
let APP_VERSION = 'unknown';
try { APP_VERSION = require(path.join(__dirname, '..', 'package.json')).version.replace(/\.0$/, ''); } catch { /* fallback */ }

const LOG_FILE = path.join(app.getPath('userData'), 'fm-debug.log');

function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}\n`;
  try { fs.appendFileSync(LOG_FILE, line); } catch { /* ignore */ }
  console.log(msg);
}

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

function killProcessOnPort(port) {
  return new Promise((resolve) => {
    if (process.platform === 'win32') {
      exec(`netstat -ano | findstr :${port} | findstr LISTENING`, (err, stdout) => {
        if (err || !stdout.trim()) return resolve();
        const lines = stdout.trim().split('\n');
        const pids = new Set();
        for (const line of lines) {
          const parts = line.trim().split(/\s+/);
          const pid = parts[parts.length - 1];
          if (pid && pid !== '0' && pid !== String(process.pid)) pids.add(pid);
        }
        if (pids.size === 0) return resolve();
        log(`Killing ${pids.size} processes on port ${port}: ${[...pids].join(', ')}`);
        let killed = 0;
        for (const pid of pids) {
          exec(`taskkill /F /PID ${pid}`, (killErr) => {
            if (killErr) log(`Failed to kill PID ${pid}: ${killErr.message}`);
            else log(`Killed PID ${pid}`);
            killed++;
            if (killed === pids.size) {
              // Wait for port to be released
              setTimeout(resolve, 2000);
            }
          });
        }
      });
    } else {
      exec(`lsof -ti:${port}`, (err, stdout) => {
        if (err || !stdout.trim()) return resolve();
        exec(`kill -9 ${stdout.trim().split('\n').join(' ')}`, () => {
          setTimeout(resolve, 1000);
        });
      });
    }
  });
}

function waitForServer(port, maxWaitMs = 45000) {
  return new Promise((resolve, reject) => {
    const startTime = Date.now();
    const interval = 1000;

    function check() {
      const elapsed = Date.now() - startTime;
      if (elapsed > maxWaitMs) {
        // Read server startup log for diagnosis
        const startupLogPath = process.env.ELECTRON_STARTUP_LOG;
        if (startupLogPath && fs.existsSync(startupLogPath)) {
          try {
            const startupLogContent = fs.readFileSync(startupLogPath, 'utf-8');
            log('=== Server Startup Log ===');
            log(startupLogContent || '(empty - server produced no startup output)');
            log('=== End Server Startup Log ===');
          } catch (_) {}
        }
        reject(new Error(`Server did not start within ${maxWaitMs / 1000}s`));
        return;
      }

      const req = http.get(`http://localhost:${port}/api/version`, (res) => {
        let data = '';
        res.on('data', (chunk) => { data += chunk; });
        res.on('end', () => {
          log(`Server ready after ${Math.round(elapsed / 1000)}s (response: ${data.substring(0, 80)})`);
          resolve();
        });
      });
      req.on('error', () => {
        log(`Server not ready yet (${Math.round(elapsed / 1000)}s elapsed)`);
        setTimeout(check, interval);
      });
      req.setTimeout(3000, () => { req.destroy(); });
    }

    // First check after a brief delay
    setTimeout(check, 500);
  });
}

function startExpressServer() {
  const appRoot = path.resolve(__dirname, '..');

  log(`\n=== FM Stats Tracker Starting ===`);
  log(`appRoot: ${appRoot}`);
  log(`userData: ${app.getPath('userData')}`);

  // Verify dist/ exists
  const distPath = path.join(appRoot, 'dist');
  const distExists = fs.existsSync(distPath);
  const indexExists = fs.existsSync(path.join(distPath, 'index.html'));

  log(`dist exists: ${distExists}, index.html exists: ${indexExists}`);

  if (distExists) {
    try {
      const contents = fs.readdirSync(distPath);
      log(`dist contents: ${contents.join(', ')}`);
    } catch (e) {
      log(`dist readdir error: ${e.message}`);
    }
  }

  if (!distExists || !indexExists) {
    dialog.showErrorBox('Missing Files',
      `dist/ folder is missing or incomplete.\nExpected at: ${distPath}\nSee log: ${LOG_FILE}`);
  }

  // Load .env.local
  const envLocalPath = path.join(appRoot, '.env.local');
  log(`Looking for .env.local at: ${envLocalPath} (exists: ${fs.existsSync(envLocalPath)})`);
  if (fs.existsSync(envLocalPath)) {
    const rawBuf = fs.readFileSync(envLocalPath);
    let envContent;
    if (rawBuf[0] === 0xFF && rawBuf[1] === 0xFE) {
      envContent = rawBuf.toString('utf16le').slice(1);
      log('Detected UTF-16 LE BOM, converting');
    } else if (rawBuf[0] === 0xFE && rawBuf[1] === 0xFF) {
      for (let i = 0; i < rawBuf.length - 1; i += 2) {
        const tmp = rawBuf[i]; rawBuf[i] = rawBuf[i+1]; rawBuf[i+1] = tmp;
      }
      envContent = rawBuf.toString('utf16le').slice(1);
      log('Detected UTF-16 BE BOM, converting');
    } else {
      envContent = rawBuf.toString('utf-8').replace(/^\uFEFF/, '');
    }
    envContent = envContent.replace(/^[^\x20-\x7E\r\n]+/, '');
    for (const line of envContent.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx > 0) {
        const key = trimmed.slice(0, eqIdx).trim().replace(/[^\x20-\x7E]/g, '');
        const value = trimmed.slice(eqIdx + 1).trim();
        if (!process.env[key]) {
          process.env[key] = value;
          log(`Loaded env: ${key} (length=${value.length})`);
        }
      }
    }
  }

  // Set env vars BEFORE requiring the server bundle
  process.env.NODE_ENV = 'production';
  process.env.DISABLE_HMR = 'true';
  process.env.DB_PATH = path.join(app.getPath('userData'), 'fm_stats.db');
  process.env.APP_ROOT = appRoot;

  log(`DB_PATH: ${process.env.DB_PATH}`);
  log(`ANTHROPIC_API_KEY set: ${(process.env.ANTHROPIC_API_KEY || '').length > 0}`);

  // Write server startup errors to a dedicated file (NOT blanket console redirect)
  const serverErrorLogPath = path.join(app.getPath('userData'), 'server-startup.log');
  try { fs.writeFileSync(serverErrorLogPath, ''); } catch (_) {} // Clear previous
  process.env.ELECTRON_STARTUP_LOG = serverErrorLogPath;

  const serverPath = path.join(appRoot, 'electron', 'server-bundle.cjs');
  log(`serverPath: ${serverPath} (exists: ${fs.existsSync(serverPath)})`);

  if (!fs.existsSync(serverPath)) {
    throw new Error(`Server bundle not found at: ${serverPath}`);
  }

  // Capture unhandled errors from the server bundle
  const originalUncaught = process.listeners('uncaughtException');
  process.removeAllListeners('uncaughtException');
  process.on('uncaughtException', (err) => {
    log(`[UNCAUGHT EXCEPTION] ${err.message}\n${err.stack}`);
    // Re-throw to original handlers
    for (const handler of originalUncaught) {
      handler(err);
    }
  });

  const originalUnhandled = process.listeners('unhandledRejection');
  process.removeAllListeners('unhandledRejection');
  process.on('unhandledRejection', (reason) => {
    log(`[UNHANDLED REJECTION] ${reason}`);
    if (reason instanceof Error) log(reason.stack);
    for (const handler of originalUnhandled) {
      handler(reason, Promise.resolve());
    }
  });

  try {
    require(serverPath);
    log(`Server bundle loaded (require succeeded)`);
  } catch (err) {
    log(`Server bundle FAILED to load: ${err.message}\n${err.stack}`);
    throw err;
  }
}

function createWindow() {
  const localIP = getLocalIP();

  const iconExt = process.platform === 'win32' ? 'icon.ico' : 'icon.png';
  const iconPath = path.join(__dirname, iconExt);
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 800,
    minHeight: 600,
    title: `FM Stats Tracker v${APP_VERSION}`,
    icon: iconPath,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
    autoHideMenuBar: true,
  });

  // Enable DevTools with F12/Ctrl+Shift+I
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.key === 'F12' || (input.control && input.shift && input.key === 'I')) {
      mainWindow.webContents.toggleDevTools();
    }
  });

  // Log renderer errors
  mainWindow.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    if (level >= 2) {
      log(`[renderer] ${message} (${sourceId}:${line})`);
    }
  });

  // Handle page load failure - retry automatically
  let loadRetries = 0;
  const maxLoadRetries = 10;

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    log(`[did-fail-load] code=${errorCode} desc=${errorDescription} url=${validatedURL} retry=${loadRetries}`);

    if (loadRetries < maxLoadRetries) {
      loadRetries++;
      log(`Retrying page load in 2s (attempt ${loadRetries}/${maxLoadRetries})...`);
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.loadURL(`http://localhost:${PORT}`);
        }
      }, 2000);
    } else {
      log(`Page load failed after ${maxLoadRetries} retries`);
      dialog.showErrorBox('Server Not Reachable',
        `Could not connect to the server on port ${PORT} after ${maxLoadRetries} attempts.\n\nSee log: ${LOG_FILE}`);
    }
  });

  mainWindow.webContents.on('did-finish-load', () => {
    loadRetries = 0; // Reset on successful load
    mainWindow.setTitle(`FM Stats Tracker v${APP_VERSION} — Mobile: http://${localIP}:${PORT}`);
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.loadURL(`http://localhost:${PORT}`);
}

app.whenReady().then(async () => {
  try {
    // Always try to kill anything on our port first
    log(`Checking for existing processes on port ${PORT}...`);
    await killProcessOnPort(PORT);

    // Load and start the server
    startExpressServer();

    // Wait for server to be ready (up to 45s)
    log(`Waiting for server to be ready on port ${PORT}...`);
    await waitForServer(PORT, 45000);

    log(`Server is ready, creating window`);
    createWindow();

    const localIP = getLocalIP();
    log(`FM Stats Tracker running! Desktop: http://localhost:${PORT} Mobile: http://${localIP}:${PORT}`);
  } catch (err) {
    log(`Startup FAILED: ${err.message}\n${err.stack || ''}`);
    dialog.showErrorBox('Startup Error',
      `Failed to start FM Stats Tracker:\n\n${err.message}\n\nSee full log: ${LOG_FILE}`);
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
