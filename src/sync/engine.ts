import { liveQuery } from 'dexie'
import { useSyncExternalStore } from 'react'
import { db, type Attachment, type Folder, type Note } from '../db'
import { newId } from '../lib/id'
import { loadConfig, saveConfig, type SyncConfig } from './config'
import { flushRequests, remoteNoteChanges } from './events'
import {
  ATTACHMENTS_DIR,
  FOLDERS_PATH,
  INBOX_DIR,
  NOTES_DIR,
  attachmentPath,
  captureToNote,
  gitBlobSha,
  mergeFolders,
  notePath,
  parseAttachmentPath,
  parseFolders,
  parseNote,
  parseNotePath,
  serializeFolders,
  serializeNote,
  toSyncedFolder,
  utf8,
  type SyncedFolder,
} from './format'
import { GitHubError, GitHubRepo, StaleHeadError, type TreeChange } from './github'

export type SyncPhase = 'off' | 'idle' | 'syncing' | 'error' | 'offline'

export interface SyncStatus {
  phase: SyncPhase
  lastSyncedAt: number | null
  error: string | null
}

interface SyncMeta {
  repoKey: string
  headSha: string | null
  treeSha: string | null
  baseFolders: string
}

interface LocalFile {
  sha: string
  content?: string
  attachment?: Attachment
}

interface LocalSnapshot {
  files: Map<string, LocalFile>
  notes: Map<string, Note>
  folders: Folder[]
}

const PUSH_DELAY_MS = 2000
const POLL_MS = 5000
const RETRY_MS = 30_000
const FETCH_CONCURRENCY = 6
const LAST_SYNCED_KEY = 'cove.lastSynced'

const decoder = new TextDecoder()
const repoKey = (c: SyncConfig) => `${c.owner}/${c.repo}@${c.branch}`
const isSyncedPath = (p: string) => p === FOLDERS_PATH || p.startsWith(NOTES_DIR) || p.startsWith(ATTACHMENTS_DIR)

class SyncEngine {
  private status: SyncStatus = {
    phase: 'off',
    lastSyncedAt: Number(localStorage.getItem(LAST_SYNCED_KEY)) || null,
    error: null,
  }
  private listeners = new Set<() => void>()
  private running = false
  private rerun = false
  private timer: number | undefined
  private etag: string | null = null
  private teardown: (() => void) | null = null
  private noteShaCache = new Map<string, { content: string; sha: string }>()

