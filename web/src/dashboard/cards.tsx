// All cards: header count, body (composed from the anatomy components),
// and per-card settings dialog content. The registry at the bottom is what the
// grid renders from.
import { createContext, Fragment, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field, FieldLabel, FieldDescription, FieldGroup } from '@/components/ui/field'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Spinner } from '@/components/ui/spinner'
import { Slider } from '@/components/ui/slider'
import { AnimatedList, Chip, CompactRow, ListRow, PosterStrip, ProgressBar, CardStates, EmptyNest, SearchForm, SeerrLink } from '@/components/anatomy'
import { AudioIcon, CcIcon, VideoIcon, PLATFORM_ICONS, platformKey } from '@/lib/icons'
import { Film, Tv, Play, Pause, LoaderCircle, Music, Image as ImageIcon, Radio, Library as LibraryIcon, Star, Clapperboard, MonitorPlay, Disc3, Sparkles, Cpu, Thermometer, MemoryStick, HardDrive, Activity, Network, Clock, ListOrdered, ShieldCheck } from 'lucide-react'
import { artUrl, dockerAction, downloadsAction, requestAction, runSpeedtest, testAllIndexers } from '@/lib/api'
import { flushLayoutSave } from '@/lib/layout'
import {
  useStore, cardSetting, saveCardSettings, notify, refreshData, setTaskEntry, toTime, isDateOnly, getState,
  formatAgo, formatWatchTime, formatClock, formatMbps, formatResolution, formatSizeMb, MEDIA_TYPE_LABELS, SERVICES,
  formatBytes, formatBytesOf, formatRate, formatUptime, usageColor, usageTone, seerrLink,
  currentDashboards, saveDashboards, placeInLayout, uid, DEFAULT_CARD_SIZE,
} from '@/lib/store'

// ---------- shared bits ----------

function agoChip(ts: number) {
  return <Chip>{formatAgo(ts)}</Chip>
}

function decisionChip(decision: string | null) {
  if (decision === 'transcode') return <Chip tone="bad">Transcode</Chip>
  if (decision === 'copy') return <Chip tone="warn">Direct Stream</Chip>
  if (decision) return <Chip tone="good">Direct Play</Chip>
  return null
}

export function useEntry(taskId: string) {
  return useStore((s) => (s.data ? s.data[taskId] : null))
}

export function FitField({ cardId }: { cardId: string }) {
  const on = useStore((s) => cardSetting(cardId, 'fitContent', false) === true)
  return (
    <Field orientation="horizontal">
      <FieldLabel htmlFor={`fit-${cardId}`}>Fit height to content</FieldLabel>
      <Switch id={`fit-${cardId}`} checked={on} onCheckedChange={(v: boolean) => saveCardSettings(cardId, { fitContent: v })} />
    </Field>
  )
}

function FitOnlySettings() {
  const cardId = useCardId()
  return <FieldGroup><FitField cardId={cardId} /></FieldGroup>
}

export function ViewModeField({ cardId, modes, fallback, hint }: { cardId: string; modes: { value: string; label: string }[]; fallback: string; hint: string }) {
  const mode = useStore((s) => cardSetting(cardId, 'viewMode', fallback))
  return (
    <Field>
      <FieldLabel>View mode</FieldLabel>
      <ToggleGroup variant="outline" size="sm" value={[mode]} onValueChange={(v: any[]) => { if (v[0]) saveCardSettings(cardId, { viewMode: v[0] }) }}>
        {modes.map((m) => <ToggleGroupItem key={m.value} value={m.value}>{m.label}</ToggleGroupItem>)}
      </ToggleGroup>
    </Field>
  )
}

// ---------- active streams ----------

function streamBadges(s: any) {
  const out: any[] = []
  if (s.transcodeDecision === 'transcode') out.push(<Chip key="tc" tone="bad">Transcode</Chip>)
  else if (s.transcodeDecision === 'copy') out.push(<Chip key="tc" tone="warn">Direct Stream</Chip>)
  else if (s.transcodeDecision) out.push(<Chip key="tc" tone="good">Direct Play</Chip>)
  const res = s.streamResolution && s.streamResolution !== s.resolution
    ? `${formatResolution(s.resolution)} → ${formatResolution(s.streamResolution)}`
    : s.resolution ? formatResolution(s.resolution) : null
  if (res) out.push(<Chip key="res" icon={<VideoIcon />}>{res}</Chip>)
  const aLang = s.audioLanguageCode || s.audioLanguage
  if (aLang) out.push(<Chip key="aud" icon={<AudioIcon />} title={s.audioLanguage || undefined}>{String(aLang).slice(0, 3).toUpperCase()}</Chip>)
  if (s.subtitleLanguage || s.subtitleCode) {
    const code = String(s.subtitleCode || s.subtitleLanguage.slice(0, 3)).toUpperCase()
    out.push(<Chip key="sub" icon={<CcIcon />} title={`Subtitles · ${s.subtitleLanguage || code}`}>{code}</Chip>)
  }
  return out
}

function StreamStateIcon({ state: st }: { state: string }) {
  const cls = st === 'playing' ? 'good' : st === 'paused' ? '' : 'warn'
  const label = st ? st[0].toUpperCase() + st.slice(1) : 'Unknown'
  const Icon = st === 'paused' ? Pause : st === 'buffering' ? LoaderCircle : Play
  return (
    <div className={`stream-state ${cls}`} role="img" title={label} aria-label={label}>
      <Icon fill={st === 'buffering' ? 'none' : 'currentColor'} strokeWidth={st === 'buffering' ? 2.5 : 0} className={st === 'buffering' ? 'animate-spin' : undefined} />
    </div>
  )
}

function PlatformIcon({ s }: { s: any }) {
  const Icon = PLATFORM_ICONS[platformKey(s)]
  return <span className="platform-ic" title={s.player || ''}>{Icon ? <Icon /> : null}</span>
}

function ActiveStreamsCount() {
  const entry = useEntry('activeStreams')
  if (!entry || !entry.ok || !entry.data.streamCount) return null
  const { streamCount, wanBandwidthKbps, lanBandwidthKbps } = entry.data
  return (
    <>
      {streamCount} stream{streamCount === 1 ? '' : 's'}
      {wanBandwidthKbps ? <Chip tone="warn">WAN {(wanBandwidthKbps / 1000).toFixed(1)} Mbps</Chip> : null}
      {lanBandwidthKbps ? <Chip tone="good">LAN {(lanBandwidthKbps / 1000).toFixed(1)} Mbps</Chip> : null}
    </>
  )
}

function ActiveStreamsBody() {
  const cardId = useCardId()
  const entry = useEntry('activeStreams')
  const compact = useStore((s) => cardSetting(cardId, 'viewMode', 'list') === 'compact')
  const gate = CardStates({ entry, connectText: 'Connect Tautulli to see who is watching.' })
  if (gate) return gate
  const sessions = entry.data.sessions as any[]
  // Nothing playing is the normal state, so the body stays empty: no art, no line of
  // text, which lets fit to content collapse the card down to its header.
  if (!sessions.length) return null
  if (compact) {
    return (
      <AnimatedList>
        {sessions.map((s) => (
          <div key={s.id} className={'stream compact' + (s.state === 'paused' ? ' paused' : '')}>
            <CompactRow
              lead={<>
                <span className={'sdot ' + (s.state === 'playing' ? 'good' : s.state === 'paused' ? '' : 'warn')} title={s.state || ''} />
                <span className="c-user">{s.user}</span>
              </>}
              primary={s.title}
              primaryTitle={s.title}
              badges={<>
                {s.transcodeDecision === 'transcode' ? <Chip tone="bad" title="Transcode">TC</Chip>
                  : s.transcodeDecision === 'copy' ? <Chip tone="warn" title="Direct Stream">DS</Chip>
                  : s.transcodeDecision ? <Chip tone="good" title="Direct Play">DP</Chip> : null}
                <span className="c-pct">{Math.round(s.progress)}%</span>
              </>}
            />
            <ProgressBar progress={s.progress} slim label={`${s.title}, ${s.user}`} />
          </div>
        ))}
      </AnimatedList>
    )
  }
  return (
    <AnimatedList>
      {sessions.map((s) => (
        <ListRow
          key={s.id}
          className={s.state === 'paused' ? 'paused' : ''}
          lead={<StreamStateIcon state={s.state} />}
          title={s.mediaType === 'movie' && s.year ? `${s.title} (${s.year})` : s.title}
          titleRight={<div className="chips">{streamBadges(s)}</div>}
          subLeft={<>{s.user}<PlatformIcon s={s} /></>}
          subCenter={<ProgressBar progress={s.progress} glow pct label={`${s.title}, ${s.user}`} />}
          subRight={<span className="stream-time">{formatClock(s.viewOffsetMs)} / {formatClock(s.durationMs)}</span>}
        />
      ))}
    </AnimatedList>
  )
}

// ---------- recently added / watch history (posters shared) ----------

function PosterTile({ thumb, title, sub, when, seerr, className }: { thumb: string | null; title: string; sub?: string; when: number; seerr?: string | null; className?: string }) {
  return (
    <div className={'ra-poster' + (className ? ` ${className}` : '')} title={`${title}${sub ? ' · ' + sub : ''}`}>
      {thumb
        ? <img src={artUrl(thumb, 240, 360)} alt={`${title}${sub ? `, ${sub}` : ''}, ${formatAgo(when)}`} loading="lazy" draggable={false} />
        : <div className="ra-noart">{(title || '?')[0]}</div>}
      <span className="ra-when">{formatAgo(when)}</span>
      <SeerrLink href={seerr || null} />
    </div>
  )
}

function RecentlyAddedBody() {
  const cardId = useCardId()
  const entry = useEntry('recentlyAdded')
  const mode = useStore((s) => cardSetting(cardId, 'viewMode', 'posters'))
  const items = (entry?.ok ? entry.data.items : []) as any[]
  const gate = CardStates({ entry, connectText: 'Connect Tautulli to see what just landed.' })
  if (gate) return gate
  if (!items.length) return <EmptyNest text="Nothing new in the nest" />
  if (mode === 'compact') {
    return (
      <AnimatedList>
        {items.map((i) => (
          <CompactRow key={i.id} primary={i.title} primaryTitle={i.sub || ''}
            badges={<><Chip>{MEDIA_TYPE_LABELS[i.mediaType] || i.mediaType}</Chip>{agoChip(i.addedAt)}</>} />
        ))}
      </AnimatedList>
    )
  }
  if (mode === 'list') {
    return (
      <AnimatedList>
        {items.map((i) => (
          <ListRow
            key={i.id}
            thumbUrl={i.thumb ? artUrl(i.thumb, 80, 120) : null}
            fallbackChar={(i.title || '?')[0]}
            title={i.title}
            titleRight={<Chip>{MEDIA_TYPE_LABELS[i.mediaType] || i.mediaType}</Chip>}
            subLeft={i.sub || ''}
            subRight={agoChip(i.addedAt)}
          />
        ))}
      </AnimatedList>
    )
  }
  return (
    <PosterStrip scrollKey={cardId}>
      <AnimatedList>{items.map((i) => <PosterTile key={i.id} thumb={i.thumb} title={i.title} sub={i.sub} when={i.addedAt} seerr={seerrLink(i)} />)}</AnimatedList>
    </PosterStrip>
  )
}

function WatchHistoryBody() {
  const cardId = useCardId()
  const entry = useEntry('watchHistory')
  const mode = useStore((s) => cardSetting(cardId, 'viewMode', 'list'))
  const excludeMusic = useStore((s) => cardSetting(cardId, 'excludeMusic', false) === true)
  // the task ships the deep list; each card drops music itself and keeps its own 30
  const items = ((entry?.ok ? entry.data.items : []) as any[])
    .filter((i) => !excludeMusic || i.mediaType !== 'track')
    .slice(0, 30)
  const gate = CardStates({ entry, connectText: 'Connect Tautulli to see what was watched.' })
  if (gate) return gate
  if (!items.length) return <EmptyNest text="Nothing watched yet" />
  if (mode === 'posters') {
    return (
      <PosterStrip scrollKey={cardId}>
        <AnimatedList>{items.map((i) => <PosterTile key={i.id} thumb={i.thumb} title={i.title} sub={i.user} when={i.watchedAt} seerr={seerrLink(i)} />)}</AnimatedList>
      </PosterStrip>
    )
  }
  return (
    <AnimatedList>
      {items.map((i) => (
        <ListRow
          key={i.id}
          thumbUrl={i.thumb ? artUrl(i.thumb, 80, 120) : null}
          fallbackChar={(i.title || '?')[0]}
          title={i.title}
          titleRight={decisionChip(i.transcodeDecision)}
          subLeft={i.user}
          subCenter={<ProgressBar progress={i.percent} slim title={`${Math.round(i.percent)}% watched`} label={`${i.title} watched`} />}
          subRight={agoChip(i.watchedAt)}
        />
      ))}
    </AnimatedList>
  )
}

// ---------- jelly requests ----------

const REQUEST_BADGES: Record<string, [string, string]> = {
  available: ['good', 'Available'],
  partial: ['good', 'Partial'],
  approved: ['info', 'Approved'],
  declined: ['bad', 'Rejected'],
  deleted: ['bad', 'Deleted'],
  pending: ['warn', 'Pending'],
  unknown: ['', 'Unknown'],
}

