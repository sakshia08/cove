import { Command } from 'cmdk'
import {
  Archive,
  CircleCheck,
  Clock,
  Download,
  FileText,
  Folder as FolderIcon,
  FolderPlus,
  FolderUp,
  Inbox,
  Moon,
  PenSquare,
  Cloud,
  RefreshCw,
  Sun,
  Trash2,
  Upload,
  type LucideIcon,
} from 'lucide-react'
import MiniSearch from 'minisearch'
import { useMemo, useState, type ReactNode } from 'react'
import { createFolder, moveNotes } from '../actions'
import type { Note } from '../db'
import { exportAllAsZip } from '../lib/export'
import { pickAndImport } from '../lib/import'
import { hasOpenTodos, modKey, stripMarkdown } from '../lib/text'
import { folderPathNames, useStore, type View } from '../store'
import { loadConfig } from '../sync/config'
import { sync } from '../sync/engine'

const WEEK_MS = 7 * 86_400_000

interface Action {
  id: string
  label: string
  icon: LucideIcon
  hint?: string
  run: () => void
}

export function CommandBar() {
  const s = useStore()
  if (!s.palette) return null
  return <Palette key={s.palette} mode={s.palette} />
}

function Palette({ mode }: { mode: 'search' | 'move' }) {
  const s = useStore()
  const [query, setQuery] = useState('')
  const [chips, setChips] = useState({ todos: false, week: false, here: false })
  const close = () => s.setPalette(null)
  const currentFolder = s.view.kind === 'folder' ? s.foldersById.get(s.view.id) : undefined

  const folderEntries = useMemo(
    () =>
      s.folders
        .map((f) => ({ folder: f, path: folderPathNames(s.foldersById, f.id).join(' / ') }))
        .sort((a, b) => a.path.localeCompare(b.path)),
    [s.folders, s.foldersById],
  )

  const index = useMemo(() => {
    const ms = new MiniSearch<{ id: string; title: string; text: string; path: string }>({
      fields: ['title', 'text', 'path'],
      searchOptions: {
        boost: { title: 3, path: 1.5 },
        prefix: true,
        // Swapped letters ("wlecome") cost two edits, so longer words need a budget of 2.
        fuzzy: (term) => (term.length <= 3 ? false : term.length <= 5 ? 1 : 2),
        combineWith: 'AND',
      },
    })
    ms.addAll(
      s.notes
        .filter((n) => n.status !== 'trashed')
        .map((n) => ({
          id: n.id,
          title: n.title,
          text: stripMarkdown(n.body),
          path: folderPathNames(s.foldersById, n.folderId).join(' '),
        })),
    )
    return ms
    // Built once per opening; the palette is short-lived.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const q = query.trim()
  const notesById = useMemo(() => new Map(s.notes.map((n) => [n.id, n])), [s.notes])

  const noteResults = useMemo(() => {
    if (mode === 'move') return []
    const passes = (n: Note) =>
      n.status !== 'trashed' &&
      (!chips.todos || hasOpenTodos(n.body)) &&
      (!chips.week || Date.now() - n.updatedAt < WEEK_MS) &&
      (!chips.here || !currentFolder || n.folderId === currentFolder.id)
    if (q) {
      return index
        .search(q)
        .map((r) => ({ note: notesById.get(String(r.id)), terms: r.terms }))
        .filter((r): r is { note: Note; terms: string[] } => !!r.note && passes(r.note))
        .slice(0, 8)
    }
    return s.notes
      .filter(passes)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, chips.todos || chips.week || chips.here ? 8 : 5)
      .map((note) => ({ note, terms: [] as string[] }))
  }, [mode, q, chips, index, notesById, s.notes, currentFolder])

  const folderResults = useMemo(() => {
    if (!q) return mode === 'move' ? folderEntries : []
    return folderEntries.filter((f) => fuzzyIncludes(f.path, q)).slice(0, mode === 'move' ? 50 : 5)
  }, [q, folderEntries, mode])

  const goto = (view: View) => () => s.setView(view)

  const runImport = async (folder: boolean) => {
    try {
      const result = await pickAndImport({ folder })
      if (!result) return
      if (!result.notes) {
        alert('No Markdown or text notes were found in what you picked.')
        return
      }
      const [top] = result.topFolderIds
      if (result.topFolderIds.size === 1) s.setView(top ? { kind: 'folder', id: top } : { kind: 'inbox' })
      const parts = [`${result.notes} ${result.notes === 1 ? 'note' : 'notes'}`]
      if (result.folders) parts.push(`${result.folders} ${result.folders === 1 ? 'folder' : 'folders'}`)
      if (result.images) parts.push(`${result.images} ${result.images === 1 ? 'image' : 'images'}`)
      alert(`Imported ${parts.join(', ')}.`)
    } catch (err) {
      alert(`Import failed: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  const actions: Action[] = [
    { id: 'new-note', label: 'New note', icon: PenSquare, hint: 'N', run: s.newNote },
    {
      id: 'new-folder',
      label: 'New folder',
      icon: FolderPlus,
      run: async () => s.setRenamingFolderId(await createFolder('New folder', null)),
    },
    { id: 'inbox', label: 'Go to Inbox', icon: Inbox, run: goto({ kind: 'inbox' }) },
    { id: 'recent', label: 'Go to Recent', icon: Clock, run: goto({ kind: 'recent' }) },
    { id: 'todos', label: 'Go to Has to-dos', icon: CircleCheck, run: goto({ kind: 'todos' }) },
    { id: 'archive', label: 'Go to Archive', icon: Archive, run: goto({ kind: 'archive' }) },
    { id: 'trash', label: 'Go to Recently Deleted', icon: Trash2, run: goto({ kind: 'trash' }) },
    {
      id: 'theme',
      label: s.theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode',
      icon: s.theme === 'dark' ? Sun : Moon,
      run: s.toggleTheme,
    },
    { id: 'export', label: 'Export all notes as Markdown (.zip)', icon: Download, run: exportAllAsZip },
    { id: 'import', label: 'Import notes (Markdown files or .zip)', icon: Upload, run: () => runImport(false) },
    ...(s.isMobile ? [] : [{ id: 'import-folder', label: 'Import a folder of Markdown notes', icon: FolderUp, run: () => runImport(true) }]),
    ...(loadConfig() ? [{ id: 'sync-now', label: 'Sync now', icon: RefreshCw, run: () => sync.syncNow() }] : []),
    { id: 'sync', label: 'Sync settings', icon: Cloud, run: () => s.setSyncPanelOpen(true) },
  ]
  const actionResults = mode === 'move' ? [] : actions.filter((a) => !q || fuzzyIncludes(a.label, q)).slice(0, q ? 4 : 9)

  const run = (fn: () => void) => () => {
    close()
    fn()
  }

  const openNote = (note: Note) => {
    const view: View =
      note.status === 'archived'
        ? { kind: 'archive' }
        : note.folderId && s.foldersById.has(note.folderId)
          ? { kind: 'folder', id: note.folderId }
          : { kind: 'inbox' }
    s.setView(view)
    s.openNote(note.id)
  }

  const moveSelection = (folderId: string | null) => {
    const ids = s.selection
    const staysVisible = s.view.kind === 'folder' ? s.view.id === folderId : s.view.kind === 'inbox' ? folderId === null : false
    if (!staysVisible) s.advancePast(ids)
    moveNotes(ids, folderId)
  }

  const terms = q.split(/\s+/).filter(Boolean)
  const moveCount = s.selection.length

  return (
    <div className="palette-backdrop" onPointerDown={close}>
      <Command
        className="palette"
        shouldFilter={false}
        loop
        label={mode === 'move' ? 'Move notes' : 'Command bar'}
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            close()
          }
        }}
      >
        <div className="palette-input-row">
          <span className="palette-prompt mono">&gt;</span>
          <Command.Input
            autoFocus
            className="palette-input mono"
            value={query}
            onValueChange={setQuery}
            placeholder={
              mode === 'move'
                ? `move ${moveCount} ${moveCount === 1 ? 'note' : 'notes'} to…`
                : 'search notes, folders, actions'
            }
          />
        </div>

        {mode === 'search' && (
          <div className="palette-chips">
            <Chip on={chips.todos} onClick={() => setChips((c) => ({ ...c, todos: !c.todos }))}>
              has to-dos
            </Chip>
            <Chip on={chips.week} onClick={() => setChips((c) => ({ ...c, week: !c.week }))}>
              this week
            </Chip>
            {currentFolder && (
              <Chip on={chips.here} onClick={() => setChips((c) => ({ ...c, here: !c.here }))}>
                in {currentFolder.name}
              </Chip>
            )}
          </div>
        )}

        <Command.List className="palette-list">
          <Command.Empty className="palette-empty mono">no matches</Command.Empty>

          {mode === 'move' && (!q || fuzzyIncludes('Inbox', q)) && (
            <Command.Group heading="Destinations">
              <Command.Item value="inbox" onSelect={run(() => moveSelection(null))}>
                <Inbox size={15} className="palette-icon" />
                <span className="palette-label">Inbox</span>
              </Command.Item>
            </Command.Group>
          )}

          {noteResults.length > 0 && (
            <Command.Group heading={q ? 'Notes' : 'Recent notes'}>
              {noteResults.map(({ note, terms: matched }) => (
                <Command.Item key={note.id} value={`note-${note.id}`} onSelect={run(() => openNote(note))}>
                  <FileText size={15} className="palette-icon" />
                  <span className="palette-label">
                    <Highlight text={note.title.trim() || 'Untitled'} terms={[...terms, ...matched]} />
                    {q && <Snippet body={note.body} terms={[...terms, ...matched]} />}
                  </span>
                  <span className="palette-path mono">
                    {note.status === 'archived'
                      ? 'Archive'
                      : folderPathNames(s.foldersById, note.folderId).join(' / ') || 'Inbox'}
                  </span>
                </Command.Item>
              ))}
            </Command.Group>
          )}

          {folderResults.length > 0 && (
            <Command.Group heading="Folders">
              {folderResults.map(({ folder, path }) => (
                <Command.Item
                  key={folder.id}
                  value={`folder-${folder.id}`}
                  onSelect={run(() =>
                    mode === 'move' ? moveSelection(folder.id) : s.setView({ kind: 'folder', id: folder.id }),
                  )}
                >
                  <FolderIcon size={15} className="palette-icon" />
                  <span className="palette-label">
                    <Highlight text={path} terms={terms} />
                  </span>
                  <span className="palette-path mono">
                    {s.notes.filter((n) => n.folderId === folder.id && n.status === 'active').length}
                  </span>
                </Command.Item>
              ))}
            </Command.Group>
          )}

          {actionResults.length > 0 && (
            <Command.Group heading="Actions">
              {actionResults.map((a) => (
                <Command.Item key={a.id} value={`action-${a.id}`} onSelect={run(a.run)}>
                  <a.icon size={15} className="palette-icon" />
                  <span className="palette-label">{a.label}</span>
                  {a.hint && <kbd className="palette-kbd mono">{a.hint}</kbd>}
                </Command.Item>
              ))}
            </Command.Group>
          )}
        </Command.List>

        <div className="palette-footer mono">
          <span>↑↓ navigate</span>
          <span>enter {mode === 'move' ? 'move' : 'open'}</span>
          <span>esc close</span>
          {mode === 'search' && <span className="palette-footer-right">{modKey}k</span>}
        </div>
      </Command>
    </div>
  )
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button className={'chip mono' + (on ? ' on' : '')} onClick={onClick} aria-pressed={on}>
      {children}
    </button>
  )
}

function fuzzyIncludes(text: string, query: string): boolean {
  const t = text.toLowerCase()
  const q = query.toLowerCase()
  if (t.includes(q)) return true
  let i = 0
  for (const ch of t) if (ch === q[i]) i++
  return i === q.length
}

function escapeRegex(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function Highlight({ text, terms }: { text: string; terms: string[] }) {
  const unique = [...new Set(terms.map((t) => t.toLowerCase()).filter((t) => t.length > 0))]
  if (!unique.length) return <>{text}</>
  const re = new RegExp(`(${unique.map(escapeRegex).join('|')})`, 'gi')
  return (
    <>
      {text.split(re).map((part, i) => (unique.includes(part.toLowerCase()) ? <mark key={i}>{part}</mark> : part))}
    </>
  )
}

function Snippet({ body, terms }: { body: string; terms: string[] }) {
  const text = stripMarkdown(body)
  const lower = text.toLowerCase()
  const hit = terms.map((t) => lower.indexOf(t.toLowerCase())).filter((i) => i >= 0).sort((a, b) => a - b)[0]
  if (hit === undefined) return null
  const start = Math.max(0, hit - 30)
  const snippet = (start > 0 ? '…' : '') + text.slice(start, hit + 60) + (hit + 60 < text.length ? '…' : '')
  return (
    <span className="palette-snippet">
      <Highlight text={snippet} terms={terms} />
    </span>
  )
}
