import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'
import { createBicepApp } from './server/bicep.ts'

// https://vite.dev/config/
export default defineConfig({
  devtools: {
    // Remove this `apply` property to enable devtools for build as well
    apply: 'serve',
  },
  plugins: [react(), {
    name: 'azmergy-bicep',
    configureServer(server) {
      server.middlewares.use(`${server.config.base}api/bicep`, createBicepApp())
    },
    configurePreviewServer(server) {
      server.middlewares.use(`${server.config.base}api/bicep`, createBicepApp())
    },
  }],
  build: {
    rolldownOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        redirect: fileURLToPath(new URL('./redirect.html', import.meta.url)),
      },
    },
  },
})
