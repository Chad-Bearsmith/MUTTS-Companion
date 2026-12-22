// Sheet navigation uses the same symbols as the MUTTS Foundry sheets.
const paths: Record<string, string> = {
  Transfer:'M3 7h17l-4-4M21 17H4l4 4',
  Attached:'M4 5v10h15l-4-4m4 4-4 4',
  Library: 'M3 5h4v15H3z M9 3h4v17H9z M15 6l4-1 3 14-4 1z',
  Rulebook: 'M5 3h14v18H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2 M4 18q0-2 2-2h13 M13 3v8l2-2 2 2V3',
  Appearance: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z M12 2v20 M12 5h5 M12 8h8 M12 11h9 M12 14h9 M12 17h7',
  Session: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M12 6v6l4 2',
  Scene: 'M3 7h18v13H3z M3 7l2-4h16l-2 4 M9 3 7 7 M15 3l-2 4',
  Tag: 'M3 3h8l10 10-8 8L3 11z M7 6v2',
  Search: 'M17 17l5 5 M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0z',
  Upload:'M4 16v4h16v-4M12 3v12M6 9l6-6 6 6',
  Download:'M4 16v4h16v-4M12 3v12M6 9l6 6 6-6',
  Trash: 'M3 6h18 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7 M14 10v7',
  Close: 'M6 6l12 12 M18 6 6 18',
  Copy: 'M8 8h12v13H8z M16 8V3H3v14h5',
  Check: 'm4 12 5 5L20 6',
  NewFolder: 'M2 6h7l2 2h11v12H2z M12 11v6 M9 14h6',
  SortAZ: 'M2 3v17m-2-3 2 3 3-3 M8 10l3-8 3 8m-5-2h4 M15 13h7l-7 8h7',
  Plus: 'M12 4v16 M4 12h16',
  Chevron: 'm7 10 5 5 5-5',
  Portrait: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21v-2a8 6 0 0 1 16 0v2z',
  Help: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M9 9a3 3 0 1 1 5 2c-1 1-2 1-2 4 M12 17v1',
  Folder: 'M3 6h6l2 2h10v12H3z',
  Combat: 'm13 19 6-6 M14.5 17.5 3.586 6.586A2 2 0 0 1 3 5.172V3h2.172a2 2 0 0 1 1.414.586L17.5 14.5 M14.828 6.172l2.586-2.586A2 2 0 0 1 18.828 3H21v2.172a2 2 0 0 1-.586 1.414l-2.586 2.586 M16 16l4 4 M19 21l2-2 M5 14l4 4 M5 21l-2-2 M7.5 16.5 4 20',
  CombatOLD: 'M13 2 4 14h7l-1 8 10-13h-8z',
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