function RequestActions({ item }: { item: any }) {
  const [busy, setBusy] = useState(false)
  const act = async (action: 'approve' | 'decline') => {
    setBusy(true)
    try {
      const resp = await requestAction(item.id, action)
      if (resp.ok) {
        setTaskEntry('jellyRequests', resp.task)
        notify(action === 'approve' ? `${item.title} approved` : `${item.title} rejected`, 'ok')
      } else {
        notify(`${item.title} not updated: ${resp.error || 'Seerr did not answer, check it in Settings → Integrations'}`, 'error')
      }
    } catch {
      notify(`${item.title} not updated, reload the page and try again`, 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="req-actions">
      <button type="button" className="req-btn approve" title="Approve" aria-label={`Approve ${item.title}`} disabled={busy} onClick={() => act('approve')}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
      </button>
      <button type="button" className="req-btn decline" title="Reject" aria-label={`Reject ${item.title}`} disabled={busy} onClick={() => act('decline')}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
      </button>
    </div>
  )
}

function JellyRequestsCount() {
  const entry = useEntry('jellyRequests')
  if (!entry || !entry.ok || !entry.data.items.length) return null
  const pending = entry.data.items.filter((i: any) => i.status === 'pending').length
  if (!pending) return null
  return <Chip tone="warn">{pending} pending</Chip>
}

// Touch screens have no hover: the first tap on a pending poster reveals its
// approve/reject pair, a tap anywhere else hides it again.
const NO_HOVER = typeof matchMedia === 'function' ? matchMedia('(hover: none)') : null

function RequestPosterTile({ item, className }: { item: any; className?: string }) {
  const [tone, label] = REQUEST_BADGES[item.status] || REQUEST_BADGES.pending
  const [revealed, setRevealed] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const pending = item.status === 'pending'
  useEffect(() => {
    if (!revealed) return
    const away = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setRevealed(false) }
    document.addEventListener('pointerdown', away, true)
    return () => document.removeEventListener('pointerdown', away, true)
  }, [revealed])
  const name = item.year ? `${item.title} (${item.year})` : item.title
  return (
    <div ref={ref} className={'ra-poster' + (revealed ? ' revealed' : '') + (className ? ` ${className}` : '')} title={`${name}${item.is4k ? ' · 4K' : ''} · ${item.user}`}
      onClick={() => { if (pending && NO_HOVER?.matches && !revealed) setRevealed(true) }}>
      {item.posterPath
        ? <img src={`https://image.tmdb.org/t/p/w342${item.posterPath}`} alt={`${name}${item.is4k ? ', 4K' : ''}, requested by ${item.user}, ${label}`} loading="lazy" draggable={false} />
        : <div className="ra-noart">{(item.title || '?')[0]}</div>}
      {item.is4k ? <span className="ra-4k">4K</span> : null}
      <span className={'ra-when' + (tone ? ` ${tone}` : '')}>{label}</span>
      {item.status === 'pending' ? <div className="pv-actions"><RequestActions item={item} /></div> : null}
      <SeerrLink href={seerrLink(item)} />
    </div>
  )
}

function JellyRequestsBody() {
  const cardId = useCardId()
  const entry = useEntry('jellyRequests')
  const mode = useStore((s) => cardSetting(cardId, 'viewMode', 'list'))
  const items = (entry?.ok ? entry.data.items : []) as any[]
  const gate = CardStates({ entry, connectText: 'Connect Seerr to see media requests.' })
  if (gate) return gate
  if (!items.length) return <EmptyNest text="No requests" />
  if (mode === 'posters') {
    return (
      <PosterStrip scrollKey={cardId}>
        <AnimatedList>{items.map((i) => <RequestPosterTile key={i.id} item={i} />)}</AnimatedList>
      </PosterStrip>
    )
  }
  return (
    <AnimatedList>
      {items.map((i) => {
        const [tone, label] = REQUEST_BADGES[i.status] || REQUEST_BADGES.pending
        return (
          <ListRow
            key={i.id}
            thumbUrl={i.posterPath ? `https://image.tmdb.org/t/p/w185${i.posterPath}` : null}
            fallbackChar={(i.title || '?')[0]}
            title={i.year ? `${i.title} (${i.year})` : i.title}
            titleRight={<>{i.is4k ? <Chip>4K</Chip> : null}<Chip tone={tone}>{label}</Chip></>}
            subLeft={i.user}
            subRight={<>
              {i.status === 'pending' ? <RequestActions item={i} /> : null}
              {agoChip(i.requestedAt)}
            </>}
          />
        )
      })}
    </AnimatedList>
  )
}

// ---------- downloads ----------

const DOWNLOAD_STATUS_TONE: Record<string, string> = { Downloading: 'good', Paused: 'warn' }

function DownloadsCount() {
  const entry = useEntry('downloads')
  if (!entry || !entry.ok || !entry.data.items.length) return null
  const { items, speedKbps, paused } = entry.data
  // queue totals come from SABnzbd itself; an older server hands only the slots
  const count: number = entry.data.count || items.length
  const leftMb: number = entry.data.leftMb ?? items.reduce((sum: number, i: any) => sum + (i.leftMb || 0), 0)
  const totalMb: number = entry.data.totalMb ?? items.reduce((sum: number, i: any) => sum + (i.sizeMb || 0), 0)
  return (
    <>
      {count} in queue
      {leftMb > 0 ? <Chip title={`${formatSizeMb(leftMb)} of ${formatSizeMb(totalMb)} still to download`}>{formatSizeMb(leftMb)} left</Chip> : null}
      {paused ? <Chip tone="warn">Paused</Chip> : speedKbps ? <Chip tone="good">{(speedKbps / 1024).toFixed(1)} MB/s</Chip> : null}
    </>
  )
}

function DownloadsBody() {
  const cardId = useCardId()
  const entry = useEntry('downloads')
  const compact = useStore((s) => cardSetting(cardId, 'viewMode', 'list') === 'compact')
  const gate = CardStates({ entry, connectText: 'Connect SABnzbd to watch your downloads.' })
  if (gate) return gate
  const items = entry.data.items as any[]
  // An empty queue is the normal state, the body collapses instead of announcing it.
  if (!items.length) return null
  if (compact) {
    return (
      <AnimatedList>
        {items.map((i) => (
          <CompactRow
            key={i.id}
            primary={i.name}
            primaryTitle={i.name}
            center={<ProgressBar progress={i.percent} slim extraClass="dl-bar" title={`${Math.round(i.percent)}%`} label={i.name} />}
            badges={<>
              <span className="c-pct">{Math.round(i.percent)}%</span>
              {i.timeleft ? <Chip>{i.timeleft}</Chip> : null}
            </>}
          />
        ))}
      </AnimatedList>
    )
  }
  return (
    <AnimatedList>
      {items.map((i) => (
        <ListRow
          key={i.id}
          title={i.name}
          titleRight={<Chip tone={DOWNLOAD_STATUS_TONE[i.status] || ''}>{i.status}</Chip>}
          subLeft={`${formatSizeMb(i.sizeMb - i.leftMb)} of ${formatSizeMb(i.sizeMb)}${i.category ? ` · ${i.category}` : ''}`}
          subCenter={<ProgressBar progress={i.percent} slim title={`${Math.round(i.percent)}%`} label={i.name} />}
          subRight={i.timeleft ? <Chip>{i.timeleft}</Chip> : null}
        />
      ))}
    </AnimatedList>
  )
}

// ---------- speed tests ----------

function speedChips(i: any) {
  if (i.failed) return <Chip tone="bad">Failed</Chip>
  return (
    <>
      <Chip tone="good" className="spd">↓ {formatMbps(i.downloadMbps)} Mbps</Chip>
      <Chip tone="warn" className="spd">↑ {formatMbps(i.uploadMbps)} Mbps</Chip>
    </>
  )
}

function SpeedtestsCount() {
  const entry = useEntry('speedtests')
  if (!entry || !entry.ok || !entry.data.items.length) return null
  const latest = entry.data.items.find((i: any) => !i.failed)
  if (!latest) return <Chip tone="bad">Last test failed</Chip>
  return (
    <>
      <Chip tone="good">↓ {formatMbps(latest.downloadMbps)} Mbps</Chip>
      <Chip tone="warn">↑ {formatMbps(latest.uploadMbps)} Mbps</Chip>
    </>
  )
}

function SpeedtestsBody() {
  const cardId = useCardId()
  const entry = useEntry('speedtests')
  const compact = useStore((s) => cardSetting(cardId, 'viewMode', 'list') === 'compact')
  const gate = CardStates({ entry, connectText: 'Connect Speedtest Tracker (with an API token) to see results.' })
  if (gate) return gate
  const items = entry.data.items as any[]
  if (!items.length) return <EmptyNest text="No speed tests yet" />
  if (compact) {
    return (
      <AnimatedList>
        {items.map((i) => (
          <CompactRow key={i.id} primary={i.server || 'Speed test'} primaryTitle={i.server || ''}
            badges={<>{speedChips(i)}<Chip className="spd-ago">{formatAgo(i.when)}</Chip></>} />
        ))}
      </AnimatedList>
    )
  }
  return (
    <AnimatedList>
      {items.map((i) => (
        <ListRow key={i.id} title={i.server || 'Speed test'} titleRight={speedChips(i)}
          subLeft={i.failed ? 'Speed test' : `${i.ping} ms ping`} subRight={agoChip(i.when)} />
      ))}
    </AnimatedList>
  )
}

// ---------- calendar ----------

const CAL_MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']

// How a movie is arriving: an icon-only chip keeps the row quiet, the label
// lives in the tooltip. Series rows have no release type and get no chip.
const RELEASE_BADGES: Record<string, { Icon: any; label: string }> = {
  cinema: { Icon: Clapperboard, label: 'In cinemas' },
  digital: { Icon: MonitorPlay, label: 'Digital release' },
  physical: { Icon: Disc3, label: 'Physical release' },
}

function releaseChip(item: any) {
  const r = item.release ? RELEASE_BADGES[item.release] : null
  if (!r) return null
  return <Chip icon={<r.Icon />} title={r.label}>{''}</Chip>
}

// The server flags episode 1 of a season; the first season of all reads as a new
// show. List rows spell it out, compact rows keep the icon and tooltip only.
const PREMIERE_LABELS: Record<string, string> = { season: 'New season', series: 'New show' }

function premiereChip(item: any, iconOnly = false) {
  const label = item.premiere ? PREMIERE_LABELS[item.premiere] : null
  if (!label) return null
  return <Chip tone="good" icon={<Sparkles />} title={label}>{iconOnly ? '' : label}</Chip>
}
const CAL_DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']

// Intl.RelativeTimeFormat with numeric:'auto' produces the words themselves:
// "today", "yesterday", "tomorrow" in the browser's language.
const REL_DAY = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })

function calDayDiff(when: number): number {
  const startOf = (t: number) => new Date(t).setHours(0, 0, 0, 0)
  return Math.round((startOf(when) - startOf(Date.now())) / 86400000)
}

function relDayLabel(diff: number): string {
  const s = REL_DAY.format(diff, 'day')
  return s.charAt(0).toUpperCase() + s.slice(1)
}

// The task fetches the widest window with every release type, once; each
// Calendar card narrows that to its own settings here, so several cards on a
// tab share one run. Movies keep the day of slack the server gives Radarr's
// date-only stamps; series air at an exact time and get none.
function useCalendarItems(cardId: string, entry: any): any[] {
  const lookAhead = useStore((s) => Number(cardSetting(cardId, 'lookAhead', 14)))
  const lookBehind = useStore((s) => Number(cardSetting(cardId, 'lookBehind', 0)))
  const showCinema = useStore((s) => cardSetting(cardId, 'showCinema', true) !== false)
  const showDigital = useStore((s) => cardSetting(cardId, 'showDigital', true) !== false)
  const showPhysical = useStore((s) => cardSetting(cardId, 'showPhysical', true) !== false)
  const mediaFilter = useStore((s) => cardSetting(cardId, 'mediaFilter', 'all'))
  const all = (entry?.ok ? entry.data.items : []) as any[]
  return useMemo(() => {
    const DAY = 86400000
    const start = new Date().setHours(0, 0, 0, 0) - lookBehind * DAY
    const end = Date.now() + lookAhead * DAY
    const show: Record<string, boolean> = { cinema: showCinema, digital: showDigital, physical: showPhysical }
    return all.filter((i) => {
      if (mediaFilter !== 'all' && i.mediaType !== mediaFilter) return false
      const when = toTime(i.when)
      // a date-only release (C6) is local midnight already, so it needs no slack
      const slack = i.mediaType === 'movie' && !i.allDay ? DAY : 0
      return i.mediaType === 'movie'
        ? show[i.release] !== false && when >= start - slack && when <= end
        : when >= start && when <= end
    }).slice(0, 60)
  }, [all, lookAhead, lookBehind, showCinema, showDigital, showPhysical, mediaFilter])
}

// "next 14 days", or "3 days back, 14 ahead" while look-behind is on
function calendarRange(lookAhead: number, lookBehind: number): string {
  return lookBehind > 0 ? `${lookBehind} days back, ${lookAhead} ahead` : `next ${lookAhead} days`
}

function CalendarCount() {
  const cardId = useCardId()
  const entry = useEntry('calendar')
  const lookAhead = useStore(() => Number(cardSetting(cardId, 'lookAhead', 14)))
  const lookBehind = useStore(() => Number(cardSetting(cardId, 'lookBehind', 0)))
  const items = useCalendarItems(cardId, entry)
  if (!entry || !entry.ok || !items.length) return null
  return <>{calendarRange(lookAhead, lookBehind)}</>
}

