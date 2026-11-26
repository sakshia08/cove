import { useLiveQuery } from 'dexie-react-hooks'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createNote, runStartupTasks } from './actions'
import { db, type Folder, type Note, type SortMode } from './db'
import { hasOpenTodos } from './lib/text'
import { MOBILE_QUERY, useMediaQuery } from './lib/useMediaQuery'
import { sync } from './sync/engine'

export type View =
  | { kind: 'inbox' }
  | { kind: 'folder'; id: string }
  | { kind: 'recent' }
  | { kind: 'todos' }
  | { kind: 'archive' }
  | { kind: 'trash' }

export type MobileScreen = 'nav' | 'list' | 'note'
export type PaletteMode = 'search' | 'move'
export type Theme = 'dark' | 'light'

const RECENT_WINDOW_MS = 7 * 86_400_000

interface Store {
  ready: boolean
  isMobile: boolean
  folders: Folder[]
  notes: Note[]
  foldersById: Map<string, Folder>
  view: View
  setView: (view: View) => void
  visibleNotes: Note[]
  selection: string[]
  anchorId: string | null
  select: (ids: string[], anchorId?: string | null) => void
  activeNote: Note | null
  /** The note shown in the second editor pane (desktop only). */
  sideNote: Note | null
  openSideBySide: (id: string) => void
  closeSidePane: () => void
  swapPanes: () => void
  /** Selects the note that should follow once `ids` leave the current list. */
  advancePast: (ids: string[]) => void
  mobileScreen: MobileScreen
  setMobileScreen: (screen: MobileScreen) => void
  palette: PaletteMode | null
  setPalette: (mode: PaletteMode | null) => void
  syncPanelOpen: boolean
  setSyncPanelOpen: (open: boolean) => void
  renamingFolderId: string | null
  setRenamingFolderId: (id: string | null) => void
  pendingTitleFocus: string | null
  clearTitleFocus: () => void
  theme: Theme
  toggleTheme: () => void
  newNote: () => Promise<void>
  openNote: (id: string) => void
}

const StoreContext = createContext<Store | null>(null)

export function useStore(): Store {
  const store = useContext(StoreContext)
  if (!store) throw new Error('useStore must be used inside StoreProvider')
  return store
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [started, setStarted] = useState(false)
  useEffect(() => {
    runStartupTasks().finally(() => {
      setStarted(true)
      sync.start()
    })
    return () => sync.stop()
  }, [])

  const folders = useLiveQuery(() => db.folders.toArray(), [])
  const notes = useLiveQuery(() => db.notes.toArray(), [])
  const isMobile = useMediaQuery(MOBILE_QUERY)

  const [view, setViewState] = useState<View>({ kind: 'inbox' })
  const [selection, setSelection] = useState<string[]>([])
  const [anchorId, setAnchorId] = useState<string | null>(null)
  const [mobileScreen, setMobileScreen] = useState<MobileScreen>('nav')
  const [palette, setPalette] = useState<PaletteMode | null>(null)
  const [syncPanelOpen, setSyncPanelOpen] = useState(false)
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null)
  const [pendingTitleFocus, setPendingTitleFocus] = useState<string | null>(null)
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem('cove.theme') as Theme) || 'dark')

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('cove.theme', theme)
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0B0D10' : '#FAF8F4')
  }, [theme])

  const foldersById = useMemo(() => new Map((folders ?? []).map((f) => [f.id, f])), [folders])

  const visibleNotes = useMemo(
    () => notesForView(view, notes ?? [], foldersById),
    [view, notes, foldersById],
  )

  const activeNote = useMemo(() => {
    if (selection.length !== 1) return null
    return (notes ?? []).find((n) => n.id === selection[0]) ?? null
  }, [selection, notes])

  const lastOpened = useRef<string[]>([])
  // Menus capture callbacks before a right-click's own selection change renders, so read the latest from here.
  const currentSelection = useRef<string[]>([])
  const select = useCallback((ids: string[], anchor: string | null = ids[ids.length - 1] ?? null) => {
    setSelection(ids)
    setAnchorId(anchor)
    currentSelection.current = ids
    if (ids.length === 1) lastOpened.current = [ids[0], ...lastOpened.current.filter((id) => id !== ids[0])].slice(0, 5)
  }, [])

  const [sideNoteId, setSideNoteId] = useState<string | null>(null)
  const sideNote = useMemo(
    () => (isMobile || !sideNoteId ? null : (notes ?? []).find((n) => n.id === sideNoteId && n.status !== 'trashed') ?? null),
    [isMobile, sideNoteId, notes],
  )

  const openSideBySide = useCallback(
    (id: string) => {
      setSideNoteId(id)
      const current = currentSelection.current
      if (current.length === 1 && current[0] === id) {
        const previous = lastOpened.current.find((other) => other !== id && notes?.some((n) => n.id === other))
        select(previous ? [previous] : [])
      }
    },
    [notes, select],
  )

  const swapPanes = useCallback(() => {
    if (!sideNoteId) return
    const main = selection.length === 1 ? selection[0] : null
    select([sideNoteId])
    setSideNoteId(main)
  }, [sideNoteId, selection, select])

  const setView = useCallback(
    (next: View) => {
      setViewState(next)
      select([])
      setMobileScreen('list')
    },
    [select],
  )

  const advancePast = useCallback(
    (ids: string[]) => {
      const leaving = new Set(ids)
      const lastIndex = visibleNotes.reduce((acc, n, i) => (leaving.has(n.id) ? i : acc), -1)
      const next =
        visibleNotes.slice(lastIndex + 1).find((n) => !leaving.has(n.id)) ??
        [...visibleNotes.slice(0, Math.max(lastIndex, 0))].reverse().find((n) => !leaving.has(n.id))
      select(next && !isMobile ? [next.id] : [])
      if (isMobile) setMobileScreen('list')
    },
    [visibleNotes, select, isMobile],
  )

  const openNote = useCallback(
    (id: string) => {
      select([id])
      setMobileScreen('note')
    },
    [select],
  )

  const newNote = useCallback(async () => {
    let folderId: string | null = null
    if (view.kind === 'folder') folderId = view.id
    else if (view.kind !== 'inbox' && view.kind !== 'recent') setViewState({ kind: 'inbox' })
    const id = await createNote(folderId)
    select([id])
    setMobileScreen('note')
    setPendingTitleFocus(id)
  }, [view, select])

  const clearTitleFocus = useCallback(() => setPendingTitleFocus(null), [])

  const store: Store = {
    ready: started && folders !== undefined && notes !== undefined,
    isMobile,
    folders: folders ?? [],
    notes: notes ?? [],
    foldersById,
    view,
    setView,
    visibleNotes,
    selection,
    anchorId,
    select,
    activeNote,
    sideNote,
    openSideBySide,
    closeSidePane: () => setSideNoteId(null),
    swapPanes,
    advancePast,
    mobileScreen,
    setMobileScreen,
    palette,
    setPalette,
    syncPanelOpen,
    setSyncPanelOpen,
    renamingFolderId,
    setRenamingFolderId,
    pendingTitleFocus,
    clearTitleFocus,
    theme,
    toggleTheme: () => setTheme((t) => (t === 'dark' ? 'light' : 'dark')),
    newNote,
    openNote,
  }

  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>
}

