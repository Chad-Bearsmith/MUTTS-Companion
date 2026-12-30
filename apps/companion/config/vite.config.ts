import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { publishedHistory } from './changelog.ts'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import type { Plugin } from 'vite'

const buildVersion = readFileSync(new URL('../../../README.md', import.meta.url), 'utf8')
  .match(/Current Build: `MUTTS Companion (\[v\.\d+\])`/)?.[1]
if (!buildVersion) throw new Error('Set the MUTTS Companion build version in README.md.')

function offlineShell(version: string): Plugin {
  return {
    name: 'offline-shell',
    apply: 'build',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const worker = readFileSync(new URL('../src/service-worker.js', import.meta.url), 'utf8')
        const hash = createHash('sha256').update(worker).update(version)
        const files = Object.keys(bundle).sort()
        for (const path of files) {
          const file = bundle[path]
          hash.update(path).update(file.type === 'asset' ? file.source : file.code)
        }

        for (const path of ['manifest.webmanifest', 'icon-192.png', 'icon-512.png']) {
          hash.update(path).update(readFileSync(new URL(`../public/${path}`, import.meta.url)))
          files.push(path)
        }
        const config = JSON.stringify({ revision: hash.digest('hex'), files })

        this.emitFile({
          type: 'asset',
          fileName: 'sw.js',
          source: worker.replace("'PRECACHE_CONFIG'", JSON.stringify(config)),
        })
      },
    },
  }
}

export default defineConfig({
  base: './',
  define: { __SRD_CHANGELOG__: JSON.stringify(publishedHistory()) },
  // Keep immutable vendor code and shared rules independently cacheable.
  // offlineShell includes every emitted chunk in the versioned precache.
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'vendor', test: /node_modules/ },
            { name: 'rules', test: /packages\/(core|data)\// },
          ],
        },
      },
    },
  },
  plugins: [react(), offlineShell(buildVersion)],
})
