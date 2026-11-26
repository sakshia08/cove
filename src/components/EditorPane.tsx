import { Archive, ArchiveRestore, ArrowLeftRight, ChevronLeft, Ellipsis, FolderInput, Pin, RotateCcw, Trash2, X } from 'lucide-react'
import { NoteEditor } from '../editor/NoteEditor'
import { modKey } from '../lib/text'
import { useStore, viewLabel } from '../store'
import { useNoteCommands } from '../useNoteCommands'
import { Logo } from './Logo'
import { useMenu } from './Menu'

export function EditorPane() {
  const s = useStore()
  const commands = useNoteCommands()
  const openMenu = useMenu()
  const note = s.activeNote

  if (s.selection.length > 1) {
    const ids = s.selection
    return (
      <main className="editor-pane">
        <div className="editor-empty">
          <div className="bulk-count mono">{ids.length} notes selected</div>
          <div className="bulk-actions">
            {commands.menuItems(ids).map((item, i) =>
              typeof item === 'object' && 'label' in item ? (
                <button key={i} className={'text-btn' + (item.danger ? ' danger' : '')} onClick={item.onSelect}>
                  {item.icon && <item.icon size={14} />} {item.label}
                </button>
              ) : null,
            )}
          </div>
        </div>
      </main>
    )
  }

  if (!note) {
    return (
      <main className="editor-pane">
        <div className="editor-empty">
          <Logo size="lg" />
          <p className="mono">select a note, or press N to start one</p>
        </div>
        <Hints />
      </main>
    )
  }

  const ids = [note.id]
  const trashed = note.status === 'trashed'
  const archived = note.status === 'archived'

  return (
    <main className="editor-pane">
      <header className="pane-header editor-header">
        {s.isMobile && (
          <button className="back-btn" onClick={() => s.setMobileScreen('list')}>
            <ChevronLeft size={18} /> <span className="back-label">{viewLabel(s.view, s.foldersById)}</span>
          </button>
        )}
        <div className="header-spacer" />
        {!trashed && (
          <div className="header-actions">
            {!archived && (
              <button
                className={'icon-btn' + (note.pinned ? ' active' : '')}
                title={note.pinned ? 'Unpin (P)' : 'Pin (P)'}
                onClick={() => commands.togglePin(ids)}
              >
                <Pin size={15} />
              </button>
            )}
            {!s.isMobile && (
              <button className="icon-btn" title="Move to… (M)" onClick={() => commands.moveTo(ids)}>
                <FolderInput size={15} />
              </button>
            )}
            <button
              className="icon-btn"
              title={archived ? 'Unarchive (E)' : 'Archive (E)'}
              onClick={() => commands.toggleArchive(ids)}
            >
              {archived ? <ArchiveRestore size={15} /> : <Archive size={15} />}
            </button>
            <button className="icon-btn" title="Delete" onClick={() => commands.trash(ids)}>
              <Trash2 size={15} />
            </button>
            <button className="icon-btn" title="More" onClick={(e) => openMenu(e.currentTarget, commands.menuItems(ids))}>
              <Ellipsis size={15} />
            </button>
          </div>
        )}
      </header>

      {trashed && (
        <div className="trash-banner">
          <span>This note is in Recently Deleted.</span>
          <button className="text-btn" onClick={() => commands.restore(ids)}>
            <RotateCcw size={14} /> Restore
          </button>
          <button className="text-btn danger" onClick={() => commands.deleteForever(ids)}>
            <Trash2 size={14} /> Delete forever
          </button>
        </div>
      )}

      <NoteEditor key={note.id} note={note} />
      <Hints />
    </main>
  )
}

export function SidePane() {
  const s = useStore()
  const note = s.sideNote
  if (!note) return null
  const sameAsMain = s.activeNote?.id === note.id

  return (
    <aside className="editor-pane side-pane" aria-label="Side-by-side note">
      <header className="pane-header editor-header">
        <div className="header-spacer" />
        <div className="header-actions">
          {!sameAsMain && (
            <button className="icon-btn" title="Swap notes" onClick={s.swapPanes}>
              <ArrowLeftRight size={15} />
            </button>
          )}
          <button className="icon-btn" title="Close side pane" onClick={s.closeSidePane}>
            <X size={15} />
          </button>
        </div>
      </header>
      {sameAsMain ? (
        <div className="editor-empty">
          <p className="mono">this note is open on the left</p>
        </div>
      ) : (
        <NoteEditor key={note.id} note={note} />
      )}
    </aside>
  )
}

function Hints() {
  const s = useStore()
  if (s.isMobile) return null
  return (
    <div className="hints mono">
      N new · {modKey}K command · E archive
    </div>
  )
}
