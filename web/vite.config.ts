import {legalRawPlugin} from './legalRawPlugin';
import react from '@vitejs/plugin-react';
import {defineConfig} from 'vite';

// Dev server cadgit: cong 5180 (AGENTS.md); proxy /api sang server that.
// `CADGIT_API_TARGET` cho phep chay server scratch (DB khong phai cadgit_demo)
// khi chup anh repo nhieu layer (P6-13); mac dinh van la server demo.
const apiTarget = process.env.CADGIT_API_TARGET ?? 'http://localhost:3400';

export default defineConfig({
  plugins: [react(), legalRawPlugin()],
  server: {
    port: 5180,
    proxy: {
      '/api': {
        target: apiTarget,
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
