import { db, type Folder, type Note, type SortMode } from './db'
import { newId } from './lib/id'
import { WELCOME_BODY, WELCOME_TITLE } from './welcome'

const TRASH_RETENTION_MS = 30 * 86_400_000

export async function createNote(folderId: string | null, init: Partial<Pick<Note, 'id' | 'title' | 'body'>> = {}) {
  const now = Date.now()
  const note: Note = {
    id: init.id ?? newId(),
    folderId,
    title: init.title ?? '',
    body: init.body ?? '',
    pinned: false,
    status: 'active',
    trashedAt: null,
    createdAt: now,
    updatedAt: now,
  }
  await db.notes.add(note)
  return note.id
}

export function saveNoteContent(id: string, patch: Partial<Pick<Note, 'title' | 'body'>>) {
  return db.notes.update(id, { ...patch, updatedAt: Date.now() })
}

export function setPinned(ids: string[], pinned: boolean) {
  return db.notes.where('id').anyOf(ids).modify({ pinned })
}

export function archiveNotes(ids: string[]) {
  return db.notes.where('id').anyOf(ids).modify({ status: 'archived', pinned: false })
}

export function unarchiveNotes(ids: string[]) {
  return db.notes.where('id').anyOf(ids).modify({ status: 'active' })
}

export function trashNotes(ids: string[]) {
  return db.notes.where('id').anyOf(ids).modify({ status: 'trashed', trashedAt: Date.now(), pinned: false })
}

export async function restoreNotes(ids: string[]) {
  const folderIds = new Set((await db.folders.toArray()).map((f) => f.id))
  await db.notes
    .where('id')
    .anyOf(ids)
    .modify((n) => {
      n.status = 'active'
      n.trashedAt = null
      if (n.folderId && !folderIds.has(n.folderId)) n.folderId = null
    })
}

export async function deleteNotesForever(ids: string[]) {
  await db.notes.bulkDelete(ids)
  await collectUnusedAttachments()
}

export async function emptyTrash() {
  const ids = await db.notes.where('status').equals('trashed').primaryKeys()
  await deleteNotesForever(ids)
}

export function moveNotes(ids: string[], folderId: string | null) {
  return db.notes
    .where('id')
    .anyOf(ids)
    .modify((n) => {
      if (n.folderId !== folderId) delete n.order
      n.folderId = folderId
      n.status = 'active'
      n.trashedAt = null
    })
}

/** Saves the given notes' positions for a manually sorted folder. */
export function reorderNotes(orderedIds: string[]) {
  return db.notes.bulkUpdate(orderedIds.map((key, order) => ({ key, changes: { order } })))
}

export async function createFolder(name: string, parentId: string | null) {
  const now = Date.now()
  const folder: Folder = { id: newId(), name, parentId, sort: 'edited', collapsed: false, createdAt: now, updatedAt: now }
  await db.folders.add(folder)
  if (parentId) await db.folders.update(parentId, { collapsed: false })
  return folder.id
}

export function renameFolder(id: string, name: string) {
  return db.folders.update(id, { name: name.trim() || 'Untitled folder', updatedAt: Date.now() })
}

export function setFolderSort(id: string, sort: SortMode) {
  return db.folders.update(id, { sort })
}

export function setFolderCollapsed(id: string, collapsed: boolean) {
  return db.folders.update(id, { collapsed })
}

export async function moveFolder(id: string, parentId: string | null) {
  if (id === parentId) return
  const folders = await db.folders.toArray()
  if (parentId && descendantIds(folders, id).has(parentId)) return
  await db.folders.update(id, { parentId, updatedAt: Date.now() })
}

/** Deletes the folder and its subfolders; their notes go to Recently Deleted. */
export async function deleteFolder(id: string) {
  const folders = await db.folders.toArray()
  const ids = [...descendantIds(folders, id), id]
  await db.transaction('rw', db.folders, db.notes, async () => {
    await db.notes
      .where('folderId')
      .anyOf(ids)
      .modify((n) => {
        if (n.status !== 'trashed') {
          n.status = 'trashed'
          n.trashedAt = Date.now()
          n.pinned = false
        }
      })
    await db.folders.bulkDelete(ids)
  })
}

export function descendantIds(folders: Folder[], id: string): Set<string> {
  const out = new Set<string>()
  const walk = (parent: string) => {
    for (const f of folders) {
      if (f.parentId === parent && !out.has(f.id)) {
        out.add(f.id)
        walk(f.id)
      }
    }
  }
  walk(id)
  return out
}

const ATTACHMENT_REF = /cove-img:([\w-]+)/g

export async function collectUnusedAttachments() {
  const used = new Set<string>()
  await db.notes.each((n) => {
    for (const m of n.body.matchAll(ATTACHMENT_REF)) used.add(m[1])
  })
  const all = await db.attachments.toCollection().primaryKeys()
  const unused = all.filter((id) => !used.has(id))
  if (unused.length) await db.attachments.bulkDelete(unused)
}

let startup: Promise<void> | null = null

export function runStartupTasks() {
  startup ??= (async () => {
    navigator.storage?.persist?.().catch(() => {})
    const cutoff = Date.now() - TRASH_RETENTION_MS
    const expired = await db.notes
      .where('status')
      .equals('trashed')
      .filter((n) => (n.trashedAt ?? 0) < cutoff)
      .primaryKeys()
    if (expired.length) await deleteNotesForever(expired)

    if (!localStorage.getItem('cove.welcomed')) {
      localStorage.setItem('cove.welcomed', '1')
      // A fixed id lets the welcome notes of two newly connected devices merge instead of conflicting.
      if ((await db.notes.count()) === 0) await createNote(null, { id: 'welcome', title: WELCOME_TITLE, body: WELCOME_BODY })
    }
  })()
  return startup
}
