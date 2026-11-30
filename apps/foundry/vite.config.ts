import { defineConfig } from 'vite'

export default defineConfig({
  build: { lib: { entry: 'src/system.js', formats: ['es'], fileName: () => 'mutts.js' }, target: 'es2022' },
})
