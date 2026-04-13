import { defineConfig } from 'vite'
import { exec } from 'child_process'
import { platform } from 'os'
import vue from '@vitejs/plugin-vue'
import webExtension from 'vite-plugin-web-extension'

/** Opens a URL in the default browser once after the first dev build. */
function openOnDevStart(url) {
  let opened = false
  return {
    name: 'open-on-dev-start',
    closeBundle() {
      if (opened || process.env.NODE_ENV === 'production') return
      opened = true
      const cmd = platform() === 'win32'  ? `start ${url}`
                : platform() === 'darwin' ? `open ${url}`
                :                           `xdg-open ${url}`
      exec(cmd)
    },
  }
}

export default defineConfig({
  plugins: [
    vue(),
    openOnDevStart('https://utcvm.use1.ezyvet.com'),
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
