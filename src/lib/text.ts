export function stripMarkdown(md: string): string {
  return md
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^[ \t]*\|?([ \t]*:?-{3,}:?[ \t]*\|?)+[ \t]*$/gm, '')
    .replace(/^[ \t]*(```.*|-{3,}|\*{3,})[ \t]*$/gm, '')
    .replace(/[ \t]*\|[ \t]*/g, ' ')
    .replace(/^\s*[-*+]\s+\[[ xX]\]\s+/gm, '')
    .replace(/^\s*(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
    .replace(/[*_~`]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function preview(md: string, max = 120): string {
  const text = stripMarkdown(md)
  return text.length > max ? text.slice(0, max) + '…' : text
}

export function wordCount(md: string): number {
  const text = stripMarkdown(md)
  return text ? text.split(' ').length : 0
}

export function hasOpenTodos(md: string): boolean {
  return /^\s*[-*+]\s+\[ \]/m.test(md)
}

const DAY = 86_400_000

export function formatListDate(ts: number): string {
  const d = new Date(ts)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) return formatTime(d)
  if (now.getTime() - ts < 6 * DAY && d < now) {
    return d.toLocaleDateString('en-GB', { weekday: 'short' }).toLowerCase()
  }
  const sameYear = d.getFullYear() === now.getFullYear()
  return d
    .toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: sameYear ? undefined : '2-digit' })
    .toLowerCase()
}

export function formatEdited(ts: number): string {
  const d = new Date(ts)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) return `edited ${formatTime(d)}`
  const yesterday = new Date(now.getTime() - DAY)
  if (d.toDateString() === yesterday.toDateString()) return `edited yesterday ${formatTime(d)}`
  return `edited ${formatListDate(ts)}`
}

function formatTime(d: Date): string {
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).toLowerCase()
}

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
export const modKey = isMac ? '⌘' : 'ctrl+'
