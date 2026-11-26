import { EditorContent, useEditor } from '@tiptap/react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { saveNoteContent } from '../actions'
import { db, type Note } from '../db'
import { flushRequests, remoteNoteChanges } from '../sync/events'
import { formatEdited, wordCount } from '../lib/text'
import { useKeyboardInset } from '../lib/useKeyboardInset'
import { useStore } from '../store'
import { buildExtensions, editorProps } from './extensions'
import { Toolbar } from './Toolbar'

const SAVE_DELAY_MS = 400

type Draft = Partial<Pick<Note, 'title' | 'body'>>

export function NoteEditor({ note }: { note: Note }) {
  const s = useStore()
  const readOnly = note.status === 'trashed'
  const [title, setTitle] = useState(note.title)
  const [words, setWords] = useState(() => wordCount(note.body))
  const titleRef = useRef<HTMLTextAreaElement>(null)
  const pending = useRef<Draft>({})
  const timer = useRef<number | undefined>(undefined)
  const keyboardInset = useKeyboardInset(s.isMobile)

  const flush = useCallback(() => {
    window.clearTimeout(timer.current)
    const draft = pending.current
    pending.current = {}
    if (draft.title !== undefined || draft.body !== undefined) saveNoteContent(note.id, draft)
  }, [note.id])

  const schedule = useCallback(
    (draft: Draft) => {
      Object.assign(pending.current, draft)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(flush, SAVE_DELAY_MS)
    },
    [flush],
  )

  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && flush()
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', flush)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [flush])

  const extensions = useMemo(() => buildExtensions({ openLinksOnClick: s.isMobile }), [s.isMobile])

  const editor = useEditor({
    extensions,
    content: note.body,
    contentType: 'markdown',
    editable: !readOnly,
    editorProps: { ...editorProps, attributes: { class: 'prose', spellcheck: 'true' } },
    onUpdate: ({ editor: e }) => {
      const body = e.getMarkdown()
      schedule({ body })
      setWords(wordCount(body))
    },
  })

  useEffect(() => {
    if (editor.isEditable !== !readOnly) editor.setEditable(!readOnly, false)
  }, [editor, readOnly])

  useEffect(() => flushRequests.on(flush), [flush])

  useEffect(
    () =>
      remoteNoteChanges.on(async (ids) => {
        if (!ids.has(note.id)) return
        const fresh = await db.notes.get(note.id)
        if (!fresh) return
        window.clearTimeout(timer.current)
        pending.current = {}
        setTitle(fresh.title)
        setWords(wordCount(fresh.body))
        editor.commands.setContent(fresh.body, { contentType: 'markdown', emitUpdate: false })
      }),
    [editor, note.id],
  )

  useLayoutEffect(() => {
    const el = titleRef.current
    if (!el) return
    el.style.height = '0px'
    el.style.height = el.scrollHeight + 'px'
  }, [title])

  const { pendingTitleFocus, clearTitleFocus } = s
  useEffect(() => {
    if (pendingTitleFocus === note.id) {
      titleRef.current?.focus()
      clearTitleFocus()
    }
  }, [pendingTitleFocus, note.id, clearTitleFocus])

  return (
    <div className="note-editor">
      <div className="editor-scroll">
        <div className="editor-column">
          <textarea
            ref={titleRef}
            className="note-title"
            rows={1}
            placeholder="Untitled"
            value={title}
            readOnly={readOnly}
            onChange={(e) => {
              const value = e.target.value.replace(/\n/g, ' ')
              setTitle(value)
              schedule({ title: value })
            }}
            onKeyDown={(e) => {
              const el = e.currentTarget
              const atEnd = el.selectionStart === el.value.length
              if (e.key === 'Enter' || (e.key === 'ArrowDown' && atEnd)) {
                e.preventDefault()
                editor.commands.focus('start')
              }
            }}
          />
          <div className="note-meta mono">
            {formatEdited(note.updatedAt)} · {words} {words === 1 ? 'word' : 'words'}
          </div>
          <EditorContent editor={editor} className="editor-content" />
        </div>
      </div>
      {!readOnly && (
        <Toolbar
          editor={editor}
          className={s.isMobile ? 'toolbar-mobile' : 'toolbar-desktop'}
          style={s.isMobile ? { bottom: keyboardInset } : undefined}
        />
      )}
    </div>
  )
}