  getStatus = () => this.status

  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }

  private set(patch: Partial<SyncStatus>) {
    this.status = { ...this.status, ...patch }
    for (const fn of this.listeners) fn()
  }

  start() {
    this.stop()
    if (!loadConfig()) {
      this.set({ phase: 'off', error: null })
      return
    }
    this.set({ phase: navigator.onLine ? 'idle' : 'offline', error: null })

    let first = true
    const sub = liveQuery(() =>
      Promise.all([db.notes.toArray(), db.folders.toArray(), db.attachments.toCollection().primaryKeys()]),
    ).subscribe({
      next: () => {
        if (first) first = false
        else this.schedule(PUSH_DELAY_MS)
      },
    })
    const onVisible = () => document.visibilityState === 'visible' && this.schedule(0)
    const onOnline = () => this.schedule(0)
    const onOffline = () => this.set({ phase: 'offline' })
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    const poll = window.setInterval(() => this.poll(), POLL_MS)

    this.teardown = () => {
      sub.unsubscribe()
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      window.clearInterval(poll)
    }
    this.schedule(0)
  }

  stop() {
    this.teardown?.()
    this.teardown = null
    window.clearTimeout(this.timer)
    this.etag = null
  }

  schedule(delay: number) {
    window.clearTimeout(this.timer)
    this.timer = window.setTimeout(() => this.syncNow(), delay)
  }

  private async poll() {
    const config = loadConfig()
    if (!config || this.running || document.visibilityState !== 'visible' || !navigator.onLine) return
    try {
      const head = await new GitHubRepo(config.owner, config.repo, config.token).getHead(config.branch, this.etag)
      if (head === 'unchanged') return
      const meta = await readMeta(config)
      if (head.empty || head.sha !== meta?.headSha) this.schedule(0)
      else this.etag = head.etag
    } catch {
      // Errors surface through the next full sync.
    }
  }

  async syncNow() {
    if (this.running) {
      this.rerun = true
      return
    }
    const config = loadConfig()
    if (!config) return
    if (!navigator.onLine) {
      this.set({ phase: 'offline' })
      return
    }
    window.clearTimeout(this.timer)
    this.running = true
    this.set({ phase: 'syncing' })
    try {
      for (let attempt = 0; ; attempt++) {
        try {
          await this.run(config)
          break
        } catch (e) {
          if (e instanceof StaleHeadError && attempt < 3) continue
          throw e
        }
      }
      const now = Date.now()
      localStorage.setItem(LAST_SYNCED_KEY, String(now))
      this.set({ phase: 'idle', lastSyncedAt: now, error: null })
    } catch (e) {
      const offline = e instanceof GitHubError && e.status === 0
      this.set({ phase: offline ? 'offline' : 'error', error: offline ? null : e instanceof Error ? e.message : String(e) })
      this.timer = window.setTimeout(() => this.syncNow(), RETRY_MS)
    } finally {
      this.running = false
      if (this.rerun) {
        this.rerun = false
        this.schedule(0)
      }
    }
  }

  private async run(config: SyncConfig) {
    flushRequests.emit()
    const gh = new GitHubRepo(config.owner, config.repo, config.token)

    let head = await gh.getHead(config.branch)
    if (head !== 'unchanged' && head.empty) {
      await gh.initialize(config.branch)
      head = await gh.getHead(config.branch)
    }
    if (head === 'unchanged' || head.empty) throw new Error('Could not set up the notes repository.')
    this.etag = head.etag

    const meta = await readMeta(config)
    const base = meta ? new Map((await db.syncBase.toArray()).map((e) => [e.path, e.sha])) : new Map<string, string>()

    let remote: Map<string, string>
    let treeSha: string
    if (meta && meta.headSha === head.sha && meta.treeSha) {
      remote = new Map(base)
      treeSha = meta.treeSha
    } else {
      const tree = await gh.getTree(head.sha)
      remote = tree.entries
      treeSha = tree.treeSha
    }
    const captures = [...remote].filter(([p]) => p.startsWith(INBOX_DIR) && /\.(md|txt)$/i.test(p))
    for (const p of [...remote.keys()]) if (!isSyncedPath(p)) remote.delete(p)

    const local = await this.snapshotLocal()

    // Decide, file by file, which side changed since the last sync.
    const pulls = new Set<string>()
    const conflicts = new Set<string>()
    const dropLocal: string[] = []
    for (const p of new Set([...remote.keys(), ...local.files.keys(), ...base.keys()])) {
      if (p === FOLDERS_PATH) continue
      const r = remote.get(p)
      const l = local.files.get(p)?.sha
      const b = base.get(p)
      if (r === l) continue
      if (r === undefined) {
        if (b !== undefined && l === b) dropLocal.push(p)
        continue
      }
      if (r === b) continue
      if (l === b || l === undefined) pulls.add(p)
      else conflicts.add(p)
    }
    const foldersDiffer = remote.has(FOLDERS_PATH) && remote.get(FOLDERS_PATH) !== local.files.get(FOLDERS_PATH)?.sha

    const toFetch = new Map<string, string>()
    for (const p of [...pulls, ...conflicts]) toFetch.set(p, remote.get(p)!)
    if (foldersDiffer) toFetch.set(FOLDERS_PATH, remote.get(FOLDERS_PATH)!)
    for (const [p, sha] of captures) toFetch.set(p, sha)
    const fetched = new Map<string, Uint8Array>()
    await forEachLimit([...toFetch], FETCH_CONCURRENCY, async ([p, sha]) => {
      fetched.set(p, await gh.getBlob(sha))
    })

    const putNotes: Note[] = []
    const removeNotes: string[] = []
    const putAttachments: Attachment[] = []
    const removeAttachments: string[] = []
    const changedNoteIds = new Set<string>()

    for (const p of [...pulls, ...conflicts]) {
      const bytes = fetched.get(p)!
      const noteId = parseNotePath(p)
      if (noteId) {
        const incoming = parseNote(noteId, decoder.decode(bytes))
        if (!incoming) continue
        const mine = local.notes.get(noteId)
        if (conflicts.has(p) && mine && mine.updatedAt !== mine.createdAt) {
          putNotes.push({ ...mine, id: newId(), title: `${mine.title.trim() || 'Untitled'} (conflict)`, pinned: false })
        }
        putNotes.push(incoming)
        changedNoteIds.add(noteId)
        continue
      }
      const att = parseAttachmentPath(p)
      if (att) {
        putAttachments.push({
          id: att.id,
          blob: new Blob([bytes as BlobPart], { type: att.type }),
          type: att.type,
          createdAt: Date.now(),
          sha: remote.get(p),
        })
      }
    }

    for (const p of dropLocal) {
      const noteId = parseNotePath(p)
      if (noteId) removeNotes.push(noteId)
      const att = parseAttachmentPath(p)
      if (att) removeAttachments.push(att.id)
    }

    for (const [p] of captures) {
      const { title, body } = captureToNote(decoder.decode(fetched.get(p)!))
      const now = Date.now()
      putNotes.push({
        id: newId(),
        folderId: null,
        title,
        body,
        pinned: false,
        status: 'active',
        trashedAt: null,
        createdAt: now,
        updatedAt: now,
      })
    }

    let mergedFolders: SyncedFolder[] | null = null
    if (foldersDiffer) {
      const remoteFolders = parseFolders(decoder.decode(fetched.get(FOLDERS_PATH)!))
      const baseFolders = parseFolders(meta?.baseFolders ?? '[]')
      mergedFolders = mergeFolders(baseFolders, local.folders.map(toSyncedFolder), remoteFolders)
    }

    // Notes edited after the snapshot keep their local version; the next sync sees both sides changed.
    const skipped = new Set<string>()
    await db.transaction('rw', [db.notes, db.folders, db.attachments], async () => {
      const touched = [...changedNoteIds, ...removeNotes]
      const current = new Map((await db.notes.bulkGet(touched)).filter((n): n is Note => !!n).map((n) => [n.id, n]))
      const unchanged = (id: string) => {
        const before = local.notes.get(id)
        const now = current.get(id)
        return (!before && !now) || (!!before && !!now && serializeNote(before) === serializeNote(now))
      }
      const notesToPut = putNotes.filter((n) => {
        if (!changedNoteIds.has(n.id) || unchanged(n.id)) return true
        skipped.add(notePath(n.id))
        return false
      })
      const notesToRemove = removeNotes.filter((id) => {
        if (unchanged(id)) return true
        skipped.add(notePath(id))
        return false
      })
      if (notesToPut.length) await db.notes.bulkPut(notesToPut)
      if (notesToRemove.length) await db.notes.bulkDelete(notesToRemove)
      if (putAttachments.length) await db.attachments.bulkPut(putAttachments)
      if (removeAttachments.length) await db.attachments.bulkDelete(removeAttachments)
      if (mergedFolders) {
        const existing = new Map((await db.folders.toArray()).map((f) => [f.id, f]))
        const keep = new Set(mergedFolders.map((f) => f.id))
        await db.folders.bulkDelete([...existing.keys()].filter((id) => !keep.has(id)))
        await db.folders.bulkPut(mergedFolders.map((f) => ({ ...f, collapsed: existing.get(f.id)?.collapsed ?? false })))
      }
    })
    const replaced = new Set([...changedNoteIds, ...removeNotes].filter((id) => !skipped.has(notePath(id))))
    if (replaced.size) remoteNoteChanges.emit(replaced)

    const after = await this.snapshotLocal()
    const changes: TreeChange[] = []
    for (const [p, f] of after.files) {
      if (skipped.has(p) || remote.get(p) === f.sha) continue
      if (f.content !== undefined) changes.push({ path: p, content: f.content })
      else changes.push({ path: p, blobSha: await gh.createBlob(new Uint8Array(await f.attachment!.blob.arrayBuffer())) })
    }
    for (const p of remote.keys()) if (!after.files.has(p) && !skipped.has(p)) changes.push({ path: p, delete: true })
    for (const [p] of captures) changes.push({ path: p, delete: true })

    let newHead = head.sha
    let newTree = treeSha
    if (changes.length) {
      const res = await gh.commit({
        branch: config.branch,
        parent: head.sha,
        baseTree: treeSha,
        changes,
        message: `Sync from ${deviceName()}: ${changes.length} ${changes.length === 1 ? 'change' : 'changes'}`,
      })
      newHead = res.commitSha
      newTree = res.treeSha
    }

    const nextBase = new Map([...after.files].map(([p, f]) => [p, f.sha]))
    for (const p of skipped) {
      const b = base.get(p)
      if (b === undefined) nextBase.delete(p)
      else nextBase.set(p, b)
    }
    await db.transaction('rw', db.syncBase, db.meta, async () => {
      await db.syncBase.clear()
      await db.syncBase.bulkPut([...nextBase].map(([path, sha]) => ({ path, sha })))
      const value: SyncMeta = {
        repoKey: repoKey(config),
        headSha: newHead,
        treeSha: newTree,
        baseFolders: after.files.get(FOLDERS_PATH)!.content!,
      }
      await db.meta.put({ key: 'sync', value })
    })
    if (skipped.size) this.rerun = true
  }

  private async snapshotLocal(): Promise<LocalSnapshot> {
    const [notes, folders, attachments] = await Promise.all([
      db.notes.toArray(),
      db.folders.toArray(),
      db.attachments.toArray(),
    ])
    const files = new Map<string, LocalFile>()
    for (const n of notes) {
      const content = serializeNote(n)
      let cached = this.noteShaCache.get(n.id)
      if (!cached || cached.content !== content) {
        cached = { content, sha: await gitBlobSha(utf8(content)) }
        this.noteShaCache.set(n.id, cached)
      }
      files.set(notePath(n.id), cached)
    }
    const foldersContent = serializeFolders(folders)
    files.set(FOLDERS_PATH, { content: foldersContent, sha: await gitBlobSha(utf8(foldersContent)) })
    for (const a of attachments) {
      let sha = a.sha
      if (!sha) {
        sha = await gitBlobSha(new Uint8Array(await a.blob.arrayBuffer()))
        await db.attachments.update(a.id, { sha })
      }
      files.set(attachmentPath(a.id, a.type), { sha, attachment: a })
    }
    return { files, notes: new Map(notes.map((n) => [n.id, n])), folders }
  }
}

