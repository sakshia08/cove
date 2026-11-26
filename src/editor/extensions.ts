import Image from '@tiptap/extension-image'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { TableKit } from '@tiptap/extension-table'
import { Placeholder } from '@tiptap/extensions'
import { Markdown } from '@tiptap/markdown'
import StarterKit from '@tiptap/starter-kit'
import type { EditorView } from '@tiptap/pm/view'
import { resolveImageSrc, saveImage } from '../lib/attachments'
import { SlashCommand } from './slash'

const CoveImage = Image.extend({
  addNodeView() {
    return ({ node }) => {
      const img = document.createElement('img')
      img.className = 'note-image'
      img.alt = node.attrs.alt ?? ''
      img.draggable = true
      resolveImageSrc(node.attrs.src).then((url) => {
        img.src = url
      })
      return { dom: img }
    }
  },
})

export function buildExtensions({ openLinksOnClick }: { openLinksOnClick: boolean }) {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      link: {
        openOnClick: openLinksOnClick,
        autolink: true,
        linkOnPaste: true,
        HTMLAttributes: { rel: 'noopener noreferrer', target: '_blank' },
      },
    }),
    TaskList,
    TaskItem.configure({ nested: true }),
    CoveImage,
    TableKit.configure({ table: { resizable: false } }),
    SlashCommand,
    Placeholder.configure({ placeholder: 'Start writing, or type / for blocks…' }),
    Markdown,
  ]
}

function imageFiles(list: FileList | null | undefined): File[] {
  return Array.from(list ?? []).filter((f) => f.type.startsWith('image/'))
}

export async function insertImages(view: EditorView, files: File[], pos?: number) {
  for (const file of files) {
    const src = await saveImage(file)
    const node = view.state.schema.nodes.image.create({ src, alt: file.name.replace(/\.[^.]+$/, '') })
    const tr =
      pos === undefined ? view.state.tr.replaceSelectionWith(node) : view.state.tr.insert(Math.min(pos, view.state.doc.content.size), node)
    view.dispatch(tr.scrollIntoView())
  }
}

export const editorProps = {
  handlePaste(view: EditorView, event: ClipboardEvent) {
    const files = imageFiles(event.clipboardData?.files)
    if (!files.length) return false
    event.preventDefault()
    insertImages(view, files)
    return true
  },
  handleDrop(view: EditorView, event: DragEvent, _slice: unknown, moved: boolean) {
    if (moved) return false
    const files = imageFiles(event.dataTransfer?.files)
    if (!files.length) return false
    event.preventDefault()
    const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos
    insertImages(view, files, pos)
    return true
  },
  handleClick(_view: EditorView, _pos: number, event: MouseEvent) {
    const link = (event.target as HTMLElement).closest('a')
    if (link && (event.metaKey || event.ctrlKey)) {
      window.open(link.href, '_blank', 'noopener')
      return true
    }
    return false
  },
}
