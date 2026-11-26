import { Check, ClipboardPaste, Copy, ExternalLink, RefreshCw, X } from 'lucide-react'
import QRCode from 'qrcode'
import { useEffect, useState, type ReactNode } from 'react'
import { decodeSetupCode, encodeSetupCode, loadConfig, setupLink } from '../sync/config'
import { connect, disconnect, sync, useSyncStatus } from '../sync/engine'
import { useStore } from '../store'
import { syncLabel } from './SyncStatus'

const DEFAULT_REPO = 'cove-notes'

export function SyncPanel() {
  const s = useStore()
  const status = useSyncStatus()
  const config = loadConfig()
  if (!s.syncPanelOpen) return null
  const close = () => s.setSyncPanelOpen(false)

  return (
    <div className="dialog-backdrop" onPointerDown={close}>
      <div
        className="dialog"
        role="dialog"
        aria-label="Sync"
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === 'Escape' && close()}
      >
        <header className="dialog-header">
          <h2>Sync</h2>
          <button className="icon-btn" onClick={close} aria-label="Close">
            <X size={16} />
          </button>
        </header>
        <div className="dialog-body">
          {config && status.phase !== 'off' ? (
            <Connected owner={config.owner} repo={config.repo} />
          ) : (
            <ConnectForm />
          )}
        </div>
      </div>
    </div>
  )
}

function ConnectForm() {
  const [owner, setOwner] = useState('')
  const [repo, setRepo] = useState(DEFAULT_REPO)
  const [token, setToken] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = async (input: Parameters<typeof connect>[0]) => {
    setBusy(true)
    setError(null)
    const res = await connect(input)
    setBusy(false)
    if (!res.ok) setError(res.error)
  }

  const applyCode = (value: string) => {
    const decoded = decodeSetupCode(value)
    if (!decoded) setError('That setup code is not valid. Copy it again from your other device.')
    else run(decoded)
  }

  return (
    <>
      <p className="dialog-lead">
        Sync keeps your notes in a private GitHub repository, so every device you connect sees the same notes. Everything
        still works offline; changes sync when you're back online.
      </p>

      <details className="steps">
        <summary>First time? Set up GitHub (about 3 minutes)</summary>
        <ol>
          <li>
            <a href={`https://github.com/new?name=${DEFAULT_REPO}&visibility=private`} target="_blank" rel="noreferrer">
              Create a private repository <ExternalLink size={12} />
            </a>{' '}
            named <code>{DEFAULT_REPO}</code>. Leave every other option as it is.
          </li>
          <li>
            <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">
              Create a fine-grained access token <ExternalLink size={12} />
            </a>
            :
            <ul>
              <li>Name it <code>cove</code> and pick an expiration (Cove tells you when it stops working).</li>
              <li>
                Under <b>Repository access</b>, choose <b>Only select repositories</b> and pick <code>{DEFAULT_REPO}</code>.
              </li>
              <li>
                Under <b>Permissions</b>, add <b>Contents</b> and set it to <b>Read and write</b>.
              </li>
              <li>Generate the token and copy it.</li>
            </ul>
          </li>
          <li>Fill in the form below.</li>
        </ol>
      </details>

      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          run({ owner, repo, token })
        }}
      >
        <label>
          <span className="mono">github username</span>
          <input value={owner} onChange={(e) => setOwner(e.target.value)} autoCapitalize="off" autoCorrect="off" spellCheck={false} />
        </label>
        <label>
          <span className="mono">repository</span>
          <input value={repo} onChange={(e) => setRepo(e.target.value)} autoCapitalize="off" autoCorrect="off" spellCheck={false} />
        </label>
        <label>
          <span className="mono">access token</span>
          <input
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="github_pat_…"
            autoComplete="off"
          />
        </label>
        {error && <p className="form-error">{error}</p>}
        <button className="primary-btn" disabled={busy}>
          {busy ? 'Connecting…' : 'Connect'}
        </button>
      </form>

      <div className="or mono">or, if another device is already connected</div>
      <div className="code-row">
        <input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="paste setup code"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
        />
        {'clipboard' in navigator && 'readText' in navigator.clipboard && (
          <button
            className="icon-btn"
            title="Paste"
            onClick={async () => {
              try {
                const text = await navigator.clipboard.readText()
                setCode(text)
                applyCode(text)
              } catch {
                setError('Could not read the clipboard. Paste into the field instead.')
              }
            }}
          >
            <ClipboardPaste size={16} />
          </button>
        )}
        <button className="text-btn" disabled={!code.trim() || busy} onClick={() => applyCode(code)}>
          Use code
        </button>
      </div>
    </>
  )
}

