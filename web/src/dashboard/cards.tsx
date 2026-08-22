// All cards: header count, body (composed from the anatomy components),
// and per-card settings dialog content. The registry at the bottom is what the
// grid renders from.
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field, FieldLabel, FieldDescription, FieldGroup } from '@/components/ui/field'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Spinner } from '@/components/ui/spinner'
import { Slider } from '@/components/ui/slider'
import { AnimatedList, Chip, CompactRow, ListRow, PosterStrip, ProgressBar, CardStates, EmptyNest } from '@/components/anatomy'
import { AudioIcon, CcIcon, VideoIcon, PLATFORM_ICONS, platformKey } from '@/lib/icons'
import { Film, Tv, Play, Pause, LoaderCircle, Music, Image as ImageIcon, Radio, Library as LibraryIcon, Star, Clapperboard, MonitorPlay, Disc3, Cpu, Thermometer, MemoryStick, HardDrive, Activity, Network, Clock, ListOrdered } from 'lucide-react'
import { artUrl, dockerAction, requestAction, runSpeedtest, runTask, testAllIndexers } from '@/lib/api'
import {
  useStore, cardSetting, saveCardSettings, notify, refreshData, setState, getState,
  formatAgo, formatWatchTime, formatClock, formatMbps, formatResolution, formatSizeMb, MEDIA_TYPE_LABELS, TMDB_REGIONS,
  formatBytes, formatRate, formatUptime, usageColor, usageTone,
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

export function ViewModeField({ cardId, modes, fallback, hint }: { cardId: string; modes: { value: string; label: string }[]; fallback: string; hint: string }) {
  const mode = useStore((s) => cardSetting(cardId, 'viewMode', fallback))
  return (
    <Field>
      <FieldLabel>View mode</FieldLabel>
      <ToggleGroup variant="outline" size="sm" value={[mode]} onValueChange={(v: any[]) => { if (v[0]) saveCardSettings(cardId, { viewMode: v[0] }) }}>
        {modes.map((m) => <ToggleGroupItem key={m.value} value={m.value}>{m.label}</ToggleGroupItem>)}
      </ToggleGroup>
      <FieldDescription>{hint}</FieldDescription>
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
  const entry = useEntry('activeStreams')
  const compact = useStore((s) => cardSetting('activeStreams', 'viewMode', 'list') === 'compact')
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
            <ProgressBar progress={s.progress} slim />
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
          subCenter={<ProgressBar progress={s.progress} glow pct />}
          subRight={<span className="stream-time">{formatClock(s.viewOffsetMs)} / {formatClock(s.durationMs)}</span>}
        />
      ))}
    </AnimatedList>
  )
}

// ---------- recently added / watch history (posters shared) ----------

function PosterTile({ thumb, title, sub, when, className }: { thumb: string | null; title: string; sub?: string; when: number; className?: string }) {
  return (
    <div className={'ra-poster' + (className ? ` ${className}` : '')} title={`${title}${sub ? ' · ' + sub : ''}`}>
      {thumb
        ? <img src={artUrl(thumb, 240, 360)} alt="" loading="lazy" draggable={false} />
        : <div className="ra-noart">{(title || '?')[0]}</div>}
      <span className="ra-when">{formatAgo(when)}</span>
    </div>
  )
}

function RecentlyAddedBody() {
  const entry = useEntry('recentlyAdded')
  const mode = useStore((s) => cardSetting('recentlyAdded', 'viewMode', 'posters'))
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
    <PosterStrip scrollKey="recentlyAdded">
      <AnimatedList>{items.map((i) => <PosterTile key={i.id} thumb={i.thumb} title={i.title} sub={i.sub} when={i.addedAt} />)}</AnimatedList>
    </PosterStrip>
  )
}

