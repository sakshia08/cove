import { useEffect, useState } from 'react'
import { useSyncStatus, type SyncStatus } from '../sync/engine'
import { useStore } from '../store'

export function syncLabel(status: SyncStatus): string {
  switch (status.phase) {
    case 'off':
      return 'on this device'
    case 'offline':
      return 'offline · saved here'
    case 'error':
      return 'sync paused'
    case 'syncing':
    case 'idle':
      return status.lastSyncedAt ? `synced ${relative(status.lastSyncedAt)}` : 'syncing…'
  }
}

function relative(ts: number): string {
  const s = Math.round((Date.now() - ts) / 1000)
  if (s < 45) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.round(h / 24)}d ago`
}

export function SyncStatusButton() {
  const s = useStore()
  const status = useSyncStatus()
  const [, tick] = useState(0)
  useEffect(() => {
    const id = window.setInterval(() => tick((n) => n + 1), 30_000)
    return () => window.clearInterval(id)
  }, [])

  return (
    <button
      className="sync-status mono"
      onClick={() => s.setSyncPanelOpen(true)}
      title={status.error ?? (status.phase === 'off' ? 'Set up sync' : 'Sync settings')}
    >
      <span className={`sync-dot phase-${status.phase}`} />
      <span>{syncLabel(status)}</span>
    </button>
  )
}
