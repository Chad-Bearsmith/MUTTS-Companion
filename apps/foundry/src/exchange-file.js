import { exportFilename } from '@mutts/core/library/library-selection'
import { button, el } from './controls.js'

const limit = 32 * 1024 * 1024

export function fileButton(label, preview, accept = '.json,application/json') {
  return button(label, () => {
    const picker = el('input')
    picker.type = 'file'
    picker.accept = accept
    picker.onchange = async () => {
      const file = picker.files[0]
      if (!file) return
      try {
        if (file.size > limit) throw new Error('Choose a file of 32 MiB or less.')
        await preview(new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()), file.name)
      } catch (error) { globalThis.ui.notifications.error(error.message) }
    }
    picker.click()
  })
}

export function downloadBackup(backup, name) {
  const blob = new Blob([JSON.stringify(backup)], {type: 'application/json'})
  if (blob.size > limit) throw new Error('This export exceeds 32 MiB. Choose fewer sheets or folders.')
  const link = el('a')
  link.href = URL.createObjectURL(blob)
  link.download = exportFilename(name)
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