function WatchHistoryBody() {
  const entry = useEntry('watchHistory')
  const mode = useStore((s) => cardSetting('watchHistory', 'viewMode', 'list'))
  const items = (entry?.ok ? entry.data.items : []) as any[]
  const gate = CardStates({ entry, connectText: 'Connect Tautulli to see what was watched.' })
  if (gate) return gate
  if (!items.length) return <EmptyNest text="Nothing watched yet" />
  if (mode === 'posters') {
    return (
      <PosterStrip scrollKey="watchHistory">
        <AnimatedList>{items.map((i) => <PosterTile key={i.id} thumb={i.thumb} title={i.title} sub={i.user} when={i.watchedAt} />)}</AnimatedList>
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
          subCenter={<ProgressBar progress={i.percent} slim title={`${Math.round(i.percent)}% watched`} />}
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
        const s = getState()
        if (s.data) setState({ data: { ...s.data, jellyRequests: { ...resp.task, interval: s.data.jellyRequests?.interval } } })
        notify(action === 'approve' ? 'Request approved' : 'Request rejected')
      } else {
        notify(resp.error || 'Could not update the request')
      }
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

function RequestPosterTile({ item, className }: { item: any; className?: string }) {
  const [tone, label] = REQUEST_BADGES[item.status] || REQUEST_BADGES.pending
  return (
    <div className={'ra-poster' + (className ? ` ${className}` : '')} title={`${item.year ? `${item.title} (${item.year})` : item.title}${item.is4k ? ' · 4K' : ''} · ${item.user}`}>
      {item.posterPath
        ? <img src={`https://image.tmdb.org/t/p/w342${item.posterPath}`} alt="" loading="lazy" draggable={false} />
        : <div className="ra-noart">{(item.title || '?')[0]}</div>}
      {item.is4k ? <span className="ra-4k">4K</span> : null}
      <span className={'ra-when' + (tone ? ` ${tone}` : '')}>{label}</span>
      {item.status === 'pending' ? <div className="pv-actions"><RequestActions item={item} /></div> : null}
    </div>
  )
}

function JellyRequestsBody() {
  const entry = useEntry('jellyRequests')
  const mode = useStore((s) => cardSetting('jellyRequests', 'viewMode', 'list'))
  const items = (entry?.ok ? entry.data.items : []) as any[]
  const gate = CardStates({ entry, connectText: 'Connect Seerr to see media requests.' })
  if (gate) return gate
  if (!items.length) return <EmptyNest text="No requests" />
  if (mode === 'posters') {
    return (
      <PosterStrip scrollKey="jellyRequests">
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
  return (
    <>
      {items.length} in queue
      {paused ? <Chip tone="warn">Paused</Chip> : speedKbps ? <Chip tone="good">{(speedKbps / 1024).toFixed(1)} MB/s</Chip> : null}
    </>
  )
}

function DownloadsBody() {
  const entry = useEntry('downloads')
  const compact = useStore((s) => cardSetting('downloads', 'viewMode', 'list') === 'compact')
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
            center={<ProgressBar progress={i.percent} slim extraClass="dl-bar" title={`${Math.round(i.percent)}%`} />}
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
          subCenter={<ProgressBar progress={i.percent} slim title={`${Math.round(i.percent)}%`} />}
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
  const entry = useEntry('speedtests')
  const compact = useStore((s) => cardSetting('speedtests', 'viewMode', 'list') === 'compact')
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

function CalendarCount() {
  const entry = useEntry('calendar')
  const lookAhead = useStore((s) => cardSetting('calendar', 'lookAhead', 14))
  if (!entry || !entry.ok || !entry.data.items.length) return null
  return <>next {lookAhead} days</>
}

function CalendarBody() {
  const entry = useEntry('calendar')
  const lookAhead = useStore((s) => cardSetting('calendar', 'lookAhead', 14))
  const mode = useStore((s) => cardSetting('calendar', 'viewMode', 'list'))
  const gate = CardStates({ entry, connectText: 'Connect Radarr or Sonarr to see upcoming releases.' })
  if (gate) return gate
  const items = entry.data.items as any[]
  if (!items.length) return <EmptyNest text={`Nothing scheduled in the next ${lookAhead} days`} />
  if (mode === 'compact') {
    return (
      <AnimatedList>
        {items.map((i) => {
          const d = new Date(i.when)
          const diff = calDayDiff(i.when)
          return (
            <CompactRow key={i.id} primary={i.title} primaryTitle={i.info || ''}
              lead={<Chip tone={i.mediaType === 'movie' ? 'film' : 'tv'} icon={i.mediaType === 'movie' ? <Film /> : <Tv />} title={i.mediaType === 'movie' ? 'Movie' : 'Series'}>{''}</Chip>}
              badges={<>
                {releaseChip(i)}
                {i.is4k ? <Chip tone="gold">4K</Chip> : null}
                {Math.abs(diff) <= 1
                  ? <Chip tone={diff === 0 ? 'warn' : ''}>{relDayLabel(diff)}</Chip>
                  : <Chip>{CAL_MONTHS[d.getMonth()]} {d.getDate()}</Chip>}
                <Chip>{d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</Chip>
              </>} />
          )
        })}
      </AnimatedList>
    )
  }
  return (
    <AnimatedList>
      {items.map((i) => {
        const d = new Date(i.when)
        const diff = calDayDiff(i.when)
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
              {releaseChip(i)}
              {i.is4k ? <Chip tone="gold">4K</Chip> : null}
              <Chip tone={i.mediaType === 'movie' ? 'film' : 'tv'} icon={i.mediaType === 'movie' ? <Film /> : <Tv />} title={i.mediaType === 'movie' ? 'Movie' : 'Series'}>{''}</Chip>
            </>}
            subLeft={i.info}
            subRight={<>
              {Math.abs(diff) <= 1 ? <Chip tone={diff === 0 ? 'warn' : ''}>{relDayLabel(diff)}</Chip> : null}
              <Chip>{d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</Chip>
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

function IndexersBody() {
  const entry = useEntry('indexers')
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
        const s = getState()
        if (s.data) setState({ data: { ...s.data, docker: { ...resp.task, interval: s.data.docker?.interval } } })
        notify(`${item.name}: ${action} sent`)
      } else {
        notify(resp.error || `Could not ${action} ${item.name}`)
      }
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
  plays: (a, b) => b.plays - a.plays,
  duration: (a, b) => b.seconds - a.seconds,
  name: (a, b) => a.name.localeCompare(b.name),
}

function UserStatsBody() {
  const entry = useEntry('userStats')
  const sortBy = useStore((s) => cardSetting('userStats', 'sortBy', 'plays'))
  const mode = useStore((s) => cardSetting('userStats', 'viewMode', 'list'))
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
  const sortBy = useStore((s) => cardSetting('userStats', 'sortBy', 'plays'))
  const timeRange = useStore((s) => cardSetting('userStats', 'timeRange', 'all'))
  return (
    <FieldGroup>
      <Field>
        <FieldLabel>Time range</FieldLabel>
        {/* The task reads this server-side, so a change has to refetch, same as the calendar look-ahead. */}
        <ToggleGroup variant="outline" size="sm" value={[timeRange]} onValueChange={async (v: any[]) => {
          if (!v[0]) return
          if (await saveCardSettings('userStats', { timeRange: v[0] })) {
            try { await runTask('userStats') } catch {}
            refreshData()
          }
        }}>
          <ToggleGroupItem value="7">7 days</ToggleGroupItem>
          <ToggleGroupItem value="30">30 days</ToggleGroupItem>
          <ToggleGroupItem value="90">90 days</ToggleGroupItem>
          <ToggleGroupItem value="all">All time</ToggleGroupItem>
        </ToggleGroup>
      </Field>
      <Field>
        <FieldLabel>Sort by</FieldLabel>
        <ToggleGroup variant="outline" size="sm" value={[sortBy]} onValueChange={(v: any[]) => { if (v[0]) saveCardSettings('userStats', { sortBy: v[0] }) }}>
          <ToggleGroupItem value="plays">Most plays</ToggleGroupItem>
          <ToggleGroupItem value="duration">Watch time</ToggleGroupItem>
          <ToggleGroupItem value="name">Name</ToggleGroupItem>
        </ToggleGroup>
      </Field>
      <ViewModeField cardId="userStats" fallback="list"
        modes={[{ value: 'list', label: 'List' }, { value: 'compact', label: 'Compact' }]}
        hint="List shows avatar, watch time, and last-seen. Compact fits each user on one line." />
      <FitField cardId="userStats" />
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
  name: (a, b) => a.name.localeCompare(b.name),
  count: (a, b) => b.count - a.count,
}

function LibraryStatsBody() {
  const entry = useEntry('libraryStats')
  const mode = useStore((s) => cardSetting('libraryStats', 'viewMode', 'list'))
  const typeFilter = useStore((s) => cardSetting('libraryStats', 'typeFilter', 'all'))
  const sortBy = useStore((s) => cardSetting('libraryStats', 'sortBy', 'name'))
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
  const typeFilter = useStore((s) => cardSetting('libraryStats', 'typeFilter', 'all'))
  const sortBy = useStore((s) => cardSetting('libraryStats', 'sortBy', 'name'))
  return (
    <FieldGroup>
      <Field>
        <FieldLabel>Show</FieldLabel>
        <ToggleGroup variant="outline" size="sm" value={[typeFilter]} onValueChange={(v: any[]) => { if (v[0]) saveCardSettings('libraryStats', { typeFilter: v[0] }) }}>
          <ToggleGroupItem value="all">All</ToggleGroupItem>
          <ToggleGroupItem value="movie">Movies</ToggleGroupItem>
          <ToggleGroupItem value="show">TV</ToggleGroupItem>
          <ToggleGroupItem value="artist">Music</ToggleGroupItem>
        </ToggleGroup>
      </Field>
      <Field>
        <FieldLabel>Sort by</FieldLabel>
        <ToggleGroup variant="outline" size="sm" value={[sortBy]} onValueChange={(v: any[]) => { if (v[0]) saveCardSettings('libraryStats', { sortBy: v[0] }) }}>
          <ToggleGroupItem value="name">Name</ToggleGroupItem>
          <ToggleGroupItem value="count">Item count</ToggleGroupItem>
        </ToggleGroup>
      </Field>
      <ViewModeField cardId="libraryStats" fallback="list"
        modes={[{ value: 'list', label: 'List' }, { value: 'compact', label: 'Compact' }]}
        hint="List shows library art, type, and per-level counts. Compact fits each library on one line." />
      <FitField cardId="libraryStats" />
    </FieldGroup>
  )
}

// ---------- poster showcase ----------

function buildShowcaseSlides(data: any, pin: boolean): any[] | null {
  if (pin && data?.activeStreams?.ok) {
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
  const cal = data?.calendar
  if (!cal || !cal.ok) return null
  // the showcase spotlights what's coming; look-behind items stay on the calendar card
  const todayStart = new Date().setHours(0, 0, 0, 0)
  return cal.data.items.filter((i: any) => i.poster && i.when >= todayStart).slice(0, 15).map((i: any) => ({
    key: i.id,
    poster: i.poster,
    title: i.title,
    sub: `${i.info} · ${new Date(i.when).toLocaleDateString([], { month: 'short', day: 'numeric' })}`,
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
        {slide.progress != null ? <ProgressBar progress={slide.progress} slim extraClass="sc-progress" /> : null}
      </div>
    </div>
  )
}

function ShowcaseBody() {
  const data = useStore((s) => s.data)
  const pin = useStore((s) => cardSetting('showcase', 'pinStreams', true) === true)
  const rotate = useStore((s) => cardSetting('showcase', 'rotate', 10))
  const transition = useStore((s) => cardSetting('showcase', 'transition', 'fade'))
  const posterFit = useStore((s) => cardSetting('showcase', 'posterFit', 'blur'))

  const slides = useMemo(() => buildShowcaseSlides(data, pin), [data, pin])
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
    const gate = CardStates({ entry: data ? data.calendar : null, connectText: 'Connect Radarr or Sonarr to see upcoming posters.' })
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

// ---------- web page (iframe) ----------

// The iframe card is instanced: every add creates a fresh "iframe-<uid>" layout
// entry with its own settings, so one tab can hold any number of web pages.
// CardIdContext carries the instance id into the shared Body/Settings.
export const CardIdContext = createContext<string>('')

export function isIframeId(id: string): boolean {
  return id === 'iframe' || id.startsWith('iframe-')
}

// Registry lookup that resolves iframe instances to the shared definition.
export function cardDef(id: string) {
  return CARDS[id] || (id.startsWith('iframe-') ? CARDS.iframe : undefined)
}

function IframeBody() {
  const cardId = useContext(CardIdContext) || 'iframe'
  const url = useStore((s) => cardSetting(cardId, 'url', ''))
  if (!/^https?:\/\//i.test(url)) return <EmptyNest text="Set a web page address in this card's settings" />
  return <iframe className="if-frame" src={url} title="Embedded web page" loading="lazy" referrerPolicy="no-referrer" />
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
        <FieldDescription>The page loads in your browser inside the card, so any URL your devices can reach works. Some sites refuse to be embedded and stay blank.</FieldDescription>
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
      onClick={async () => { setBusy(true); try { await onRun() } finally { setBusy(false) } }}
    >
      {busy ? <><Spinner data-icon="inline-start" />{busyLabel}</> : label}
    </Button>
  )
}

function SpeedtestRunButton() {
  return (
    <HeaderActionButton label="Run test" busyLabel="Running…" onRun={async () => {
      let resp: any
      try { resp = await runSpeedtest() } catch { resp = { ok: false, error: 'The NestX server is unreachable' } }
      if (resp.ok) {
        await refreshData()
        notify(resp.finished ? 'Speed test finished' : 'Test started, the result will appear shortly')
      } else notify(resp.error || 'Could not run the speed test')
    }} />
  )
}

function IndexersTestButton() {
  return (
    <HeaderActionButton label="Run test" busyLabel="Running…" onRun={async () => {
      let resp: any
      try { resp = await testAllIndexers() } catch { resp = { ok: false, error: 'The NestX server is unreachable' } }
      if (resp.ok) {
        await refreshData()
        notify(resp.failures ? `${resp.failures} indexer${resp.failures === 1 ? '' : 's'} failed the test` : 'All indexers passed')
      } else notify(resp.error || 'Could not test the indexers')
    }} />
  )
}

// ---------- settings dialog content per card ----------

function ActiveStreamsSettings() {
  return (
    <FieldGroup>
      <ViewModeField cardId="activeStreams" fallback="list"
        modes={[{ value: 'list', label: 'List' }, { value: 'compact', label: 'Compact' }]}
        hint="List is two lines with the progress bar inline. Compact fits each stream on one slim line." />
      <FitField cardId="activeStreams" />
    </FieldGroup>
  )
}

function RecentlyAddedSettings() {
  return (
    <FieldGroup>
      <ViewModeField cardId="recentlyAdded" fallback="posters"
        modes={[{ value: 'posters', label: 'Posters' }, { value: 'list', label: 'List' }, { value: 'compact', label: 'Compact' }]}
        hint="Posters is a strip you can drag sideways with the mouse. List is two lines per item; Compact fits each on one." />
      <FitField cardId="recentlyAdded" />
    </FieldGroup>
  )
}

function WatchHistorySettings() {
  const excludeMusic = useStore((s) => cardSetting('watchHistory', 'excludeMusic', false) === true)
  return (
    <FieldGroup>
      <ViewModeField cardId="watchHistory" fallback="list"
        modes={[{ value: 'list', label: 'List' }, { value: 'posters', label: 'Posters' }]}
        hint="List shows poster, title, play decision, and progress. Posters is the same drag strip as Recently added." />
      <Field orientation="horizontal">
        <FieldLabel htmlFor="wh-music">Exclude music</FieldLabel>
        {/* the task filters server-side and fetches deeper, so a change refetches */}
        <Switch id="wh-music" checked={excludeMusic} onCheckedChange={async (v: boolean) => {
          if (await saveCardSettings('watchHistory', { excludeMusic: v })) {
            try { await runTask('watchHistory') } catch {}
            refreshData()
          }
        }} />
      </Field>
      <FitField cardId="watchHistory" />
    </FieldGroup>
  )
}

// ---------- TMDB: recently released / upcoming / trending ----------
// One card, three feeds. The overlay badge is the only thing that differs per
// feed: how long ago for released, how soon for upcoming, and the rank for
// trending, where TMDB's own order is the information.

const TMDB_IMG = 'https://image.tmdb.org/t/p/'

// Region codes read as names in the viewer's language; no table to maintain.
const REGION_NAMES = new Intl.DisplayNames(undefined, { type: 'region' })

function tmdbBadge(cardId: string, item: any, index: number): { text: string; tone: string } {
  if (cardId === 'tmdbTrending') return { text: `#${index + 1}`, tone: index < 3 ? 'warn' : '' }
  if (cardId === 'tmdbUpcoming') {
    // formatAgo clamps the future to "0s ago", so upcoming dates take the
    // calendar's relative day words instead: tomorrow, in 12 days
    const diff = calDayDiff(item.releaseDate)
    return { text: relDayLabel(diff), tone: diff === 0 ? 'warn' : '' }
  }
  return { text: formatAgo(item.releaseDate), tone: '' }
}

function ratingChip(item: any) {
  if (!item.votes) return null
  return <Chip tone={item.rating >= 7 ? 'good' : ''} icon={<Star />} title={`${item.rating} from ${item.votes.toLocaleString()} votes`}>{item.rating.toFixed(1)}</Chip>
}

function tmdbTitle(item: any) {
  const year = item.releaseDate ? new Date(item.releaseDate).getFullYear() : null
  return year ? `${item.title} (${year})` : item.title
}

// className must be accepted and merged: AnimatedList clones departing tiles
// with row-exit on it, and a tile that drops the prop loses its exit animation.
function TmdbPosterTile({ item, badge, className }: { item: any; badge: { text: string; tone: string }; className?: string }) {
  return (
    <div className={'ra-poster' + (className ? ` ${className}` : '')} title={tmdbTitle(item)}>
      {item.posterPath
        ? <img src={`${TMDB_IMG}w342${item.posterPath}`} alt="" loading="lazy" draggable={false} />
        : <div className="ra-noart">{(item.title || '?')[0]}</div>}
      <span className={'ra-when' + (badge.tone ? ` ${badge.tone}` : '')}>{badge.text}</span>
    </div>
  )
}

function TmdbBody({ cardId, emptyText }: { cardId: string; emptyText: string }) {
  const entry = useEntry(cardId)
  const mode = useStore((s) => cardSetting(cardId, 'viewMode', 'posters'))
  const items = (entry?.ok ? entry.data.items : []) as any[]
  const gate = CardStates({ entry, connectText: 'Connect TMDB to see what is out.' })
  if (gate) return gate
  if (!items.length) return <EmptyNest text={emptyText} />
  if (mode === 'list') {
    return (
      <AnimatedList>
        {items.map((i, index) => {
          const badge = tmdbBadge(cardId, i, index)
          return (
            <ListRow
              key={i.id}
              thumbUrl={i.posterPath ? `${TMDB_IMG}w185${i.posterPath}` : null}
              fallbackChar={(i.title || '?')[0]}
              title={tmdbTitle(i)}
              titleRight={ratingChip(i)}
              subLeft={cardId === 'tmdbTrending'
                ? (i.mediaType === 'tv' ? 'Series' : 'Movie')
                : (i.releaseDate ? new Date(i.releaseDate).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : '')}
              subRight={<Chip tone={badge.tone}>{badge.text}</Chip>}
            />
          )
        })}
      </AnimatedList>
    )
  }
  return (
    <PosterStrip scrollKey={cardId}>
      <AnimatedList>{items.map((i, index) => <TmdbPosterTile key={i.id} item={i} badge={tmdbBadge(cardId, i, index)} />)}</AnimatedList>
    </PosterStrip>
  )
}

// Every TMDB setting below is read by the task on the server, so a change
// saves, reruns the task, and refreshes, the same as the calendar look-ahead.
function useTmdbSetting(cardId: string) {
  return async (patch: any) => {
    if (await saveCardSettings(cardId, patch)) {
      try { await runTask(cardId) } catch {}
      refreshData()
    }
  }
}

function TmdbViewField({ cardId }: { cardId: string }) {
  return (
    <ViewModeField cardId={cardId} fallback="posters"
      modes={[{ value: 'posters', label: 'Posters' }, { value: 'list', label: 'List' }]}
      hint="Posters is a strip you can drag sideways. List shows poster, title, rating, and date." />
  )
}

function TmdbRegionSettings({ cardId }: { cardId: string }) {
  const region = useStore((s) => cardSetting(cardId, 'region', 'US'))
  const save = useTmdbSetting(cardId)
  const items = Object.fromEntries(TMDB_REGIONS.map((c) => [c, REGION_NAMES.of(c) || c]))
  return (
    <FieldGroup>
      <TmdbViewField cardId={cardId} />
      <Field className="w-56">
        <FieldLabel>Region</FieldLabel>
        <Select items={items} value={region} onValueChange={(v: any) => { if (v) save({ region: v }) }}>
          <SelectTrigger className="w-full" aria-label="Release region"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {TMDB_REGIONS.map((c) => <SelectItem key={c} value={c}>{REGION_NAMES.of(c) || c}</SelectItem>)}
            </SelectGroup>
          </SelectContent>
        </Select>
        <FieldDescription>Films open on different dates in different countries; this picks whose dates count.</FieldDescription>
      </Field>
      <FitField cardId={cardId} />
    </FieldGroup>
  )
}

function TmdbTrendingSettings() {
  const mediaType = useStore((s) => cardSetting('tmdbTrending', 'mediaType', 'all'))
  const window = useStore((s) => cardSetting('tmdbTrending', 'window', 'day'))
  const save = useTmdbSetting('tmdbTrending')
  return (
    <FieldGroup>
      <TmdbViewField cardId="tmdbTrending" />
      <Field>
        <FieldLabel>Show</FieldLabel>
        <ToggleGroup variant="outline" size="sm" value={[mediaType]} onValueChange={(v: any[]) => { if (v[0]) save({ mediaType: v[0] }) }}>
          <ToggleGroupItem value="all">Movies and series</ToggleGroupItem>
          <ToggleGroupItem value="movie">Movies</ToggleGroupItem>
          <ToggleGroupItem value="tv">Series</ToggleGroupItem>
        </ToggleGroup>
      </Field>
      <Field>
        <FieldLabel>Trending over</FieldLabel>
        <ToggleGroup variant="outline" size="sm" value={[window]} onValueChange={(v: any[]) => { if (v[0]) save({ window: v[0] }) }}>
          <ToggleGroupItem value="day">Today</ToggleGroupItem>
          <ToggleGroupItem value="week">This week</ToggleGroupItem>
        </ToggleGroup>
      </Field>
      <FitField cardId="tmdbTrending" />
    </FieldGroup>
  )
}

function ListCompactSettings({ cardId }: { cardId: string }) {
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
  return (
    <ViewModeField cardId="calendar" fallback="list"
      modes={[{ value: 'list', label: 'List' }, { value: 'compact', label: 'Compact' }]}
      hint="List is two lines with the date badge. Compact fits each release on one line." />
  )
}

function RequestsSettings() {
  return (
    <FieldGroup>
      <ViewModeField cardId="jellyRequests" fallback="list"
        modes={[{ value: 'list', label: 'List' }, { value: 'posters', label: 'Posters' }]}
        hint="List shows poster, status, and inline approve/reject. Posters is the drag strip with the status on each poster; approve/reject appear on hover for pending items." />
      <FitField cardId="jellyRequests" />
    </FieldGroup>
  )
}

function CalendarSettings() {
  const lookAhead = useStore((s) => cardSetting('calendar', 'lookAhead', 14))
  const lookBehind = useStore((s) => cardSetting('calendar', 'lookBehind', 0))
  const showCinema = useStore((s) => cardSetting('calendar', 'showCinema', true) !== false)
  const showDigital = useStore((s) => cardSetting('calendar', 'showDigital', true) !== false)
  const showPhysical = useStore((s) => cardSetting('calendar', 'showPhysical', true) !== false)
  const saveAndRefetch = async (patch: any) => {
    if (await saveCardSettings('calendar', patch)) {
      try { await runTask('calendar') } catch {}
      refreshData()
    }
  }
  return (
    <FieldGroup>
      <CalendarViewField />
      <Field>
        <FieldLabel>How far to look ahead</FieldLabel>
        <ToggleGroup variant="outline" size="sm" value={[String(lookAhead)]} onValueChange={(v: any[]) => { if (v[0]) saveAndRefetch({ lookAhead: Number(v[0]) }) }}>
          <ToggleGroupItem value="3">3 days</ToggleGroupItem>
          <ToggleGroupItem value="7">1 week</ToggleGroupItem>
          <ToggleGroupItem value="14">2 weeks</ToggleGroupItem>
          <ToggleGroupItem value="30">1 month</ToggleGroupItem>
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
        <FieldDescription>Recent releases stay on the card; today's are highlighted.</FieldDescription>
      </Field>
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
        <FieldDescription>Series episodes always show; several episodes of one series on the same day fold into one entry.</FieldDescription>
      </Field>
      <FitField cardId="calendar" />
    </FieldGroup>
  )
}

function ShowcaseSettings() {
  const rotate = useStore((s) => cardSetting('showcase', 'rotate', 10))
  const transition = useStore((s) => cardSetting('showcase', 'transition', 'fade'))
  const pin = useStore((s) => cardSetting('showcase', 'pinStreams', true) === true)
  const posterFit = useStore((s) => cardSetting('showcase', 'posterFit', 'blur'))
  return (
    <FieldGroup>
      <Field>
        <FieldLabel>Poster fit</FieldLabel>
        <ToggleGroup variant="outline" size="sm" value={[posterFit]} onValueChange={(v: any[]) => { if (v[0]) saveCardSettings('showcase', { posterFit: v[0] }) }}>
          <ToggleGroupItem value="blur">Fit + blur</ToggleGroupItem>
          <ToggleGroupItem value="plain">Fit</ToggleGroupItem>
          <ToggleGroupItem value="fill">Fill</ToggleGroupItem>
        </ToggleGroup>
        <FieldDescription>Fit always shows the whole poster; Fit + blur fills the rest of the card with a soft copy of the art. Fill crops the poster to cover the card.</FieldDescription>
      </Field>
      <Field>
        <FieldLabel>Animate every</FieldLabel>
        <ToggleGroup variant="outline" size="sm" value={[String(rotate)]} onValueChange={(v: any[]) => { if (v[0]) saveCardSettings('showcase', { rotate: Number(v[0]) }) }}>
          {[5, 10, 20, 30, 60].map((s) => <ToggleGroupItem key={s} value={String(s)}>{s}s</ToggleGroupItem>)}
        </ToggleGroup>
      </Field>
      <Field>
        <FieldLabel>Transition</FieldLabel>
        <ToggleGroup variant="outline" size="sm" value={[transition]} onValueChange={(v: any[]) => { if (v[0]) saveCardSettings('showcase', { transition: v[0] }) }}>
          <ToggleGroupItem value="fade">Fade</ToggleGroupItem>
          <ToggleGroupItem value="slide">Slide</ToggleGroupItem>
          <ToggleGroupItem value="zoom">Zoom</ToggleGroupItem>
        </ToggleGroup>
      </Field>
      <Field orientation="horizontal">
        <FieldLabel htmlFor="pin-streams">Pin active streams</FieldLabel>
        <Switch id="pin-streams" checked={pin} onCheckedChange={(v: boolean) => saveCardSettings('showcase', { pinStreams: v })} />
      </Field>
      <FieldDescription>
        While something is playing, the showcase features it, with several streams it rotates between them. Otherwise it shows upcoming releases.
      </FieldDescription>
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
  series?: { key: string; color: string }[]   // history fields to chart
  max?: number                    // fixed ceiling for the chart, else the window max
  rate?: boolean                  // series are bytes per second
}

const SYS_TOGGLES: [string, string][] = [
  ['showCpu', 'CPU'], ['showTemp', 'Temperature'], ['showMem', 'Memory'], ['showStorage', 'Storage'],
  ['showDiskio', 'Disk I/O'], ['showNetwork', 'Network'], ['showContainers', 'Top containers'], ['showUptime', 'Uptime'],
]

function sysOn(key: string): boolean {
  return cardSetting('system', key, true) !== false
}

function systemRows(d: any): SysRow[] {
  const rows: SysRow[] = []
  if (sysOn('showCpu') && d.cpu) {
    rows.push({
      key: 'cpu', label: 'CPU', Icon: Cpu, value: `${Math.round(d.cpu.total)}%`, value2: `load ${d.load.min1.toFixed(2)}`,
      detail: `load ${d.load.min1.toFixed(2)} · ${d.load.cores} cores${d.host?.cpuName ? ' · ' + d.host.cpuName : ''}`,
      pct: d.cpu.total, series: [{ key: 'cpu', color: usageColor(d.cpu.total) }], max: 100,
    })
  }
  if (sysOn('showTemp') && d.temp) {
    rows.push({
      key: 'temp', label: 'CPU temp', Icon: Thermometer, value: `${Math.round(d.temp.value)}°${d.temp.unit || 'C'}`,
      detail: d.temp.label, pct: d.temp.value, series: [{ key: 'temp', color: usageColor(d.temp.value) }], max: 100,
    })
  }
  if (sysOn('showMem') && d.mem) {
    rows.push({
      key: 'mem', label: 'Memory', Icon: MemoryStick, value: `${Math.round(d.mem.percent)}%`, value2: `of ${formatBytes(d.mem.total)}`,
      detail: `${formatBytes(d.mem.used)} of ${formatBytes(d.mem.total)}`,
      pct: d.mem.percent, series: [{ key: 'mem', color: usageColor(d.mem.percent) }], max: 100,
    })
    if (d.swap) {
      rows.push({
        key: 'swap', label: 'Swap', Icon: MemoryStick, value: `${Math.round(d.swap.percent)}%`, value2: `of ${formatBytes(d.swap.total)}`,
        detail: `${formatBytes(d.swap.used)} of ${formatBytes(d.swap.total)}`,
        pct: d.swap.percent, series: [{ key: 'swap', color: usageColor(d.swap.percent) }], max: 100,
      })
    }
  }
  if (sysOn('showNetwork')) {
    rows.push(d.net ? {
      key: 'net', label: 'Network', Icon: Network, value: `↓ ${formatRate(d.net.rx)}`, value2: `↑ ${formatRate(d.net.tx)}`,
      detail: `↑ ${formatRate(d.net.tx)} · ${d.net.iface}`, pct: null, rate: true,
      series: [{ key: 'rx', color: 'var(--nx-info)' }, { key: 'tx', color: 'var(--nx-accent)' }],
    } : { key: 'net', label: 'Network', Icon: Network, value: 'measuring', detail: 'rates arrive on the next sample', pct: null })
  }
  if (sysOn('showDiskio')) {
    rows.push(d.diskio ? {
      key: 'diskio', label: 'Disk I/O', Icon: Activity, value: `R ${formatRate(d.diskio.read)}`, value2: `W ${formatRate(d.diskio.write)}`,
      detail: `W ${formatRate(d.diskio.write)} · ${d.diskio.disks.length} disks`, pct: null, rate: true,
      series: [{ key: 'rd', color: 'var(--nx-info)' }, { key: 'wr', color: 'var(--nx-accent)' }],
    } : { key: 'diskio', label: 'Disk I/O', Icon: Activity, value: 'measuring', detail: 'rates arrive on the next sample', pct: null })
  }
  if (sysOn('showUptime')) {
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

function SysTicker({ chips, speed }: { chips: any[]; speed: string }) {
  const maskRef = useRef<HTMLDivElement>(null)
  const setRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const mask = maskRef.current
    const set = setRef.current
    if (!mask || !set) return
    const track = set.parentElement as HTMLElement
    let lastWidth = 0
    const measure = () => {
      const maskW = mask.clientWidth
      track.style.setProperty('--sy-mask', `${maskW}px`)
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
      {chips.map((c, i) => <Chip key={`${c.key}-${i}`} tone={c.tone} icon={<c.Icon />} title={c.title}>{c.label}<b>{c.value}</b></Chip>)}
    </div>
  )
  return (
    <div className="sy-ticker" ref={maskRef}>
      <div className="sy-track">
        {set(setRef)}
        {set()}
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
  const entry = useEntry('system')
  const mode = useStore((s) => cardSetting('system', 'viewMode', 'graphs'))
  const opacity = useStore((s) => cardSetting('system', 'graphOpacity', 35))
  const speed = useStore((s) => cardSetting('system', 'tickerSpeed', 'normal'))
  useStore((s) => s.config.cards.system)
  const gate = CardStates({ entry, connectText: 'Connect Glances to see system stats.' })
  if (gate) return gate
  const d = entry.data
  const rows = systemRows(d)
  const fs = sysOn('showStorage') ? (d.fs as any[]) : []
  const containers = sysOn('showContainers') ? d.containers : null
  if (!rows.length && !fs.length && !containers) return <EmptyNest text="Every metric is switched off in this card's settings" />

  if (mode === 'ticker') {
    const chips = [
      ...rows.map((r) => ({ key: r.key, Icon: r.Icon, label: r.label, value: r.value, tone: r.pct != null ? usageTone(r.pct) : '', title: r.detail })),
      ...fs.map((f) => ({ key: `fs-${f.mount}`, Icon: HardDrive, label: f.mount, value: `${Math.round(f.percent)}%`, tone: usageTone(f.percent), title: `${formatBytes(f.used)} of ${formatBytes(f.size)}` })),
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
            titleRight={<Chip tone={r.pct != null ? usageTone(r.pct) : ''} className="sy-val">{r.value}</Chip>}
            subLeft={r.detail}
            subCenter={r.pct != null ? <ProgressBar progress={r.pct} slim invert title={r.value} /> : undefined} />
        ))}
        {fs.map((f) => (
          <ListRow key={`fs-${f.mount}`} className="sy-row"
            lead={<div className="sy-lead"><HardDrive /></div>}
            title={f.mount}
            titleRight={<Chip tone={usageTone(f.percent)} className="sy-val">{Math.round(f.percent)}%</Chip>}
            subLeft={`${formatBytes(f.used)} of ${formatBytes(f.size)} · ${f.type}`}
            subCenter={<ProgressBar progress={f.percent} slim invert title={`${Math.round(f.percent)}% used`} />} />
        ))}
        {containers ? containers.byCpu.map((c: any) => (
          <ListRow key={`c-${c.id}`} className="sy-row"
            lead={<div className="sy-lead"><ListOrdered /></div>}
            title={c.name}
            titleRight={<Chip tone={usageTone(c.cpu)} className="sy-val">{c.cpu}% CPU</Chip>}
            subLeft={[`${formatBytes(c.mem)} RAM`, c.image, c.status].filter(Boolean).join(' · ')}
            subCenter={<ProgressBar progress={Math.min(100, c.cpu)} slim invert title={`${c.cpu}% CPU`} />} />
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
            badges={<>{sub(r.value2)}<Chip tone={r.pct != null ? usageTone(r.pct) : ''} className="sy-val">{r.value}</Chip></>} />
        ))}
        {fs.map((f) => (
          <CompactRow key={`fs-${f.mount}`} lead={<div className="sy-lead sm"><HardDrive /></div>} primary={f.mount} primaryTitle={`${formatBytes(f.used)} of ${formatBytes(f.size)}`}
            center={<span className="wh-flex" />}
            badges={<>{sub(`${formatBytes(f.free)} free`)}<Chip tone={usageTone(f.percent)} className="sy-val">{Math.round(f.percent)}%</Chip></>} />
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
      {fs.length ? (() => {
        // /mnt/user is the array, the disks compose it; counting both would double the total
        const hasArray = fs.some((f) => f.mount === '/mnt/user')
        const counted = fs.filter((f) => !(hasArray && /^\/mnt\/disk\d+$/.test(f.mount)))
        const total = counted.reduce((t, f) => ({ size: t.size + f.size, used: t.used + f.used, free: t.free + f.free }), { size: 0, used: 0, free: 0 })
        const totalPct = total.size ? (total.used / total.size) * 100 : 0
        return (
          <div className="sy-tile wide">
            <div className="sy-tile-head"><HardDrive />Storage</div>
            {fs.map((f) => (
              <div key={f.mount} className="sy-fsrow">
                <span className="name" title={`${f.device} · ${f.type}`}>{f.mount}</span>
                <ProgressBar progress={f.percent} slim invert title={`${formatBytes(f.used)} of ${formatBytes(f.size)}`} />
                <span className="num">{formatBytes(f.used)} used</span>
                <span className="num">{formatBytes(f.free)} free</span>
                <span className="num pct">{Math.round(f.percent)}%</span>
              </div>
            ))}
            {fs.length > 1 ? (
              <div className="sy-fsrow total">
                <span className="name">Total {formatBytes(total.size)}</span>
                <ProgressBar progress={totalPct} slim invert title={`${formatBytes(total.used)} of ${formatBytes(total.size)}`} />
                <span className="num">{formatBytes(total.used)} used</span>
                <span className="num">{formatBytes(total.free)} free</span>
                <span className="num pct">{Math.round(totalPct)}%</span>
              </div>
            ) : null}
          </div>
        )
      })() : null}
      {containers ? (
        <div className="sy-tile wide">
          <div className="sy-tile-head"><ListOrdered />Top containers</div>
          <SysContainers containers={containers} />
        </div>
      ) : null}
    </div>
  )
}

function SystemSettings() {
  const opacity = useStore((s) => cardSetting('system', 'graphOpacity', 35))
  const speed = useStore((s) => cardSetting('system', 'tickerSpeed', 'normal'))
  const count = useStore((s) => cardSetting('system', 'containerCount', 5))
  const fsMounts = useStore((s) => cardSetting('system', 'fsMounts', ''))
  const iface = useStore((s) => cardSetting('system', 'netInterface', ''))
  useStore((s) => s.config.cards.system)
  // the slider previews locally while dragging and saves on release; a save
  // per tick would post the whole config for every frame of the drag
  const [liveOpacity, setLiveOpacity] = useState<number | null>(null)
  const refetch = async (patch: any) => {
    if (await saveCardSettings('system', patch)) {
      try { await runTask('system') } catch {}
      refreshData()
    }
  }
  return (
    <FieldGroup>
      <ViewModeField cardId="system" fallback="graphs"
        modes={[{ value: 'graphs', label: 'Graphs' }, { value: 'ticker', label: 'Ticker' }, { value: 'list', label: 'List' }, { value: 'compact', label: 'Compact' }]}
        hint="Graphs are tiles with a history sparkline. Ticker scrolls the numbers like a stock crawl. List and Compact are the usual rows." />
      <Field>
        <FieldLabel>Graph fill <span className="text-muted-foreground font-mono text-xs">{liveOpacity ?? opacity}%</span></FieldLabel>
        <Slider min={0} max={100} step={1} value={liveOpacity ?? opacity}
          onValueChange={(v: any) => setLiveOpacity(Array.isArray(v) ? v[0] : v)}
          onValueCommitted={(v: any) => { const n = Array.isArray(v) ? v[0] : v; setLiveOpacity(null); saveCardSettings('system', { graphOpacity: Number(n) }) }} />
        <FieldDescription>How solid the area under each sparkline is.</FieldDescription>
      </Field>
      <Field>
        <FieldLabel>Ticker speed</FieldLabel>
        <ToggleGroup variant="outline" size="sm" value={[speed]} onValueChange={(v: any[]) => { if (v[0]) saveCardSettings('system', { tickerSpeed: v[0] }) }}>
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
              <Switch checked={sysOn(key)} aria-label={label}
                onCheckedChange={(v: boolean) => (key === 'showContainers' ? refetch({ [key]: v }) : saveCardSettings('system', { [key]: v }))} />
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
      <Field>
        <FieldLabel htmlFor="sy-mounts">Storage mounts</FieldLabel>
        <Input id="sy-mounts" key={fsMounts} defaultValue={fsMounts} placeholder="/mnt/user, /mnt/cache" spellCheck={false}
          onBlur={(e) => { const v = e.target.value.trim(); if (v !== fsMounts) refetch({ fsMounts: v }) }} />
        <FieldDescription>Comma separated. Empty shows the Unraid array, cache, and disks, or every mount on other hosts.</FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor="sy-iface">Network interface</FieldLabel>
        <Input id="sy-iface" key={iface} defaultValue={iface} placeholder="busiest real interface" spellCheck={false}
          onBlur={(e) => { const v = e.target.value.trim(); if (v !== iface) refetch({ netInterface: v }) }} />
        <FieldDescription>Leave empty to follow whichever interface moves the most traffic.</FieldDescription>
      </Field>
      <FitField cardId="system" />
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
  downloads: { desc: 'The SABnzbd queue with progress and time left.', title: 'Downloads', Body: DownloadsBody, Count: DownloadsCount, Settings: () => <ListCompactSettings cardId="downloads" /> },
  speedtests: { desc: 'Latest download and upload speeds from Speedtest Tracker.', title: 'Speed tests', Body: SpeedtestsBody, Count: SpeedtestsCount, Settings: () => <ListCompactSettings cardId="speedtests" />, HeaderAction: SpeedtestRunButton },
  calendar: { desc: 'Upcoming movie and episode releases, 4K instances included.', title: 'Calendar', Body: CalendarBody, Count: CalendarCount, Settings: CalendarSettings },
  indexers: { desc: 'Prowlarr indexer health and grab counts.', title: 'Indexers', Body: IndexersBody, Count: IndexersCount, Settings: () => <FieldGroup><FitField cardId="indexers" /></FieldGroup>, HeaderAction: IndexersTestButton },
  docker: { desc: 'Your containers, with start, stop, and restart controls.', title: 'Docker', Body: DockerBody, Count: DockerCount, Settings: () => <FieldGroup><FitField cardId="docker" /></FieldGroup> },
  showcase: { desc: 'A rotating full-poster spotlight of upcoming releases or active streams.', title: 'Poster showcase', Body: ShowcaseBody, Count: null, Settings: ShowcaseSettings, refreshTask: 'calendar' },
  iframe: { desc: 'Any web page embedded in a card, set the URL in its settings.', title: 'Web page', Body: IframeBody, Count: null, Settings: IframeSettings, noRefresh: true },
  tmdbReleased: { desc: 'Films in cinemas now, from TMDB, whatever is in your library.', title: 'Recently released', Body: () => <TmdbBody cardId="tmdbReleased" emptyText="Nothing out right now" />, Count: null, Settings: () => <TmdbRegionSettings cardId="tmdbReleased" /> },
  tmdbUpcoming: { desc: 'Films due out soon, from TMDB, whatever is in your library.', title: 'Upcoming movies', Body: () => <TmdbBody cardId="tmdbUpcoming" emptyText="Nothing on the horizon" />, Count: null, Settings: () => <TmdbRegionSettings cardId="tmdbUpcoming" /> },
  tmdbTrending: { desc: 'What the world is watching today or this week, from TMDB.', title: 'Trending', Body: () => <TmdbBody cardId="tmdbTrending" emptyText="Nothing trending yet" />, Count: null, Settings: TmdbTrendingSettings },
  system: { desc: 'CPU, memory, storage, network, disk I/O, top containers, and uptime from Glances.', title: 'System', Body: SystemBody, Count: SystemCount, Settings: SystemSettings },
}
