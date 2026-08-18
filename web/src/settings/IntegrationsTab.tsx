import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Copy, Eye, EyeOff } from 'lucide-react'
import { testConnection } from '@/lib/api'
import { notify, SERVICES } from '@/lib/store'
import type { Draft } from './SettingsPage'

function normalizeUrlValue(service: any, raw: string): string {
  let value = (raw || '').trim()
  if (!value) return ''
  if (!/^https?:\/\//i.test(value)) value = 'http://' + value
  try {
    const url = new URL(value)
    if (!url.port && service.port && url.protocol === 'http:') url.port = String(service.port)
    return url.href.replace(/\/+$/, '')
  } catch {
    return raw.trim()
  }
}

type TestResult = { kind: 'ok' | 'err' | 'testing'; message: string; version?: string | null }

export function IntegrationsTab({ draft, setDraft, markDirty }: { draft: Draft; setDraft: (d: Draft) => void; markDirty: () => void }) {
  const [results, setResults] = useState<Record<string, TestResult>>({})
  const [reveal, setReveal] = useState<Record<string, boolean>>({})

  const update = (id: string, field: 'url' | 'apiKey', value: string) => {
    setDraft({ ...draft, integrations: { ...draft.integrations, [id]: { ...draft.integrations[id], [field]: value } } })
    markDirty()
  }

  const propagateHost = (from: any) => {
    let value = (draft.integrations[from.id].url || '').trim()
    if (!value) { notify('Type a host or IP here first'); return }
    if (!/^https?:\/\//i.test(value)) value = 'http://' + value
    let host: string, protocol: string
    try {
      const url = new URL(value)
      host = url.hostname
      protocol = url.protocol
    } catch { notify('Could not read a host from that URL'); return }
    const integrations = { ...draft.integrations }
    integrations[from.id] = { ...integrations[from.id], url: normalizeUrlValue(from, value) }
    let changed = 0
    for (const s of SERVICES) {
      if (s.id === from.id || s.fixedUrl) continue
      const next = `${protocol}//${host}:${s.port}`
      if (integrations[s.id].url !== next) { integrations[s.id] = { ...integrations[s.id], url: next }; changed++ }
    }
    setDraft({ ...draft, integrations })
    markDirty()
    notify(changed ? `${host} applied to ${changed} other service${changed === 1 ? '' : 's'}` : `Every service already points at ${host}`)
  }

  const test = async (service: any) => {
    const { url, apiKey } = draft.integrations[service.id]
    setResults((r) => ({ ...r, [service.id]: { kind: 'testing', message: 'Testing…' } }))
    let result: any
    try {
      result = await testConnection(service.id, url, apiKey)
    } catch {
      result = { ok: false, error: 'The NestX server is unreachable' }
    }
    setResults((r) => ({
      ...r,
      [service.id]: result.ok
        ? { kind: 'ok', message: result.version ? 'Connected' : (result.detail ? `Connected — ${result.detail}` : 'Connected'), version: result.version }
        : { kind: 'err', message: result.error || 'Connection failed' },
    }))
  }

  return (
    <>
      <p className="integrations-note">
        Point NestX at your services. Type one host, then use the <Copy className="inline size-3.5 align-[-2px] text-[var(--nx-accent)]" /> button
        to fill it into every other URL — default ports are added for you.
      </p>
      <div className="cards">
        {SERVICES.map((service) => {
          const d = draft.integrations[service.id]
          const res = results[service.id]
          return (
            <article key={service.id} className="card">
              <div className="card-head">
                <div className="badge-mono" style={{ background: `color-mix(in srgb, ${service.color} 16%, transparent)`, color: service.color }}>
                  {service.name[0]}
                </div>
                <div>
                  <div className="card-title">{service.name}</div>
                  <div className="card-sub">{service.sub}</div>
                </div>
                <span className="port-chip">{service.fixedUrl ? 'cloud' : `:${service.port}`}</span>
              </div>
              <div className="field">
                <label>URL</label>
                <div className="flex gap-1.5">
                  <Input
                    type="url" value={d.url} spellCheck={false} autoComplete="off" className="font-mono text-[13px]"
                    placeholder={service.fixedUrl || `http://192.168.1.100:${service.port}`}
                    onChange={(e) => update(service.id, 'url', e.target.value)}
                    onBlur={(e) => { if (!service.fixedUrl) update(service.id, 'url', normalizeUrlValue(service, e.target.value)) }}
                  />
                  {!service.fixedUrl && (
                    <Button type="button" variant="outline" size="icon" title="Use this host for every service" aria-label="Use this host for every service" onClick={() => propagateHost(service)}>
                      <Copy />
                    </Button>
                  )}
                </div>
              </div>
              <div className="field">
                <label>{service.keyLabel}</label>
                <div className="flex gap-1.5">
                  <Input
                    type={reveal[service.id] ? 'text' : 'password'} value={d.apiKey} spellCheck={false} autoComplete="off" className="font-mono text-[13px]"
                    placeholder="••••••••••••••••"
                    onChange={(e) => update(service.id, 'apiKey', e.target.value.trim())}
                  />
                  <Button type="button" variant="outline" size="icon" title={reveal[service.id] ? 'Hide key' : 'Show key'}
                    aria-label={reveal[service.id] ? 'Hide key' : 'Show key'}
                    onClick={() => setReveal((r) => ({ ...r, [service.id]: !r[service.id] }))}>
                    {reveal[service.id] ? <EyeOff /> : <Eye />}
                  </Button>
                </div>
              </div>
              <div className="card-foot">
                <Button type="button" variant="outline" disabled={res?.kind === 'testing'} onClick={() => test(service)}>
                  {res?.kind === 'testing' ? <><Spinner data-icon="inline-start" />Testing…</> : 'Test connection'}
                </Button>
                <div className={'status' + (res ? ` ${res.kind}` : '')}>
                  <span className="egg" />
                  <span className="msg">
                    {res ? res.message : 'Not tested'}
                    {res?.version ? <> — <span className="version">v{String(res.version).replace(/^v/i, '')}</span></> : null}
                  </span>
                </div>
              </div>
            </article>
          )
        })}
      </div>
    </>
  )
}
