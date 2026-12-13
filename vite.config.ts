import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The panel lives in `web/` and builds into `dist/web`, next to the compiled
// server. Express serves that directory, so production never runs Vite.
const root = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  root: resolve(root, 'web'),
  plugins: [react()],
  build: {
    // Cleared on every panel build; the compiled server next to it is untouched.
    outDir: resolve(root, 'dist', 'web'),
    emptyOutDir: true,
    // The approved SVGs (A-001, A-002) ship as their own files rather than as
    // inlined data, so the delivered panel carries the manifest assets.
    assetsInlineLimit: 0,
    // The owner's current browsers on the Mac and phone.
    target: 'es2022',
  },
});
