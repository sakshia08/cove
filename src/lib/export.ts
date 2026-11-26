import { strToU8, zipSync, type Zippable } from 'fflate'
import { db, type Folder } from '../db'
import { ATTACHMENT_SCHEME } from './attachments'

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
}

/** Downloads every non-deleted note as Markdown files mirroring the folder tree. */
export async function exportAllAsZip() {
  const [folders, notes, attachments] = await Promise.all([
    db.folders.toArray(),
    db.notes.where('status').notEqual('trashed').toArray(),
    db.attachments.toArray(),
  ])

  const files: Zippable = {}
  const attachmentPaths = new Map<string, string>()
  for (const a of attachments) {
    const path = `attachments/${a.id}.${EXTENSIONS[a.type] ?? 'bin'}`
    attachmentPaths.set(a.id, path)
    files[path] = new Uint8Array(await a.blob.arrayBuffer())
  }

  const byId = new Map(folders.map((f) => [f.id, f]))
  const used = new Set<string>()
  for (const note of notes) {
    const dir = note.status === 'archived' ? ['Archive'] : note.folderId ? folderPath(byId, note.folderId) : ['Inbox']
    const depth = dir.length
    const body = note.body.replace(/cove-img:([\w-]+)/g, (_, id: string) => {
      const p = attachmentPaths.get(id)
      return p ? '../'.repeat(depth) + p : `${ATTACHMENT_SCHEME}${id}`
    })
    const title = note.title.trim() || 'Untitled'
    let path = [...dir.map(safeName), safeName(title)].join('/')
    for (let i = 2; used.has(path + '.md'); i++) path = [...dir.map(safeName), `${safeName(title)} ${i}`].join('/')
    used.add(path + '.md')
    files[path + '.md'] = strToU8(`# ${title}\n\n${body}`)
  }

  const zip = zipSync(files)
  const url = URL.createObjectURL(new Blob([zip as BlobPart], { type: 'application/zip' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `cove-export-${new Date().toISOString().slice(0, 10)}.zip`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

function folderPath(byId: Map<string, Folder>, id: string): string[] {
  const parts: string[] = []
  for (let f = byId.get(id); f; f = f.parentId ? byId.get(f.parentId) : undefined) parts.unshift(f.name)
  return parts.length ? parts : ['Inbox']
}

function safeName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '-').slice(0, 80).trim() || 'Untitled'
}
