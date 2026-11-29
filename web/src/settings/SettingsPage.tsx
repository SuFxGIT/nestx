import { useEffect, useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { IntegrationsTab } from './IntegrationsTab'
import { WidgetsTab } from './WidgetsTab'
import { DashboardTab } from './DashboardTab'
import { AppearanceTab } from './AppearanceTab'
import { resetTaskStats } from '@/lib/api'
import { Info } from 'lucide-react'
import {
  useStore, getState, setState, notify, refreshData, runTaskNow, commitSections, saveGeneral, saveAppearance,
  currentGeneral, currentGridPrefs, currentDashboards, saveDashboards, setLeaveGuard, leaveSettings,
  SERVICES, TASK_DEFS, INTERVAL_PRESETS, WIDGET_DEFAULTS, GRID_COLUMN_CHOICES, GRID_ROW_CHOICES,
  formatAgo,
} from '@/lib/store'
import { CARDS, MANAGED_CARDS, baseCardId, placeCard } from '@/dashboard/cards'

// ---------- draft (integrations + widgets + tasks share the save bar) ----------

export type Draft = { integrations: any; tasks: any; widgets: any }

// The server never sends a key back (C3): the draft starts every key empty
// with keySet saying whether one is stored, and apiKey only appears in an
// entry once the user has typed in (or cleared) that field.

export function draftFromSaved(): Draft {
  const cfg = getState().config
  const integrations: any = {}
  for (const s of SERVICES) {
    const saved = cfg.integrations[s.id] || {}
    integrations[s.id] = {
      url: saved.url || s.fixedUrl || '',
      keySet: saved.keySet === true || !!saved.apiKey,
      // basic-auth services carry a username too; dropping it here would erase it on save
      ...(s.basicAuth ? { username: saved.username || '' } : {}),
      // service options (region, time range) ride along with the same save bar
      ...(s.options ? { options: Object.fromEntries(s.options.map((o: any) => [o.key, (saved.options && saved.options[o.key]) || o.fallback])) } : {}),
    }
  }
  const tasks: any = {}
  for (const t of TASK_DEFS) {
    const saved = cfg.tasks[t.id] || {}
    tasks[t.id] = { interval: Number(saved.interval) || t.defaultInterval }
  }
  const widgets: any = {}
  for (const [id, defaults] of Object.entries(WIDGET_DEFAULTS)) {
    widgets[id] = { ...defaults, ...(cfg.widgets[id] || {}) }
  }
  return { integrations, tasks, widgets }
}

// What the save bar posts: keySet is display state, and a key the user did
// not touch is left out so the server keeps the stored one.
function integrationsPayload(draft: Draft): any {
  const out: any = {}
  for (const [id, entry] of Object.entries<any>(draft.integrations)) {
    const { keySet: _keySet, apiKey, ...rest } = entry
    void _keySet
    out[id] = apiKey === undefined ? rest : { ...rest, apiKey }
  }
  return out
}

// A titled row with the control on the right, the shadcn settings idiom.
export function SettingRow({ title, description, dimmed, children }: { title: string; description?: string; dimmed?: boolean; children: any }) {
  return (
    <div className="flex items-center justify-between gap-6">
      <div className={'flex flex-col gap-0.5' + (dimmed ? ' opacity-60' : '')}>
        <div className="text-[13px] font-medium">{title}</div>
        {description ? <p className="text-muted-foreground text-xs leading-snug">{description}</p> : null}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

// ---------- general ----------

function GeneralTab() {
  useStore((s) => s.config)
  const general = currentGeneral()
  const prefs = currentGridPrefs()
  return (
    <Card size="sm" className="max-w-3xl">
      <CardHeader>
        <CardTitle>General</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <SettingRow title="Show scroll bars" dimmed={general.cardScroll === false}
          description={general.cardScroll === false
            ? 'Unavailable while cards clip their content, turn Scroll inside cards on to use this'
            : 'Scroll bars are hidden everywhere by default, scrolling itself always works'}>
          <Switch checked={general.showScrollbars && general.cardScroll !== false} disabled={general.cardScroll === false}
            onCheckedChange={(v: boolean) => saveGeneral({ showScrollbars: v })} />
        </SettingRow>
        <Separator />
        <SettingRow title="Scroll inside cards" description="Off clips the content instead">
          {/* turning card scrolling off also forces the scroll bars off, the
              bars only make sense while there is something to scroll */}
          <Switch checked={general.cardScroll !== false}
            onCheckedChange={(v: boolean) => saveGeneral(v ? { cardScroll: v } : { cardScroll: v, showScrollbars: false })} />
        </SettingRow>
        <Separator />
        <SettingRow title="Grid compaction" description="Vertical packs cards upward; None leaves them where you drop them">
          <ToggleGroup variant="outline" size="sm" value={[prefs.compaction]} onValueChange={(v: any[]) => {
            if (v[0]) saveAppearance({ grid: { ...prefs, compaction: v[0] } })
          }}>
            <ToggleGroupItem value="none">None</ToggleGroupItem>
            <ToggleGroupItem value="vertical">Vertical</ToggleGroupItem>
          </ToggleGroup>
        </SettingRow>
        <Separator />
        <SettingRow title="Grid columns" description="Layouts rescale to keep their shape">
          <Select
            items={Object.fromEntries(GRID_COLUMN_CHOICES.map((c) => [String(c), `${c} columns`]))}
            value={String(prefs.columns || 14)}
            onValueChange={(v: any) => saveAppearance({ grid: { ...prefs, columns: Number(v) } })}
          >
            <SelectTrigger size="sm" className="w-36" aria-label="Grid columns"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {GRID_COLUMN_CHOICES.map((c) => <SelectItem key={c} value={String(c)}>{c} columns</SelectItem>)}
              </SelectGroup>
            </SelectContent>
          </Select>
        </SettingRow>
        <Separator />
        <SettingRow title="Row size" description="The height step cards snap to">
          <Select
            items={Object.fromEntries(GRID_ROW_CHOICES.map((r) => [String(r), `${r} px`]))}
            value={String(prefs.rowSnap || 20)}
            onValueChange={(v: any) => saveAppearance({ grid: { ...prefs, rowSnap: Number(v) } })}
          >
            <SelectTrigger size="sm" className="w-36" aria-label="Row size"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {GRID_ROW_CHOICES.map((r) => <SelectItem key={r} value={String(r)}>{r} px</SelectItem>)}
              </SelectGroup>
            </SelectContent>
          </Select>
        </SettingRow>
        <Separator />
        <SettingRow title="Card resizing" description="One corner or all four">
          <ToggleGroup variant="outline" size="sm" value={[prefs.resize]} onValueChange={(v: any[]) => {
            if (v[0]) saveAppearance({ grid: { ...prefs, resize: v[0] } })
          }}>
            <ToggleGroupItem value="one">One corner</ToggleGroupItem>
            <ToggleGroupItem value="all">All corners</ToggleGroupItem>
          </ToggleGroup>
        </SettingRow>
      </CardContent>
    </Card>
  )
}

// ---------- cards ----------

function CardsTab() {
  useStore((s) => s.config.dashboards)
  const data = useStore((s) => s.data)
  const dashboards = currentDashboards()
  // one change per checkbox at a time: a double click must not place a card twice
  const [busy, setBusy] = useState<Record<string, boolean>>({})
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Cards</CardTitle>
        <CardDescription>Which tabs each card appears on</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-x-10 gap-y-4 lg:grid-cols-2">
        {/* web pages and search bars are managed in Settings, Dashboard, like bookmarks */}
        {Object.entries(CARDS).filter(([id]) => !MANAGED_CARDS.has(id)).map(([id, card]) => {
          const feed = data?.[card.refreshTask || id]
          const notConnected = feed && !feed.ok && feed.error === 'notConfigured'
          const source = TASK_DEFS.find((t) => t.id === (card.refreshTask || id))?.sourceName
          return (
            <div key={id} className="flex items-center justify-between gap-6">
              <div className="flex min-w-0 flex-col gap-0.5">
                <div className="flex items-center gap-2 text-[13px] font-medium">
                  {card.title}
                  {source ? <span className="text-muted-foreground font-mono text-[10px]">{source}</span> : null}
                  {notConnected ? <Badge variant="outline" className="text-[10px]" style={{ color: 'var(--nx-accent)' }}>Not connected</Badge> : null}
                </div>
                <p className="text-muted-foreground text-xs leading-snug">{card.desc}</p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1.5">
                {dashboards.map((d) => {
                  // checked means at least one copy on the tab; unchecking clears every copy
                  const count = d.layout.filter((n: any) => baseCardId(n.id) === id).length
                  const checked = count > 0
                  const locked = notConnected && !checked
                  const key = `${id}:${d.id}`
                  return (
                  <label key={d.id} className={'flex items-center gap-1.5 text-[13px] ' + (locked ? 'opacity-45' : 'cursor-pointer')}>
                    <Checkbox
                      disabled={locked || busy[key]}
                      checked={checked}
                      onCheckedChange={async (wants: boolean) => {
                        if (wants === checked || busy[key]) return
                        setBusy((b) => ({ ...b, [key]: true }))
                        try {
                          // placing goes through placeCard so a card already on
                          // another tab lands here as a copy with its own settings
                          if (wants) { await placeCard(id, d.id); return }
                          await saveDashboards(currentDashboards().map((dash) => dash.id !== d.id ? dash
                            : { ...dash, layout: dash.layout.filter((n: any) => baseCardId(n.id) !== id) }))
                        } finally {
                          setBusy((b) => { const next = { ...b }; delete next[key]; return next })
                        }
                      }}
                    />
                    {d.name}
                    {count > 1 ? <span className="text-muted-foreground font-mono text-[10px]">×{count}</span> : null}
                  </label>
                  )
                })}
              </div>
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}

// ---------- tasks ----------

function TasksTab({ draft, setDraft, markDirty }: { draft: Draft; setDraft: (d: Draft) => void; markDirty: () => void }) {
  const data = useStore((s) => s.data)
  const [running, setRunning] = useState<string | null>(null)
  const [confirmReset, setConfirmReset] = useState(false)
  const [resetting, setResetting] = useState(false)

  let runs = 0, failures = 0, msSum = 0, msCount = 0
  for (const t of TASK_DEFS) {
    const st = data?.[t.id]?.stats
    if (!st) continue
    runs += st.runs; failures += st.failures
    if (st.lastMs) { msSum += st.lastMs; msCount++ }
  }
  // floor to one decimal so a handful of failures can never round up to "100%"
  const successPct = runs ? (failures ? Math.floor(((runs - failures) / runs) * 1000) / 10 : 100) : 0

  const intervalItems = Object.fromEntries(INTERVAL_PRESETS.map((p) => [String(p.value), p.label]))
  // the (i) beside a task name toggles its limits and recommendation
  const [hintOpen, setHintOpen] = useState<Record<string, boolean>>({})

  return (
    <Card size="sm" className="max-w-3xl">
      <CardHeader>
        <CardTitle>Tasks</CardTitle>
        <CardDescription>How often each service is fetched</CardDescription>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="secondary">{TASK_DEFS.length} tasks</Badge>
          {runs ? <Badge variant="secondary">{successPct}% success</Badge> : null}
          {runs ? <Badge variant="secondary">{runs} runs since start</Badge> : null}
          {failures ? <Badge variant="destructive">{failures} failed</Badge> : null}
          {msCount ? <Badge variant="secondary">avg {Math.round(msSum / msCount)} ms</Badge> : null}
          {runs ? (
            <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setConfirmReset(true)}>Reset stats</Button>
          ) : null}
        </div>
      </CardHeader>
      <Dialog open={confirmReset} onOpenChange={(open: boolean) => { if (!open) setConfirmReset(false) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reset task statistics?</DialogTitle>
            <DialogDescription>Run counts, failures, and error history start over. The tasks themselves keep running as scheduled.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmReset(false)}>Cancel</Button>
            <Button disabled={resetting} onClick={async () => {
              setResetting(true)
              try {
                const r = await resetTaskStats()
                if (!r.ok) { notify(`Statistics not reset: ${r.error}`, 'error'); return }
                await refreshData()
                setConfirmReset(false)
                notify('Task statistics reset', 'ok')
              } finally { setResetting(false) }
            }}>{resetting ? <><Spinner data-icon="inline-start" />Resetting…</> : 'Reset'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <CardContent className="flex flex-col gap-3">
        {TASK_DEFS.map((t, i) => {
          const entry = data?.[t.id]
          const st = entry?.stats
          const detail = [
            entry?.fetchedAt ? `Last fetched ${formatAgo(entry.fetchedAt)}` : null,
            st?.lastMs ? `${st.lastMs} ms` : null,
            st?.runs ? `${st.runs} runs` : null,
            st?.failures ? `${st.failures} failed` : null,
          ].filter(Boolean).join(' · ')
          const lastError = st?.failures && st?.lastError
            ? `${st.lastError}${st.lastFailedAt ? ` (${formatAgo(st.lastFailedAt)})` : ''}`
            : null
          return (
            <div key={t.id} className="flex flex-col gap-3">
              {i > 0 ? <Separator /> : null}
              <div className="flex items-center justify-between gap-4">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <div className="flex items-center gap-2 text-[13px] font-medium">
                    {t.label}
                    <Badge variant="outline">{t.sourceName}</Badge>
                    {t.hint ? (
                      <button type="button" className="text-muted-foreground hover:text-foreground inline-flex" title="Limits and recommended interval"
                        aria-label="Limits and recommended interval" aria-expanded={!!hintOpen[t.id]}
                        onClick={() => setHintOpen((h) => ({ ...h, [t.id]: !h[t.id] }))}>
                        <Info className="size-3.5" />
                      </button>
                    ) : null}
                  </div>
                  <p className="text-muted-foreground text-xs">{t.desc}</p>
                  {t.hint && hintOpen[t.id] ? <p className="text-xs whitespace-pre-line" style={{ color: 'var(--nx-accent)' }}>{t.hint}</p> : null}
                  {detail ? <p className="text-muted-foreground/70 font-mono text-[11px]">{detail}</p> : null}
                  {lastError ? <p className="text-destructive font-mono text-[11px]">{lastError}</p> : null}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Button variant="outline" size="sm" disabled={running === t.id} onClick={async () => {
                    setRunning(t.id)
                    try {
                      const r = await runTaskNow(t.id)
                      if (r.ok) notify(`${t.label} refreshed`, 'ok')
                      else if (r.error === 'notConfigured') notify(`${t.label} did not run, connect ${t.sourceName} in Settings → Integrations first`, 'error')
                      else notify(`${t.label} failed: ${r.error || 'no answer'}`, 'error')
                    } finally { setRunning(null) }
                  }}>
                    {running === t.id ? <><Spinner data-icon="inline-start" />Running…</> : 'Run now'}
                  </Button>
                  <Select
                    items={intervalItems}
                    value={String(draft.tasks[t.id].interval)}
                    onValueChange={(v: any) => {
                      setDraft({ ...draft, tasks: { ...draft.tasks, [t.id]: { interval: Number(v) } } })
                      markDirty()
                    }}
                  >
                    <SelectTrigger size="sm" className="w-40" aria-label={`Fetch interval for ${t.label}`}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {INTERVAL_PRESETS.map((p) => <SelectItem key={p.value} value={String(p.value)}>{p.label}</SelectItem>)}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}

// ---------- page frame with a side nav ----------

const NAV = [
  { id: 'general', label: 'General' },
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'cards', label: 'Cards' },
  { id: 'integrations', label: 'Integrations' },
  { id: 'widgets', label: 'Widgets' },
  { id: 'tasks', label: 'Tasks' },
  { id: 'appearance', label: 'Appearance' },
]

// The active tab lives in the URL (#/settings/<tab>) so a refresh or a shared
// link lands on the same section; the router only checks the #/settings prefix.
function tabFromHash(): string {
  const m = location.hash.match(/^#\/settings\/([a-z]+)/)
  return m && NAV.some((n) => n.id === m[1]) ? m[1] : 'general'
}

// Which NestX this is: package version, the commit the image was built from,
// and the build date, stamped in by the image workflow.
function About({ className }: { className?: string }) {
  const about = useStore((s) => s.about)
  if (!about) return null
  const built = about.builtAt ? new Date(about.builtAt).toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' }) : null
  return (
    <p className={'text-muted-foreground font-mono text-[11px] leading-snug ' + (className || '')} title="Version, build commit, build date">
      NestX {about.version}<br />build {about.build}{built ? <><br />{built}</> : null}
    </p>
  )
}

export function SettingsPage() {
  const [tab, setTabState] = useState<string>(tabFromHash)
  const setTab = (id: string) => {
    setTabState(id)
    history.replaceState(null, '', `#/settings/${id}`)
  }
  useEffect(() => {
    const sync = () => setTabState(tabFromHash())
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])
  const [draft, setDraftState] = useState<Draft | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const leaveTarget = useStore((s) => s.leaveTarget)

  // a config reloaded from elsewhere refreshes an untouched draft
  const savedIntegrations = useStore((s) => s.config.integrations)
  const savedTasks = useStore((s) => s.config.tasks)
  const savedWidgets = useStore((s) => s.config.widgets)
  const effectiveDraft = useMemo(
    () => draft || draftFromSaved(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draft, savedIntegrations, savedTasks, savedWidgets],
  )
  const markDirty = () => { setDirty(true); setSaveError('') }

  // unsaved save-bar changes: leaving Settings asks first, closing the tab warns
  useEffect(() => {
    setLeaveGuard(dirty ? () => true : null)
    if (!dirty) return () => setLeaveGuard(null)
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => { window.removeEventListener('beforeunload', warn); setLeaveGuard(null) }
  }, [dirty])

  const discard = () => { setDraftState(null); setDirty(false); setSaveError('') }

  const save = async () => {
    if (!draft) return
    setSaving(true)
    setSaveError('')
    const r = await commitSections({ integrations: integrationsPayload(draft), tasks: draft.tasks, widgets: draft.widgets })
    setSaving(false)
    if (r.ok) {
      setDraftState(null)
      setDirty(false)
      notify('Settings saved', 'ok')
    } else {
      setSaveError(r.error || 'Not saved, reload the page and try again')
    }
  }

  return (
    <main className="view">
      <div className="flex flex-col gap-6 md:flex-row md:gap-8">
        <nav aria-label="Settings sections" className="bg-card text-card-foreground ring-foreground/10 flex gap-1 overflow-x-auto rounded-xl p-1.5 ring-1 md:w-40 md:shrink-0 md:flex-col md:self-start md:overflow-visible">
          {NAV.map((n) => (
            <Button
              key={n.id}
              variant={tab === n.id ? 'secondary' : 'ghost'}
              size="sm"
              className="justify-start"
              onClick={() => setTab(n.id)}
            >
              {n.label}
            </Button>
          ))}
          {/* sits under the section list on wide screens; phones get it under the content */}
          <About className="mt-4 hidden px-3 md:block" />
        </nav>
        <div className="flex w-full max-w-7xl flex-col gap-4 pb-24">
          {tab === 'general' && <GeneralTab />}
          {tab === 'dashboard' && <DashboardTab />}
          {tab === 'cards' && <CardsTab />}
          {tab === 'integrations' && <IntegrationsTab draft={effectiveDraft} setDraft={setDraftState} markDirty={markDirty} />}
          {tab === 'widgets' && <WidgetsTab draft={effectiveDraft} setDraft={setDraftState} markDirty={markDirty} />}
          {tab === 'tasks' && <TasksTab draft={effectiveDraft} setDraft={setDraftState} markDirty={markDirty} />}
          {tab === 'appearance' && <AppearanceTab />}
          <About className="md:hidden" />
        </div>
      </div>
      {dirty && (
        <div className="fixed bottom-5 left-1/2 z-30 w-max max-w-[calc(100vw-2rem)] -translate-x-1/2">
          <div className="bg-card flex flex-wrap items-center gap-2 rounded-xl border py-1.5 pr-1.5 pl-3.5 shadow-lg">
            <span role="status" aria-live="polite" className={'min-w-0 flex-1 text-[13px] ' + (saveError ? 'text-destructive' : 'text-muted-foreground')}>
              {saveError || 'You have unsaved changes'}
            </span>
            <Button variant="ghost" size="sm" onClick={discard}>Discard</Button>
            <Button size="sm" disabled={saving} onClick={save}>{saving ? <><Spinner data-icon="inline-start" />Saving…</> : saveError ? 'Try again' : 'Save changes'}</Button>
          </div>
        </div>
      )}
      <Dialog open={!!leaveTarget} onOpenChange={(open: boolean) => { if (!open) setState({ leaveTarget: null }) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Leave without saving?</DialogTitle>
            <DialogDescription>Your changes to integrations, widgets, or tasks are not saved yet. Save them first, or leave and lose them.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setState({ leaveTarget: null })}>Keep editing</Button>
            <Button variant="destructive" onClick={() => { const target = leaveTarget || '#/'; discard(); leaveSettings(target) }}>Discard and leave</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  )
}
