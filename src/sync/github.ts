const API = 'https://api.github.com'

export class GitHubError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** The branch moved while we were committing; sync again from the new head. */
export class StaleHeadError extends Error {}

export type TreeChange =
  | { path: string; content: string }
  | { path: string; blobSha: string }
  | { path: string; delete: true }

export type Head = { empty: true } | { empty: false; sha: string; etag: string | null }

export class GitHubRepo {
  readonly owner: string
  readonly repo: string
  private readonly token: string

  constructor(owner: string, repo: string, token: string) {
    this.owner = owner
    this.repo = repo
    this.token = token
  }

  private async request(method: string, path: string, body?: unknown, extraHeaders: Record<string, string> = {}) {
    let res: Response
    try {
      res = await fetch(`${API}/repos/${this.owner}/${this.repo}${path}`, {
        method,
        cache: 'no-store',
        headers: {
          Authorization: `Bearer ${this.token}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...extraHeaders,
        },
        body: body ? JSON.stringify(body) : undefined,
      })
    } catch {
      throw new GitHubError(0, 'Could not reach GitHub')
    }
    return res
  }

  private async json<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await this.request(method, path, body)
    if (!res.ok) throw await toError(res)
    return res.json() as Promise<T>
  }

  getRepo() {
    return this.json<{ private: boolean; default_branch: string; permissions?: { push?: boolean } }>('GET', '')
  }

  /** Cheap when nothing changed: GitHub answers a matching ETag with 304, which does not count against the rate limit. */
  async getHead(branch: string, etag?: string | null): Promise<Head | 'unchanged'> {
    const res = await this.request('GET', `/git/ref/heads/${branch}`, undefined, etag ? { 'If-None-Match': etag } : {})
    if (res.status === 304) return 'unchanged'
    if (res.status === 409 || res.status === 404) {
      // 409: the repository has no commits yet. 404: the branch does not exist yet.
      return { empty: true }
    }
    if (!res.ok) throw await toError(res)
    const data = (await res.json()) as { object: { sha: string } }
    return { empty: false, sha: data.object.sha, etag: res.headers.get('ETag') }
  }

  async initialize(branch: string) {
    const content = btoa('# cove-notes\n\nNotes synced by Cove. Edit them in the app.\n')
    await this.json('PUT', '/contents/README.md', { message: 'Set up Cove notes', content, branch })
  }

  async getTree(commitSha: string): Promise<{ treeSha: string; entries: Map<string, string> }> {
    const commit = await this.json<{ tree: { sha: string } }>('GET', `/git/commits/${commitSha}`)
    const tree = await this.json<{ tree: { path: string; type: string; sha: string }[] }>(
      'GET',
      `/git/trees/${commit.tree.sha}?recursive=1`,
    )
    const entries = new Map<string, string>()
    for (const e of tree.tree) if (e.type === 'blob') entries.set(e.path, e.sha)
    return { treeSha: commit.tree.sha, entries }
  }

  async getBlob(sha: string): Promise<Uint8Array> {
    const blob = await this.json<{ content: string; encoding: string }>('GET', `/git/blobs/${sha}`)
    return base64ToBytes(blob.content)
  }

  async createBlob(bytes: Uint8Array): Promise<string> {
    const res = await this.json<{ sha: string }>('POST', '/git/blobs', { content: bytesToBase64(bytes), encoding: 'base64' })
    return res.sha
  }

  async commit(opts: { branch: string; parent: string; baseTree: string; changes: TreeChange[]; message: string }) {
    const tree = await this.json<{ sha: string }>('POST', '/git/trees', {
      base_tree: opts.baseTree,
      tree: opts.changes.map((c) =>
        'delete' in c
          ? { path: c.path, mode: '100644', type: 'blob', sha: null }
          : 'content' in c
            ? { path: c.path, mode: '100644', type: 'blob', content: c.content }
            : { path: c.path, mode: '100644', type: 'blob', sha: c.blobSha },
      ),
    })
    const commit = await this.json<{ sha: string }>('POST', '/git/commits', {
      message: opts.message,
      tree: tree.sha,
      parents: [opts.parent],
    })
    const res = await this.request('PATCH', `/git/refs/heads/${opts.branch}`, { sha: commit.sha, force: false })
    if (res.status === 422 || res.status === 409) throw new StaleHeadError()
    if (!res.ok) throw await toError(res)
    return { commitSha: commit.sha, treeSha: tree.sha }
  }
}

async function toError(res: Response): Promise<GitHubError> {
  let message = `GitHub responded ${res.status}`
  try {
    const body = (await res.json()) as { message?: string }
    if (body.message) message = body.message
  } catch {
    // Non-JSON error bodies keep the generic message.
  }
  if (res.status === 401) message = 'GitHub rejected the access token. It may have expired.'
  if (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0') message = 'GitHub rate limit reached; retrying soon.'
  if (res.status === 404) message = 'Repository not found, or the token cannot access it.'
  return new GitHubError(res.status, message)
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64.replace(/\s/g, ''))
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}