function Connected({ owner, repo }: { owner: string; repo: string }) {
  const status = useSyncStatus()
  const [showSetup, setShowSetup] = useState(false)
  const [showCapture, setShowCapture] = useState(false)

  return (
    <>
      <div className="sync-summary">
        <span className={`sync-dot phase-${status.phase}`} />
        <div>
          <div>
            Synced with{' '}
            <a href={`https://github.com/${owner}/${repo}`} target="_blank" rel="noreferrer">
              {owner}/{repo}
            </a>
          </div>
          <div className="mono muted">{syncLabel(status)}</div>
        </div>
        <button className="text-btn" onClick={() => sync.syncNow()} disabled={status.phase === 'syncing'}>
          <RefreshCw size={14} className={status.phase === 'syncing' ? 'spin' : ''} /> Sync now
        </button>
      </div>
      {status.error && <p className="form-error">{status.error}</p>}

      <Section title="Set up another device" open={showSetup} onToggle={() => setShowSetup((v) => !v)}>
        <SetupCode />
      </Section>

      <Section title="iPhone quick capture" open={showCapture} onToggle={() => setShowCapture((v) => !v)}>
        <CaptureGuide />
      </Section>

      <button
        className="text-btn danger disconnect"
        onClick={() => {
          if (confirm('Stop syncing on this device? Your notes stay here and on GitHub.')) disconnect()
        }}
      >
        Disconnect this device
      </button>
    </>
  )
}

function Section(props: { title: string; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <section className="panel-section">
      <button className="panel-section-toggle" onClick={props.onToggle} aria-expanded={props.open}>
        <span>{props.title}</span>
        <span className="mono muted">{props.open ? 'hide' : 'show'}</span>
      </button>
      {props.open && <div className="panel-section-body">{props.children}</div>}
    </section>
  )
}

function SetupCode() {
  const config = loadConfig()!
  const link = setupLink(config)
  const [qr, setQr] = useState<string | null>(null)

  useEffect(() => {
    QRCode.toDataURL(link, { margin: 1, width: 220, color: { dark: '#0B0D10', light: '#FFFFFF' } }).then(setQr)
  }, [link])

  return (
    <>
      <p className="muted">
        On your iPhone, scan this with the Camera app. It opens Cove in Safari and walks you through the rest. On another
        computer, open the link or paste the code into this Sync screen.
      </p>
      <div className="qr-row">
        {qr && <img className="qr" src={qr} alt="Setup QR code" width={180} height={180} />}
        <div className="qr-actions">
          <CopyButton text={link} label="Copy setup link" />
          <CopyButton text={encodeSetupCode(config)} label="Copy setup code" />
          <p className="warn">The code contains your access token. Only use it on your own devices.</p>
        </div>
      </div>
    </>
  )
}

function CaptureGuide() {
  const config = loadConfig()!
  const url = `https://api.github.com/repos/${config.owner}/${config.repo}/contents/inbox/`
  return (
    <>
      <p className="muted">
        Make an iOS Shortcut that sends text or links from the share sheet straight into your Cove Inbox, even when Cove
        is closed. It arrives the next time Cove syncs.
      </p>
      <ol className="capture-steps">
        <li>
          Open the <b>Shortcuts</b> app, tap <b>+</b>, and name the shortcut <b>Send to Cove</b>.
        </li>
        <li>
          Tap the <b>ⓘ</b> button, turn on <b>Show in Share Sheet</b>. Set it to receive <b>Text</b> and <b>URLs</b>, and
          set <b>If there's no input</b> to <b>Ask For Text</b>.
        </li>
        <li>
          Add <b>Base64 Encode</b>. Its input is <i>Shortcut Input</i>. Tap the arrow and set <b>Line Breaks</b> to{' '}
          <b>None</b>.
        </li>
        <li>
          Add <b>Format Date</b> for <i>Current Date</i> with a custom format of <code>yyyy-MM-dd-HHmmss</code>.
        </li>
        <li>
          Add <b>Get Contents of URL</b>. For the URL, paste this and then insert <i>Formatted Date</i> and{' '}
          <code>.md</code> at the end:
          <CopyField value={url} />
        </li>
        <li>
          In the same action, set <b>Method</b> to <b>PUT</b>. Add a header named <code>Authorization</code> with this
          value:
          <CopyField value={`Bearer ${config.token}`} secret />
        </li>
        <li>
          Set <b>Request Body</b> to <b>JSON</b> with two text fields: <code>message</code> set to <code>capture</code>,
          and <code>content</code> set to <i>Base64 Encoded</i>.
        </li>
        <li>
          Optionally add <b>Show Notification</b> with "Sent to Cove". You can also add the shortcut to your Home Screen
          or Back Tap for one-tap capture.
        </li>
      </ol>
    </>
  )
}

function CopyField({ value, secret }: { value: string; secret?: boolean }) {
  return (
    <div className="copy-field">
      <code>{secret ? value.replace(/(Bearer \S{8})\S+/, '$1••••••••') : value}</code>
      <CopyButton text={value} label="Copy" />
    </div>
  )
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      className="text-btn"
      onClick={async () => {
        await navigator.clipboard.writeText(text)
        setCopied(true)
        setTimeout(() => setCopied(false), 1500)
      }}
    >
      {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : label}
    </button>
  )
}
