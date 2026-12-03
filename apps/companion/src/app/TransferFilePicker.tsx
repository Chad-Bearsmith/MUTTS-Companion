import type { Ref } from 'react'

interface TransferFilePickerProps {
  id: string
  label: string
  accept: string
  multiple?: boolean
  disabled: boolean
  inputRef?: Ref<HTMLInputElement>
  selection?: string
  onChoose: (files: File[]) => void
}

export function TransferFilePicker({ id, label, accept, multiple, disabled, inputRef, selection, onChoose }: TransferFilePickerProps) {
  return <div className="transfer-field">
    <label htmlFor={id}>{label}</label>
    <div className="transfer-picker">
      <span className="transfer-face" aria-hidden="true">Choose File</span>
      <span className="transfer-filename" id={id + '-selection'}>{selection || (multiple ? 'No Files Chosen' : 'No File Chosen')}</span>
      <input id={id} ref={inputRef} type="file" accept={accept} multiple={multiple} disabled={disabled}
        aria-describedby={id + '-selection'} onChange={event => {
          const files = Array.from(event.currentTarget.files ?? [])
          event.currentTarget.value = ''
          if (files.length) onChoose(files)
        }} />
    </div>
  </div>
}
