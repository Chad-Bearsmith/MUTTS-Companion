import type { SheetType } from './sheet-type.ts'

export interface LibraryPlacement { folderId: string | null; order: number }

export interface LibraryFolder extends LibraryPlacement {
  id: string
  name: string
  tab: string
  type?: Extract<SheetType, object>
}
