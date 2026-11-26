import { strFromU8, unzipSync } from 'fflate'
import { db, type Folder, type Note } from '../db'
import { saveImage } from './attachments'
import { newId } from './id'

type ImportFile = { path: string; data: Uint8Array; modified: number }

export type ImportResult = { notes: number; folders: number; images: number; topFolderIds: Set<string | null> }

const NOTE_EXT = /\.(md|markdown|txt)$/i
const IMAGE_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  heic: 'image/heic',
}

/** Lets the user pick files (or a whole folder), then imports them. Resolves to null if nothing was picked. */
export function pickAndImport({ folder = false } = {}): Promise<ImportResult | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = true
    if (folder) input.webkitdirectory = true
    else input.accept = '.md,.markdown,.txt,.zip,text/markdown,text/plain,application/zip'
    input.onchange = () => {
      const files = Array.from(input.files ?? [])
      if (!files.length) return resolve(null)
      readFiles(files).then(importFiles).then(resolve, reject)
    }
    input.oncancel = () => resolve(null)
    input.click()
  })
}

async function readFiles(files: File[]): Promise<ImportFile[]> {
  const out: ImportFile[] = []
  for (const file of files) {
    const data = new Uint8Array(await file.arrayBuffer())
    if (/\.zip$/i.test(file.name)) {
      for (const [path, bytes] of Object.entries(unzipSync(data))) {
        if (!path.endsWith('/')) out.push({ path, data: bytes, modified: file.lastModified })
      }
    } else {
      out.push({ path: file.webkitRelativePath || file.name, data, modified: file.lastModified })
    }
  }
  return out.filter((f) => !f.path.split('/').some((seg) => seg.startsWith('.') || seg === '__MACOSX'))
}

export async function importFiles(files: ImportFile[]): Promise<ImportResult> {
  const images = new Map<string, ImportFile>()
  const imagesByName = new Map<string, ImportFile>()
  for (const f of files) {
    if (!IMAGE_TYPES[extension(f.path)]) continue
    images.set(f.path.toLowerCase(), f)
    imagesByName.set(basename(f.path).toLowerCase(), f)
  }

  const folders = await db.folders.toArray()
  const result: ImportResult = { notes: 0, folders: 0, images: 0, topFolderIds: new Set() }
  const savedImages = new Map<ImportFile, string>()

  const ensureFolder = async (segments: string[]): Promise<string | null> => {
    let parentId: string | null = null
    for (const name of segments) {
      const existing = folders.find((f) => f.parentId === parentId && f.name.toLowerCase() === name.toLowerCase())
      if (existing) {
        parentId = existing.id
        continue
      }
      const now = Date.now()
      const folder: Folder = { id: newId(), name, parentId, sort: 'edited', collapsed: true, createdAt: now, updatedAt: now }
      await db.folders.add(folder)
      folders.push(folder)
      result.folders++
      parentId = folder.id
    }
    return parentId
  }

  const imageSrc = async (file: ImportFile | undefined): Promise<string | null> => {
    if (!file) return null
    let src = savedImages.get(file)
    if (!src) {
      src = await saveImage(new Blob([file.data as BlobPart], { type: IMAGE_TYPES[extension(file.path)] }))
      savedImages.set(file, src)
      result.images++
    }
    return src
  }

  const notes: Note[] = []
  for (const file of files.filter((f) => NOTE_EXT.test(f.path)).sort((a, b) => a.path.localeCompare(b.path))) {
    const dirs = file.path.split('/').slice(0, -1)
    let archived = false
    if (dirs[0] === 'Archive') {
      archived = true
      dirs.shift()
    } else if (dirs[0] === 'Inbox' && dirs.length === 1) {
      dirs.shift()
    }
    const folderId = await ensureFolder(dirs)
    result.topFolderIds.add(dirs.length ? folders.find((f) => f.parentId === null && f.name.toLowerCase() === dirs[0].toLowerCase())!.id : null)

    const parsed = splitFrontmatter(strFromU8(file.data).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'))
    let body = parsed.body
    let title = parsed.fields.get('title') ?? ''
    const heading = body.match(/^\s*# (.+)\n*/)
    if (!title && heading) {
      title = heading[1].trim()
      body = body.slice(heading[0].length)
    }
    title ||= basename(file.path).replace(NOTE_EXT, '')

    if (!/\.txt$/i.test(file.path)) body = await rewriteMarkdown(body, file.path, images, imagesByName, imageSrc)

    const created = dateField(parsed.fields, 'created') ?? file.modified
    const updated = dateField(parsed.fields, 'updated') ?? Math.max(created, file.modified)
    notes.push({
      id: newId(),
      folderId,
      title,
      body: body.trimEnd(),
      pinned: false,
      status: archived ? 'archived' : 'active',
      trashedAt: null,
      createdAt: created,
      updatedAt: updated,
    })
  }

  await db.notes.bulkAdd(notes)
  result.notes = notes.length
  return result
}

async function rewriteMarkdown(
  body: string,
  notePath: string,
  images: Map<string, ImportFile>,
  imagesByName: Map<string, ImportFile>,
  imageSrc: (f: ImportFile | undefined) => Promise<string | null>,
): Promise<string> {
  const dir = notePath.split('/').slice(0, -1)
  const replacements = new Map<string, string>()

  for (const m of body.matchAll(/!\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]/g)) {
    const src = await imageSrc(imagesByName.get(basename(m[1].trim()).toLowerCase()))
    if (src) replacements.set(m[0], `![](${src})`)
  }
  for (const m of body.matchAll(/!\[([^\]]*)\]\(<?([^)>\s]+)>?(?:\s+"[^"]*")?\)/g)) {
    const target = m[2]
    if (/^[a-z][\w+.-]*:/i.test(target)) continue
    const path = resolvePath(dir, safeDecode(target)).toLowerCase()
    const src = await imageSrc(images.get(path) ?? imagesByName.get(basename(path)))
    if (src) replacements.set(m[0], `![${m[1]}](${src})`)
  }

  let out = body
  for (const [from, to] of replacements) out = out.split(from).join(to)
  return out.replace(/(?<!!)\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target: string, alias?: string) => (alias ?? target.split('#')[0]).trim())
}

function splitFrontmatter(text: string): { fields: Map<string, string>; body: string } {
  const fields = new Map<string, string>()
  const m = text.match(/^---\n([\s\S]*?)\n---\n?/)
  if (!m) return { fields, body: text }
  for (const line of m[1].split('\n')) {
    const i = line.indexOf(':')
    if (i <= 0) continue
    let value = line.slice(i + 1).trim()
    if (/^".*"$/.test(value)) {
      try {
        value = JSON.parse(value)
      } catch {
        value = value.slice(1, -1)
      }
    } else if (/^'.*'$/.test(value)) value = value.slice(1, -1)
    fields.set(line.slice(0, i).trim().toLowerCase(), value)
  }
  return { fields, body: text.slice(m[0].length) }
}

function dateField(fields: Map<string, string>, key: string): number | null {
  const t = Date.parse(fields.get(key) ?? '')
  return Number.isNaN(t) ? null : t
}

function resolvePath(dir: string[], relative: string): string {
  const parts = relative.startsWith('/') ? [] : [...dir]
  for (const seg of relative.split('/')) {
    if (seg === '..') parts.pop()
    else if (seg && seg !== '.') parts.push(seg)
  }
  return parts.join('/')
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

const basename = (path: string) => path.split('/').pop() ?? path
const extension = (path: string) => path.split('.').pop()?.toLowerCase() ?? ''
