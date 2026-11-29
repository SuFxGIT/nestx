// The one inline feedback line, under the top bar on every page. Toasts are
// deliberately not used: messages sit in the page flow, are announced through
// aria-live, and errors stay until the next message or a dismiss. The stale
// data note shares the strip so a dead server is never silent.
import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { clearStatus, formatAgo, useStore } from '@/lib/store'

function StaleNote() {
  const failed = useStore((s) => s.dataFailed)
  const at = useStore((s) => s.dataAt)
  // re-render once a minute so "3m ago" keeps counting
  const [, tick] = useState(0)
  useEffect(() => {
    if (!failed) return
    const t = setInterval(() => tick((n) => n + 1), 30000)
    return () => clearInterval(t)
  }, [failed])
  if (!failed) return null
  return (
    <p className="nx-status stale">
      <span className="egg" aria-hidden />
      {at ? `Data from ${formatAgo(at)}, server unreachable` : "Can't reach the NestX server, retrying"}
    </p>
  )
}

export function StatusStrip() {
  const status = useStore((s) => s.status)
  return (
    <div className="nx-status-strip" role="status" aria-live="polite">
      <StaleNote />
      {status ? (
        <p key={status.id} className={'nx-status ' + status.tone}>
          <span className="egg" aria-hidden />
          <span className="nx-status-msg">{status.message}</span>
          <button type="button" className="nx-status-x" aria-label="Dismiss" title="Dismiss" onClick={clearStatus}><X /></button>
        </p>
      ) : null}
    </div>
  )
}

// Before the first config arrives nothing renders and nothing can save.
export function BootState() {
  const failed = useStore((s) => s.bootFailed)
  if (!failed) return null
  return (
    <main className="nx-boot" role="status" aria-live="polite">
      <p className="nx-boot-msg">Can't reach the NestX server, retrying</p>
      <p className="nx-boot-hint">Check that the NestX container is running, this page loads on its own once it answers</p>
    </main>
  )
}
