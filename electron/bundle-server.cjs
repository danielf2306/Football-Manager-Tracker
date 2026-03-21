const { execSync } = require('child_process');
const path = require('path');

// Bundle server.ts into a single CJS file for Electron packaging
// This avoids needing tsx at runtime in the packaged app
const esbuildBin = path.join(__dirname, '..', 'node_modules', '.bin', process.platform === 'win32' ? 'esbuild.cmd' : 'esbuild');

execSync(
  `"${esbuildBin}" server.ts --bundle --platform=node --format=cjs --outfile=electron/server-bundle.cjs --external:better-sqlite3 --external:electron --external:screenshot-desktop --external:node-global-key-listener`,
  { cwd: path.join(__dirname, '..'), stdio: 'inherit' }
);

console.log('Server bundled successfully to electron/server-bundle.cjs');
