// Production entry point - loads tsx register and runs server
// This ensures errors are visible in Render/cloud logs
console.log('[start.mjs] Starting server, PORT=' + process.env.PORT);

try {
  // Register tsx for TypeScript support
  await import('tsx/esm');
  console.log('[start.mjs] tsx/esm loaded');
} catch (e) {
  console.error('[start.mjs] Failed to load tsx/esm:', e.message);
  // Fallback: try plain tsx register
  try {
    await import('tsx');
    console.log('[start.mjs] tsx loaded (fallback)');
  } catch (e2) {
    console.error('[start.mjs] Failed to load tsx:', e2.message);
    process.exit(1);
  }
}

try {
  await import('./server.ts');
  console.log('[start.mjs] server.ts loaded');
} catch (e) {
  console.error('[start.mjs] Failed to load server.ts:', e);
  process.exit(1);
}
