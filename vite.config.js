import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    // three.js itself is legitimately this size; manualChunks below already
    // separates it from app code so it caches independently across deploys.
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        // `three` changes far less often than application code; splitting it
        // out lets returning visitors reuse the cached chunk across deploys.
        manualChunks: {
          three: ['three', 'three/addons/controls/OrbitControls.js', 'three/addons/renderers/CSS2DRenderer.js']
        }
      }
    }
  }
});
