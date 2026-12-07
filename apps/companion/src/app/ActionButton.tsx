import type { ButtonHTMLAttributes } from 'react'
import { SheetIcon } from './SheetIcon'

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  icon: string
  label: string
  showLabel?: boolean
}

export function ActionButton({ icon, label, showLabel = false, className = '', ...props }: Props) {
  return <button type="button" className={`secondary-button ${showLabel ? 'icon-button' : 'icon-action'} ${className}`}
    aria-label={label} title={label} {...props}>
    <SheetIcon name={icon} />{showLabel && <span>{label}</span>}
  </button>
}
