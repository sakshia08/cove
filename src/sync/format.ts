import type { Folder, Note, NoteStatus, SortMode } from '../db'

export const FOLDERS_PATH = 'folders.json'
export const NOTES_DIR = 'notes/'
export const ATTACHMENTS_DIR = 'attachments/'
export const INBOX_DIR = 'inbox/'

export const notePath = (id: string) => `${NOTES_DIR}${id}.md`

const EXT_BY_TYPE: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/heic': 'heic',
}
const TYPE_BY_EXT = Object.fromEntries(Object.entries(EXT_BY_TYPE).map(([t, e]) => [e, t]))

export const attachmentPath = (id: string, type: string) => `${ATTACHMENTS_DIR}${id}.${EXT_BY_TYPE[type] ?? 'bin'}`

export function parseAttachmentPath(path: string): { id: string; type: string } | null {
  const m = path.match(/^attachments\/([\w-]+)\.(\w+)$/)
  if (!m) return null
  return { id: m[1], type: TYPE_BY_EXT[m[2]] ?? 'application/octet-stream' }
}

export function parseNotePath(path: string): string | null {
  return path.match(/^notes\/([\w-]+)\.md$/)?.[1] ?? null
}

// ---------- notes ----------

export function serializeNote(n: Note): string {
  const lines = [
    '---',
    `id: ${n.id}`,
    `title: ${JSON.stringify(n.title)}`,
    `folder: ${n.folderId ?? ''}`,
    `status: ${n.status}`,
    `pinned: ${n.pinned}`,
    `created: ${new Date(n.createdAt).toISOString()}`,
    `updated: ${new Date(n.updatedAt).toISOString()}`,
    `trashed: ${n.trashedAt ? new Date(n.trashedAt).toISOString() : ''}`,
    ...(n.order !== undefined ? [`order: ${n.order}`] : []),
    '---',
    '',
  ]
  return lines.join('\n') + n.body
}

const STATUSES: NoteStatus[] = ['active', 'archived', 'trashed']

export function parseNote(id: string, text: string): Note | null {
  const m = text.match(/^---\n([\s\S]*?)\n---\n\n?([\s\S]*)$/)
  if (!m) return null
  const fields = new Map<string, string>()
  for (const line of m[1].split('\n')) {
    const i = line.indexOf(':')
    if (i > 0) fields.set(line.slice(0, i).trim(), line.slice(i + 1).trim())
  }
  const date = (key: string) => {
    const t = Date.parse(fields.get(key) ?? '')
    return Number.isNaN(t) ? null : t
  }
  let title = fields.get('title') ?? ''
  try {
    title = JSON.parse(title)
  } catch {
    // Hand-edited files may hold an unquoted title.
  }
  const status = fields.get('status') as NoteStatus
  const created = date('created') ?? Date.now()
  const order = Number.parseFloat(fields.get('order') ?? '')
  return {
    id,
    title: String(title),
    folderId: fields.get('folder') || null,
    status: STATUSES.includes(status) ? status : 'active',
    pinned: fields.get('pinned') === 'true',
    ...(Number.isFinite(order) ? { order } : {}),
    createdAt: created,
    updatedAt: date('updated') ?? created,
    trashedAt: date('trashed'),
    body: m[2],
  }
}

// ---------- folders ----------

export type SyncedFolder = Pick<Folder, 'id' | 'name' | 'parentId' | 'sort' | 'createdAt' | 'updatedAt'>

export function toSyncedFolder(f: Folder): SyncedFolder {
  return { id: f.id, name: f.name, parentId: f.parentId, sort: f.sort, createdAt: f.createdAt, updatedAt: f.updatedAt }
}

export function serializeFolders(folders: Folder[] | SyncedFolder[]): string {
  const list = folders.map((f) => toSyncedFolder(f as Folder)).sort((a, b) => a.id.localeCompare(b.id))
  return JSON.stringify(list, null, 2) + '\n'
}

const SORTS: SortMode[] = ['edited', 'created', 'title', 'manual']

export function parseFolders(text: string): SyncedFolder[] {
  try {
    const raw = JSON.parse(text)
    if (!Array.isArray(raw)) return []
    return raw
      .filter((f) => f && typeof f.id === 'string')
      .map((f) => ({
        id: f.id,
        name: String(f.name ?? 'Untitled folder'),
        parentId: typeof f.parentId === 'string' ? f.parentId : null,
        sort: SORTS.includes(f.sort) ? f.sort : 'edited',
        createdAt: Number(f.createdAt) || 0,
        updatedAt: Number(f.updatedAt) || 0,
      }))
  } catch {
    return []
  }
}

/** Three-way merge of the folder list by id. */
export function mergeFolders(base: SyncedFolder[], local: SyncedFolder[], remote: SyncedFolder[]): SyncedFolder[] {
  const key = (f?: SyncedFolder) => (f ? JSON.stringify(f) : '')
  const b = new Map(base.map((f) => [f.id, f]))
  const l = new Map(local.map((f) => [f.id, f]))
  const r = new Map(remote.map((f) => [f.id, f]))
  const out: SyncedFolder[] = []
  for (const id of new Set([...l.keys(), ...r.keys()])) {
    const lf = l.get(id)
    const rf = r.get(id)
    const bf = b.get(id)
    if (lf && rf) {
      if (key(lf) === key(rf) || key(rf) === key(bf)) out.push(lf)
      else if (key(lf) === key(bf)) out.push(rf)
      else out.push(lf.updatedAt >= rf.updatedAt ? lf : rf)
    } else if (lf) {
      // Missing remotely: deleted there unless it is new here or was changed here since.
      if (!bf || key(lf) !== key(bf)) out.push(lf)
    } else if (rf) {
      if (!bf || key(rf) !== key(bf)) out.push(rf)
    }
  }
  return repairTree(out)
}

/** Points folders with a missing parent, or caught in a parent cycle, at the root. */
function repairTree(folders: SyncedFolder[]): SyncedFolder[] {
  const byId = new Map(folders.map((f) => [f.id, f]))
  return folders.map((f) => {
    const seen = new Set([f.id])
    for (let p = f.parentId; p; p = byId.get(p)?.parentId ?? null) {
      if (!byId.has(p) || seen.has(p)) return { ...f, parentId: null }
      seen.add(p)
    }
    return f
  })
}

// ---------- captures ----------

export function captureToNote(text: string): Pick<Note, 'title' | 'body'> {
  const trimmed = text.replace(/\r\n/g, '\n').trim()
  const [first = '', ...rest] = trimmed.split('\n')
  const title = first.replace(/^#+\s*/, '').trim().slice(0, 120)
  return { title, body: rest.join('\n').trim() }
}

// ---------- git hashing ----------

const encoder = new TextEncoder()

export const utf8 = (s: string) => encoder.encode(s)

/** The SHA-1 git uses for a blob, so local content can be compared with tree entries directly. */
export async function gitBlobSha(bytes: Uint8Array): Promise<string> {
  const header = encoder.encode(`blob ${bytes.length}\0`)
  const buf = new Uint8Array(header.length + bytes.length)
  buf.set(header)
  buf.set(bytes, header.length)
  const digest = await crypto.subtle.digest('SHA-1', buf)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}
