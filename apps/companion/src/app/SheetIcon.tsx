// Sheet navigation uses the same symbols as the MUTTS Foundry sheets.
const paths: Record<string, string> = {
  Combat: 'M13 2 4 14h7l-1 8 10-13h-8z',
  Expertise: 'M3 5q5-2 9 1 4-3 9-1v14q-5-2-9 1-4-3-9-1z M12 6v14',
  Independent: 'M4 5h7v7H4z M13 13h7v7h-7z M7 12v5h6',
  Flaws: 'm13 2-4 8 5 3-4 9 M4 3h16v18H4z',
  Effects: 'm12 2 2.5 6.5L21 11l-6.5 2.5L12 20l-2.5-6.5L3 11l6.5-2.5z',
  Build: 'm3 19 1-5L16 2l5 5L9 19l-6 1z M13 5l5 5',
  Details: 'M5 2h10l4 4v16H5z M14 2v5h5 M8 11h8 M8 15h7',
}

export function SheetIcon({ name }: { name: string }) {
  return <svg className="sheet-icon" viewBox="0 0 24 24" aria-hidden="true"><path d={paths[name] ?? paths.Details} /></svg>
}
