import { ArchiveRestore, Archive, FolderInput, Pin, PinOff, RotateCcw, Trash2 } from 'lucide-react'
import {
  archiveNotes,
  deleteNotesForever,
  restoreNotes,
  setPinned,
  trashNotes,
  unarchiveNotes,
} from './actions'
import type { MenuItem } from './components/Menu'
import { useStore } from './store'

export function useNoteCommands() {
  const s = useStore()
  const notesFor = (ids: string[]) => s.notes.filter((n) => ids.includes(n.id))

  const commands = {
    togglePin(ids: string[]) {
      const notes = notesFor(ids).filter((n) => n.status === 'active')
      if (notes.length) setPinned(notes.map((n) => n.id), notes.some((n) => !n.pinned))
    },
    toggleArchive(ids: string[]) {
      const notes = notesFor(ids).filter((n) => n.status !== 'trashed')
      if (!notes.length) return
      const unarchive = notes.every((n) => n.status === 'archived')
      s.advancePast(ids)
      if (unarchive) unarchiveNotes(ids)
      else archiveNotes(ids)
    },
    trash(ids: string[]) {
      if (!ids.length) return
      if (notesFor(ids).every((n) => n.status === 'trashed')) return commands.deleteForever(ids)
      s.advancePast(ids)
      trashNotes(ids)
    },
    restore(ids: string[]) {
      s.advancePast(ids)
      restoreNotes(ids)
    },
    deleteForever(ids: string[]) {
      const label = ids.length === 1 ? 'this note' : `these ${ids.length} notes`
      if (!confirm(`Delete ${label} forever? This can't be undone.`)) return
      s.advancePast(ids)
      deleteNotesForever(ids)
    },
    moveTo(ids: string[]) {
      if (!ids.length) return
      s.select(ids)
      s.setPalette('move')
    },
    menuItems(ids: string[]): MenuItem[] {
      const notes = notesFor(ids)
      if (!notes.length) return []
      if (notes.every((n) => n.status === 'trashed')) {
        return [
          { label: 'Restore', icon: RotateCcw, onSelect: () => commands.restore(ids) },
          'separator',
          { label: 'Delete forever', icon: Trash2, danger: true, onSelect: () => commands.deleteForever(ids) },
        ]
      }
      const archived = notes.every((n) => n.status === 'archived')
      const pinned = notes.every((n) => n.pinned)
      return [
        ...(archived
          ? []
          : [{ label: pinned ? 'Unpin' : 'Pin', icon: pinned ? PinOff : Pin, hint: 'P', onSelect: () => commands.togglePin(ids) }]),
        { label: 'Move to…', icon: FolderInput, hint: 'M', onSelect: () => commands.moveTo(ids) },
        {
          label: archived ? 'Unarchive' : 'Archive',
          icon: archived ? ArchiveRestore : Archive,
          hint: 'E',
          onSelect: () => commands.toggleArchive(ids),
        },
        'separator',
        { label: 'Delete', icon: Trash2, danger: true, hint: 'del', onSelect: () => commands.trash(ids) },
      ]
    },
  }
  return commands
}
