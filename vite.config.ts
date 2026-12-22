import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      // Optional local BRouter proxy to avoid CORS when using VITE_BROUTER_URL=/brouter
      '/brouter': {
        target: 'http://localhost:17777',
        changeOrigin: true,
      },
    },
  },
})
