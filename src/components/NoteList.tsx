import { ArrowUpDown, ChevronLeft, PenSquare, Pin, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, type DragEvent, type MouseEvent } from 'react'
import { emptyTrash, setFolderSort } from '../actions'
import { SORT_LABELS, type Note, type SortMode } from '../db'
import { dragKind, readDrop, startNotesDrag } from '../lib/dnd'
import { formatListDate, preview } from '../lib/text'
import { folderPathNames, useStore, viewLabel } from '../store'
import { useNoteCommands } from '../useNoteCommands'
import { useMenu } from './Menu'

const TRASH_DAYS = 30

export function NoteList() {
  const s = useStore()
  const commands = useNoteCommands()
  const openMenu = useMenu()
  const listRef = useRef<HTMLDivElement>(null)
  const { view, visibleNotes, selection, isMobile, select } = s

  useEffect(() => {
    if (!isMobile && selection.length === 0 && visibleNotes.length) select([visibleNotes[0].id])
  }, [isMobile, selection.length, visibleNotes, select])

  useEffect(() => {
    const id = selection[selection.length - 1]
    if (id) listRef.current?.querySelector(`[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [selection])

  const onRowClick = (e: MouseEvent, note: Note) => {
    if (e.altKey && !isMobile && note.status !== 'trashed') {
      s.openSideBySide(note.id)
      return
    }
    if (e.metaKey || e.ctrlKey) {
      const next = selection.includes(note.id) ? selection.filter((id) => id !== note.id) : [...selection, note.id]
      s.select(next, note.id)
      return
    }
    if (e.shiftKey && s.anchorId) {
      const ids = visibleNotes.map((n) => n.id)
      const a = ids.indexOf(s.anchorId)
      const b = ids.indexOf(note.id)
      if (a !== -1 && b !== -1) {
        s.select(ids.slice(Math.min(a, b), Math.max(a, b) + 1), s.anchorId)
        return
      }
    }
    s.openNote(note.id)
  }

  const onRowMenu = (e: MouseEvent, note: Note) => {
    e.preventDefault()
    const ids = selection.includes(note.id) ? selection : [note.id]
    if (!selection.includes(note.id)) s.select([note.id])
    openMenu({ x: e.clientX, y: e.clientY }, commands.menuItems(ids))
  }

  const folder = view.kind === 'folder' ? s.foldersById.get(view.id) : undefined
  const showFolder = view.kind !== 'folder' && view.kind !== 'inbox'
  const canCreate = view.kind !== 'archive' && view.kind !== 'trash'

  const sortMenu = () => {
    if (!folder) return
    return (Object.keys(SORT_LABELS) as SortMode[]).map((mode) => ({
      label: SORT_LABELS[mode],
      checked: folder.sort === mode,
      onSelect: () => setFolderSort(folder.id, mode),
    }))
  }

  const [dropAt, setDropAt] = useState<{ id: string; after: boolean } | null>(null)

  const onRowDragOver = (e: DragEvent<HTMLDivElement>, note: Note) => {
    if (!commands.canReorder || dragKind(e) !== 'notes') return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    const rect = e.currentTarget.getBoundingClientRect()
    const after = e.clientY > rect.top + rect.height / 2
    if (dropAt?.id !== note.id || dropAt.after !== after) setDropAt({ id: note.id, after })
  }

  const onRowDrop = (e: DragEvent, note: Note) => {
    const target = dropAt
    setDropAt(null)
    const data = readDrop(e)
    if (!target || !data || !('notes' in data) || data.notes.includes(note.id)) return
    e.preventDefault()
    const rest = visibleNotes.filter((n) => !data.notes.includes(n.id))
    commands.placeAt(data.notes, rest.findIndex((n) => n.id === note.id) + (target.after ? 1 : 0))
  }

  return (
    <section className="list-pane">
      <header className="pane-header list-header">
        {s.isMobile && (
          <button className="back-btn" onClick={() => s.setMobileScreen('nav')}>
            <ChevronLeft size={18} /> Folders
          </button>
        )}
        <div className="list-heading">
          <h2 className="list-title">{viewLabel(view, s.foldersById)}</h2>
          <span className="list-count mono">
            {visibleNotes.length} {visibleNotes.length === 1 ? 'note' : 'notes'}
          </span>
        </div>
        <div className="header-actions">
          {folder && (
            <button className="icon-btn" title="Sort notes" onClick={(e) => openMenu(e.currentTarget, sortMenu()!)}>
              <ArrowUpDown size={15} />
            </button>
          )}
          {view.kind === 'trash' && visibleNotes.length > 0 && (
            <button
              className="text-btn danger"
              onClick={() => {
                if (confirm(`Delete all ${visibleNotes.length} notes forever? This can't be undone.`)) {
                  s.select([])
                  emptyTrash()
                }
              }}
            >
              <Trash2 size={14} /> Empty
            </button>
          )}
          {canCreate && !s.isMobile && (
            <button className="icon-btn" title="New note (N)" onClick={s.newNote}>
              <PenSquare size={15} />
            </button>
          )}
        </div>
      </header>

      {view.kind === 'trash' && visibleNotes.length > 0 && (
        <p className="list-notice mono">notes are deleted forever after {TRASH_DAYS} days</p>
      )}

      <div className="list-scroll" ref={listRef} role="listbox" aria-multiselectable tabIndex={-1}>
        {visibleNotes.map((note) => (
          <div
            key={note.id}
            data-id={note.id}
            role="option"
            aria-selected={selection.includes(note.id)}
            className={
              'note-row' +
              (selection.includes(note.id) ? ' selected' : '') +
              (s.sideNote?.id === note.id ? ' in-side-pane' : '') +
              (dropAt?.id === note.id ? (dropAt.after ? ' drop-after' : ' drop-before') : '')
            }
            draggable
            onDragStart={(e) => {
              const ids = selection.includes(note.id) ? selection : [note.id]
              startNotesDrag(e, ids)
            }}
            onDragOver={(e) => onRowDragOver(e, note)}
            onDragLeave={() => setDropAt((d) => (d?.id === note.id ? null : d))}
            onDrop={(e) => onRowDrop(e, note)}
            onDragEnd={() => setDropAt(null)}
            onClick={(e) => onRowClick(e, note)}
            onContextMenu={(e) => onRowMenu(e, note)}
          >
            <div className="note-row-top">
              <span className="note-row-title">{note.title.trim() || 'Untitled'}</span>
              <span className="note-row-date mono">
                {view.kind === 'trash' ? daysLeft(note.trashedAt) : formatListDate(note.updatedAt)}
              </span>
            </div>
            <div className="note-row-bottom">
              <span className="note-row-preview">{preview(note.body) || 'No additional text'}</span>
              {note.pinned && <Pin size={13} className="note-row-pin" />}
            </div>
            {showFolder && (
              <span className="note-row-folder mono">
                {folderPathNames(s.foldersById, note.folderId).join(' / ') || 'Inbox'}
              </span>
            )}
          </div>
        ))}
        {!visibleNotes.length && <EmptyList kind={view.kind} />}
      </div>

      {s.isMobile && canCreate && (
        <button className="fab" onClick={s.newNote} aria-label="New note">
          <PenSquare size={22} />
        </button>
      )}
    </section>
  )
}

function daysLeft(trashedAt: number | null): string {
  const left = Math.max(0, TRASH_DAYS - Math.floor((Date.now() - (trashedAt ?? Date.now())) / 86_400_000))
  return `${left}d left`
}

function EmptyList({ kind }: { kind: string }) {
  const messages: Record<string, string> = {
    inbox: 'Inbox zero. Press N to capture something.',
    folder: 'No notes here yet. Press N to start one.',
    recent: 'Nothing edited in the last 7 days.',
    todos: 'No open to-dos. Nice.',
    archive: 'Archived notes rest here, out of the way.',
    trash: 'Nothing deleted.',
  }
  return <div className="list-empty mono">{messages[kind]}</div>
}
