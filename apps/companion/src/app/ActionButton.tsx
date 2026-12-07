import type { ButtonHTMLAttributes } from 'react'
import { SheetIcon } from './SheetIcon'

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  icon: string
  label: string
}

export function ActionButton({ icon, label, className = '', ...props }: Props) {
  return <button type="button" className={`secondary-button icon-action ${className}`}
    aria-label={label} title={label} {...props}>
    <SheetIcon name={icon} />
  </button>
}
