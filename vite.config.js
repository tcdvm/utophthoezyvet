import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import webExtension from 'vite-plugin-web-extension'

export default defineConfig({
  plugins: [
    vue(),
    webExtension({
      manifest: './manifest.json',
      browser: 'chrome',
      // Ensure the service worker is bundled as a self-contained module
      webAccessibleResources: [],
    }),
  ],
  build: {
    // Generate sourcemaps for easier debugging during development
    sourcemap: process.env.NODE_ENV !== 'production',
    // Keep service worker output clean (no code splitting)
    rollupOptions: {
      output: {
        manualChunks: undefined,
      },
    },
  },
})
