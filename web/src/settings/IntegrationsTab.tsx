import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import { Spinner } from '@/components/ui/spinner'
import { Copy, Eye, EyeOff, X } from 'lucide-react'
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

// region codes read as names in the viewer's language
const REGION_NAMES = new Intl.DisplayNames(undefined, { type: 'region' })

type TestResult = { kind: 'ok' | 'err' | 'testing'; message: string; version?: string | null }

export function IntegrationsTab({ draft, setDraft, markDirty }: { draft: Draft; setDraft: (d: Draft) => void; markDirty: () => void }) {
  const [results, setResults] = useState<Record<string, TestResult>>({})
  const [reveal, setReveal] = useState<Record<string, boolean>>({})

  const update = (id: string, field: 'url' | 'apiKey' | 'username', value: string) => {
    // a blur that normalizes to the same value is not an edit
    if (draft.integrations[id]?.[field] === value) return
    setDraft({ ...draft, integrations: { ...draft.integrations, [id]: { ...draft.integrations[id], [field]: value } } })
    markDirty()
  }
  const updateOption = (id: string, key: string, value: string) => {
    const cur = draft.integrations[id]
    setDraft({ ...draft, integrations: { ...draft.integrations, [id]: { ...cur, options: { ...(cur.options || {}), [key]: value } } } })
    markDirty()
  }

  const propagateHost = (from: any) => {
    let value = (draft.integrations[from.id].url || '').trim()
    if (!value) { notify('Type a host or IP first'); return }
    if (!/^https?:\/\//i.test(value)) value = 'http://' + value
    let host: string, protocol: string
    try {
      const url = new URL(value)
      host = url.hostname
      protocol = url.protocol
    } catch { return }
    const integrations = { ...draft.integrations }
    integrations[from.id] = { ...integrations[from.id], url: normalizeUrlValue(from, value) }
    for (const s of SERVICES) {
      if (s.id === from.id || s.fixedUrl) continue
      integrations[s.id] = { ...integrations[s.id], url: `${protocol}//${host}:${s.port}` }
    }
    setDraft({ ...draft, integrations })
    markDirty()
  }

  const test = async (service: any) => {
    const { url, apiKey, username } = draft.integrations[service.id]
    setResults((r) => ({ ...r, [service.id]: { kind: 'testing', message: 'Testing…' } }))
    // an untouched key is left out, the server tests with the stored one
    const result: any = await testConnection(service.id, url, apiKey, service.basicAuth ? (username || '') : undefined)
    setResults((r) => ({
      ...r,
      [service.id]: result.ok
        ? { kind: 'ok', message: result.version ? 'Connected' : (result.detail ? `Connected, ${result.detail}` : 'Connected'), version: result.version }
        : { kind: 'err', message: result.error || 'Connection failed, check the URL and key, then test again' },
    }))
  }

  // services grouped by what they are, each group its own grid
  const groups = [
    { id: 'media', label: 'Media', hint: 'Plex activity, requests, the arrs, downloads' },
    { id: 'system', label: 'Network and system', hint: 'Speed history and host stats' },
    { id: 'cloud', label: 'Cloud', hint: 'No URL, just a key' },
  ]

  return (
    <div className="flex flex-col gap-5">
      <p className="text-muted-foreground text-[13px]">Type one host, the copy button fills the rest.</p>
      {groups.map((g) => {
        const list = SERVICES.filter((svc) => (svc.group || 'media') === g.id)
        if (!list.length) return null
        return (
          <section key={g.id} className="flex flex-col gap-2">
            <div className="flex items-baseline gap-2">
              <h3 className="text-[11px] font-semibold tracking-wider uppercase" style={{ color: 'var(--nx-faint)' }}>{g.label}</h3>
              <span className="text-muted-foreground text-[11px]">{g.hint}</span>
            </div>
            <div className="grid items-start gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
              {list.map((service) => {
                const d = draft.integrations[service.id]
                const res = results[service.id]
                const field = (label: string, control: any, key?: string) => (
                  <div key={key || label} className="grid grid-cols-[40px_1fr] items-center gap-x-2">
                    <span className="text-muted-foreground truncate text-[11px]" title={label}>{label}</span>
                    {control}
                  </div>
                )
                return (
                  <Card key={service.id} size="sm" className="gap-2 py-2.5">
                    <div className="flex items-center gap-2 px-3">
                      <span
                        className="grid size-5 shrink-0 place-items-center rounded font-mono text-[10px] font-bold"
                        style={{ background: `color-mix(in srgb, ${service.color} 16%, transparent)`, color: service.color }}
                      >
                        {service.name[0]}
                      </span>
                      <span className="truncate text-[13px] font-medium">{service.name}</span>
                      <span className="text-muted-foreground min-w-0 flex-1 truncate text-[11px]" title={service.sub}>{service.sub}</span>
                      <Badge variant="outline" className="shrink-0 font-mono text-[10px]">{service.fixedUrl ? 'cloud' : `:${service.port}`}</Badge>
                    </div>
                    <div className="flex flex-col gap-1.5 px-3">
                      {!service.fixedUrl ? field('URL', (
                        <InputGroup className="h-8">
                          <InputGroupInput
                            id={`url-${service.id}`}
                            type="url"
                            value={d.url}
                            spellCheck={false}
                            autoComplete="off"
                            className="font-mono text-[12px]"
                            placeholder={`http://192.168.1.100:${service.port}`}
                            aria-label={`${service.name} URL`}
                            onChange={(e) => update(service.id, 'url', e.target.value)}
                            onBlur={(e) => update(service.id, 'url', normalizeUrlValue(service, e.target.value))}
                          />
                          <InputGroupAddon align="inline-end">
                            <InputGroupButton
                              aria-label="Use this host for every service"
                              title={d.url.trim() ? 'Use this host for every service' : 'Type a host or IP first'}
                              disabled={!d.url.trim()}
                              onClick={() => propagateHost(service)}
                            >
                              <Copy />
                            </InputGroupButton>
                          </InputGroupAddon>
                        </InputGroup>
                      )) : null}
                      {service.basicAuth ? field('User', (
                        <InputGroup className="h-8">
                          <InputGroupInput
                            id={`user-${service.id}`}
                            type="text"
                            value={d.username || ''}
                            spellCheck={false}
                            autoComplete="off"
                            className="font-mono text-[12px]"
                            placeholder="glances (optional)"
                            aria-label={`${service.name} username`}
                            onChange={(e) => update(service.id, 'username', e.target.value.trim())}
                          />
                        </InputGroup>
                      )) : null}
                      {field(service.basicAuth ? 'Pass' : service.keyLabel.includes('token') ? 'Key' : 'Key', (
                        <InputGroup className="h-8">
                          <InputGroupInput
                            id={`key-${service.id}`}
                            type={reveal[service.id] ? 'text' : 'password'}
                            value={d.apiKey ?? ''}
                            spellCheck={false}
                            autoComplete="off"
                            className="font-mono text-[12px]"
                            placeholder={d.apiKey === '' && d.keySet ? 'Removed when you save' : d.keySet ? 'Saved, type to replace' : service.keyLabel}
                            aria-label={`${service.name} ${service.keyLabel}`}
                            aria-description={d.keySet && d.apiKey === undefined ? 'A key is saved' : undefined}
                            onChange={(e) => update(service.id, 'apiKey', e.target.value.trim())}
                          />
                          <InputGroupAddon align="inline-end">
                            {d.keySet && d.apiKey === undefined ? (
                              <InputGroupButton
                                aria-label={`Remove the saved ${service.keyLabel}`}
                                title="Remove the saved key"
                                onClick={() => update(service.id, 'apiKey', '')}
                              >
                                <X />
                              </InputGroupButton>
                            ) : null}
                            <InputGroupButton
                              aria-label={reveal[service.id] ? 'Hide key' : 'Show key'}
                              title={reveal[service.id] ? 'Hide key' : 'Show key'}
                              onClick={() => setReveal((r) => ({ ...r, [service.id]: !r[service.id] }))}
                            >
                              {reveal[service.id] ? <EyeOff /> : <Eye />}
                            </InputGroupButton>
                          </InputGroupAddon>
                        </InputGroup>
                      ))}
                      {service.options ? service.options.map((o: any) => {
                        const value = (d.options && d.options[o.key]) || o.fallback
                        return o.select ? field(o.label, (
                          <Select items={Object.fromEntries(o.values.map(([v]: [string, string]) => [v, REGION_NAMES.of(v) || v]))} value={value}
                            onValueChange={(v: any) => { if (v) updateOption(service.id, o.key, v) }}>
                            <SelectTrigger size="sm" className="w-full" aria-label={o.label} title={o.hint}><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectGroup>
                                {o.values.map(([v]: [string, string]) => <SelectItem key={v} value={v}>{REGION_NAMES.of(v) || v}</SelectItem>)}
                              </SelectGroup>
                            </SelectContent>
                          </Select>
                        ), o.key) : (
                          // pills get the full card width under their label; a
                          // squeezed 1fr column pushed the last pill to the edge
                          <div key={o.key} className="flex flex-col gap-1">
                            <span className="text-muted-foreground text-[11px]" title={o.hint}>{o.label}</span>
                            <ToggleGroup variant="outline" size="sm" className="flex-wrap" value={[value]} onValueChange={(v: any[]) => { if (v[0]) updateOption(service.id, o.key, v[0]) }}>
                              {o.values.map(([v, label]: [string, string]) => <ToggleGroupItem key={v} value={v} className="text-[11px]">{label}</ToggleGroupItem>)}
                            </ToggleGroup>
                          </div>
                        )
                      }) : null}
                      {service.hint ? <p className="text-muted-foreground text-[11px] leading-snug">{service.hint}</p> : null}
                    </div>
                    <div className="flex items-center justify-between gap-2 px-3">
                      <div className={'status min-w-0' + (res ? ` ${res.kind}` : '')}>
                        <span className="egg" />
                        <span className="msg truncate">
                          {res ? res.message : 'Not tested'}
                          {res?.version ? <>, <span className="version">v{String(res.version).replace(/^v/i, '')}</span></> : null}
                        </span>
                      </div>
                      <Button type="button" variant="outline" size="sm" className="h-7 shrink-0 px-2 text-xs" disabled={res?.kind === 'testing'} onClick={() => test(service)}>
                        {res?.kind === 'testing' ? <><Spinner data-icon="inline-start" />Testing…</> : 'Test'}
                      </Button>
                    </div>
                  </Card>
                )
              })}
            </div>
          </section>
        )
      })}
    </div>
  )
}
