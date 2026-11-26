import Dexie, { type EntityTable } from 'dexie'

export type NoteStatus = 'active' | 'archived' | 'trashed'
export type SortMode = 'edited' | 'created' | 'title' | 'manual'

export const SORT_LABELS: Record<SortMode, string> = {
  edited: 'Date edited',
  created: 'Date created',
  title: 'Title',
  manual: 'Manual (drag to reorder)',
}

export interface Folder {
  id: string
  name: string
  parentId: string | null
  sort: SortMode
  collapsed: boolean
  createdAt: number
  updatedAt: number
}

export interface Note {
  id: string
  /** null means the note lives in the Inbox. */
  folderId: string | null
  title: string
  /** Markdown. */
  body: string
  pinned: boolean
  /** Position in a manually sorted folder; notes without one sit at the top. */
  order?: number
  status: NoteStatus
  trashedAt: number | null
  createdAt: number
  updatedAt: number
}

export interface Attachment {
  id: string
  blob: Blob
  type: string
  createdAt: number
  /** Git blob SHA, computed on first sync; attachments never change after creation. */
  sha?: string
}

/** What a synced file looked like at the last successful sync. */
export interface SyncBaseEntry {
  path: string
  sha: string
}

export interface MetaEntry {
  key: string
  value: unknown
}

export const db = new Dexie('cove') as Dexie & {
  folders: EntityTable<Folder, 'id'>
  notes: EntityTable<Note, 'id'>
  attachments: EntityTable<Attachment, 'id'>
  syncBase: EntityTable<SyncBaseEntry, 'path'>
  meta: EntityTable<MetaEntry, 'key'>
}

db.version(1).stores({
  folders: 'id, parentId',
  notes: 'id, folderId, status, updatedAt',
  attachments: 'id',
})

db.version(2).stores({
  syncBase: 'path',
  meta: 'key',
})
