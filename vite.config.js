import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset paths, so the built dist/ works from any folder
  // (the Electron app will load it from disk).
  base: './',
  build: {
    // three.js is one big chunk on purpose; it is only loaded when 3D opens.
    chunkSizeWarningLimit: 800,
    // The app, and the help in a window of its own.
    rollupOptions: { input: ['index.html', 'help.html'] },
  },
});
