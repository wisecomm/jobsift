import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig, type Plugin } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { crx } from '@crxjs/vite-plugin'
import manifest from './manifest.config.ts'

const CMAP_DIR = 'node_modules/pdfjs-dist/cmaps'

/** Ships pdf.js's Korean CMaps under `cmaps/`, which Korean PDFs without a Unicode table need to yield text. */
function koreanPdfCmaps(): Plugin {
  return {
    name: 'korean-pdf-cmaps',
    generateBundle() {
      for (const name of readdirSync(CMAP_DIR).filter((file) => /Korea|KSC|UniKS/.test(file))) {
        this.emitFile({ type: 'asset', fileName: `cmaps/${name}`, source: readFileSync(join(CMAP_DIR, name)) })
      }
    },
  }
}

export default defineConfig({
  plugins: [react(), crx({ manifest }), koreanPdfCmaps()],
  build: {
    rollupOptions: { input: { page: 'src/page/index.html' } },
  },
  test: { include: ['tests/**/*.test.ts'], setupFiles: ['tests/setup.ts'] },
})
