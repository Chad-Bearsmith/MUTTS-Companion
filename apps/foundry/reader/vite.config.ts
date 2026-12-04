import { defineConfig } from 'vite'

export default defineConfig({
  root: 'reader',
  publicDir: false,
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    outDir: '../dist/reader', emptyOutDir: true, target: 'es2022',
    lib: { entry: 'main.tsx', formats: ['es'], fileName: () => 'reader.js', cssFileName: 'reader' },
  },
})
