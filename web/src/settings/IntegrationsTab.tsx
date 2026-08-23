import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle, CardAction } from '@/components/ui/card'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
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

// region codes read as names in the viewer's language
const REGION_NAMES = new Intl.DisplayNames(undefined, { type: 'region' })

type TestResult = { kind: 'ok' | 'err' | 'testing'; message: string; version?: string | null }

export function IntegrationsTab({ draft, setDraft, markDirty }: { draft: Draft; setDraft: (d: Draft) => void; markDirty: () => void }) {
  const [results, setResults] = useState<Record<string, TestResult>>({})
  const [reveal, setReveal] = useState<Record<string, boolean>>({})

  const update = (id: string, field: 'url' | 'apiKey' | 'username', value: string) => {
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
    let result: any
    try {
      result = await testConnection(service.id, url, apiKey, username)
    } catch {
      result = { ok: false, error: 'The NestX server is unreachable' }
    }
    setResults((r) => ({
      ...r,
      [service.id]: result.ok
        ? { kind: 'ok', message: result.version ? 'Connected' : (result.detail ? `Connected, ${result.detail}` : 'Connected'), version: result.version }
        : { kind: 'err', message: result.error || 'Connection failed' },
    }))
  }

  return (
    <>
      <p className="text-muted-foreground -mb-1 text-[13px]">
        Point NestX at your services. Type one host, then use the copy button to fill it into every other URL, default ports are added for you.
      </p>
      <div className="grid items-start gap-3 md:grid-cols-2 2xl:grid-cols-3">
        {SERVICES.map((service) => {
          const d = draft.integrations[service.id]
          const res = results[service.id]
          return (
            <Card key={service.id} size="sm">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <span
                    className="grid size-6 shrink-0 place-items-center rounded font-mono text-xs font-bold"
                    style={{ background: `color-mix(in srgb, ${service.color} 16%, transparent)`, color: service.color }}
                  >
                    {service.name[0]}
                  </span>
                  {service.name}
                </CardTitle>
                <CardDescription>{service.sub}</CardDescription>
                <CardAction>
                  <Badge variant="outline" className="font-mono">{service.fixedUrl ? 'cloud' : `:${service.port}`}</Badge>
                </CardAction>
              </CardHeader>
              <CardContent>
                {service.hint ? <p className="text-muted-foreground mb-3 text-xs leading-snug">{service.hint}</p> : null}
                <FieldGroup className="gap-3">
                  <Field>
                    <FieldLabel htmlFor={`url-${service.id}`}>URL</FieldLabel>
                    <InputGroup>
                      <InputGroupInput
                        id={`url-${service.id}`}
                        type="url"
                        value={d.url}
                        spellCheck={false}
                        autoComplete="off"
                        className="font-mono text-[13px]"
                        placeholder={service.fixedUrl || `http://192.168.1.100:${service.port}`}
                        onChange={(e) => update(service.id, 'url', e.target.value)}
                        onBlur={(e) => { if (!service.fixedUrl) update(service.id, 'url', normalizeUrlValue(service, e.target.value)) }}
                      />
                      {!service.fixedUrl && (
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
                      )}
                    </InputGroup>
                  </Field>
                  {service.basicAuth ? (
                    <Field>
                      <FieldLabel htmlFor={`user-${service.id}`}>Username (optional)</FieldLabel>
                      <InputGroup>
                        <InputGroupInput
                          id={`user-${service.id}`}
                          type="text"
                          value={d.username || ''}
                          spellCheck={false}
                          autoComplete="off"
                          className="font-mono text-[13px]"
                          placeholder="glances"
                          onChange={(e) => update(service.id, 'username', e.target.value.trim())}
                        />
                      </InputGroup>
                    </Field>
                  ) : null}
                  <Field>
                    <FieldLabel htmlFor={`key-${service.id}`}>{service.keyLabel}</FieldLabel>
                    <InputGroup>
                      <InputGroupInput
                        id={`key-${service.id}`}
                        type={reveal[service.id] ? 'text' : 'password'}
                        value={d.apiKey}
                        spellCheck={false}
                        autoComplete="off"
                        className="font-mono text-[13px]"
                        placeholder="••••••••••••••••"
                        onChange={(e) => update(service.id, 'apiKey', e.target.value.trim())}
                      />
                      <InputGroupAddon align="inline-end">
                        <InputGroupButton
                          aria-label={reveal[service.id] ? 'Hide key' : 'Show key'}
                          title={reveal[service.id] ? 'Hide key' : 'Show key'}
                          onClick={() => setReveal((r) => ({ ...r, [service.id]: !r[service.id] }))}
                        >
                          {reveal[service.id] ? <EyeOff /> : <Eye />}
                        </InputGroupButton>
                      </InputGroupAddon>
                    </InputGroup>
                  </Field>
                  {service.options ? service.options.map((o: any) => {
                    const value = (d.options && d.options[o.key]) || o.fallback
                    return (
                      <Field key={o.key} className={o.select ? 'w-56' : undefined}>
                        <FieldLabel>{o.label}</FieldLabel>
                        {o.select ? (
                          <Select items={Object.fromEntries(o.values.map(([v]: [string, string]) => [v, REGION_NAMES.of(v) || v]))} value={value}
                            onValueChange={(v: any) => { if (v) updateOption(service.id, o.key, v) }}>
                            <SelectTrigger className="w-full" aria-label={o.label}><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectGroup>
                                {o.values.map(([v]: [string, string]) => <SelectItem key={v} value={v}>{REGION_NAMES.of(v) || v}</SelectItem>)}
                              </SelectGroup>
                            </SelectContent>
                          </Select>
                        ) : (
                          <ToggleGroup variant="outline" size="sm" value={[value]} onValueChange={(v: any[]) => { if (v[0]) updateOption(service.id, o.key, v[0]) }}>
                            {o.values.map(([v, label]: [string, string]) => <ToggleGroupItem key={v} value={v}>{label}</ToggleGroupItem>)}
                          </ToggleGroup>
                        )}
                        {o.hint ? <FieldDescription>{o.hint}</FieldDescription> : null}
                      </Field>
                    )
                  }) : null}
                </FieldGroup>
              </CardContent>
              <CardFooter className="justify-between gap-3">
                <Button type="button" variant="outline" size="sm" disabled={res?.kind === 'testing'} onClick={() => test(service)}>
                  {res?.kind === 'testing' ? <><Spinner data-icon="inline-start" />Testing…</> : 'Test connection'}
                </Button>
                <div className={'status min-w-0' + (res ? ` ${res.kind}` : '')}>
                  <span className="egg" />
                  <span className="msg">
                    {res ? res.message : 'Not tested'}
                    {res?.version ? <>, <span className="version">v{String(res.version).replace(/^v/i, '')}</span></> : null}
                  </span>
                </div>
              </CardFooter>
            </Card>
          )
        })}
      </div>
    </>
  )
}
