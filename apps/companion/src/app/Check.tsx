interface CheckProps {
  label: string
  caption?: string
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
}

export function Check({ label, caption, checked, disabled, onChange }: CheckProps) {
  return (
    <span className="checkbox-row">
      <input type="checkbox" aria-label={label} title={label} checked={checked} disabled={disabled}
        onChange={(event) => onChange(event.target.checked)} />
      {caption && <span>{caption}</span>}
    </span>
  )
}
