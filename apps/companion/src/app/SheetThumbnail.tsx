export function SheetThumbnail({ name, art }: { name: string; art?: string }) {
  if (art) return <img src={art} alt="" />
  const initials = name.trim().split(/\s+/u).slice(0, 2).map(part => Array.from(part)[0]).join('').toLocaleUpperCase()
  return <span className="record-icon" aria-hidden="true">{initials}</span>
}
