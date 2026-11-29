import manifest from '../../data/manifest.json'
import { loadReferencePack } from './reference'

const modules = import.meta.glob('../../data/tags/*.json', { eager: true, import: 'default' })
const files = Object.fromEntries(Object.entries(modules).map(([path, data]) =>
  [path.replace('../../data/', ''), data],
))

export const coreReference = loadReferencePack(manifest, files)
