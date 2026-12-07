import path from 'path'
import { defineConfig } from 'vite'

// Playground / demo di d-rex. Gli asset (ammo, temi) vengono serviti da ../public/assets/d-rex/
// DREX_BASE serve per hostarlo in una sottocartella (es. GitHub Pages: /d-rex/)
export default defineConfig({
  root: __dirname,
  base: process.env.DREX_BASE || '/',
  publicDir: path.resolve(__dirname, '../public'),
  resolve: {
    alias: {
      'd-rex': path.resolve(__dirname, '../src/index.js'),
    },
  },
  server: { port: 5173 },
  esbuild: { target: 'es2022' },
  build: {
    target: 'es2022',
    outDir: path.resolve(__dirname, '../dist-playground'),
    emptyOutDir: true,
  },
})