async function readMeta(config: SyncConfig): Promise<SyncMeta | null> {
  const entry = await db.meta.get('sync')
  const meta = entry?.value as SyncMeta | undefined
  return meta && meta.repoKey === repoKey(config) ? meta : null
}

async function forEachLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  let next = 0
  const worker = async () => {
    while (next < items.length) await fn(items[next++])
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
}

function deviceName(): string {
  const ua = navigator.userAgent
  if (/iPhone/.test(ua)) return 'iPhone'
  if (/iPad/.test(ua)) return 'iPad'
  if (/Android/.test(ua)) return 'Android'
  if (/Windows/.test(ua)) return 'Windows'
  if (/Mac/.test(ua)) return 'Mac'
  return 'a device'
}

export const sync = new SyncEngine()

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(sync.subscribe, sync.getStatus)
}

export type ConnectResult = { ok: true } | { ok: false; error: string }

export async function connect(input: Omit<SyncConfig, 'branch'> & { branch?: string }): Promise<ConnectResult> {
  const owner = input.owner.trim().replace(/^@/, '')
  const repo = input.repo.trim()
  const token = input.token.trim()
  if (!owner || !repo || !token) return { ok: false, error: 'Fill in all three fields.' }
  try {
    const info = await new GitHubRepo(owner, repo, token).getRepo()
    if (!info.private) {
      return { ok: false, error: `${owner}/${repo} is public, so anyone could read your notes. Make it private on GitHub first.` }
    }
    await resetSyncState()
    saveConfig({ owner, repo, token, branch: input.branch || info.default_branch || 'main' })
    sync.start()
    return { ok: true }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

export async function disconnect() {
  sync.stop()
  saveConfig(null)
  await resetSyncState()
  localStorage.removeItem(LAST_SYNCED_KEY)
  sync.start()
}

async function resetSyncState() {
  await db.syncBase.clear()
  await db.meta.delete('sync')
}
