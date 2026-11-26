import { Check, Copy, Share } from 'lucide-react'
import { useEffect, useState } from 'react'
import { decodeSetupCode, encodeSetupCode, isIOS, isStandalone, type SyncConfig } from '../sync/config'
import { connect } from '../sync/engine'
import { useStore } from '../store'
import { Logo } from './Logo'

function takeSetupFromUrl(): SyncConfig | null {
  if (!location.hash.startsWith('#setup=')) return null
  const config = decodeSetupCode(location.hash)
  history.replaceState(null, '', location.pathname + location.search)
  return config
}

// Read once at load: the link must leave the address bar before anything else renders.
const setupFromUrl = takeSetupFromUrl()

/**
 * Handles links made by "Set up another device". In iOS Safari the link can't reach the
 * Home Screen app (it has separate storage), so we hand the code over through the clipboard.
 */
export function SetupHandoff() {
  const s = useStore()
  const config = setupFromUrl
  const [handoff, setHandoff] = useState(() => !!config && isIOS() && !isStandalone())
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { setSyncPanelOpen } = s

  useEffect(() => {
    if (!config || handoff) return
    connect(config).then((res) => {
      if (!res.ok) setError(res.error)
      setSyncPanelOpen(true)
    })
  }, [config, handoff, setSyncPanelOpen])

  if (error) {
    return (
      <div className="dialog-backdrop">
        <div className="dialog handoff">
          <p className="form-error">{error}</p>
          <button className="primary-btn" onClick={() => setError(null)}>
            OK
          </button>
        </div>
      </div>
    )
  }

  if (!config || !handoff) return null

  return (
    <div className="dialog-backdrop">
      <div className="dialog handoff">
        <Logo size="lg" />
        <h2>Almost there</h2>
        <ol className="handoff-steps">
          <li>
            <button
              className="primary-btn"
              onClick={async () => {
                await navigator.clipboard.writeText(encodeSetupCode(config))
                setCopied(true)
              }}
            >
              {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? 'Setup code copied' : 'Copy setup code'}
            </button>
          </li>
          <li>
            Tap <Share size={14} className="inline-icon" /> <b>Share</b>, then <b>Add to Home Screen</b>.
          </li>
          <li>
            Open Cove from your Home Screen, tap <b>on this device</b> at the bottom, and paste the code.
          </li>
        </ol>
        <button className="text-btn" onClick={() => setHandoff(false)}>
          Use Cove in Safari instead
        </button>
      </div>
    </div>
  )
}