function timeChip(i: any, d: Date) {
  // a date-only release has no time of day worth showing
  if (i.allDay || isDateOnly(i.when)) return null
  return <Chip>{d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</Chip>
}

function CalendarBody() {
  const cardId = useCardId()
  const entry = useEntry('calendar')
  const lookAhead = useStore(() => Number(cardSetting(cardId, 'lookAhead', 14)))
  const lookBehind = useStore(() => Number(cardSetting(cardId, 'lookBehind', 0)))
  const mode = useStore((s) => cardSetting(cardId, 'viewMode', 'list'))
  const items = useCalendarItems(cardId, entry)
  const gate = CardStates({ entry, connectText: 'Connect Radarr or Sonarr to see upcoming releases.' })
  if (gate) return gate
  if (!items.length) {
    return <EmptyNest text={lookBehind > 0
      ? `Nothing scheduled from ${lookBehind} days ago to ${lookAhead} days ahead`
      : `Nothing scheduled in the next ${lookAhead} days`} />
  }
  if (mode === 'compact') {
    return (
      <AnimatedList>
        {items.map((i) => {
          const d = new Date(toTime(i.when))
          const diff = calDayDiff(d.getTime())
          return (
            <CompactRow key={i.id} primary={i.title} primaryTitle={i.info || ''}
              lead={<Chip tone={i.mediaType === 'movie' ? 'film' : 'tv'} icon={i.mediaType === 'movie' ? <Film /> : <Tv />} title={i.mediaType === 'movie' ? 'Movie' : 'Series'}>{''}</Chip>}
              badges={<>
                {premiereChip(i, true)}
                {releaseChip(i)}
                {i.is4k ? <Chip tone="gold">4K</Chip> : null}
                {Math.abs(diff) <= 1
                  ? <Chip tone={diff === 0 ? 'warn' : ''}>{relDayLabel(diff)}</Chip>
                  : <Chip>{CAL_MONTHS[d.getMonth()]} {d.getDate()}</Chip>}
                {timeChip(i, d)}
              </>} />
          )
        })}
      </AnimatedList>
    )
  }
  return (
    <AnimatedList>
      {items.map((i) => {
        const d = new Date(toTime(i.when))
        const diff = calDayDiff(d.getTime())
        return (
          <ListRow
            key={i.id}
            lead={
              <div className={'cal-date' + (diff === 0 ? ' today' : '')} title={d.toLocaleDateString()}>
                <span className="cal-month">{CAL_MONTHS[d.getMonth()]}</span>
                <span className="cal-day">{d.getDate()}</span>
                <span className="cal-dow">{diff === 0 ? 'TODAY' : CAL_DAYS[d.getDay()]}</span>
              </div>
            }
            title={i.title}
            titleRight={<>
              {premiereChip(i)}
              {releaseChip(i)}
              {i.is4k ? <Chip tone="gold">4K</Chip> : null}
              <Chip tone={i.mediaType === 'movie' ? 'film' : 'tv'} icon={i.mediaType === 'movie' ? <Film /> : <Tv />} title={i.mediaType === 'movie' ? 'Movie' : 'Series'}>{''}</Chip>
            </>}
            subLeft={i.info}
            subRight={<>
              {Math.abs(diff) <= 1 ? <Chip tone={diff === 0 ? 'warn' : ''}>{relDayLabel(diff)}</Chip> : null}
              {timeChip(i, d)}
            </>}
          />
        )
      })}
    </AnimatedList>
  )
}

// ---------- indexers ----------

function IndexersCount() {
  const entry = useEntry('indexers')
  if (!entry || !entry.ok || !entry.data.items.length) return null
  const failing = entry.data.items.filter((i: any) => i.failing).length
  return (
    <>
      {entry.data.items.length} indexers
      {failing ? <Chip tone="bad">{failing} failing</Chip> : null}
    </>
  )
}

// "expires in 12d" from a VIP expiration date, toned by how close it is
function expiryChip(value: number | string | null) {
  const ts = toTime(value)
  if (!ts) return null
  const days = Math.ceil((ts - Date.now()) / 86400000)
  const when = new Date(ts).toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' })
  if (days < 0) return <Chip tone="bad" title={`VIP expired ${when}`}>expired</Chip>
  if (days === 0) return <Chip tone="bad" title={`VIP expires ${when}`}>expires today</Chip>
  return <Chip tone={days <= 30 ? 'warn' : ''} title={`VIP expires ${when}`}>{days}d left</Chip>
}

function IndexersSettings() {
  const cardId = useCardId()
  const showExpiry = useStore((s) => cardSetting(cardId, 'showExpiry', true) !== false)
  return (
    <FieldGroup>
      <Field orientation="horizontal">
        <FieldLabel htmlFor="ix-expiry">Show VIP expiry</FieldLabel>
        <Switch id="ix-expiry" checked={showExpiry} onCheckedChange={(v: boolean) => saveCardSettings(cardId, { showExpiry: v })} />
      </Field>
      <FitField cardId={cardId} />
    </FieldGroup>
  )
}

function IndexersBody() {
  const cardId = useCardId()
  const entry = useEntry('indexers')
  const showExpiry = useStore((s) => cardSetting(cardId, 'showExpiry', true) !== false)
  const gate = CardStates({ entry, connectText: 'Connect Prowlarr to watch indexer health.' })
  if (gate) return gate
  const items = entry.data.items as any[]
  if (!items.length) return <EmptyNest text="No indexers configured" />
  return (
    <AnimatedList>
      {items.map((i) => (
        <CompactRow
          key={i.id}
          className={i.enabled ? '' : 'dimmed'}
          primary={i.name}
          primaryTitle={i.privacy || ''}
          center={<span className="wh-flex" />}
          badges={<>
            {showExpiry ? expiryChip(i.vipExpires) : null}
            {i.grabs != null ? <Chip title={i.queries != null ? `${i.queries} queries` : ''}>{i.grabs} grabs</Chip> : null}
            {i.protocol ? <Chip>{i.protocol}</Chip> : null}
            {!i.enabled ? <Chip>Disabled</Chip> : i.failing ? <Chip tone="bad">Failing</Chip> : <Chip tone="good">OK</Chip>}
          </>}
        />
      ))}
    </AnimatedList>
  )
}

// ---------- docker ----------

const DOCKER_STATE_TONES: Record<string, string> = { running: 'good', paused: 'warn', restarting: 'warn' }

function DockerActions({ item }: { item: any }) {
  const [busy, setBusy] = useState(false)
  const act = async (action: 'start' | 'stop' | 'restart') => {
    setBusy(true)
    try {
      const resp = await dockerAction(item.id, action)
      if (resp.ok) {
        setTaskEntry('docker', resp.task)
        notify(`${item.name}: ${action} sent`, 'ok')
      } else {
        notify(`${item.name} did not ${action}: ${resp.error || 'Docker did not answer, check the socket mount'}`, 'error')
      }
    } catch {
      notify(`${item.name} did not ${action}, reload the page and try again`, 'error')
    } finally {
      setBusy(false)
    }
  }
  const running = item.state === 'running' || item.state === 'paused' || item.state === 'restarting'
  return (
    <div className="req-actions">
      {!running && (
        <button type="button" className="req-btn approve" title="Start" aria-label={`Start ${item.name}`} disabled={busy} onClick={() => act('start')}>
          <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.52.86l10.5-6.5a1 1 0 0 0 0-1.72L9.52 4.64A1 1 0 0 0 8 5.5z" /></svg>
        </button>
      )}
      {running && (
        <button type="button" className="req-btn" title="Restart" aria-label={`Restart ${item.name}`} disabled={busy} onClick={() => act('restart')}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M21 12a9 9 0 1 1-2.64-6.36" /><path d="M21 3v6h-6" /></svg>
        </button>
      )}
      {running && (
        <button type="button" className="req-btn decline" title="Stop" aria-label={`Stop ${item.name}`} disabled={busy} onClick={() => act('stop')}>
          <svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="1.5" /></svg>
        </button>
      )}
    </div>
  )
}

function DockerCount() {
  const entry = useEntry('docker')
  if (!entry || !entry.ok || !entry.data.items.length) return null
  const running = entry.data.items.filter((i: any) => i.state === 'running').length
  return <>{running} of {entry.data.items.length} running</>
}

function DockerBody() {
  const entry = useEntry('docker')
  const gate = CardStates({ entry, connectText: 'Mount /var/run/docker.sock into the NestX container to manage Docker.' })
  if (gate) return gate
  const items = entry.data.items as any[]
  if (!items.length) return <EmptyNest text="No containers found" />
  return (
    <AnimatedList>
      {items.map((i) => (
        <CompactRow
          key={i.id}
          className={i.state === 'running' ? '' : 'dimmed'}
          lead={<span className={'sdot' + (DOCKER_STATE_TONES[i.state] === 'good' ? ' good' : DOCKER_STATE_TONES[i.state] === 'warn' ? ' warn' : '')} />}
          primary={i.name}
          primaryTitle={i.image}
          center={<span className="wh-flex" />}
          badges={<>
            <Chip tone={DOCKER_STATE_TONES[i.state] || ''} title={i.status}>{i.state[0].toUpperCase() + i.state.slice(1)}</Chip>
            <DockerActions item={i} />
          </>}
        />
      ))}
    </AnimatedList>
  )
}

// ---------- user stats ----------

const USER_SORTS: Record<string, (a: any, b: any) => number> = {
  plays: (a, b) => (Number(b.plays) || 0) - (Number(a.plays) || 0),
  duration: (a, b) => (Number(b.seconds) || 0) - (Number(a.seconds) || 0),
  name: (a, b) => String(a.name ?? '').localeCompare(String(b.name ?? '')),
}

function UserStatsBody() {
  const cardId = useCardId()
  const entry = useEntry('userStats')
  const sortBy = useStore((s) => cardSetting(cardId, 'sortBy', 'plays'))
  const mode = useStore((s) => cardSetting(cardId, 'viewMode', 'list'))
  const gate = CardStates({ entry, connectText: 'Connect Tautulli to see who watches the most.' })
  if (gate) return gate
  const items = [...(entry.data.items as any[])].sort(USER_SORTS[sortBy] || USER_SORTS.plays)
  if (!items.length) return <EmptyNest text="No plays recorded yet" />
  if (mode === 'compact') {
    return (
      <AnimatedList>
        {items.map((u) => (
          <CompactRow key={u.id}
            lead={u.thumb
              ? <img className="us-avatar sm" src={u.thumb} alt="" loading="lazy" draggable={false} />
              : <div className="us-noavatar sm">{(u.name || '?')[0].toUpperCase()}</div>}
            primary={u.name}
            badges={<><Chip tone="info">{u.plays} plays</Chip><Chip>{formatWatchTime(u.seconds)}</Chip></>} />
        ))}
      </AnimatedList>
    )
  }
  return (
    <AnimatedList>
      {items.map((u) => (
        <ListRow
          key={u.id}
          lead={u.thumb
            ? <img className="us-avatar" src={u.thumb} alt="" loading="lazy" draggable={false} />
            : <div className="us-noavatar">{(u.name || '?')[0].toUpperCase()}</div>}
          title={u.name}
          titleRight={<Chip tone="info">{u.plays} plays</Chip>}
          subLeft={`${formatWatchTime(u.seconds)} watched`}
          subRight={u.lastSeen ? agoChip(u.lastSeen) : null}
        />
      ))}
    </AnimatedList>
  )
}

function UserStatsSettings() {
  const cardId = useCardId()
  const sortBy = useStore((s) => cardSetting(cardId, 'sortBy', 'plays'))
  return (
    <FieldGroup>
      <Field>
        <FieldLabel>Sort by</FieldLabel>
        <ToggleGroup variant="outline" size="sm" value={[sortBy]} onValueChange={(v: any[]) => { if (v[0]) saveCardSettings(cardId, { sortBy: v[0] }) }}>
          <ToggleGroupItem value="plays">Most plays</ToggleGroupItem>
          <ToggleGroupItem value="duration">Watch time</ToggleGroupItem>
          <ToggleGroupItem value="name">Name</ToggleGroupItem>
        </ToggleGroup>
      </Field>
      <ViewModeField cardId={cardId} fallback="list"
        modes={[{ value: 'list', label: 'List' }, { value: 'compact', label: 'Compact' }]}
        hint="List shows avatar, watch time, and last-seen. Compact fits each user on one line." />
      <FitField cardId={cardId} />
      <IntegrationNote service="tautulli" what="The time range the stats cover" />
    </FieldGroup>
  )
}

// ---------- library stats ----------

// Per-type identity: label, lead icon, and the tint class the lead tile wears.
const LIBRARY_META: Record<string, { label: string; noun: string; Icon: any; tile: string }> = {
  movie: { label: 'Movie library', noun: 'movies', Icon: Film, tile: 'lib-movie' },
  show: { label: 'TV library', noun: 'shows', Icon: Tv, tile: 'lib-show' },
  artist: { label: 'Music library', noun: 'artists', Icon: Music, tile: 'lib-artist' },
  photo: { label: 'Photo library', noun: 'photos', Icon: ImageIcon, tile: 'lib-photo' },
  live: { label: 'Live TV', noun: 'channels', Icon: Radio, tile: 'lib-live' },
}
const LIBRARY_META_FALLBACK = { label: 'Library', noun: 'items', Icon: LibraryIcon, tile: 'lib-other' }

function LibraryLead({ type, sm }: { type: string; sm?: boolean }) {
  const meta = LIBRARY_META[type] || LIBRARY_META_FALLBACK
  return <div className={`lib-lead ${meta.tile}${sm ? ' sm' : ''}`}><meta.Icon /></div>
}

// Three fixed columns (total / mid level / leaf level), one tone per column, so
// the chips line up as a table across rows; types without deeper levels leave
// their cells blank.
function LibraryCells({ item }: { item: any }) {
  const meta = LIBRARY_META[item.type] || LIBRARY_META_FALLBACK
  const fmt = (n: any) => (Number(n) || 0).toLocaleString()
  const mid = item.type === 'show' ? 'seasons' : item.type === 'artist' ? 'albums' : null
  const leaf = item.type === 'show' ? 'episodes' : item.type === 'artist' ? 'tracks' : null
  return (
    <div className="lib-cols">
      <Chip tone="info" className="lib">{fmt(item.count)} {meta.noun}</Chip>
      {mid && item.parentCount != null ? <Chip tone="good" className="lib">{fmt(item.parentCount)} {mid}</Chip> : <span />}
      {leaf && item.childCount != null ? <Chip tone="warn" className="lib">{fmt(item.childCount)} {leaf}</Chip> : <span />}
    </div>
  )
}

const LIBRARY_SORTS: Record<string, (a: any, b: any) => number> = {
  name: (a, b) => String(a.name ?? '').localeCompare(String(b.name ?? '')),
  count: (a, b) => (Number(b.count) || 0) - (Number(a.count) || 0),
}

function LibraryStatsBody() {
  const cardId = useCardId()
  const entry = useEntry('libraryStats')
  const mode = useStore((s) => cardSetting(cardId, 'viewMode', 'list'))
  const typeFilter = useStore((s) => cardSetting(cardId, 'typeFilter', 'all'))
  const sortBy = useStore((s) => cardSetting(cardId, 'sortBy', 'name'))
  const gate = CardStates({ entry, connectText: 'Connect Tautulli to see your libraries.' })
  if (gate) return gate
  const items = (entry.data.items as any[])
    .filter((i) => typeFilter === 'all' || i.type === typeFilter)
    .sort(LIBRARY_SORTS[sortBy] || LIBRARY_SORTS.name)
  if (!items.length) return <EmptyNest text="No libraries found" />
  if (mode === 'compact') {
    return (
      <AnimatedList>
        {items.map((i) => (
          <CompactRow key={i.id}
            lead={<LibraryLead type={i.type} sm />}
            primary={i.name}
            primaryTitle={(LIBRARY_META[i.type] || LIBRARY_META_FALLBACK).label}
            badges={<LibraryCells item={i} />} />
        ))}
      </AnimatedList>
    )
  }
  return (
    <AnimatedList>
      {items.map((i) => (
        <ListRow
          key={i.id}
          lead={<LibraryLead type={i.type} />}
          title={i.name}
          subLeft={(LIBRARY_META[i.type] || LIBRARY_META_FALLBACK).label}
          subRight={<LibraryCells item={i} />}
        />
      ))}
    </AnimatedList>
  )
}

function LibraryStatsSettings() {
  const cardId = useCardId()
  const typeFilter = useStore((s) => cardSetting(cardId, 'typeFilter', 'all'))
  const sortBy = useStore((s) => cardSetting(cardId, 'sortBy', 'name'))
  return (
    <FieldGroup>
      <Field>
        <FieldLabel>Show</FieldLabel>
        <ToggleGroup variant="outline" size="sm" value={[typeFilter]} onValueChange={(v: any[]) => { if (v[0]) saveCardSettings(cardId, { typeFilter: v[0] }) }}>
          <ToggleGroupItem value="all">All</ToggleGroupItem>
          <ToggleGroupItem value="movie">Movies</ToggleGroupItem>
          <ToggleGroupItem value="show">TV</ToggleGroupItem>
          <ToggleGroupItem value="artist">Music</ToggleGroupItem>
        </ToggleGroup>
      </Field>
      <Field>
        <FieldLabel>Sort by</FieldLabel>
        <ToggleGroup variant="outline" size="sm" value={[sortBy]} onValueChange={(v: any[]) => { if (v[0]) saveCardSettings(cardId, { sortBy: v[0] }) }}>
          <ToggleGroupItem value="name">Name</ToggleGroupItem>
          <ToggleGroupItem value="count">Item count</ToggleGroupItem>
        </ToggleGroup>
      </Field>
      <ViewModeField cardId={cardId} fallback="list"
        modes={[{ value: 'list', label: 'List' }, { value: 'compact', label: 'Compact' }]}
        hint="List shows library art, type, and per-level counts. Compact fits each library on one line." />
      <FitField cardId={cardId} />
    </FieldGroup>
  )
}

// ---------- poster showcase ----------

function buildShowcaseSlides(data: { activeStreams: any; calendar: any }, pin: boolean): any[] | null {
  if (pin && data.activeStreams?.ok) {
    const sessions = data.activeStreams.data.sessions.filter((s: any) => s.thumb)
    if (sessions.length) {
      return sessions.map((s: any) => ({
        key: `st-${s.id}`,
        poster: artUrl(s.thumb, 400, 600),
        title: s.mediaType === 'movie' && s.year ? `${s.title} (${s.year})` : s.title,
        sub: `${s.user} · ${s.state === 'paused' ? 'Paused' : 'Playing'}`,
        progress: Math.min(100, Math.max(0, s.progress)),
      }))
    }
  }
  const cal = data.calendar
  if (!cal || !cal.ok) return null
  // the showcase spotlights what's coming; look-behind items stay on the calendar card
  const todayStart = new Date().setHours(0, 0, 0, 0)
  return cal.data.items.filter((i: any) => i.poster && toTime(i.when) >= todayStart).slice(0, 15).map((i: any) => ({
    key: i.id,
    poster: i.poster,
    title: i.title,
    sub: `${i.premiere ? `${PREMIERE_LABELS[i.premiere]} · ` : ''}${i.info} · ${new Date(toTime(i.when)).toLocaleDateString([], { month: 'short', day: 'numeric' })}`,
    progress: null,
  }))
}

function Slide({ slide, anim, posterFit }: { slide: any; anim?: string; posterFit: string }) {
  const image = slide.poster ? { backgroundImage: `url("${slide.poster.replace(/["\\\n]/g, encodeURIComponent as any)}")` } : undefined
  return (
    <div className={'sc-slide' + (anim ? ` ${anim}` : '')}>
      {/* fill crops to cover the card; blur/plain letterbox the whole poster,
          blur backs it with a soft oversized copy of the same art */}
      {posterFit === 'blur' && image ? <div className="sc-img-bg" style={image} /> : null}
      <div className={'sc-img' + (posterFit !== 'fill' ? ' sc-contain' : '')} style={image} />
      <div className="sc-info">
        <div className="sc-title">{slide.title}</div>
        <div className="sc-sub">{slide.sub}</div>
        {slide.progress != null ? <ProgressBar progress={slide.progress} slim extraClass="sc-progress" label={slide.title} /> : null}
      </div>
    </div>
  )
}

function ShowcaseBody() {
  const cardId = useCardId()
  // only the two feeds the showcase reads, so other tasks' polls leave it alone
  const streams = useEntry('activeStreams')
  const calendar = useEntry('calendar')
  const pin = useStore((s) => cardSetting(cardId, 'pinStreams', true) === true)
  const rotate = useStore((s) => cardSetting(cardId, 'rotate', 10))
  const transition = useStore((s) => cardSetting(cardId, 'transition', 'fade'))
  const posterFit = useStore((s) => cardSetting(cardId, 'posterFit', 'blur'))

  const slides = useMemo(() => buildShowcaseSlides({ activeStreams: streams, calendar }, pin), [streams, calendar, pin])
  const slidesKey = slides ? slides.map((s) => s.key).join('|') : ''
  const slidesRef = useRef(slides)
  slidesRef.current = slides

  const [index, setIndex] = useState(0)
  const [prev, setPrev] = useState<number | null>(null)
  const indexRef = useRef(0)
  indexRef.current = index

  useEffect(() => {
    setIndex(0)
    setPrev(null)
    indexRef.current = 0
    if (!slidesKey || slidesKey.indexOf('|') === -1) return
    const t = setInterval(() => {
      const list = slidesRef.current
      if (!list || list.length < 2) return
      const cur = indexRef.current
      setPrev(cur)
      setIndex((cur + 1) % list.length)
    }, Math.max(3, rotate) * 1000)
    return () => clearInterval(t)
  }, [slidesKey, rotate])

  useEffect(() => {
    if (prev === null) return
    const t = setTimeout(() => setPrev(null), 700)
    return () => clearTimeout(t)
  }, [prev, index])

  if (slides === null) {
    const gate = CardStates({ entry: calendar, connectText: 'Connect Radarr or Sonarr to see upcoming posters.' })
    if (gate) return gate
  }
  if (!slides || !slides.length) return <EmptyNest text="No posters to show yet" />
  const current = slides[index % slides.length]
  const prevSlide = prev !== null ? slides[prev % slides.length] : null
  return (
    <div className="sc-stage" data-effect={transition}>
      {prevSlide ? <Slide key={`out-${prevSlide.key}-${prev}`} slide={prevSlide} anim="sc-anim-exit" posterFit={posterFit} /> : null}
      <Slide key={`in-${current.key}-${index}`} slide={current} anim={prevSlide ? 'sc-anim-enter' : undefined} posterFit={posterFit} />
    </div>
  )
}

// ---------- card instances ----------

// Any card can sit on a tab more than once. The first copy keeps the bare
// card id; every further copy is "<cardId>-<uid>" with settings of its own,
// and all of them read the base card's task data. Card ids never contain a
// dash, so the base is everything before the first one. CardIdContext carries
// the instance id into the shared Body/Count/Settings components.
export const CardIdContext = createContext<string>('')
const INSTANCE_ID = /^([A-Za-z][A-Za-z0-9]*)-[A-Za-z0-9-]{1,64}$/

export function baseCardId(id: string): string | null {
  if (CARDS[id]) return id
  const m = INSTANCE_ID.exec(id)
  return m && CARDS[m[1]] ? m[1] : null
}

export function cardDef(id: string) {
  const base = baseCardId(id)
  return base ? CARDS[base] : undefined
}

export function isIframeId(id: string): boolean {
  return baseCardId(id) === 'iframe'
}

export function useCardId(): string {
  return useContext(CardIdContext)
}

// cards created and listed in Settings, Dashboard rather than the + picker
export const MANAGED_CARDS = new Set(['iframe', 'search'])

// Puts a card on a tab. Every placement has settings of its own: the bare id
// may sit on one tab only, so any further placement, on that tab or another,
// becomes a copy with a fresh id, seeded with the settings (and, on the same
// tab, the size) of the card it was added next to. Settings post first, then
// the placement, because the server drops settings of a copy no tab shows.
export async function placeCard(id: string, tabId: string): Promise<boolean> {
  // a queued grid save must not land between the two posts below
  await flushLayoutSave()
  const dashboards = currentDashboards()
  const onTab = dashboards.find((d) => d.id === tabId)?.layout.find((n: any) => baseCardId(n.id) === id) || null
  const bareUsed = dashboards.some((d) => d.layout.some((n: any) => n.id === id))
  let newId = id
  let size: { w: number; h: number } = DEFAULT_CARD_SIZE
  if (bareUsed || onTab) {
    newId = `${id}-${uid()}`
    const source = onTab || dashboards.flatMap((d) => d.layout).find((n: any) => n.id === id)
    if (onTab) size = { w: onTab.w, h: onTab.h }
    const copy = { ...(getState().config.cards[source?.id || id] || {}) }
    // a copied title would defeat the point
    delete copy.title
    if (Object.keys(copy).length && !(await saveCardSettings(newId, copy))) return false
  }
  return saveDashboards(currentDashboards().map((d) => d.id === tabId
    ? { ...d, layout: placeInLayout(d.layout, newId, size) }
    : d))
}

// Settings every card has, rendered by the settings dialog above the card's own.
export function CommonCardSettings() {
  const cardId = useCardId()
  const def = cardDef(cardId)
  const title = useStore((s) => cardSetting(cardId, 'title', ''))
  const hideHeader = useStore((s) => cardSetting(cardId, 'hideHeader', false) === true)
  if (!def) return null
  return (
    <>
      <Field>
        <FieldLabel htmlFor="cc-title">Card title</FieldLabel>
        <Input id="cc-title" key={title} defaultValue={title} maxLength={40} placeholder={def.title} spellCheck={false}
          onBlur={(e) => { const v = e.target.value.trim().slice(0, 40); if (v !== title) saveCardSettings(cardId, { title: v }) }} />
      </Field>
      <Field orientation="horizontal">
        <FieldLabel htmlFor="cc-head">Hide header</FieldLabel>
        <Switch id="cc-head" checked={hideHeader} onCheckedChange={(v: boolean) => saveCardSettings(cardId, { hideHeader: v })} />
      </Field>
      <FieldDescription>Shown again while editing</FieldDescription>
    </>
  )
}

// ---------- search ----------

// A search box in a card, managed in Settings, Dashboard like web pages; each
// copy has its own engine URL and placeholder.
function SearchBody() {
  const cardId = useCardId()
  const url = useStore((s) => cardSetting(cardId, 'url', ''))
  const placeholder = useStore((s) => cardSetting(cardId, 'placeholder', ''))
  if (!/^https?:\/\//i.test(url)) return <EmptyNest text="Set a search URL in this card's settings" />
  return <SearchForm url={url} placeholder={placeholder || 'Search…'} />
}

function SearchSettings() {
  const cardId = useCardId()
  const url = useStore((s) => cardSetting(cardId, 'url', ''))
  const placeholder = useStore((s) => cardSetting(cardId, 'placeholder', ''))
  return (
    <FieldGroup>
      <Field>
        <FieldLabel htmlFor="sh-url">Search URL</FieldLabel>
        <Input id="sh-url" key={url} type="url" defaultValue={url} placeholder="https://www.google.com/search?q=" spellCheck={false}
          onBlur={(e) => saveCardSettings(cardId, { url: e.target.value.trim() })} />
        <FieldDescription>Terms are appended, or replace {'{query}'}</FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor="sh-ph">Placeholder text</FieldLabel>
        <Input id="sh-ph" key={placeholder} defaultValue={placeholder} maxLength={60} placeholder="Search the web…"
          onBlur={(e) => saveCardSettings(cardId, { placeholder: e.target.value.trim() })} />
      </Field>
      <FitField cardId={cardId} />
    </FieldGroup>
  )
}

// ---------- web page (iframe) ----------

function IframeBody() {
  const cardId = useContext(CardIdContext) || 'iframe'
  const url = useStore((s) => cardSetting(cardId, 'url', ''))
  if (!/^https?:\/\//i.test(url)) return <EmptyNest text="Set a web page address in this card's settings" />
  return <iframe className="if-frame" src={url} title="Embedded web page" loading="lazy" referrerPolicy="no-referrer"
    sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox" />
}

function IframeSettings() {
  const cardId = useContext(CardIdContext) || 'iframe'
  const url = useStore((s) => cardSetting(cardId, 'url', ''))
  return (
    <FieldGroup>
      <Field>
        <FieldLabel htmlFor="if-url">Web page URL</FieldLabel>
        <Input id="if-url" key={url} type="url" defaultValue={url} placeholder="https://grafana.local/d/home" spellCheck={false}
          onBlur={(e) => saveCardSettings(cardId, { url: e.target.value.trim() })} />
        <FieldDescription>Some sites refuse to be embedded</FieldDescription>
      </Field>
    </FieldGroup>
  )
}

// ---------- header action buttons ----------

function HeaderActionButton({ label, busyLabel, onRun }: { label: string; busyLabel: string; onRun: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  return (
    <Button
      variant="outline" size="sm"
      disabled={busy}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onClick={async () => {
        setBusy(true)
        try { await onRun() } catch { notify(`${label} failed, reload the page and try again`, 'error') } finally { setBusy(false) }
      }}
    >
      {busy ? <><Spinner data-icon="inline-start" />{busyLabel}</> : label}
    </Button>
  )
}

// Pauses or resumes the whole SABnzbd queue; the label follows the queue state.
function DownloadsPauseButton() {
  const entry = useEntry('downloads')
  if (!entry || !entry.ok) return null
  const paused = !!entry.data.paused
  return (
    <HeaderActionButton label={paused ? 'Resume' : 'Pause'} busyLabel={paused ? 'Resuming…' : 'Pausing…'} onRun={async () => {
      const resp = await downloadsAction(paused ? 'resume' : 'pause')
      if (resp.ok) {
        await refreshData()
        notify(resp.paused ? 'Downloads paused' : 'Downloads resumed', 'ok')
      } else notify(`Downloads not ${paused ? 'resumed' : 'paused'}: ${resp.error || 'SABnzbd did not answer, check it in Settings → Integrations'}`, 'error')
    }} />
  )
}

function SpeedtestRunButton() {
  return (
    <HeaderActionButton label="Run test" busyLabel="Running…" onRun={async () => {
      const resp = await runSpeedtest()
      if (resp.ok) {
        if (resp.task) setTaskEntry('speedtests', resp.task)
        await refreshData()
        notify(resp.finished ? 'Speed test finished' : 'Test started, the result will appear shortly', 'ok')
      } else notify(`Speed test did not run: ${resp.error || 'Speedtest Tracker did not answer, check it in Settings → Integrations'}`, 'error')
    }} />
  )
}

function IndexersTestButton() {
  return (
    <HeaderActionButton label="Run test" busyLabel="Running…" onRun={async () => {
      const resp = await testAllIndexers()
      if (resp.ok) {
        if (resp.task) setTaskEntry('indexers', resp.task)
        await refreshData()
        notify(resp.failures ? `${resp.failures} indexer${resp.failures === 1 ? '' : 's'} failed the test, open Prowlarr to see why` : 'All indexers passed', resp.failures ? 'error' : 'ok')
      } else notify(`Indexers not tested: ${resp.error || 'Prowlarr did not answer, check it in Settings → Integrations'}`, 'error')
    }} />
  )
}

// ---------- settings dialog content per card ----------

function ActiveStreamsSettings() {
  const cardId = useCardId()
  return (
    <FieldGroup>
      <ViewModeField cardId={cardId} fallback="list"
        modes={[{ value: 'list', label: 'List' }, { value: 'compact', label: 'Compact' }]}
        hint="List is two lines with the progress bar inline. Compact fits each stream on one slim line." />
      <FitField cardId={cardId} />
    </FieldGroup>
  )
}

function RecentlyAddedSettings() {
  const cardId = useCardId()
  return (
    <FieldGroup>
      <ViewModeField cardId={cardId} fallback="posters"
        modes={[{ value: 'posters', label: 'Posters' }, { value: 'list', label: 'List' }, { value: 'compact', label: 'Compact' }]}
        hint="Posters is a strip you can drag sideways with the mouse. List is two lines per item; Compact fits each on one." />
      <FitField cardId={cardId} />
    </FieldGroup>
  )
}

function WatchHistorySettings() {
  const cardId = useCardId()
  const excludeMusic = useStore((s) => cardSetting(cardId, 'excludeMusic', false) === true)
  return (
    <FieldGroup>
      <ViewModeField cardId={cardId} fallback="list"
        modes={[{ value: 'list', label: 'List' }, { value: 'posters', label: 'Posters' }]}
        hint="List shows poster, title, play decision, and progress. Posters is the same drag strip as Recently added." />
      <Field orientation="horizontal">
        <FieldLabel htmlFor="wh-music">Exclude music</FieldLabel>
        <Switch id="wh-music" checked={excludeMusic} onCheckedChange={(v: boolean) => saveCardSettings(cardId, { excludeMusic: v })} />
      </Field>
      <FitField cardId={cardId} />
    </FieldGroup>
  )
}

// ---------- TMDB: recently released / upcoming / trending ----------
// One card, three feeds. The overlay badge is the only thing that differs per
// feed: how long ago for released, how soon for upcoming, and the rank for
// trending, where TMDB's own order is the information.

const TMDB_IMG = 'https://image.tmdb.org/t/p/'

// Region codes read as names in the viewer's language; no table to maintain.

function tmdbBadge(cardId: string, item: any, index: number): { text: string; tone: string } {
  if (cardId === 'tmdbTrending') return { text: `#${index + 1}`, tone: index < 3 ? 'warn' : '' }
  if (cardId === 'tmdbUpcoming') {
    // formatAgo clamps the future to "0s ago", so upcoming dates take the
    // calendar's relative day words instead: tomorrow, in 12 days
    const diff = calDayDiff(toTime(item.releaseDate))
    return { text: relDayLabel(diff), tone: diff === 0 ? 'warn' : '' }
  }
  // a date-only release is a day, not a moment: "today", "3 days ago"
  if (isDateOnly(item.releaseDate)) return { text: relDayLabel(calDayDiff(toTime(item.releaseDate))), tone: '' }
  return { text: formatAgo(item.releaseDate), tone: '' }
}

function ratingChip(item: any) {
  if (!item.votes) return null
  return <Chip tone={item.rating >= 7 ? 'good' : ''} icon={<Star />} title={`${item.rating} from ${item.votes.toLocaleString()} votes`}>{item.rating.toFixed(1)}</Chip>
}

function tmdbTitle(item: any) {
  const year = item.releaseDate ? new Date(toTime(item.releaseDate)).getFullYear() : null
  return year ? `${item.title} (${year})` : item.title
}

// className must be accepted and merged: AnimatedList clones departing tiles
// with row-exit on it, and a tile that drops the prop loses its exit animation.
function TmdbPosterTile({ item, badge, className }: { item: any; badge: { text: string; tone: string }; className?: string }) {
  return (
    <div className={'ra-poster' + (className ? ` ${className}` : '')} title={tmdbTitle(item)}>
      {item.posterPath
        ? <img src={`${TMDB_IMG}w342${item.posterPath}`} alt={`${tmdbTitle(item)}, ${badge.text}`} loading="lazy" draggable={false} />
        : <div className="ra-noart">{(item.title || '?')[0]}</div>}
      <span className={'ra-when' + (badge.tone ? ` ${badge.tone}` : '')}>{badge.text}</span>
      <SeerrLink href={seerrLink(item)} />
    </div>
  )
}

function TmdbBody({ emptyText }: { emptyText: string }) {
  const cardId = useCardId()
  const base = baseCardId(cardId) || cardId
  const entry = useEntry(base)
  const mode = useStore((s) => cardSetting(cardId, 'viewMode', 'posters'))
  const filter = useStore((s) => cardSetting(cardId, 'mediaFilter', 'all'))
  // trending mixes films and series; each card can keep one kind
  const items = ((entry?.ok ? entry.data.items : []) as any[]).filter((i) => filter === 'all' || i.mediaType === filter)
  const gate = CardStates({ entry, connectText: 'Connect TMDB to see what is out.' })
  if (gate) return gate
  if (!items.length) return <EmptyNest text={emptyText} />
  if (mode === 'list') {
    return (
      <AnimatedList>
        {items.map((i, index) => {
          const badge = tmdbBadge(base, i, index)
          return (
            <ListRow
              key={i.id}
              thumbUrl={i.posterPath ? `${TMDB_IMG}w185${i.posterPath}` : null}
              fallbackChar={(i.title || '?')[0]}
              title={tmdbTitle(i)}
              titleRight={ratingChip(i)}
              subLeft={base === 'tmdbTrending'
                ? (i.mediaType === 'tv' ? 'Series' : 'Movie')
                : (i.releaseDate ? new Date(toTime(i.releaseDate)).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : '')}
              subRight={<Chip tone={badge.tone}>{badge.text}</Chip>}
            />
          )
        })}
      </AnimatedList>
    )
  }
  return (
    <PosterStrip scrollKey={cardId}>
      <AnimatedList>{items.map((i, index) => <TmdbPosterTile key={i.id} item={i} badge={tmdbBadge(base, i, index)} />)}</AnimatedList>
    </PosterStrip>
  )
}

// What a service is asked for (TMDB's region and trending window, Tautulli's
// stats range) is set once per integration, so the gear just points there.
function IntegrationNote({ service, what }: { service: string; what: string }) {
  const name = SERVICES.find((s) => s.id === service)?.name || service
  return (
    <FieldDescription>
      {what} is set in <a className="underline" href="#/settings/integrations">Settings → Integrations → {name}</a>
    </FieldDescription>
  )
}

function TmdbSettings() {
  const cardId = useCardId()
  const base = baseCardId(cardId) || cardId
  const filter = useStore((s) => cardSetting(cardId, 'mediaFilter', 'all'))
  return (
    <FieldGroup>
      <ViewModeField cardId={cardId} fallback="posters"
        modes={[{ value: 'posters', label: 'Posters' }, { value: 'list', label: 'List' }]}
        hint="Posters is a strip you can drag sideways. List shows poster, title, rating, and date." />
      <Field>
        <FieldLabel>Show</FieldLabel>
          <ToggleGroup variant="outline" size="sm" value={[filter]} onValueChange={(v: any[]) => { if (v[0]) saveCardSettings(cardId, { mediaFilter: v[0] }) }}>
            <ToggleGroupItem value="all">All</ToggleGroupItem>
            <ToggleGroupItem value="movie">Movies</ToggleGroupItem>
            <ToggleGroupItem value="tv">Series</ToggleGroupItem>
          </ToggleGroup>
      </Field>
      <FitField cardId={cardId} />
      <IntegrationNote service="tmdb" what={base === 'tmdbTrending' ? 'The trending window' : 'The release region'} />
    </FieldGroup>
  )
}

function ListCompactSettings() {
  const cardId = useCardId()
  return (
    <FieldGroup>
      <ViewModeField cardId={cardId} fallback="list"
        modes={[{ value: 'list', label: 'List' }, { value: 'compact', label: 'Compact' }]}
        hint="List is two lines per item; Compact fits each item on one." />
      <FitField cardId={cardId} />
    </FieldGroup>
  )
}

function CalendarViewField() {
  const cardId = useCardId()
  return (
    <ViewModeField cardId={cardId} fallback="list"
      modes={[{ value: 'list', label: 'List' }, { value: 'compact', label: 'Compact' }]}
      hint="List is two lines with the date badge. Compact fits each release on one line." />
  )
}

function RequestsSettings() {
  const cardId = useCardId()
  return (
    <FieldGroup>
      <ViewModeField cardId={cardId} fallback="list"
        modes={[{ value: 'list', label: 'List' }, { value: 'posters', label: 'Posters' }]}
        hint="List shows poster, status, and inline approve/reject. Posters is the drag strip with the status on each poster; approve/reject appear on hover for pending items." />
      <FitField cardId={cardId} />
    </FieldGroup>
  )
}

function CalendarSettings() {
  const cardId = useCardId()
  const lookAhead = useStore((s) => cardSetting(cardId, 'lookAhead', 14))
  const lookBehind = useStore((s) => cardSetting(cardId, 'lookBehind', 0))
  const showCinema = useStore((s) => cardSetting(cardId, 'showCinema', true) !== false)
  const showDigital = useStore((s) => cardSetting(cardId, 'showDigital', true) !== false)
  const showPhysical = useStore((s) => cardSetting(cardId, 'showPhysical', true) !== false)
  const mediaFilter = useStore((s) => cardSetting(cardId, 'mediaFilter', 'all'))
  // every one of these is a browser-side filter over the task's widest fetch
  const saveAndRefetch = (patch: any) => saveCardSettings(cardId, patch)
  return (
    <FieldGroup>
      <CalendarViewField />
      <Field>
        <FieldLabel>Show</FieldLabel>
        <ToggleGroup variant="outline" size="sm" value={[mediaFilter]} onValueChange={(v: any[]) => { if (v[0]) saveAndRefetch({ mediaFilter: v[0] }) }}>
          <ToggleGroupItem value="all">All</ToggleGroupItem>
          <ToggleGroupItem value="movie">Movies</ToggleGroupItem>
          <ToggleGroupItem value="series">Series</ToggleGroupItem>
        </ToggleGroup>
      </Field>
      <Field>
        <FieldLabel>How far to look ahead</FieldLabel>
        <ToggleGroup variant="outline" size="sm" value={[String(lookAhead)]} onValueChange={(v: any[]) => { if (v[0]) saveAndRefetch({ lookAhead: Number(v[0]) }) }}>
          <ToggleGroupItem value="3">3 days</ToggleGroupItem>
          <ToggleGroupItem value="7">1 week</ToggleGroupItem>
          <ToggleGroupItem value="14">2 weeks</ToggleGroupItem>
          <ToggleGroupItem value="30">1 month</ToggleGroupItem>
          <ToggleGroupItem value="90">3 months</ToggleGroupItem>
        </ToggleGroup>
      </Field>
      <Field>
        <FieldLabel>How far to look behind</FieldLabel>
        <ToggleGroup variant="outline" size="sm" value={[String(lookBehind)]} onValueChange={(v: any[]) => { if (v[0]) saveAndRefetch({ lookBehind: Number(v[0]) }) }}>
          <ToggleGroupItem value="0">None</ToggleGroupItem>
          <ToggleGroupItem value="3">3 days</ToggleGroupItem>
          <ToggleGroupItem value="5">5 days</ToggleGroupItem>
          <ToggleGroupItem value="7">1 week</ToggleGroupItem>
        </ToggleGroup>
      </Field>
      {mediaFilter !== 'series' ? (
        <Field>
          <FieldLabel>Movie releases to show</FieldLabel>
          <div className="flex flex-col gap-2">
            {([['showCinema', 'In cinemas', showCinema], ['showDigital', 'Digital release', showDigital], ['showPhysical', 'Physical release', showPhysical]] as [string, string, boolean][]).map(([key, label, on]) => (
              <div key={key} className="flex items-center justify-between gap-4">
                <span className="text-[13px]">{label}</span>
                <Switch checked={on} aria-label={label} onCheckedChange={(v: boolean) => saveAndRefetch({ [key]: v })} />
              </div>
            ))}
          </div>
        </Field>
      ) : null}
      <FitField cardId={cardId} />
    </FieldGroup>
  )
}

function ShowcaseSettings() {
  const cardId = useCardId()
  const rotate = useStore((s) => cardSetting(cardId, 'rotate', 10))
  const transition = useStore((s) => cardSetting(cardId, 'transition', 'fade'))
  const pin = useStore((s) => cardSetting(cardId, 'pinStreams', true) === true)
  const posterFit = useStore((s) => cardSetting(cardId, 'posterFit', 'blur'))
  return (
    <FieldGroup>
      <Field>
        <FieldLabel>Poster fit</FieldLabel>
        <ToggleGroup variant="outline" size="sm" value={[posterFit]} onValueChange={(v: any[]) => { if (v[0]) saveCardSettings(cardId, { posterFit: v[0] }) }}>
          <ToggleGroupItem value="blur">Fit + blur</ToggleGroupItem>
          <ToggleGroupItem value="plain">Fit</ToggleGroupItem>
          <ToggleGroupItem value="fill">Fill</ToggleGroupItem>
        </ToggleGroup>
      </Field>
      <Field>
        <FieldLabel>Animate every</FieldLabel>
        <ToggleGroup variant="outline" size="sm" value={[String(rotate)]} onValueChange={(v: any[]) => { if (v[0]) saveCardSettings(cardId, { rotate: Number(v[0]) }) }}>
          {[5, 10, 20, 30, 60].map((s) => <ToggleGroupItem key={s} value={String(s)}>{s}s</ToggleGroupItem>)}
        </ToggleGroup>
      </Field>
      <Field>
        <FieldLabel>Transition</FieldLabel>
        <ToggleGroup variant="outline" size="sm" value={[transition]} onValueChange={(v: any[]) => { if (v[0]) saveCardSettings(cardId, { transition: v[0] }) }}>
          <ToggleGroupItem value="fade">Fade</ToggleGroupItem>
          <ToggleGroupItem value="slide">Slide</ToggleGroupItem>
          <ToggleGroupItem value="zoom">Zoom</ToggleGroupItem>
        </ToggleGroup>
      </Field>
      <Field orientation="horizontal">
        <FieldLabel htmlFor="pin-streams">Pin active streams</FieldLabel>
        <Switch id="pin-streams" checked={pin} onCheckedChange={(v: boolean) => saveCardSettings(cardId, { pinStreams: v })} />
      </Field>
    </FieldGroup>
  )
}

// ---------- system (Glances) ----------
// One card, four views. The task ships a lean snapshot plus a 60-sample
// history; every view is built from the same row list, so a metric toggled
// off disappears from all of them at once.

type SysRow = {
  key: string
  label: string
  Icon: any
  value: string
  value2?: string                 // secondary figure, the compact view's first chip column
  detail: string
  pct: number | null              // 0..100 when the metric is a usage
  tone?: string                   // overrides the pct-derived chip tone
  series?: { key: string; color: string }[]   // history fields to chart
  max?: number                    // fixed ceiling for the chart, else the window max
  rate?: boolean                  // series are bytes per second
}

const SYS_TOGGLES: [string, string][] = [
  ['showCpu', 'CPU'], ['showTemp', 'Temperature'], ['showMem', 'Memory'], ['showStorage', 'Storage'],
  ['showDiskio', 'Disk I/O'], ['showNetwork', 'Network'], ['showContainers', 'Top containers'], ['showUptime', 'Uptime'],
  ['showParity', 'Parity'],
]

function sysOn(cardId: string, key: string): boolean {
  return cardSetting(cardId, key, true) !== false
}

// The task ships every mount, every interface, and the top eight containers;
// each System card narrows that to its own settings here, so several cards
// share one run. Mounts: a custom list wins outright, else Unraid's array and
// cache, else every real mount on a host with neither.
// Unraid's storage, grouped: the array is /mnt/user with /mnt/diskN devices,
// each pool (/mnt/cache, /mnt/<pool>) is one mount. Boot, root, image mounts,
// container binds, and unassigned devices (/mnt/disks, /mnt/remotes) never count.
const NOT_A_POOL = /^\/mnt\/(disk\d+|user0|disks|remotes|addons|rootshare)$/
function storageMounts(all: any[]) {
  const array = all.find((f) => f.mount === '/mnt/user') || null
  const disks = all
    .filter((f) => /^\/mnt\/disk\d+$/.test(f.mount))
    .sort((a, b) => Number(a.mount.replace(/\D/g, '')) - Number(b.mount.replace(/\D/g, '')))
  const pools = all.filter((f) => /^\/mnt\/[^/]+$/.test(f.mount) && f.mount !== '/mnt/user' && !NOT_A_POOL.test(f.mount))
  return { array, disks, pools, unraid: !!(array || disks.length || pools.length) }
}

// The storage card section: one group per thing that has a total, the array
// and each pool, always showing used/free; expanding a group adds its member
// devices beneath. Unraid's own picture wins when the integration is
// connected (parity drives, pool members); Glances' mounts stand in otherwise.
function storageGroups(glancesFs: any[], ua: any, showParity: boolean): any[] {
  const groups: any[] = []
  const devLine = (label: string, dev: any) => [label, dev.temp != null ? `${dev.temp}°` : null, formatBytes(dev.size),
    dev.ok === false ? String(dev.status || '').replace(/^DISK_/, '').toLowerCase() : null].filter(Boolean).join(' · ')
  if (ua) {
    const members: any[] = ua.disks.filter((d: any) => d.fs).map((d: any) => ({
      key: d.name, label: d.label, tip: [d.device, d.temp != null ? `${d.temp}°` : null, d.ok ? 'ok' : d.status].filter(Boolean).join(' · '), fs: d.fs,
    }))
    if (showParity) ua.parities.forEach((dev: any, i: number) => members.push({ key: `par${i}`, slim: devLine(dev.label, dev) }))
    const sum = ua.capacity || (members.length ? {
      size: members.reduce((a: number, m: any) => a + (m.fs ? m.fs.size : 0), 0),
      used: members.reduce((a: number, m: any) => a + (m.fs ? m.fs.used : 0), 0),
      free: members.reduce((a: number, m: any) => a + (m.fs ? m.fs.free : 0), 0),
      percent: 0,
    } : null)
    if (sum && !ua.capacity && sum.size) sum.percent = (sum.used / sum.size) * 100
    if (sum) groups.push({ name: 'array', label: 'Array', tip: `${ua.disks.length} disks · ${formatBytes(sum.size)}`, fs: sum, members })
    for (const pool of ua.pools) {
      if (!pool.fs) continue
      groups.push({
        name: pool.name, label: pool.label, tip: `${pool.devices.length} device${pool.devices.length === 1 ? '' : 's'}`, fs: pool.fs,
        members: pool.devices.map((dev: any, i: number) => ({ key: `${pool.name}-${i}`, slim: devLine(dev.device || `Device ${i + 1}`, dev) })),
      })
    }
    return groups
  }
  const m = storageMounts(glancesFs)
  const fsOf = (f: any) => ({ size: f.size, used: f.used, free: f.free, percent: f.percent })
  if (!m.unraid) {
    // not Unraid: every real mount is its own group, nothing to expand
    return glancesFs.map((f) => ({ name: (f.mount.split('/').filter(Boolean).pop() || f.mount).toLowerCase(), label: mountLabel(f.mount), tip: `${f.mount} · ${f.device} · ${f.type}`, fs: fsOf(f), members: [] }))
  }
  const diskMembers = m.disks.map((f: any) => ({ key: f.mount, label: mountLabel(f.mount), tip: `${f.mount} · ${f.device} · ${f.type}`, fs: fsOf(f) }))
  const arrSum = m.array ? fsOf(m.array) : diskMembers.length ? (() => {
    const t = diskMembers.reduce((a: any, x: any) => ({ size: a.size + x.fs.size, used: a.used + x.fs.used, free: a.free + x.fs.free }), { size: 0, used: 0, free: 0 })
    return { ...t, percent: t.size ? (t.used / t.size) * 100 : 0 }
  })() : null
  if (arrSum) groups.push({ name: 'array', label: 'Array', tip: m.array ? '/mnt/user' : `${diskMembers.length} disks`, fs: arrSum, members: diskMembers })
  for (const f of m.pools) {
    groups.push({ name: (f.mount.split('/').filter(Boolean).pop() || f.mount).toLowerCase(), label: mountLabel(f.mount), tip: `${f.mount} · ${f.device} · ${f.type}`, fs: fsOf(f), members: [] })
  }
  return groups
}

// A short name for a mount: Unraid's array, cache, and numbered disks by
// name, anything else by its last path segment; the path stays in the tooltip
function mountLabel(mount: string): string {
  if (mount === '/mnt/user') return 'Array'
  if (mount === '/mnt/cache') return 'Cache'
  const disk = /^\/mnt\/disk(\d+)$/.exec(mount)
  if (disk) return `Disk ${disk[1]}`
  if (mount === '/') return 'Root'
  const last = mount.split('/').filter(Boolean).pop() || mount
  return last.charAt(0).toUpperCase() + last.slice(1)
}

function systemView(d: any, iface: string, count: number): any {
  const view = { ...d }
  const pick = iface && d.net && (d.net.ifaces as any[]).find((n) => n.name === iface)
  if (pick) {
    view.net = { ...d.net, rx: pick.rx, tx: pick.tx, iface: pick.name }
    // the sparkline follows the pinned interface, not the busiest one
    view.history = ((d.history || []) as any[]).map((h) => ({ ...h, rx: h.ifs?.[iface]?.[0] ?? null, tx: h.ifs?.[iface]?.[1] ?? null }))
  }
  if (d.containers) view.containers = { byCpu: d.containers.byCpu.slice(0, count), byMem: d.containers.byMem.slice(0, count) }
  return view
}

function systemRows(cardId: string, d: any): SysRow[] {
  const rows: SysRow[] = []
  if (sysOn(cardId, 'showCpu') && d.cpu) {
    rows.push({
      key: 'cpu', label: 'CPU', Icon: Cpu, value: `${Math.round(d.cpu.total)}%`, value2: `load ${d.load.min1.toFixed(2)}`,
      detail: `load ${d.load.min1.toFixed(2)} · ${d.load.cores} cores${d.host?.cpuName ? ' · ' + d.host.cpuName : ''}`,
      pct: d.cpu.total, series: [{ key: 'cpu', color: usageColor(d.cpu.total) }], max: 100,
    })
  }
  if (sysOn(cardId, 'showTemp') && d.temp) {
    rows.push({
      key: 'temp', label: 'CPU temp', Icon: Thermometer, value: `${Math.round(d.temp.value)}°${d.temp.unit || 'C'}`,
      detail: d.temp.label, pct: d.temp.value, series: [{ key: 'temp', color: usageColor(d.temp.value) }], max: 100,
    })
  }
  if (sysOn(cardId, 'showMem') && d.mem) {
    rows.push({
      key: 'mem', label: 'Memory', Icon: MemoryStick, value: `${Math.round(d.mem.percent)}%`, value2: formatBytesOf(d.mem.used, d.mem.total),
      detail: `${formatBytes(d.mem.used)} of ${formatBytes(d.mem.total)}`,
      pct: d.mem.percent, series: [{ key: 'mem', color: usageColor(d.mem.percent) }], max: 100,
    })
    if (d.swap) {
      rows.push({
        key: 'swap', label: 'Swap', Icon: MemoryStick, value: `${Math.round(d.swap.percent)}%`, value2: formatBytesOf(d.swap.used, d.swap.total),
        detail: `${formatBytes(d.swap.used)} of ${formatBytes(d.swap.total)}`,
        pct: d.swap.percent, series: [{ key: 'swap', color: usageColor(d.swap.percent) }], max: 100,
      })
    }
  }
  if (sysOn(cardId, 'showNetwork')) {
    rows.push(d.net ? {
      key: 'net', label: 'Network', Icon: Network, value: `↓ ${formatRate(d.net.rx)}`, value2: `↑ ${formatRate(d.net.tx)}`,
      detail: `↑ ${formatRate(d.net.tx)} · ${d.net.iface}`, pct: null, rate: true,
      series: [{ key: 'rx', color: 'var(--nx-info)' }, { key: 'tx', color: 'var(--nx-accent)' }],
    } : { key: 'net', label: 'Network', Icon: Network, value: 'measuring', detail: 'rates arrive on the next sample', pct: null })
  }
  if (sysOn(cardId, 'showDiskio')) {
    rows.push(d.diskio ? {
      key: 'diskio', label: 'Disk I/O', Icon: Activity, value: `R ${formatRate(d.diskio.read)}`, value2: `W ${formatRate(d.diskio.write)}`,
      detail: `W ${formatRate(d.diskio.write)} · ${d.diskio.disks.length} disks`, pct: null, rate: true,
      series: [{ key: 'rd', color: 'var(--nx-info)' }, { key: 'wr', color: 'var(--nx-accent)' }],
    } : { key: 'diskio', label: 'Disk I/O', Icon: Activity, value: 'measuring', detail: 'rates arrive on the next sample', pct: null })
  }
  if (sysOn(cardId, 'showUptime')) {
    rows.push({
      key: 'uptime', label: 'Uptime', Icon: Clock, value: formatUptime(d.uptimeSec) || 'unknown',
      detail: d.host?.os || '', pct: null,
    })
  }
  return rows
}

// An area sparkline. One tile, one or two series, no legend (the tile names
// it), a faint baseline, the newest sample on the right. Percent metrics use a
// fixed 0..100 ceiling so two tiles read on the same scale; rates use the
// window's own max with a floor so a quiet line does not look like a storm.
function Sparkline({ history, series, max, rate, opacity }: { history: any[]; series: { key: string; color: string }[]; max?: number; rate?: boolean; opacity: number }) {
  const pts = history.filter((h) => series.some((sr) => h[sr.key] != null))
  if (pts.length < 2) {
    return <svg className="sy-spark" viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true"><line className="base" x1="0" y1="31" x2="100" y2="31" /></svg>
  }
  const t0 = pts[0].t
  const span = Math.max(1, pts[pts.length - 1].t - t0)
  let ceiling = max
  if (!ceiling) {
    let m = 0
    for (const h of pts) for (const sr of series) if (h[sr.key] != null && h[sr.key] > m) m = h[sr.key]
    ceiling = Math.max(m, rate ? 1048576 : 1)
  }
  const x = (h: any) => ((h.t - t0) / span) * 100
  const y = (v: number) => 31 - (Math.min(ceiling!, Math.max(0, v)) / ceiling!) * 29
  const latest = pts[pts.length - 1]
  const title = series.map((sr) => `${sr.key}: ${latest[sr.key] == null ? '–' : rate ? formatRate(latest[sr.key]) : Math.round(latest[sr.key])}`).join(' · ')
  return (
    <svg className="sy-spark" viewBox="0 0 100 32" preserveAspectRatio="none" role="img" aria-label={title}>
      <title>{title}</title>
      <line className="base" x1="0" y1="31" x2="100" y2="31" />
      {series.map((sr) => {
        // break the line where a sample is missing rather than bridging the gap
        const segs: string[] = []
        let cur: string[] = []
        for (const h of pts) {
          if (h[sr.key] == null) { if (cur.length) { segs.push(cur.join(' ')); cur = [] }; continue }
          cur.push(`${x(h).toFixed(2)},${y(h[sr.key]).toFixed(2)}`)
        }
        if (cur.length) segs.push(cur.join(' '))
        return segs.map((seg, i) => {
          const first = seg.split(' ')[0].split(',')[0]
          const last = seg.split(' ').slice(-1)[0].split(',')[0]
          return (
            <g key={`${sr.key}-${i}`}>
              <path d={`M${first},31 L${seg.replace(/ /g, ' L')} L${last},31 Z`} fill={sr.color} fillOpacity={opacity / 100} stroke="none" />
              <polyline points={seg} fill="none" stroke={sr.color} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
            </g>
          )
        })
      })}
    </svg>
  )
}

function SysContainers({ containers }: { containers: any }) {
  const col = (title: string, list: any[], pick: (c: any) => string) => (
    <div>
      <h5>{title}</h5>
      {list.map((c) => <div key={c.id} className="sy-proc"><span title={[c.image, c.status].filter(Boolean).join(' · ')}>{c.name}</span><b>{pick(c)}</b></div>)}
    </div>
  )
  return (
    <div className="sy-procs">
      {col('By CPU', containers.byCpu, (c) => `${c.cpu}%`)}
      {col('By memory', containers.byMem, (c) => formatBytes(c.mem))}
    </div>
  )
}

// The marquee: the chip set twice on one track, looping to minus one copy.
// Each copy is at least as wide as the mask (measured into --sy-mask) so the
// loop is seamless even with three chips; speed is pixels per second, so a
// short set and a long one drift at the same pace.
const TICKER_PX_PER_SEC: Record<string, number> = { slow: 30, normal: 55, fast: 95 }

// The chips only scroll when they do not fit: a row that fits sits still,
// centered and evenly spaced; a wider one becomes the marquee, the chip set
// twice on one track, copies one chip-gap apart, looping to minus one copy.
const TICKER_EDGE_PAD = 20   // the static row's side padding, part of "does it fit"

function SysTicker({ chips, speed }: { chips: any[]; speed: string }) {
  const maskRef = useRef<HTMLDivElement>(null)
  const setRef = useRef<HTMLDivElement>(null)
  const [scrolls, setScrolls] = useState(false)
  useLayoutEffect(() => {
    const mask = maskRef.current
    const set = setRef.current
    if (!mask || !set) return
    const track = set.parentElement as HTMLElement
    let lastWidth = 0
    const measure = () => {
      const maskW = mask.clientWidth
      // the chips' own extent, the same in both modes, so the decision never flips back and forth
      const first = set.firstElementChild as HTMLElement | null
      const last = set.lastElementChild as HTMLElement | null
      const extent = first && last ? last.getBoundingClientRect().right - first.getBoundingClientRect().left : 0
      const needs = extent + TICKER_EDGE_PAD > maskW
      setScrolls(needs)
      if (!needs) { lastWidth = 0; return }
      const w = set.getBoundingClientRect().width
      // only retime when the copy really changed size, a retime jumps the loop
      if (!lastWidth || Math.abs(w - lastWidth) / lastWidth > 0.1) {
        lastWidth = w
        track.style.setProperty('--sy-dur', `${Math.max(8, Math.round(w / (TICKER_PX_PER_SEC[speed] || 55)))}s`)
      }
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(mask)
    ro.observe(set)
    return () => ro.disconnect()
  }, [speed, chips.length])
  const set = (ref?: any) => (
    <div className="sy-set" ref={ref} aria-hidden={ref ? undefined : true}>
      {chips.map((c, i) => <Chip key={`${c.key}-${i}`} tone={c.tone} icon={<c.Icon />} title={c.title}><span className="sy-k">{c.label}</span><b>{c.value}</b></Chip>)}
    </div>
  )
  return (
    <div className={'sy-ticker' + (scrolls ? ' scrolls' : '')} ref={maskRef}>
      <div className="sy-track">
        {set(setRef)}
        {scrolls ? set() : null}
      </div>
    </div>
  )
}

function SystemCount() {
  const entry = useEntry('system')
  if (!entry || !entry.ok) return null
  const d = entry.data
  return (
    <>
      <Chip tone={usageTone(d.cpu.total)}>CPU {Math.round(d.cpu.total)}%</Chip>
      <Chip tone={usageTone(d.mem.percent)}>RAM {Math.round(d.mem.percent)}%</Chip>
    </>
  )
}

function SystemBody() {
  const cardId = useCardId()
  const entry = useEntry('system')
  const mode = useStore((s) => cardSetting(cardId, 'viewMode', 'graphs'))
  const opacity = useStore((s) => cardSetting(cardId, 'graphOpacity', 35))
  const speed = useStore((s) => cardSetting(cardId, 'tickerSpeed', 'normal'))
  const fsExpand = useStore((s) => String(cardSetting(cardId, 'fsExpand', '')))
  const fsHide = useStore((s) => String(cardSetting(cardId, 'fsHide', '')))
  const iface = useStore((s) => cardSetting(cardId, 'netInterface', ''))
  const count = useStore((s) => Number(cardSetting(cardId, 'containerCount', 5)))
  useStore((s) => s.config.cards[cardId])
  const ua = useEntry('unraidArray')
  const gate = CardStates({ entry, connectText: 'Connect Glances to see system stats.' })
  if (gate) return gate
  const uaData = ua && ua.ok ? ua.data : null
  const d = systemView(entry.data, iface, count)
  const rows = systemRows(cardId, d)
  const hidden = new Set(fsHide.split(',').map((x) => x.trim()).filter(Boolean))
  const groups = (sysOn(cardId, 'showStorage') ? storageGroups((d.fs || []) as any[], uaData, sysOn(cardId, 'showParity')) : [])
    .filter((g) => !hidden.has(g.name))
  const expanded = new Set(fsExpand.split(',').map((x) => x.trim()).filter(Boolean))
  // the parity check as a metric of its own, from Unraid
  if (uaData && uaData.parity && sysOn(cardId, 'showParity')) {
    const pc = uaData.parity
    rows.push({
      key: 'parity', label: 'Parity', Icon: ShieldCheck,
      value: pc.running ? `${pc.progress ?? 0}%` : pc.paused ? 'Paused' : pc.errors ? `${pc.errors} errors` : pc.status === 'NEVER_RUN' ? 'Never run' : 'Valid',
      tone: pc.errors ? 'bad' : pc.running || pc.paused ? 'warn' : pc.status === 'NEVER_RUN' ? '' : 'good',
      value2: pc.running ? (pc.speed || undefined) : pc.date ? formatAgo(pc.date) : undefined,
      detail: pc.running
        ? `checking${pc.correcting ? ', correcting' : ''}${pc.speed ? ` · ${pc.speed}` : ''}`
        : pc.date ? `checked ${formatAgo(pc.date)}${pc.duration ? ` · ${formatUptime(pc.duration)}` : ''}${pc.speed ? ` · ${pc.speed}` : ''}` : uaData.state.toLowerCase(),
      pct: null,
    })
  }
  const containers = sysOn(cardId, 'showContainers') ? d.containers : null
  if (!rows.length && !groups.length && !containers) return <EmptyNest text="Every metric is switched off in this card's settings" />

  if (mode === 'ticker') {
    const chips = [
      ...rows.map((r) => ({ key: r.key, Icon: r.Icon, label: r.label, value: r.value, tone: r.tone ?? (r.pct != null ? usageTone(r.pct) : ''), title: r.detail })),
      ...groups.map((g) => ({ key: `fs-${g.name}`, Icon: HardDrive, label: g.label, value: `${Math.round(g.fs.percent)}%`, tone: usageTone(g.fs.percent), title: `${formatBytes(g.fs.used)} of ${formatBytes(g.fs.size)}` })),
    ]
    return <SysTicker chips={chips} speed={speed} />
  }

  if (mode === 'list') {
    return (
      <AnimatedList>
        {rows.map((r) => (
          <ListRow key={r.key} className="sy-row"
            lead={<div className="sy-lead"><r.Icon /></div>}
            title={r.label}
            titleRight={<Chip tone={r.tone ?? (r.pct != null ? usageTone(r.pct) : '')} className="sy-val">{r.value}</Chip>}
            subLeft={r.detail}
            subCenter={r.pct != null ? <ProgressBar progress={r.pct} slim invert title={r.value} label={r.label} /> : undefined} />
        ))}
        {groups.map((g) => (
          <ListRow key={`fs-${g.name}`} className="sy-row"
            lead={<div className="sy-lead"><HardDrive /></div>}
            title={g.label}
            titleRight={<Chip tone={usageTone(g.fs.percent)} className="sy-val">{Math.round(g.fs.percent)}%</Chip>}
            subLeft={`${g.tip} · ${formatBytes(g.fs.used)} of ${formatBytes(g.fs.size)}`}
            subCenter={<ProgressBar progress={g.fs.percent} slim invert title={`${Math.round(g.fs.percent)}% used`} label={`${g.label} used`} />} />
        ))}
        {containers ? containers.byCpu.map((c: any) => (
          <ListRow key={`c-${c.id}`} className="sy-row"
            lead={<div className="sy-lead"><ListOrdered /></div>}
            title={c.name}
            titleRight={<Chip tone={usageTone(c.cpu)} className="sy-val">{c.cpu}% CPU</Chip>}
            subLeft={[`${formatBytes(c.mem)} RAM`, c.image, c.status].filter(Boolean).join(' · ')}
            subCenter={<ProgressBar progress={Math.min(100, c.cpu)} slim invert title={`${c.cpu}% CPU`} label={`${c.name} CPU`} />} />
        )) : null}
      </AnimatedList>
    )
  }

  if (mode === 'compact') {
    // two chip columns on every row, a blank placeholder where a row has no
    // secondary figure, so the values line up down the card
    const sub = (text?: string) => text ? <Chip className="sy-val">{text}</Chip> : <span className="sy-gap" aria-hidden />
    return (
      <AnimatedList>
        {rows.map((r) => (
          <CompactRow key={r.key} lead={<div className="sy-lead sm"><r.Icon /></div>} primary={r.label} primaryTitle={r.detail}
            center={<span className="wh-flex" />}
            badges={<>{sub(r.value2)}<Chip tone={r.tone ?? (r.pct != null ? usageTone(r.pct) : '')} className="sy-val">{r.value}</Chip></>} />
        ))}
        {groups.map((g) => (
          <CompactRow key={`fs-${g.name}`} lead={<div className="sy-lead sm"><HardDrive /></div>} primary={g.label} primaryTitle={`${g.tip} · ${formatBytes(g.fs.used)} of ${formatBytes(g.fs.size)}`}
            center={<span className="wh-flex" />}
            badges={<>{sub(formatBytesOf(g.fs.used, g.fs.size))}<Chip tone={usageTone(g.fs.percent)} className="sy-val">{Math.round(g.fs.percent)}%</Chip></>} />
        ))}
        {containers ? containers.byCpu.map((c: any) => (
          <CompactRow key={`c-${c.id}`} lead={<div className="sy-lead sm"><ListOrdered /></div>} primary={c.name} primaryTitle={[c.image, c.status].filter(Boolean).join(' · ')}
            center={<span className="wh-flex" />}
            badges={<>{sub(formatBytes(c.mem))}<Chip tone={usageTone(c.cpu)} className="sy-val">{c.cpu}% CPU</Chip></>} />
        )) : null}
      </AnimatedList>
    )
  }

  // graphs
  return (
    <div className="sy-graphs">
      {rows.map((r) => (
        <div key={r.key} className="sy-tile">
          <div className="sy-tile-head"><r.Icon />{r.label}</div>
          <div className="sy-tile-value" style={r.pct != null ? { color: usageColor(r.pct) } : undefined}>{r.value}</div>
          {r.series ? <Sparkline history={d.history || []} series={r.series} max={r.max} rate={r.rate} opacity={opacity} /> : null}
          <div className="sy-tile-detail" title={r.detail}>{r.detail}</div>
        </div>
      ))}
      {groups.length ? (
        <div className="sy-tile wide" style={{ ['--sy-name' as any]: `${Math.min(16, Math.max(6, ...groups.flatMap((g) => [g.label.length, ...(expanded.has(g.name) ? g.members.filter((mm: any) => mm.fs).map((mm: any) => mm.label.length + 2) : [])])) + 1)}ch` }}>
          <div className="sy-tile-head"><HardDrive />Storage</div>
          {/* one header names the number columns, so the rows carry only figures */}
          <div className="sy-fsrow head" aria-hidden>
            <span className="name" /><span /><span className="num">Used</span><span className="num">Free</span><span className="num pct">%</span>
          </div>
          {groups.map((g) => (
            <Fragment key={g.name}>
              <div className="sy-fsrow group">
                <span className="name" title={g.tip}>{g.label}</span>
                <ProgressBar progress={g.fs.percent} slim invert title={`${formatBytes(g.fs.used)} of ${formatBytes(g.fs.size)}`} label={`${g.label} used`} />
                <span className="num">{formatBytes(g.fs.used)}</span>
                <span className="num">{formatBytes(g.fs.free)}</span>
                <span className="num pct">{Math.round(g.fs.percent)}</span>
              </div>
              {expanded.has(g.name) ? g.members.map((mm: any) => mm.slim ? (
                <div key={mm.key} className="sy-fsrow slim" title={mm.slim}>{mm.slim}</div>
              ) : (
                <div key={mm.key} className="sy-fsrow member">
                  <span className="name" title={mm.tip}>{mm.label}</span>
                  <ProgressBar progress={mm.fs.percent} slim invert title={`${formatBytes(mm.fs.used)} of ${formatBytes(mm.fs.size)}`} label={`${mm.label} used`} />
                  <span className="num">{formatBytes(mm.fs.used)}</span>
                  <span className="num">{formatBytes(mm.fs.free)}</span>
                  <span className="num pct">{Math.round(mm.fs.percent)}</span>
                </div>
              )) : null}
            </Fragment>
          ))}
        </div>
      ) : null}
      {containers ? (
        <div className="sy-tile wide">
          <div className="sy-tile-head"><ListOrdered />Top containers</div>
          <SysContainers containers={containers} />
        </div>
      ) : null}
    </div>
  )
}

// One switch per storage group: off shows the group's total alone (the
// default), on expands it to its individual disks, total still on top.
// Pool devices and parity need the Unraid integration.
function StorageField({ cardId, refetch }: { cardId: string; refetch: (patch: any) => void }) {
  const sys = useEntry('system')
  const ua = useEntry('unraidArray')
  const fsExpand = useStore((s) => String(cardSetting(cardId, 'fsExpand', '')))
  const fsHide = useStore((s) => String(cardSetting(cardId, 'fsHide', '')))
  const uaData = ua && ua.ok ? ua.data : null
  const glancesFs = ((sys && sys.ok ? sys.data.fs : []) as any[])
  const groups = storageGroups(glancesFs, uaData, true)
  if (!groups.length) return null
  const toSet = (v: string) => new Set(v.split(',').map((x) => x.trim()).filter(Boolean))
  const expanded = toSet(fsExpand)
  const hidden = toSet(fsHide)
  const flip = (key: 'fsExpand' | 'fsHide', set: Set<string>, name: string) => {
    const next = new Set(set)
    if (next.has(name)) next.delete(name)
    else next.add(name)
    refetch({ [key]: [...next].join(',') })
  }
  return (
    <Field>
      <FieldLabel>Storage</FieldLabel>
      <div className="flex flex-col gap-1.5">
        {groups.map((g) => {
          const shown = !hidden.has(g.name)
          const can = g.members.length > 0
          return (
            <div key={g.name} className="flex items-center justify-between gap-4">
              <div className={'flex min-w-0 items-center gap-2' + (shown ? '' : ' opacity-50')}>
                <Switch checked={shown} aria-label={`Show ${g.label}`}
                  onCheckedChange={() => flip('fsHide', hidden, g.name)} />
                <span className="min-w-0 truncate text-[13px]" title={g.tip}>{g.label}</span>
              </div>
              <div className="flex items-center gap-2" title={can ? undefined : 'Connect Unraid to see the devices'}>
                <span className="text-muted-foreground text-[11px]">Show disks</span>
                <Switch checked={can && shown && expanded.has(g.name)} disabled={!can || !shown} aria-label={`Show ${g.label} disks`}
                  onCheckedChange={() => flip('fsExpand', expanded, g.name)} />
              </div>
            </div>
          )
        })}
      </div>
      {!uaData ? <FieldDescription>Connect Unraid in Integrations for pool devices and parity</FieldDescription> : null}
    </Field>
  )
}

function SystemSettings() {
  const cardId = useCardId()
  const opacity = useStore((s) => cardSetting(cardId, 'graphOpacity', 35))
  const speed = useStore((s) => cardSetting(cardId, 'tickerSpeed', 'normal'))
  const count = useStore((s) => cardSetting(cardId, 'containerCount', 5))
  const iface = useStore((s) => cardSetting(cardId, 'netInterface', ''))
  useStore((s) => s.config.cards[cardId])
  // the slider previews locally while dragging and saves on release; a save
  // per tick would post the whole config for every frame of the drag
  const [liveOpacity, setLiveOpacity] = useState<number | null>(null)
  // every setting here is a browser-side choice over the task's full snapshot
  const refetch = (patch: any) => saveCardSettings(cardId, patch)
  return (
    <FieldGroup>
      <ViewModeField cardId={cardId} fallback="graphs"
        modes={[{ value: 'graphs', label: 'Graphs' }, { value: 'ticker', label: 'Ticker' }, { value: 'list', label: 'List' }, { value: 'compact', label: 'Compact' }]}
        hint="Graphs are tiles with a history sparkline. Ticker scrolls the numbers like a stock crawl. List and Compact are the usual rows." />
      <Field>
        <FieldLabel>Graph fill <span className="text-muted-foreground font-mono text-xs">{liveOpacity ?? opacity}%</span></FieldLabel>
        <Slider min={0} max={100} step={1} value={liveOpacity ?? opacity}
          onValueChange={(v: any) => setLiveOpacity(Array.isArray(v) ? v[0] : v)}
          onValueCommitted={(v: any) => { const n = Array.isArray(v) ? v[0] : v; setLiveOpacity(null); saveCardSettings(cardId, { graphOpacity: Number(n) }) }} />
      </Field>
      <Field>
        <FieldLabel>Ticker speed</FieldLabel>
        <ToggleGroup variant="outline" size="sm" value={[speed]} onValueChange={(v: any[]) => { if (v[0]) saveCardSettings(cardId, { tickerSpeed: v[0] }) }}>
          <ToggleGroupItem value="slow">Slow</ToggleGroupItem>
          <ToggleGroupItem value="normal">Normal</ToggleGroupItem>
          <ToggleGroupItem value="fast">Fast</ToggleGroupItem>
        </ToggleGroup>
      </Field>
      <Field>
        <FieldLabel>Metrics</FieldLabel>
        <div className="grid grid-cols-2 gap-x-6 gap-y-2">
          {SYS_TOGGLES.map(([key, label]) => (
            <div key={key} className="flex items-center justify-between gap-3">
              <span className="text-[13px]">{label}</span>
              <Switch checked={sysOn(cardId, key)} aria-label={label}
                onCheckedChange={(v: boolean) => saveCardSettings(cardId, { [key]: v })} />
            </div>
          ))}
        </div>
      </Field>
      <Field>
        <FieldLabel>Top containers to list</FieldLabel>
        <ToggleGroup variant="outline" size="sm" value={[String(count)]} onValueChange={(v: any[]) => { if (v[0]) refetch({ containerCount: Number(v[0]) }) }}>
          {[3, 5, 8].map((n) => <ToggleGroupItem key={n} value={String(n)}>{n}</ToggleGroupItem>)}
        </ToggleGroup>
      </Field>
      <StorageField cardId={cardId} refetch={refetch} />
      <Field>
        <FieldLabel htmlFor="sy-iface">Network interface</FieldLabel>
        <Input id="sy-iface" key={iface} defaultValue={iface} placeholder="busiest real interface" spellCheck={false}
          onBlur={(e) => { const v = e.target.value.trim(); if (v !== iface) refetch({ netInterface: v }) }} />
        <FieldDescription>Empty follows the busiest interface</FieldDescription>
      </Field>
      <FitField cardId={cardId} />
    </FieldGroup>
  )
}

// ---------- registry ----------

export const CARDS: Record<string, {
  title: string
  desc: string
  Body: () => any
  Count: (() => any) | null
  Settings: (() => any) | null
  HeaderAction?: () => any
  refreshTask?: string
  noRefresh?: boolean
}> = {
  activeStreams: { desc: 'Who is watching Plex right now, with progress and stream details.', title: 'Active streams', Body: ActiveStreamsBody, Count: ActiveStreamsCount, Settings: ActiveStreamsSettings },
  recentlyAdded: { desc: 'The latest additions to your libraries.', title: 'Recently added', Body: RecentlyAddedBody, Count: null, Settings: RecentlyAddedSettings },
  watchHistory: { desc: 'Recent plays with progress and transcode decisions.', title: 'Watch history', Body: WatchHistoryBody, Count: null, Settings: WatchHistorySettings },
  userStats: { desc: 'Per-user play counts and total watch time.', title: 'User stats', Body: UserStatsBody, Count: null, Settings: UserStatsSettings },
  libraryStats: { desc: 'Per-library item counts from Tautulli.', title: 'Library stats', Body: LibraryStatsBody, Count: null, Settings: LibraryStatsSettings },
  jellyRequests: { desc: 'Media requests with status badges and inline approve/reject.', title: 'Seerr requests', Body: JellyRequestsBody, Count: JellyRequestsCount, Settings: RequestsSettings },
  downloads: { desc: 'The SABnzbd queue with progress and time left.', title: 'Downloads', Body: DownloadsBody, Count: DownloadsCount, Settings: ListCompactSettings, HeaderAction: DownloadsPauseButton },
  speedtests: { desc: 'Latest download and upload speeds from Speedtest Tracker.', title: 'Speed tests', Body: SpeedtestsBody, Count: SpeedtestsCount, Settings: ListCompactSettings, HeaderAction: SpeedtestRunButton },
  calendar: { desc: 'Upcoming movie and episode releases, 4K instances included.', title: 'Calendar', Body: CalendarBody, Count: CalendarCount, Settings: CalendarSettings },
  indexers: { desc: 'Prowlarr indexer health, grab counts, and VIP expiry.', title: 'Indexers', Body: IndexersBody, Count: IndexersCount, Settings: IndexersSettings, HeaderAction: IndexersTestButton },
  docker: { desc: 'Your containers, with start, stop, and restart controls.', title: 'Docker', Body: DockerBody, Count: DockerCount, Settings: FitOnlySettings },
  showcase: { desc: 'A rotating full-poster spotlight of upcoming releases or active streams.', title: 'Poster showcase', Body: ShowcaseBody, Count: null, Settings: ShowcaseSettings, refreshTask: 'calendar' },
  search: { desc: 'A search box that opens results in a new tab, set the engine in its settings.', title: 'Search', Body: SearchBody, Count: null, Settings: SearchSettings, noRefresh: true },
  iframe: { desc: 'Any web page embedded in a card, set the URL in its settings.', title: 'Web page', Body: IframeBody, Count: null, Settings: IframeSettings, noRefresh: true },
  tmdbReleased: { desc: 'Films in cinemas and series that just premiered, from TMDB.', title: 'Recently released', Body: () => <TmdbBody emptyText="Nothing out right now" />, Count: null, Settings: TmdbSettings },
  tmdbUpcoming: { desc: 'Films and series due out soon, from TMDB.', title: 'Upcoming', Body: () => <TmdbBody emptyText="Nothing on the horizon" />, Count: null, Settings: TmdbSettings },
  tmdbTrending: { desc: 'What the world is watching today or this week, from TMDB.', title: 'Trending', Body: () => <TmdbBody emptyText="Nothing trending yet" />, Count: null, Settings: TmdbSettings },
  system: { desc: 'CPU, memory, storage, network, disk I/O, top containers, and uptime from Glances.', title: 'System', Body: SystemBody, Count: SystemCount, Settings: SystemSettings },
}
