import { Extension, type Editor, type Range } from '@tiptap/core'
import { ReactRenderer } from '@tiptap/react'
import { exitSuggestion, Suggestion, type SuggestionProps } from '@tiptap/suggestion'
import {
  Code,
  Columns3,
  Heading1,
  Heading2,
  Heading3,
  Image,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Pilcrow,
  Quote,
  Rows3,
  Table,
  Trash2,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useRef } from 'react'
import { insertImages } from './extensions'

type SlashItem = {
  title: string
  icon: LucideIcon
  keywords?: string
  hint?: string
  inTable?: boolean
  run: (editor: Editor) => void
}

function pickImages(editor: Editor) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'image/*'
  input.multiple = true
  input.onchange = () => {
    const files = Array.from(input.files ?? [])
    if (files.length) insertImages(editor.view, files)
  }
  input.click()
}

const ITEMS: SlashItem[] = [
  { title: 'Text', icon: Pilcrow, keywords: 'paragraph plain', run: (e) => e.chain().focus().setParagraph().run() },
  { title: 'Heading 1', icon: Heading1, keywords: 'title h1', hint: '#', run: (e) => e.chain().focus().setHeading({ level: 1 }).run() },
  { title: 'Heading 2', icon: Heading2, keywords: 'subtitle h2', hint: '##', run: (e) => e.chain().focus().setHeading({ level: 2 }).run() },
  { title: 'Heading 3', icon: Heading3, keywords: 'h3', hint: '###', run: (e) => e.chain().focus().setHeading({ level: 3 }).run() },
  { title: 'Checklist', icon: ListChecks, keywords: 'todo task checkbox', hint: '[ ]', run: (e) => e.chain().focus().toggleTaskList().run() },
  { title: 'Bullet list', icon: List, keywords: 'unordered ul', hint: '-', run: (e) => e.chain().focus().toggleBulletList().run() },
  { title: 'Numbered list', icon: ListOrdered, keywords: 'ordered ol', hint: '1.', run: (e) => e.chain().focus().toggleOrderedList().run() },
  { title: 'Quote', icon: Quote, keywords: 'blockquote', hint: '>', run: (e) => e.chain().focus().toggleBlockquote().run() },
  { title: 'Code block', icon: Code, keywords: 'snippet pre', hint: '```', run: (e) => e.chain().focus().toggleCodeBlock().run() },
  { title: 'Divider', icon: Minus, keywords: 'hr rule line separator', hint: '---', run: (e) => e.chain().focus().setHorizontalRule().run() },
  {
    title: 'Table',
    icon: Table,
    keywords: 'grid',
    run: (e) => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
  },
  { title: 'Image', icon: Image, keywords: 'photo picture', run: pickImages },
  { title: 'Add row', icon: Rows3, keywords: 'table', inTable: true, run: (e) => e.chain().focus().addRowAfter().run() },
  { title: 'Add column', icon: Columns3, keywords: 'table', inTable: true, run: (e) => e.chain().focus().addColumnAfter().run() },
  { title: 'Delete row', icon: Trash2, keywords: 'table remove', inTable: true, run: (e) => e.chain().focus().deleteRow().run() },
  { title: 'Delete column', icon: Trash2, keywords: 'table remove', inTable: true, run: (e) => e.chain().focus().deleteColumn().run() },
  { title: 'Delete table', icon: Trash2, keywords: 'remove', inTable: true, run: (e) => e.chain().focus().deleteTable().run() },
]

function itemsFor(editor: Editor, query: string): SlashItem[] {
  const inTable = editor.isActive('table')
  const q = query.toLowerCase().trim()
  const available = ITEMS.filter((item) => (item.inTable ? inTable : !(inTable && item.title === 'Table')))
  if (!q) return inTable ? [...available.filter((i) => i.inTable), ...available.filter((i) => !i.inTable)] : available
  const matches = available.filter((item) => `${item.title} ${item.keywords ?? ''}`.toLowerCase().includes(q))
  return matches.sort((a, b) => Number(!a.title.toLowerCase().startsWith(q)) - Number(!b.title.toLowerCase().startsWith(q)))
}

type MenuProps = {
  items: SlashItem[]
  selected: number
  onPick: (item: SlashItem) => void
  onHover: (index: number) => void
}

function SlashMenu({ items, selected, onPick, onHover }: MenuProps) {
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => {
    list.current?.querySelector('[data-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  if (!items.length) return <div className="menu slash-menu slash-empty mono">no matches</div>
  return (
    <div className="menu slash-menu" ref={list} role="listbox">
      {items.map((item, i) => (
        <button
          key={item.title}
          className="menu-item"
          role="option"
          data-selected={i === selected}
          aria-selected={i === selected}
          onMouseDown={(e) => e.preventDefault()}
          onMouseEnter={() => onHover(i)}
          onClick={() => onPick(item)}
        >
          <span className="menu-icon">
            <item.icon size={15} />
          </span>
          <span className="menu-label">{item.title}</span>
          {item.hint && <span className="menu-hint mono">{item.hint}</span>}
        </button>
      ))}
    </div>
  )
}

export const SlashCommand = Extension.create({
  name: 'slashCommand',

  addProseMirrorPlugins() {
    return [
      Suggestion<SlashItem, SlashItem>({
        editor: this.editor,
        char: '/',
        allow: ({ editor, state, range }) => {
          if (!editor.isEditable) return false
          const parent = state.doc.resolve(range.from).parent
          return parent.type.name !== 'codeBlock'
        },
        items: ({ editor, query }) => itemsFor(editor, query),
        command: ({ editor, range, props: item }: { editor: Editor; range: Range; props: SlashItem }) => {
          editor.chain().focus().deleteRange(range).run()
          item.run(editor)
        },
        render: () => {
          let renderer: ReactRenderer<unknown, MenuProps> | null = null
          let unmount: (() => void) | undefined
          let props: SuggestionProps<SlashItem, SlashItem> | null = null
          let selected = 0

          const update = () => {
            if (!renderer || !props) return
            const p = props
            renderer.updateProps({
              items: p.items,
              selected,
              onPick: (item: SlashItem) => p.command(item),
              onHover: (i: number) => {
                selected = i
                update()
              },
            })
          }

          return {
            onStart: (p) => {
              props = p
              selected = 0
              renderer = new ReactRenderer(SlashMenu, {
                editor: p.editor,
                props: { items: p.items, selected, onPick: (item: SlashItem) => p.command(item), onHover: () => {} },
              })
              const el = renderer.element as HTMLElement
              el.style.zIndex = '60'
              unmount = p.mount(el)
              update()
            },
            onUpdate: (p) => {
              props = p
              selected = 0
              update()
            },
            onKeyDown: ({ event, view }) => {
              const items = props?.items ?? []
              if (event.key === 'Escape') {
                exitSuggestion(view)
                return true
              }
              if (!items.length) return false
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                selected = (selected + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
                update()
                return true
              }
              if (event.key === 'Enter' || event.key === 'Tab') {
                props?.command(items[selected])
                return true
              }
              return false
            },
            onExit: () => {
              unmount?.()
              renderer?.destroy()
              renderer = null
              props = null
            },
          }
        },
      }),
    ]
  },
})
