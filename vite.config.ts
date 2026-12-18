import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
const icons = [192, 512].map(s => ({ src: `icon-${s}.png`, sizes: `${s}x${s}`, type: 'image/png', purpose: 'any maskable' }))
export default defineConfig({
  base: './',
  plugins: [react(), {
    name: 'icons',
    generateBundle() { for (const i of icons) this.emitFile({ type: 'asset', fileName: i.src, source: readFileSync(i.src) }) }
  }, VitePWA({
    registerType: 'prompt',
    manifest: { name: 'PDF MASTER', short_name: 'PDF MASTER', description: 'Your Complete PDF & Document Toolkit.', display: 'standalone', start_url: './', theme_color: '#3155D9', background_color: '#F5F7FC', icons },
    workbox: { maximumFileSizeToCacheInBytes: 4000000, globPatterns: ['**/*.{js,mjs,css,html,png}'] }
  })]
})
