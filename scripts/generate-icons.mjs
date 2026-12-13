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

  console.log('\nDone!');
}

run().catch(err => { console.error(err); process.exit(1); });
