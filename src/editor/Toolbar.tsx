import { useEditorState, type Editor } from '@tiptap/react'
import { Bold, Heading2, Image, Link, List, ListChecks, ListOrdered, type LucideIcon } from 'lucide-react'
import { useRef, type CSSProperties } from 'react'
import { insertImages } from './extensions'

export function Toolbar({ editor, className = '', style }: { editor: Editor; className?: string; style?: CSSProperties }) {
  const fileInput = useRef<HTMLInputElement>(null)
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      heading: e.isActive('heading'),
      bold: e.isActive('bold'),
      tasks: e.isActive('taskList'),
      bullets: e.isActive('bulletList'),
      numbers: e.isActive('orderedList'),
      link: e.isActive('link'),
    }),
  })

  const chain = () => editor.chain().focus()

  const toggleLink = () => {
    if (state.link) {
      chain().extendMarkRange('link').unsetLink().run()
      return
    }
    const url = prompt('Link URL')?.trim()
    if (!url) return
    const href = /^[a-z]+:/i.test(url) ? url : `https://${url}`
    if (editor.state.selection.empty) {
      chain().insertContent({ type: 'text', text: url, marks: [{ type: 'link', attrs: { href } }] }).run()
    } else {
      chain().extendMarkRange('link').setLink({ href }).run()
    }
  }

  const buttons: [LucideIcon, string, boolean, () => void][] = [
    [Heading2, 'Heading', state.heading, () => chain().toggleHeading({ level: 2 }).run()],
    [Bold, 'Bold', state.bold, () => chain().toggleBold().run()],
    [ListChecks, 'Checklist', state.tasks, () => chain().toggleTaskList().run()],
    [List, 'Bullet list', state.bullets, () => chain().toggleBulletList().run()],
    [ListOrdered, 'Numbered list', state.numbers, () => chain().toggleOrderedList().run()],
    [Image, 'Image', false, () => fileInput.current?.click()],
    [Link, 'Link', state.link, toggleLink],
  ]

  return (
    <div className={'toolbar ' + className} style={style} role="toolbar" aria-label="Formatting">
      {buttons.map(([Icon, label, active, run]) => (
        <button
          key={label}
          className={'icon-btn' + (active ? ' active' : '')}
          title={label}
          aria-pressed={active}
          onMouseDown={(e) => e.preventDefault()}
          onClick={run}
        >
          <Icon size={16} />
        </button>
      ))}
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          if (files.length) insertImages(editor.view, files)
        }}
      />
    </div>
  )
}
