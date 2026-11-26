import {
  Archive,
  ChevronRight,
  CircleCheck,
  Clock,
  Ellipsis,
  Folder as FolderIcon,
  FolderPlus,
  Inbox,
  Moon,
  Pencil,
  Plus,
  Search,
  Sun,
  Trash2,
  type LucideIcon,
} from 'lucide-react'
import { useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import {
  archiveNotes,
  createFolder,
  deleteFolder,
  descendantIds,
  moveFolder,
  moveNotes,
  renameFolder,
  setFolderCollapsed,
  setFolderSort,
  trashNotes,
} from '../actions'
import type { Folder, SortMode } from '../db'
import { dragKind, readDrop, startFolderDrag } from '../lib/dnd'
import { modKey } from '../lib/text'
import { isFiled, sameView, useStore, type View } from '../store'
import { Logo } from './Logo'
import { useMenu, type MenuItem } from './Menu'
import { SyncStatusButton } from './SyncStatus'

const SORT_LABELS: Record<SortMode, string> = { edited: 'Date edited', created: 'Date created', title: 'Title' }

export function Sidebar() {
  const s = useStore()
  const openMenu = useMenu()

  const counts = useMemo(() => {
    const byFolder = new Map<string | null, number>()
    let archived = 0
    let trashed = 0
    for (const n of s.notes) {
      if (n.status === 'active') {
        const key = isFiled(n, s.foldersById) ? n.folderId : null
        byFolder.set(key, (byFolder.get(key) ?? 0) + 1)
      }
      else if (n.status === 'archived') archived++
      else trashed++
    }
    return { byFolder, archived, trashed }
  }, [s.notes, s.foldersById])

  const children = useMemo(() => {
    const map = new Map<string | null, Folder[]>()
    for (const f of s.folders) map.set(f.parentId, [...(map.get(f.parentId) ?? []), f])
    for (const list of map.values()) list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    return map
  }, [s.folders])

  const addFolder = async (parentId: string | null) => {
    const id = await createFolder('New folder', parentId)
    s.setRenamingFolderId(id)
  }

  const removeFolder = async (folder: Folder) => {
    const nested = descendantIds(s.folders, folder.id)
    const ids = new Set([...nested, folder.id])
    const noteCount = s.notes.filter((n) => n.folderId && ids.has(n.folderId) && n.status !== 'trashed').length
    const parts = [`Delete “${folder.name}”${nested.size ? ` and ${nested.size} subfolder${nested.size > 1 ? 's' : ''}` : ''}?`]
    if (noteCount) parts.push(`${noteCount} note${noteCount > 1 ? 's' : ''} will move to Recently Deleted.`)
    if (!confirm(parts.join(' '))) return
    if (s.view.kind === 'folder' && ids.has(s.view.id)) s.setView({ kind: 'inbox' })
    await deleteFolder(folder.id)
  }

  const folderMenu = (folder: Folder): MenuItem[] => [
    { label: 'New subfolder', icon: FolderPlus, onSelect: () => addFolder(folder.id) },
    { label: 'Rename', icon: Pencil, onSelect: () => s.setRenamingFolderId(folder.id) },
    'separator',
    { heading: 'Sort notes by' },
    ...(Object.keys(SORT_LABELS) as SortMode[]).map((mode) => ({
      label: SORT_LABELS[mode],
      checked: folder.sort === mode,
      onSelect: () => setFolderSort(folder.id, mode),
    })),
    'separator',
    { label: 'Delete folder', icon: Trash2, danger: true, onSelect: () => removeFolder(folder) },
  ]

  const renderFolders = (parentId: string | null, depth: number): ReactNode =>
    (children.get(parentId) ?? []).map((folder) => {
      const kids = children.get(folder.id)
      return (
        <div key={folder.id} role="group">
          <FolderRow
            folder={folder}
            depth={depth}
            hasChildren={!!kids?.length}
            count={counts.byFolder.get(folder.id) ?? 0}
            onMenu={(at) => openMenu(at, folderMenu(folder))}
          />
          {kids?.length && !folder.collapsed ? renderFolders(folder.id, depth + 1) : null}
        </div>
      )
    })

  return (
    <aside className="sidebar">
      <div className="sidebar-top">
        <Logo />
      </div>
      <button className="search-pill" onClick={() => s.setPalette('search')}>
        <Search size={15} />
        <span>search</span>
        <kbd className="mono">{modKey}k</kbd>
      </button>

      <nav className="sidebar-scroll">
        <NavRow
          view={{ kind: 'inbox' }}
          icon={Inbox}
          label="Inbox"
          count={counts.byFolder.get(null) ?? 0}
          accentCount
          onDropNotes={(ids) => moveNotes(ids, null)}
        />

        <SectionLabel
          label="Folders"
          onAdd={() => addFolder(null)}
          onDropFolder={(id) => moveFolder(id, null)}
        />
        {renderFolders(null, 0)}
        {!s.folders.length && (
          <button className="empty-folders" onClick={() => addFolder(null)}>
            <Plus size={14} /> create your first folder
          </button>
        )}

        <div className="divider" />
        <NavRow view={{ kind: 'recent' }} icon={Clock} label="Recent" />
        <NavRow view={{ kind: 'todos' }} icon={CircleCheck} label="Has to-dos" />

        <div className="divider" />
        <NavRow
          view={{ kind: 'archive' }}
          icon={Archive}
          label="Archive"
          count={counts.archived}
          onDropNotes={(ids) => archiveNotes(ids)}
        />
        <NavRow
          view={{ kind: 'trash' }}
          icon={Trash2}
          label="Recently Deleted"
          count={counts.trashed}
          onDropNotes={(ids) => trashNotes(ids)}
        />
      </nav>

      <footer className="sidebar-footer">
        <SyncStatusButton />
        <button
          className="icon-btn"
          title={s.theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          onClick={s.toggleTheme}
        >
          {s.theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
        </button>
      </footer>

      {s.isMobile && (
        <button className="fab" onClick={s.newNote} aria-label="New note">
          <Plus size={24} />
        </button>
      )}
    </aside>
  )
}

function useDropTarget(accept: { notes?: (ids: string[]) => void; folder?: (id: string) => void }) {
  const [over, setOver] = useState(false)
  const allowed = (e: DragEvent) => {
    const kind = dragKind(e)
    return (kind === 'notes' && !!accept.notes) || (kind === 'folder' && !!accept.folder)
  }
  return {
    over,
    props: {
      onDragOver: (e: DragEvent) => {
        if (!allowed(e)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        setOver(true)
      },
      onDragLeave: () => setOver(false),
      onDrop: (e: DragEvent) => {
        setOver(false)
        const data = readDrop(e)
        if (!data) return
        e.preventDefault()
        if ('notes' in data) accept.notes?.(data.notes)
        else accept.folder?.(data.folder)
      },
    },
  }
}

function NavRow(props: {
  view: View
  icon: LucideIcon
  label: string
  count?: number
  accentCount?: boolean
  onDropNotes?: (ids: string[]) => void
}) {
  const s = useStore()
  const drop = useDropTarget({ notes: props.onDropNotes })
  const Icon = props.icon
  const active = sameView(s.view, props.view)
  return (
    <button
      className={'nav-row' + (active ? ' active' : '') + (drop.over ? ' drop-over' : '')}
      onClick={() => s.setView(props.view)}
      {...drop.props}
    >
      <Icon size={16} className="nav-icon" />
      <span className="nav-label">{props.label}</span>
      {!!props.count && <span className={'nav-count mono' + (props.accentCount ? ' accent' : '')}>{props.count}</span>}
    </button>
  )
}

function SectionLabel(props: { label: string; onAdd: () => void; onDropFolder: (id: string) => void }) {
  const drop = useDropTarget({ folder: props.onDropFolder })
  return (
    <div className={'section-label mono' + (drop.over ? ' drop-over' : '')} {...drop.props}>
      <span>{props.label}</span>
      <button className="icon-btn" onClick={props.onAdd} title="New folder">
        <Plus size={14} />
      </button>
    </div>
  )
}

function FolderRow(props: {
  folder: Folder
  depth: number
  hasChildren: boolean
  count: number
  onMenu: (at: { x: number; y: number } | HTMLElement) => void
}) {
  const { folder, depth } = props
  const s = useStore()
  const drop = useDropTarget({
    notes: (ids) => moveNotes(ids, folder.id),
    folder: (id) => moveFolder(id, folder.id),
  })
  const active = s.view.kind === 'folder' && s.view.id === folder.id
  const renaming = s.renamingFolderId === folder.id

  return (
    <div
      className={'nav-row folder-row' + (active ? ' active' : '') + (drop.over ? ' drop-over' : '')}
      style={{ paddingLeft: 10 + depth * 16 }}
      role="button"
      tabIndex={0}
      draggable={!renaming}
      onDragStart={(e) => startFolderDrag(e, folder.id)}
      onClick={() => !renaming && s.setView({ kind: 'folder', id: folder.id })}
      onDoubleClick={() => s.setRenamingFolderId(folder.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !renaming) s.setView({ kind: 'folder', id: folder.id })
        if (e.key === 'F2') s.setRenamingFolderId(folder.id)
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        props.onMenu({ x: e.clientX, y: e.clientY })
      }}
      {...drop.props}
    >
      <span
        className={'chevron' + (props.hasChildren ? '' : ' hidden') + (folder.collapsed ? '' : ' open')}
        onClick={(e) => {
          e.stopPropagation()
          setFolderCollapsed(folder.id, !folder.collapsed)
        }}
      >
        <ChevronRight size={13} />
      </span>
      <FolderIcon size={16} className="nav-icon" />
      {renaming ? (
        <RenameInput
          initial={folder.name}
          onDone={(name) => {
            s.setRenamingFolderId(null)
            if (name !== null) renameFolder(folder.id, name)
          }}
        />
      ) : (
        <span className="nav-label">{folder.name}</span>
      )}
      {!!props.count && !renaming && <span className="nav-count mono">{props.count}</span>}
      {!renaming && (
        <button
          className="icon-btn row-more"
          onClick={(e) => {
            e.stopPropagation()
            props.onMenu(e.currentTarget)
          }}
          aria-label="Folder options"
        >
          <Ellipsis size={14} />
        </button>
      )}
    </div>
  )
}

function RenameInput({ initial, onDone }: { initial: string; onDone: (name: string | null) => void }) {
  const [value, setValue] = useState(initial)
  const done = useRef(false)
  const finish = (name: string | null) => {
    if (done.current) return
    done.current = true
    onDone(name)
  }
  return (
    <input
      className="rename-input"
      value={value}
      autoFocus
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setValue(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') finish(value)
        if (e.key === 'Escape') finish(null)
      }}
      onBlur={() => finish(value)}
    />
  )
}
