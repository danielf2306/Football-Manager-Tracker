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

function isPortInUse(port) {
  return new Promise((resolve) => {
    const req = http.get(`http://localhost:${port}/api/version`, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        // Our server is already running
        resolve(true);
      });
    });
    req.on('error', () => resolve(false));
    req.setTimeout(2000, () => { req.destroy(); resolve(false); });
  });
}

function killProcessOnPort(port) {
  return new Promise((resolve) => {
    // Windows: find and kill process using the port
    exec(`netstat -ano | findstr :${port} | findstr LISTENING`, (err, stdout) => {
      if (err || !stdout.trim()) return resolve();
      const lines = stdout.trim().split('\n');
      const pids = new Set();
      for (const line of lines) {
        const parts = line.trim().split(/\s+/);
        const pid = parts[parts.length - 1];
        if (pid && pid !== '0') pids.add(pid);
      }
      if (pids.size === 0) return resolve();
      let killed = 0;
      for (const pid of pids) {
        exec(`taskkill /F /PID ${pid}`, () => {
          killed++;
          if (killed === pids.size) {
            // Wait a moment for the port to be released
            setTimeout(resolve, 1000);
          }
        });
      }
    });
  });
}

function startExpressServer() {
  return new Promise((resolve, reject) => {
    // __dirname is always the electron/ folder; go up one level for the project root.
    // app.getAppPath() is unreliable when running via `npx electron electron/main.cjs`
    // because it returns the script's directory, not the project root.
    const appRoot = path.resolve(__dirname, '..');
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

    // Load .env.local from the app root (contains ANTHROPIC_API_KEY, DATABASE_URL, etc.)
    const envLocalPath = path.join(appRoot, '.env.local');
    log(`Looking for .env.local at: ${envLocalPath} (exists: ${fs.existsSync(envLocalPath)})`);
    if (fs.existsSync(envLocalPath)) {
      // Read raw bytes first to detect and handle any BOM encoding
      const rawBuf = fs.readFileSync(envLocalPath);
      let envContent;
      // Check for UTF-16 LE BOM (FF FE)
      if (rawBuf[0] === 0xFF && rawBuf[1] === 0xFE) {
        envContent = rawBuf.toString('utf16le').slice(1); // skip the BOM char
        log('Detected UTF-16 LE BOM, converting');
      // Check for UTF-16 BE BOM (FE FF)
      } else if (rawBuf[0] === 0xFE && rawBuf[1] === 0xFF) {
        // Swap bytes for big-endian, then decode as utf16le
        for (let i = 0; i < rawBuf.length - 1; i += 2) {
          const tmp = rawBuf[i]; rawBuf[i] = rawBuf[i+1]; rawBuf[i+1] = tmp;
        }
        envContent = rawBuf.toString('utf16le').slice(1);
        log('Detected UTF-16 BE BOM, converting');
      } else {
        // UTF-8 (with or without BOM)
        envContent = rawBuf.toString('utf-8').replace(/^\uFEFF/, '');
      }
      // Also strip any stray non-ASCII from start (belt and suspenders)
      envContent = envContent.replace(/^[^\x20-\x7E\r\n]+/, '');
      for (const line of envContent.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx > 0) {
          // Strip any non-printable/non-ASCII chars from the key (BOM remnants, etc.)
          const key = trimmed.slice(0, eqIdx).trim().replace(/[^\x20-\x7E]/g, '');
          const value = trimmed.slice(eqIdx + 1).trim();
          if (!process.env[key]) {
            process.env[key] = value;
            log(`Loaded env: ${key} (length=${value.length}, first3=${value.slice(0,3)})`);
          } else {
            log(`Skipped env: ${key} (already set, length=${process.env[key].length})`);
          }
        }
      }
    }

    // Set env vars before requiring the server bundle
    process.env.NODE_ENV = 'production';
    process.env.DISABLE_HMR = 'true';
    process.env.DB_PATH = path.join(app.getPath('userData'), 'fm_stats.db');
    process.env.APP_ROOT = appRoot;

    let serverPath = path.join(appRoot, 'electron', 'server-bundle.cjs');
    log(`serverPath: ${serverPath}`);
    log(`serverPath exists: ${fs.existsSync(serverPath)}`);

    log(`ENV before require: ANTHROPIC_API_KEY length=${(process.env.ANTHROPIC_API_KEY||'').length}, DATABASE_URL length=${(process.env.DATABASE_URL||'').length}`);

    try {
      require(serverPath);
      log(`Server bundle loaded successfully`);
      log(`ENV after require: ANTHROPIC_API_KEY length=${(process.env.ANTHROPIC_API_KEY||'').length}, DATABASE_URL length=${(process.env.DATABASE_URL||'').length}`);

      // Poll for server readiness instead of fixed timeout
      let attempts = 0;
      const maxAttempts = 30; // 30 seconds max
      const pollInterval = 1000;

      function checkServer() {
        attempts++;
        const req = http.get(`http://localhost:${PORT}/api/version`, (res) => {
          let data = '';
          res.on('data', (chunk) => { data += chunk; });
          res.on('end', () => {
            log(`Server ready after ${attempts}s (response: ${data.substring(0, 50)})`);
            resolve();
          });
        });
        req.on('error', () => {
          if (attempts >= maxAttempts) {
            log(`Server not ready after ${maxAttempts}s, proceeding anyway`);
            resolve();
          } else {
            log(`Server not ready yet (attempt ${attempts}/${maxAttempts})`);
            setTimeout(checkServer, pollInterval);
          }
        });
        req.setTimeout(2000, () => { req.destroy(); });
      }

      // Start polling after a brief initial delay
      setTimeout(checkServer, 500);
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

  // Enable DevTools with F12/Ctrl+Shift+I
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.key === 'F12' || (input.control && input.shift && input.key === 'I')) {
      mainWindow.webContents.toggleDevTools();
    }
  });

  // Log any page errors to the debug log
  mainWindow.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    if (level >= 2) { // warnings and errors
      const logFile = path.join(app.getPath('userData'), 'fm-debug.log');
      fs.appendFileSync(logFile, `[${new Date().toISOString()}] [renderer] ${message} (${sourceId}:${line})\n`);
    }
  });

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription) => {
    const logFile = path.join(app.getPath('userData'), 'fm-debug.log');
    fs.appendFileSync(logFile, `[${new Date().toISOString()}] [did-fail-load] code=${errorCode} desc=${errorDescription}\n`);
  });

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
    // Check if port is already in use by a previous instance
    const portBusy = await isPortInUse(PORT);
    if (portBusy) {
      console.log(`Port ${PORT} is already in use, killing existing process...`);
      await killProcessOnPort(PORT);
    }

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
