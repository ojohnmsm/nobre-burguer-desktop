import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { tmpdir } from 'os'
import { resolve } from 'path'

const cache = resolve(tmpdir(), 'cardapia-previa-cozinha')

/**
 * Prévia de navegador da interface (previa/), com dados falsos. Só para olhar
 * e fotografar: nenhum build do aplicativo lê este arquivo nem a pasta previa/.
 */
export default defineConfig({
  root: 'previa',
  cacheDir: cache,
  plugins: [react()],
  resolve: { alias: { '@': resolve(__dirname, 'src') } },
  server: { port: 3120, strictPort: true, fs: { allow: [__dirname, cache] } },
})
