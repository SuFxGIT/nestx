import { useMemo, useState } from 'react'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import { Chip } from '@/components/anatomy'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Switch } from '@/components/ui/switch'
import { Spinner } from '@/components/ui/spinner'
import { IntegrationsTab } from './IntegrationsTab'
import { WidgetsTab } from './WidgetsTab'
import { DashboardTab } from './DashboardTab'
import { AppearanceTab } from './AppearanceTab'
import { runTask } from '@/lib/api'
import {
  useStore, getState, notify, refreshData, saveDraftSections, saveGeneral, saveAppearance,
  currentGeneral, currentGridPrefs, currentDashboards, cardSetting, saveDashboards, placeInLayout,
  SERVICES, TASK_DEFS, INTERVAL_PRESETS, WIDGET_DEFAULTS, DEFAULT_CARD_SIZE,
  formatAgo,
} from '@/lib/store'
import { CARDS } from '@/dashboard/cards'

// ---------- draft (integrations + widgets + tasks share the save bar) ----------

export type Draft = { integrations: any; tasks: any; widgets: any }

export function draftFromSaved(): Draft {
  const cfg = getState().config
  const integrations: any = {}
  for (const s of SERVICES) {
    const saved = cfg.integrations[s.id] || {}
    integrations[s.id] = { url: saved.url || s.fixedUrl || '', apiKey: saved.apiKey || '' }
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

// ---------- general tab ----------

function GeneralTab() {
  useStore((s) => s.config)
  const general = currentGeneral()
  const prefs = currentGridPrefs()
  return (
    <div className="task-list">
      <div className="widget-row">
        <div className="widget-row-head">
          <div className="task-info">
            <div className="card-title">Show scroll bars</div>
            <div className="card-sub">Scroll bars are hidden everywhere by default — scrolling itself always works</div>
          </div>
          <Switch checked={general.showScrollbars} onCheckedChange={async (v: boolean) => {
            if (await saveGeneral({ showScrollbars: v })) notify(v ? 'Scroll bars shown' : 'Scroll bars hidden')
          }} />
        </div>
      </div>
      <div className="widget-row">
        <div className="widget-row-head">
          <div className="task-info">
            <div className="card-title">Grid compaction</div>
            <div className="card-sub">Vertical packs cards upward while you arrange them; None leaves them exactly where you drop them</div>
          </div>
          <ToggleGroup value={[prefs.compaction]} onValueChange={async (v: any[]) => {
            if (v[0] && await saveAppearance({ grid: { ...prefs, compaction: v[0] } })) notify('Saved')
          }}>
            <ToggleGroupItem value="none">None</ToggleGroupItem>
            <ToggleGroupItem value="vertical">Vertical</ToggleGroupItem>
          </ToggleGroup>
        </div>
      </div>
      <div className="widget-row">
        <div className="widget-row-head">
          <div className="task-info">
            <div className="card-title">Card resizing</div>
            <div className="card-sub">Resize cards in edit mode from one corner or all four</div>
          </div>
          <ToggleGroup value={[prefs.resize]} onValueChange={async (v: any[]) => {
            if (v[0] && await saveAppearance({ grid: { ...prefs, resize: v[0] } })) notify('Saved')
          }}>
            <ToggleGroupItem value="one">One corner</ToggleGroupItem>
            <ToggleGroupItem value="all">All corners</ToggleGroupItem>
          </ToggleGroup>
        </div>
      </div>
    </div>
  )
}

// ---------- cards tab ----------

function CardsTab() {
  useStore((s) => s.config.dashboards)
  const dashboards = currentDashboards()
  return (
    <>
      <p className="integrations-note">
        Choose which tabs each card appears on — a card can live on several at once. Removing a card from every tab hides it.
      </p>
      <div className="task-list">
        {Object.entries(CARDS).map(([id, card]) => (
          <div key={id} className="task-row">
            <div className="task-info"><div className="card-title">{card.title}</div></div>
            <div className="tab-toggles">
              {dashboards.map((d) => {
                const on = d.layout.some((n: any) => n.id === id)
                return (
                  <button
                    key={d.id}
                    type="button"
                    className={'seg-btn tab-toggle' + (on ? ' active' : '')}
                    aria-pressed={on}
                    onClick={async () => {
                      const next = currentDashboards().map((dash) => {
                        if (dash.id !== d.id) return dash
                        if (on) return { ...dash, layout: dash.layout.filter((n: any) => n.id !== id) }
                        return { ...dash, layout: placeInLayout(dash.layout, id, DEFAULT_CARD_SIZE) }
                      })
                      if (await saveDashboards(next)) {
                        notify(on ? `${card.title} removed from ${d.name}` : `${card.title} added to ${d.name}`)
                      }
                    }}
                  >
                    {d.name}
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </>
  )
}

// ---------- tasks tab ----------

function TasksTab({ draft, setDraft, markDirty }: { draft: Draft; setDraft: (d: Draft) => void; markDirty: () => void }) {
  const data = useStore((s) => s.data)
  const [running, setRunning] = useState<string | null>(null)

  let runs = 0, failures = 0, msSum = 0, msCount = 0
  for (const t of TASK_DEFS) {
    const st = data?.[t.id]?.stats
    if (!st) continue
    runs += st.runs; failures += st.failures
    if (st.lastMs) { msSum += st.lastMs; msCount++ }
  }

  return (
    <>
      <p className="integrations-note">
        How often NestX fetches fresh data from each service. Shorter intervals mean fresher cards and a little more chatter on your network.
      </p>
      <div className="task-statsbar">
        <Chip>{TASK_DEFS.length} tasks</Chip>
        {runs ? <Chip tone={failures ? 'warn' : 'good'}>{Math.round(((runs - failures) / runs) * 100)}% success</Chip> : null}
        {runs ? <Chip>{runs} runs since start</Chip> : null}
        {failures ? <Chip tone="bad">{failures} failed</Chip> : null}
        {msCount ? <Chip>avg {Math.round(msSum / msCount)} ms</Chip> : null}
      </div>
      <div className="task-list">
        {TASK_DEFS.map((t) => {
          const entry = data?.[t.id]
          const st = entry?.stats
          const detail = [
            entry?.fetchedAt ? `Last fetched ${formatAgo(entry.fetchedAt)}` : null,
            st?.lastMs ? `${st.lastMs} ms` : null,
            st?.runs ? `${st.runs} runs` : null,
            st?.failures ? `${st.failures} failed` : null,
          ].filter(Boolean).join(' · ')
          return (
            <div key={t.id} className="task-row">
              <div className="task-info">
                <div className="card-title">{t.label}</div>
                <div className="card-sub">{t.desc}</div>
                {detail ? <div className="card-sub">{detail}</div> : null}
              </div>
              <span className="port-chip">{t.sourceName}</span>
              <Button variant="outline" size="sm" className="head-btn" disabled={running === t.id} onClick={async () => {
                setRunning(t.id)
                try {
                  const r = await runTask(t.id)
                  await refreshData()
                  if (r.ok) notify(`${t.label} refreshed`)
                  else if (r.error === 'notConfigured') notify(`${t.label}: not configured yet`)
                  else notify(r.error || `${t.label} failed`)
                } catch { notify('The NestX server is unreachable') } finally { setRunning(null) }
              }}>
                {running === t.id ? <><Spinner data-icon="inline-start" />Running…</> : 'Run now'}
              </Button>
              <select
                className="select"
                aria-label={`Fetch interval for ${t.label}`}
                value={draft.tasks[t.id].interval}
                onChange={(e) => {
                  setDraft({ ...draft, tasks: { ...draft.tasks, [t.id]: { interval: Number(e.target.value) } } })
                  markDirty()
                }}
              >
                {INTERVAL_PRESETS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
              </select>
            </div>
          )
        })}
      </div>
    </>
  )
}

// ---------- page frame ----------

const TAB_IDS = ['general', 'dashboard', 'cards', 'integrations', 'widgets', 'tasks', 'appearance'] as const

export function SettingsPage() {
  const booted = useStore((s) => s.booted)
  const [tab, setTab] = useState<string>('general')
  const [draft, setDraftState] = useState<Draft | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)

  const effectiveDraft = useMemo(() => draft || draftFromSaved(), [draft, booted])

  const setDraft = (d: Draft) => setDraftState(d)
  const markDirty = () => setDirty(true)

  const save = async () => {
    if (!draft) return
    setSaving(true)
    const ok = await saveDraftSections({ integrations: draft.integrations, tasks: draft.tasks, widgets: draft.widgets })
    setSaving(false)
    if (ok) {
      setDraftState(null)
      setDirty(false)
      notify('Settings saved')
    }
  }

  const discard = () => {
    setDraftState(null)
    setDirty(false)
  }

  return (
    <main className="view">
      <header className="settings-head"><h1>Settings</h1></header>
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          {TAB_IDS.map((id) => (
            <TabsTrigger key={id} value={id}>{id[0].toUpperCase() + id.slice(1)}</TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <div className="mt-5">
        {tab === 'general' && <GeneralTab />}
        {tab === 'dashboard' && <DashboardTab />}
        {tab === 'cards' && <CardsTab />}
        {tab === 'integrations' && <IntegrationsTab draft={effectiveDraft} setDraft={(d) => { setDraft(d) }} markDirty={markDirty} />}
        {tab === 'widgets' && <WidgetsTab draft={effectiveDraft} setDraft={(d) => { setDraft(d) }} markDirty={markDirty} />}
        {tab === 'tasks' && <TasksTab draft={effectiveDraft} setDraft={(d) => { setDraft(d) }} markDirty={markDirty} />}
        {tab === 'appearance' && <AppearanceTab />}
      </div>
      {dirty && (
        <div className="savebar">
          <span className="savebar-text">You have unsaved changes</span>
          <div className="savebar-actions">
            <Button variant="ghost" onClick={discard}>Discard</Button>
            <Button disabled={saving} onClick={save}>{saving ? <><Spinner data-icon="inline-start" />Saving…</> : 'Save changes'}</Button>
          </div>
        </div>
      )}
    </main>
  )
}
