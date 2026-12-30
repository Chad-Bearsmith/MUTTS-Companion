const paths = {
  summon:'M12 22s7-8 7-13a7 7 0 1 0-14 0c0 5 7 13 7 13ZM9 9h6M12 6v6',
  unsummon:'M12 22s7-8 7-13a7 7 0 1 0-14 0c0 5 7 13 7 13ZM9 9h6',
  place:'M12 22s7-8 7-13a7 7 0 1 0-14 0c0 5 7 13 7 13ZM15 9a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  cooldown:'M5 3h14M5 21h14M7 3v3q0 2 5 6-5 4-5 6v3M17 3v3q0 2-5 6 5 4 5 6v3M9 8h6m-6 10h6',
  depleted:'M4 6.5h13a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2ZM22 10v4',
  expended:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM5.64 5.64l12.72 12.72',
  transfer:'M3 7h17l-4-4M21 17H4l4 4',
  attached:'M4 5v10h15l-4-4m4 4-4 4',
  combat:'m13 19 6-6 M14.5 17.5 3.586 6.586A2 2 0 0 1 3 5.172V3h2.172a2 2 0 0 1 1.414.586L17.5 14.5 M14.828 6.172l2.586-2.586A2 2 0 0 1 18.828 3H21v2.172a2 2 0 0 1-.586 1.414l-2.586 2.586 M16 16l4 4 M19 21l2-2 M5 14l4 4 M5 21l-2-2 M7.5 16.5 4 20',
  combatold:'M13 2 4 14h7l-1 8 10-13h-8z', expertise:'M3 5q5-2 9 1 4-3 9-1v14q-5-2-9 1-4-3-9-1z M12 6v14',
  independent:'M4 5h7v7H4z M13 13h7v7h-7z M7 12v5h6', flaws:'m13 2-4 8 5 3-4 9 M4 3h16v18H4z', effects:'m12 2 2.5 6.5L21 11l-6.5 2.5L12 20l-2.5-6.5L3 11l6.5-2.5z',
  popout:'M14 3h7v7 M21 3 11 13 M10 5H4v15h15v-7',
  package:'m4 7 8-4 8 4v10l-8 4-8-4zM4 7l8 4 8-4m-8 4v10',
  library:'M3 5h4v15H3z M9 3h4v17H9z M15 6l4-1 3 14-4 1z',
  upload:'M4 16v4h16v-4M12 3v12M6 9l6-6 6 6',
  download:'M4 16v4h16v-4M12 3v12M6 9l6 6 6-6',
  trash:'M3 6h18 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7 M14 10v7',
  build:'m3 19 1-5L16 2l5 5L9 19l-6 1z M13 5l5 5', details:'M5 2h10l4 4v16H5z M14 2v5h5 M8 11h8 M8 15h7',
  health:'M12 21 3 12C-2 4 7 0 12 7c5-7 14-3 9 5z', stamina:'M2 13h5l3-9 4 16 3-8h5',
  chevron:'m9 5 7 7-7 7', die:'m12 2 10 7-3 10-7 3-8-4L2 8z M2 8l10 2 10-1 M12 10v12',
  moon:'M20 15a9 9 0 0 1-11-12A9 9 0 1 0 20 15z', sun:'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2 M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  damage:'M12 2s-7 8-7 13a7 7 0 0 0 14 0c0-5-7-13-7-13z', wealth:'M3 7c0-4 17-4 17 0s-17 4-17 0z M3 7v5c0 4 17 4 17 0V7 M3 12v5c0 4 17 4 17 0v-5',
  bane:'m5 7 7 7 7-7 M5 13l7 7 7-7', boon:'m5 11 7-7 7 7 M5 17l7-7 7 7',
  mark:'M6 3h12v18l-6-4-6 4z', close:'m6 6 12 12 M6 18 18 6', sliders:'M3 7h6m5 0h7 M3 17h11m5 0h2 M9 4v6m6 4v6',
}
export function icon(key) {
  return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + paths[key] + '"/></svg>'
}
