import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, '.', '');
  return {
    plugins: [react(), tailwindcss()],
    define: {},
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      // Match the TS target so the bundle isn't down-levelled with extra helpers.
      target: 'es2022',
      // The app code is one large component (~1.2 MB); the vendor libs below are
      // split out. Raised so the build log isn't noisy about the known monolith.
      chunkSizeWarningLimit: 1300,
      rollupOptions: {
        output: {
          // Split the big, rarely-changing libraries into their own chunks so
          // the browser can fetch them in parallel and keep them cached across
          // app deploys (the app chunk changes often; these almost never do).
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('recharts') || id.includes('/d3-') || id.includes('victory-vendor')) return 'recharts';
            if (id.includes('react-dom') || id.includes('/scheduler/') || id.includes('/react/')) return 'react';
            if (id.includes('motion') || id.includes('framer-motion')) return 'motion';
            if (id.includes('lucide-react')) return 'icons';
            return 'vendor';
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
    },
  };
});
