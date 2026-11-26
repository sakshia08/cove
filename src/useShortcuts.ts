import { useEffect } from 'react'
import { useStore } from './store'
import { useNoteCommands } from './useNoteCommands'

export function useShortcuts() {
  const s = useStore()
  const commands = useNoteCommands()

  useEffect(() => {
    const moveSelection = (delta: number, extend: boolean) => {
      const list = s.visibleNotes
      if (!list.length) return
      const current = s.selection[s.selection.length - 1]
      const i = list.findIndex((n) => n.id === current)
      const next = list[Math.max(0, Math.min(list.length - 1, i === -1 ? 0 : i + delta))]
      const a = list.findIndex((n) => n.id === s.anchorId)
      if (extend && a !== -1) {
        const b = list.indexOf(next)
        const range = list.slice(Math.min(a, b), Math.max(a, b) + 1).map((n) => n.id)
        // The last id is treated as the cursor, so it must be the note just moved to.
        s.select(b < a ? range.reverse() : range, s.anchorId)
      } else {
        s.select([next.id])
      }
    }

    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        s.setPalette(s.palette ? null : 'search')
        return
      }
      if (s.palette || document.querySelector('.menu, .dialog')) return

      const target = e.target as HTMLElement
      if (target.closest('input, textarea, [contenteditable="true"]')) {
        if (e.key === 'Escape' && !e.defaultPrevented && target.closest('.note-editor')) {
          target.blur()
          document.querySelector<HTMLElement>('.list-scroll')?.focus()
        }
        return
      }
      const ids = s.selection
      if (e.altKey && !mod && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault()
        commands.shift(ids, e.key === 'ArrowUp' ? -1 : 1)
        return
      }
      if (mod || e.altKey) return

      switch (e.key) {
        case 'n':
        case 'N':
          e.preventDefault()
          s.newNote()
          break
        case '/':
          e.preventDefault()
          s.setPalette('search')
          break
        case 'ArrowDown':
        case 'j':
          e.preventDefault()
          moveSelection(1, e.shiftKey)
          break
        case 'ArrowUp':
        case 'k':
          e.preventDefault()
          moveSelection(-1, e.shiftKey)
          break
        case 'Enter':
          if (s.activeNote) {
            e.preventDefault()
            document.querySelector<HTMLElement>('.note-editor .ProseMirror')?.focus()
          }
          break
        case 'e':
          commands.toggleArchive(ids)
          break
        case 'p':
          commands.togglePin(ids)
          break
        case 'm':
          commands.moveTo(ids)
          break
        case 'Delete':
        case 'Backspace':
          e.preventDefault()
          commands.trash(ids)
          break
      }
    }

    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
}
