export interface SyncConfig {
  owner: string
  repo: string
  token: string
  branch: string
}

const KEY = 'cove.sync'

export function loadConfig(): SyncConfig | null {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? (JSON.parse(raw) as SyncConfig) : null
  } catch {
    return null
  }
}

export function saveConfig(config: SyncConfig | null) {
  if (config) localStorage.setItem(KEY, JSON.stringify(config))
  else localStorage.removeItem(KEY)
}

export function encodeSetupCode(c: SyncConfig): string {
  const json = JSON.stringify({ o: c.owner, r: c.repo, t: c.token, b: c.branch })
  return btoa(json).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** Accepts a bare setup code or a full setup link. */
export function decodeSetupCode(input: string): SyncConfig | null {
  const code = input.trim().replace(/^.*#setup=/, '')
  try {
    const json = atob(code.replace(/-/g, '+').replace(/_/g, '/'))
    const d = JSON.parse(json) as { o?: string; r?: string; t?: string; b?: string }
    if (!d.o || !d.r || !d.t) return null
    return { owner: d.o, repo: d.r, token: d.t, branch: d.b || 'main' }
  } catch {
    return null
  }
}

export function setupLink(c: SyncConfig): string {
  return `${location.origin}${location.pathname}#setup=${encodeSetupCode(c)}`
}

export const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true

export const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent)
