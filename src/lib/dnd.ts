import type { DragEvent } from 'react'

const NOTES_MIME = 'application/x-cove-notes'
const FOLDER_MIME = 'application/x-cove-folder'

export function startNotesDrag(e: DragEvent, ids: string[]) {
  e.dataTransfer.setData(NOTES_MIME, JSON.stringify(ids))
  e.dataTransfer.effectAllowed = 'move'
}

export function startFolderDrag(e: DragEvent, id: string) {
  e.dataTransfer.setData(FOLDER_MIME, id)
  e.dataTransfer.effectAllowed = 'move'
}

export function dragKind(e: DragEvent): 'notes' | 'folder' | null {
  const types = e.dataTransfer.types
  if (types.includes(NOTES_MIME)) return 'notes'
  if (types.includes(FOLDER_MIME)) return 'folder'
  return null
}

export function readDrop(e: DragEvent): { notes: string[] } | { folder: string } | null {
  const notes = e.dataTransfer.getData(NOTES_MIME)
  if (notes) return { notes: JSON.parse(notes) as string[] }
  const folder = e.dataTransfer.getData(FOLDER_MIME)
  if (folder) return { folder }
  return null
}