function notesForView(view: View, notes: Note[], foldersById: Map<string, Folder>): Note[] {
  const now = Date.now()
  let list: Note[]
  let sort: SortMode = 'edited'
  switch (view.kind) {
    case 'inbox':
      list = notes.filter((n) => n.status === 'active' && !isFiled(n, foldersById))
      break
    case 'folder':
      list = notes.filter((n) => n.status === 'active' && n.folderId === view.id)
      sort = foldersById.get(view.id)?.sort ?? 'edited'
      break
    case 'recent':
      list = notes.filter((n) => n.status === 'active' && now - n.updatedAt < RECENT_WINDOW_MS)
      break
    case 'todos':
      list = notes.filter((n) => n.status === 'active' && hasOpenTodos(n.body))
      break
    case 'archive':
      list = notes.filter((n) => n.status === 'archived')
      break
    case 'trash':
      return notes
        .filter((n) => n.status === 'trashed')
        .sort((a, b) => (b.trashedAt ?? 0) - (a.trashedAt ?? 0))
  }
  return list.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
    if (sort === 'manual' && (a.order !== undefined || b.order !== undefined)) {
      if (a.order === undefined) return -1
      if (b.order === undefined) return 1
      return a.order - b.order
    }
    if (sort === 'title') return (a.title || 'Untitled').localeCompare(b.title || 'Untitled')
    if (sort === 'created') return b.createdAt - a.createdAt
    return b.updatedAt - a.updatedAt
  })
}

/** Notes whose folder was deleted on another device fall back to the Inbox. */
export function isFiled(note: Note, foldersById: Map<string, Folder>): boolean {
  return note.folderId !== null && foldersById.has(note.folderId)
}

export function folderPathNames(foldersById: Map<string, Folder>, id: string | null): string[] {
  const parts: string[] = []
  for (let f = id ? foldersById.get(id) : undefined; f; f = f.parentId ? foldersById.get(f.parentId) : undefined) {
    parts.unshift(f.name)
  }
  return parts
}

export function viewLabel(view: View, foldersById: Map<string, Folder>): string {
  switch (view.kind) {
    case 'inbox':
      return 'Inbox'
    case 'folder':
      return folderPathNames(foldersById, view.id).join(' / ') || 'Folder'
    case 'recent':
      return 'Recent'
    case 'todos':
      return 'Has to-dos'
    case 'archive':
      return 'Archive'
    case 'trash':
      return 'Recently Deleted'
  }
}

export function sameView(a: View, b: View): boolean {
  return a.kind === b.kind && (a.kind !== 'folder' || (b.kind === 'folder' && a.id === b.id))
}
