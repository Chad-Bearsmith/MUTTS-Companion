import { defineConfig } from 'vite'
import { publishedHistory } from '../../companion/config/changelog.ts'

export default defineConfig({
  root: 'reader',
  publicDir: false,
  define: { 'process.env.NODE_ENV': JSON.stringify('production'), __SRD_CHANGELOG__: JSON.stringify(publishedHistory()) },
  build: {
    outDir: '../dist/reader', emptyOutDir: true, target: 'es2022',
    lib: { entry: {reader:'main.tsx', importer:'importer.tsx'}, formats: ['es'], fileName: (_format, name) => name + '.js', cssFileName: 'reader' },
  },
})
