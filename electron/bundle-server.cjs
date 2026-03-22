const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

// Bundle server.ts into a single CJS file for Electron packaging
const esbuildBin = path.join(__dirname, '..', 'node_modules', '.bin', process.platform === 'win32' ? 'esbuild.cmd' : 'esbuild');

execSync(
  `"${esbuildBin}" server.ts --bundle --platform=node --format=cjs --outfile=electron/server-bundle.cjs --external:better-sqlite3 --external:electron --external:screenshot-desktop --external:node-global-key-listener --external:vite --external:pg --external:dotenv`,
  { cwd: path.join(__dirname, '..'), stdio: 'inherit' }
);

// Fix import.meta.url (empty in CJS) by replacing with __dirname-based path
let code = fs.readFileSync(path.join(__dirname, 'server-bundle.cjs'), 'utf8');
code = code.replace(
  'var import_meta = {};',
  'var import_meta = { url: "file://" + (process.env.APP_ROOT || __dirname + "/..") + "/" };'
);
fs.writeFileSync(path.join(__dirname, 'server-bundle.cjs'), code);

console.log('Server bundled successfully to electron/server-bundle.cjs');
