// Generate all icon sizes from a source image
// Usage: node scripts/generate-icons.mjs <source-image-path>
// Example: node scripts/generate-icons.mjs icon-source.png

import sharp from 'sharp';
import fs from 'fs';
import path from 'path';

const src = process.argv[2];
if (!src || !fs.existsSync(src)) {
  console.error('Usage: node scripts/generate-icons.mjs <source-image.png>');
  process.exit(1);
}

const outDir = path.resolve('public');
const electronDir = path.resolve('electron');
fs.mkdirSync(outDir, { recursive: true });

async function run() {
  const img = sharp(src);

  // Web PWA icons
  for (const size of [192, 512]) {
    await img.clone().resize(size, size).png().toFile(path.join(outDir, `icon-${size}.png`));
    console.log(`Created public/icon-${size}.png`);
  }

  // Favicon
  await img.clone().resize(32, 32).png().toFile(path.join(outDir, 'favicon.png'));
  console.log('Created public/favicon.png');

  // Apple touch icon
  await img.clone().resize(180, 180).png().toFile(path.join(outDir, 'apple-touch-icon.png'));
  console.log('Created public/apple-touch-icon.png');

  // Electron icon (256x256 PNG - electron-builder converts to ICO on Windows)
  await img.clone().resize(256, 256).png().toFile(path.join(electronDir, 'icon.png'));
  console.log('Created electron/icon.png');

  // Also create a 512px version for Electron (higher quality)
  await img.clone().resize(512, 512).png().toFile(path.join(electronDir, 'icon-512.png'));
  console.log('Created electron/icon-512.png');

  console.log('\nDone! Now run: npm run electron:build');
}

run().catch(err => { console.error(err); process.exit(1); });
