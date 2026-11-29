import { useEffect, useState } from 'react'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from '@/lib/utils'
import { uploadBackgroundImage, refreshDynamicBackground, BACKGROUND_MAX_MB } from '@/lib/api'
import { RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  useStore, shallowEqual, setTheme, saveThemeAppearance, currentTheme, currentBackground, currentTopbar, currentCardLook,
  resolveBackground, previewAppearance, themeAppearance, themeBgDefaults, THEMES, DYNAMIC_SOURCES, WALLHAVEN_CATEGORIES, reloadConfig, notify, adoptRevs,
  currentProgressLook, saveProgressLook, PROGRESS_STYLES, PROGRESS_THICKNESS, PROGRESS_COLORS,
} from '@/lib/store'
import { Chip, CompactRow, ListRow, ProgressBar } from '@/components/anatomy'

function ThemeSection() {
  const active = useStore(() => currentTheme())
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Theme</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">
          {THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={t.id === active}
              className={cn(
                'flex flex-col gap-1.5 rounded-lg border p-2 text-left transition-colors',
                t.id === active ? 'border-primary ring-primary/30 ring-2' : 'hover:border-input',
              )}
              onClick={() => setTheme(t.id)}
            >
              <div className="flex items-center gap-2 text-[13px] font-medium">
                {t.name}
                {t.id === 'slate' ? <span className="text-muted-foreground rounded-full border px-2 font-mono text-[10px]">default</span> : null}
              </div>
              <div className="text-muted-foreground text-xs">{t.desc}</div>
              <div className="flex gap-1.5">
                {Object.values(t.sw).map((c, i) => (
                  <span key={i} className="size-3 rounded-full border border-white/20" style={{ background: c }} />
                ))}
              </div>
            </button>
          ))}
        </div>
      </CardContent>
    </Card>
  )
}

// Base UI reports a one-thumb slider as a plain number, so every handler normalizes
// first: reading v[0] off a number yields undefined, which blanks the thumb.
function scalar(v: number | readonly number[]): number {
  return Array.isArray(v) ? v[0] : (v as number)
}

function num(v: any, fallback: number): number {
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}

// hideLabel is for swatches that sit inside a Field which already names them:
// the label stays as the accessible name, it just stops being drawn twice.
function ColorSwatchInput({ id, label, hideLabel, value, onCommit, onPreview }: { id: string; label: string; hideLabel?: boolean; value: string; onCommit: (v: string) => void; onPreview?: (v: string) => void }) {
  const [local, setLocal] = useState<string | null>(null)
  return (
    <Field className="w-fit">
      {hideLabel ? null : <FieldLabel htmlFor={id}>{label}</FieldLabel>}
      {/* Field stretches its direct children to full width, which would size the swatch
          to the label text, so the input sits inside a wrapper and keeps its own size. */}
      <div>
        <input
          id={id}
          type="color"
          value={local ?? value}
          aria-label={label}
          className="border-input h-8 w-12 cursor-pointer rounded-md border bg-transparent p-1"
          onChange={(e) => { setLocal(e.target.value); onPreview?.(e.target.value) }}
          onBlur={(e) => { onCommit(e.target.value); setLocal(null) }}
        />
      </div>
    </Field>
  )
}

// Both cards say which theme they belong to, and offer to take the other theme's
// settings over, which is the usual answer to wanting one look on both.
function ThemeScope({ title, section }: { title: string; section: 'background' | 'topbar' | 'card' }) {
  const theme = useStore(() => currentTheme())
  const name = THEMES.find((t) => t.id === theme)?.name || theme
  const other = THEMES.find((t) => t.id !== theme)
  return (
    <CardHeader>
      <CardTitle>{title} <span className="text-muted-foreground font-normal">· {name}</span></CardTitle>
      {other ? (
        <CardAction>
          <Button variant="outline" size="sm" title={`Take ${other.name}'s ${title.toLowerCase()} for ${name}`}
            onClick={() => saveThemeAppearance({ [section]: themeAppearance(other.id)[section] })}>
            Copy from {other.name}
          </Button>
        </CardAction>
      ) : null}
    </CardHeader>
  )
}

function BackgroundSection() {
  // preview-aware: currentBackground() already merges the in-flight preview, so
  // the section, the page, and the mini preview all follow the same value
  const cur = useStore(() => currentBackground(), shallowEqual)
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState('')
  // the server fetches the picture before it answers, so the switch waits
  const [fetching, setFetching] = useState(false)
  const dyn = cur.dynamic || { enabled: false, source: 'bing', category: 'landscape' }
  const info = cur.dynamicInfo || null
  const commitDynamic = async (next: any) => {
    setFetching(true)
    // a failed save reports itself on the status line
    try { await saveThemeAppearance({ background: { ...cur, dynamic: { ...dyn, ...next } } }) } finally { setFetching(false) }
  }
  const newPicture = async () => {
    setFetching(true)
    try {
      const r: any = await refreshDynamicBackground(currentTheme())
      adoptRevs(r.revs)
      await reloadConfig()
      if (!r.ok) notify(`No new picture: ${r.error || 'the picture source did not answer, try again later or pick another source'}`, 'error')
      else notify('New background picture loaded', 'ok')
    } catch {
      notify('No new picture, reload the page and try again', 'error')
    } finally { setFetching(false) }
  }

  const commit = async (next: any) => {
    await saveThemeAppearance({ background: next })
  }
  const live = (next: any) => previewAppearance({ background: next })
  const defaults = themeBgDefaults()

  const preview = resolveBackground(cur) || 'var(--nx-bg)'
  const isImage = cur.type === 'image' && cur.url

  return (
    <Card size="sm">
      <ThemeScope title="Background" section="background" />
      <CardContent className="flex flex-col gap-3">
        <ToggleGroup variant="outline" size="sm" value={[cur.type]} onValueChange={(v: any[]) => { if (v[0]) commit({ ...cur, type: v[0] }) }}>
          <ToggleGroupItem value="theme">Theme</ToggleGroupItem>
          <ToggleGroupItem value="color">Color</ToggleGroupItem>
          <ToggleGroupItem value="gradient">Gradient</ToggleGroupItem>
          <ToggleGroupItem value="image">Image</ToggleGroupItem>
        </ToggleGroup>

        {cur.type === 'theme' && null}
        {cur.type === 'color' && (
          <div className="flex flex-wrap items-end gap-3">
            <ColorSwatchInput id="bg-color" label="Color" value={cur.color} onCommit={(v) => commit({ ...cur, color: v })} onPreview={(v) => live({ ...cur, color: v })} />
            <Button variant="ghost" size="icon-sm" title="Reset to the theme's default color" aria-label="Reset to the theme's default color"
              disabled={cur.color === defaults.color}
              onClick={() => commit({ ...cur, color: defaults.color })}>
              <RotateCcw />
            </Button>
          </div>
        )}
        {cur.type === 'gradient' && (
          <div className="flex flex-wrap items-end gap-4">
            <ColorSwatchInput id="bg-from" label="From" value={cur.from} onCommit={(v) => commit({ ...cur, from: v })} onPreview={(v) => live({ ...cur, from: v })} />
            <ColorSwatchInput id="bg-to" label="To" value={cur.to} onCommit={(v) => commit({ ...cur, to: v })} onPreview={(v) => live({ ...cur, to: v })} />
            <Field className="w-44">
              <FieldLabel>Direction</FieldLabel>
              <Select
                items={{ '180deg': 'Top → bottom', '90deg': 'Left → right', '135deg': 'Diagonal ↘', '45deg': 'Diagonal ↗' }}
                value={cur.angle}
                onValueChange={(v: any) => commit({ ...cur, angle: v })}
              >
                <SelectTrigger className="w-full" aria-label="Gradient direction"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="180deg">Top → bottom</SelectItem>
                    <SelectItem value="90deg">Left → right</SelectItem>
                    <SelectItem value="135deg">Diagonal ↘</SelectItem>
                    <SelectItem value="45deg">Diagonal ↗</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
            <Button variant="ghost" size="icon-sm" title="Reset to the theme's default gradient" aria-label="Reset to the theme's default gradient"
              disabled={cur.from === defaults.from && cur.to === defaults.to}
              onClick={() => commit({ ...cur, from: defaults.from, to: defaults.to })}>
              <RotateCcw />
            </Button>
          </div>
        )}
        {cur.type === 'image' && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-[13px] font-medium">Pick a picture for me</div>
                <p className="text-muted-foreground text-xs">Replaced by the Background picture task</p>
              </div>
              <Switch checked={dyn.enabled} disabled={fetching} onCheckedChange={(v: boolean) => commitDynamic({ enabled: v })} />
            </div>
            {dyn.enabled ? (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-end gap-4">
                  <Field className="w-fit">
                    <FieldLabel>Source</FieldLabel>
                    <ToggleGroup variant="outline" size="sm" value={[dyn.source]} onValueChange={(v: any[]) => { if (v[0]) commitDynamic({ source: v[0] }) }}>
                      {DYNAMIC_SOURCES.map(([v, label]) => <ToggleGroupItem key={v} value={v} disabled={fetching}>{label}</ToggleGroupItem>)}
                    </ToggleGroup>
                  </Field>
                  {dyn.source === 'wallhaven' ? (
                    <Field className="w-44">
                      <FieldLabel>Category</FieldLabel>
                      <Select items={Object.fromEntries(WALLHAVEN_CATEGORIES)} value={dyn.category} onValueChange={(v: any) => { if (v) commitDynamic({ category: v }) }}>
                        <SelectTrigger className="w-full" aria-label="Wallpaper category" disabled={fetching}><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            {WALLHAVEN_CATEGORIES.map(([v, label]) => <SelectItem key={v} value={v}>{label}</SelectItem>)}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    </Field>
                  ) : null}
                  <Button variant="outline" size="sm" disabled={fetching} onClick={newPicture}>
                    <RotateCcw data-icon="inline-start" />{fetching ? 'Fetching…' : 'New picture now'}
                  </Button>
                </div>
                {fetching || info?.error || info?.credit ? (
                  <FieldDescription>
                    {fetching ? 'Fetching…'
                      : info?.error ? <span className="text-destructive">{info.error}</span>
                      : <>{info.link ? <a className="underline" href={info.link} target="_blank" rel="noopener">{info.credit}</a> : info.credit}{info.fetchedAt ? `, ${new Date(info.fetchedAt).toLocaleDateString()}` : ''}</>}
                  </FieldDescription>
                ) : null}
              </div>
            ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="bg-url">Image URL</FieldLabel>
                <Input id="bg-url" key={cur.url} type="url" defaultValue={cur.url} placeholder="https://example.com/wallpaper.jpg" spellCheck={false}
                  onBlur={(e) => commit({ ...cur, url: e.target.value.trim() })} />
              </Field>
              <Field>
                <FieldLabel htmlFor="bg-file">Or upload an image</FieldLabel>
                <Input id="bg-file" type="file" accept="image/*" disabled={uploading}
                  onChange={async (e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ''
                    if (!file) return
                    setUploadError('')
                    if (file.size > BACKGROUND_MAX_MB * 1024 * 1024) {
                      setUploadError(`That image is too large, try a PNG, JPG or WebP under ${BACKGROUND_MAX_MB} MB`)
                      return
                    }
                    setUploading(true)
                    let result: { ok: boolean; url?: string; error?: string }
                    try { result = await uploadBackgroundImage(file) } finally { setUploading(false) }
                    adoptRevs((result as any).revs)
                    if (result.ok && result.url) commit({ ...cur, url: result.url })
                    else setUploadError(result.error || `Upload failed, try a PNG, JPG or WebP under ${BACKGROUND_MAX_MB} MB`)
                  }} />
                {uploading ? <FieldDescription>Uploading…</FieldDescription> : null}
                {uploadError ? <p className="text-destructive text-sm" role="alert">{uploadError}</p> : null}
              </Field>
            </div>
            )}
            <Field>
              <FieldLabel>Color behind the image</FieldLabel>
              <div className="flex items-end gap-3">
                <ToggleGroup variant="outline" size="sm" value={[cur.imageBg ? 'custom' : 'theme']}
                  onValueChange={(v: any[]) => {
                    if (!v[0]) return
                    commit({ ...cur, imageBg: v[0] === 'custom' ? (cur.imageBg || defaults.color) : '' })
                  }}>
                  <ToggleGroupItem value="theme">Theme</ToggleGroupItem>
                  <ToggleGroupItem value="custom">Custom</ToggleGroupItem>
                </ToggleGroup>
                {cur.imageBg ? (
                  <ColorSwatchInput id="bg-under" label="Color behind the image" hideLabel value={cur.imageBg}
                    onCommit={(v) => commit({ ...cur, imageBg: v })}
                    onPreview={(v) => live({ ...cur, imageBg: v })} />
                ) : null}
              </div>
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel>Opacity <span className="text-muted-foreground font-mono text-xs">{num(cur.opacity, 100)}%</span></FieldLabel>
                <Slider min={10} max={100} step={1} value={num(cur.opacity, 100)}
                  onValueChange={(v: any) => live({ ...cur, opacity: scalar(v) })}
                  onValueCommitted={(v: any) => commit({ ...cur, opacity: scalar(v) })} />
              </Field>
              <Field>
                <FieldLabel>Blur <span className="text-muted-foreground font-mono text-xs">{num(cur.blur, 0)}px</span></FieldLabel>
                <Slider min={0} max={40} step={1} value={num(cur.blur, 0)}
                  onValueChange={(v: any) => live({ ...cur, blur: scalar(v) })}
                  onValueCommitted={(v: any) => commit({ ...cur, blur: scalar(v) })} />
              </Field>
            </div>
          </div>
        )}
        <div
          className="h-20 rounded-lg border"
          style={{
            background: preview,
            opacity: isImage ? (cur.opacity ?? 100) / 100 : undefined,
            filter: isImage && cur.blur ? `blur(${Math.min(8, cur.blur / 3)}px)` : undefined,
            backgroundSize: isImage ? 'cover' : undefined,
            backgroundPosition: 'center',
          }}
        />
      </CardContent>
    </Card>
  )
}

function TopbarSection() {
  const cur = useStore(() => currentTopbar(), shallowEqual)

  const commit = async (next: any) => {
    await saveThemeAppearance({ topbar: next })
  }

  return (
    <Card size="sm">
      <ThemeScope title="Top bar" section="topbar" />
      <CardContent className="flex flex-col gap-3">
        <ToggleGroup variant="outline" size="sm" value={[cur.style]} onValueChange={(v: any[]) => { if (v[0]) commit({ ...cur, style: v[0] }) }}>
          <ToggleGroupItem value="theme">Theme</ToggleGroupItem>
          <ToggleGroupItem value="color">Color</ToggleGroupItem>
          <ToggleGroupItem value="transparent">Transparent</ToggleGroupItem>
        </ToggleGroup>
        {cur.style === 'color' && (
          <ColorSwatchInput id="tb-color" label="Color" value={cur.color} onCommit={(v) => commit({ ...cur, color: v })}
            onPreview={(v) => previewAppearance({ topbar: { ...cur, color: v } })} />
        )}
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-[13px] font-medium">Blur</div>
          </div>
          <Switch checked={cur.blur} onCheckedChange={(v: boolean) => commit({ ...cur, blur: v })} />
        </div>
      </CardContent>
    </Card>
  )
}

// A sample card on the current background: the settings page has no real
// cards, so without this the slider changes nothing the eye can see. The card
// surfaces use the same --nx-card-alpha mix as the dashboard, and the background
// follows any in-flight background preview too.
function CardPreview() {
  const bg = useStore(() => currentBackground(), shallowEqual)
  const isImage = bg.type === 'image' && !!bg.url
  return (
    <div className="ap-preview" aria-hidden style={{ background: isImage ? (bg.imageBg || 'var(--nx-bg)') : undefined }}>
      <div className="ap-preview-bg" style={{
        background: resolveBackground(bg) || 'var(--nx-bg)',
        opacity: isImage ? num(bg.opacity, 100) / 100 : undefined,
        filter: isImage && bg.blur ? `blur(${Math.min(8, bg.blur / 3)}px)` : undefined,
      }} />
      <div className="ap-card">
        <div className="ap-card-head">
          <span className="widget-title">Active streams</span>
          <span className="widget-count">2 · 18 Mbps</span>
        </div>
        <div className="ap-card-body">
          <div className="ap-row"><span className="truncate">Severance · S02E03</span><span className="chip">Direct Play</span></div>
          <div className="ap-row"><span className="truncate">Dune: Part Two</span><span className="chip">Transcode</span></div>
        </div>
      </div>
    </div>
  )
}

function CardsSection() {
  const cur = useStore(() => currentCardLook(), shallowEqual)
  const transparency = 100 - num(cur.opacity, 100)
  return (
    <Card size="sm">
      <ThemeScope title="Cards" section="card" />
      <CardContent className="flex flex-col gap-3">
        <Field>
          <FieldLabel>Transparency <span className="text-muted-foreground font-mono text-xs">{transparency}%</span></FieldLabel>
          <Slider min={0} max={90} step={1} value={transparency}
            onValueChange={(v: any) => previewAppearance({ card: { ...cur, opacity: 100 - scalar(v) } })}
            onValueCommitted={(v: any) => saveThemeAppearance({ card: { ...cur, opacity: 100 - scalar(v) } })} />
        </Field>
        <Field>
          <FieldLabel>Blur <span className="text-muted-foreground font-mono text-xs">{num(cur.blur, 0)}px</span></FieldLabel>
          <Slider min={0} max={30} step={1} value={num(cur.blur, 0)}
            onValueChange={(v: any) => previewAppearance({ card: { ...cur, blur: scalar(v) } })}
            onValueCommitted={(v: any) => saveThemeAppearance({ card: { ...cur, blur: scalar(v) } })} />
          <FieldDescription>Needs some transparency</FieldDescription>
        </Field>
        <CardPreview />
      </CardContent>
    </Card>
  )
}

// Real rows with real bars, so every knob (including Fill, which restyles the
// row itself) shows on a page that has no cards of its own. One big bar with
// its percent, one slim bar, and one usage bar so the vibrant scale's direction
// reads.
function ProgressPreview() {
  return (
    <div className="ap-preview" aria-hidden>
      <div className="ap-card">
        <div className="ap-card-body">
          <ListRow fallbackChar="S" title="Severance · S02E03" subLeft="alice"
            subCenter={<ProgressBar progress={62} pct />}
            subRight={<span className="stream-time">36:12 / 58:20</span>} />
          <ListRow fallbackChar="D" title="Dune: Part Two" titleRight={<Chip>Downloading</Chip>} subLeft="9.4 GB of 41 GB"
            subCenter={<ProgressBar progress={24} slim />}
            subRight={<Chip>12m</Chip>} />
          <div className="stream compact">
            <CompactRow primary="Memory" badges={<span className="c-pct">91%</span>} />
            <ProgressBar progress={91} slim invert />
          </div>
        </div>
      </div>
    </div>
  )
}

function progressSwatch(preset: { id: string; swatch: string[] }, look: any): string {
  if (preset.id === 'custom') return look.customColor
  return `linear-gradient(90deg, ${preset.swatch.join(', ')})`
}

function ProgressSection() {
  const cur = useStore(() => currentProgressLook(), shallowEqual)
  const commit = (patch: any) => saveProgressLook(patch)

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Progress bars</CardTitle>
        <CardDescription>One look for every bar on every card.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-6">
          <Field className="w-fit">
            <FieldLabel>Style</FieldLabel>
            <ToggleGroup variant="outline" size="sm" value={[cur.style]} onValueChange={(v: any[]) => { if (v[0]) commit({ style: v[0] }) }}>
              {PROGRESS_STYLES.map((s) => <ToggleGroupItem key={s.id} value={s.id}>{s.name}</ToggleGroupItem>)}
            </ToggleGroup>
          </Field>
          <Field className="w-fit">
            <FieldLabel>Thickness</FieldLabel>
            <ToggleGroup variant="outline" size="sm" value={[cur.thickness]} onValueChange={(v: any[]) => { if (v[0]) commit({ thickness: v[0] }) }}>
              {PROGRESS_THICKNESS.map((t) => <ToggleGroupItem key={t.id} value={t.id}>{t.name}</ToggleGroupItem>)}
            </ToggleGroup>
          </Field>
        </div>
        <Field>
          <FieldLabel>Color</FieldLabel>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">
            {PROGRESS_COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={c.id === cur.color}
                className={cn(
                  'flex flex-col gap-1.5 rounded-lg border p-2 text-left transition-colors',
                  c.id === cur.color ? 'border-primary ring-primary/30 ring-2' : 'hover:border-input',
                )}
                onClick={() => commit({ color: c.id })}
              >
                <div className="text-[13px] font-medium">{c.name}</div>
                <div className="text-muted-foreground text-xs">{c.desc}</div>
                <span className="ap-pb-swatch" style={{ background: progressSwatch(c, cur) }} />
              </button>
            ))}
          </div>
        </Field>
        {cur.color === 'custom' && (
          <ColorSwatchInput id="pb-color" label="Custom color" value={cur.customColor} onCommit={(v) => commit({ customColor: v })}
            onPreview={(v) => previewAppearance({ progress: { ...cur, customColor: v } })} />
        )}
        <Field>
          <FieldLabel>Opacity <span className="text-muted-foreground font-mono text-xs">{num(cur.opacity, 100)}%</span></FieldLabel>
          <Slider min={10} max={100} step={1} value={num(cur.opacity, 100)}
            onValueChange={(v: any) => previewAppearance({ progress: { ...cur, opacity: scalar(v) } })}
            onValueCommitted={(v: any) => commit({ opacity: scalar(v) })} />
          <FieldDescription>Fill reads best around 25 to 40%</FieldDescription>
        </Field>
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-[13px] font-medium">Glow</div>
            <div className="text-muted-foreground text-xs">A soft halo in the bar's own color</div>
          </div>
          <Switch checked={!!cur.glow} onCheckedChange={(v: boolean) => commit({ glow: v })} />
        </div>
        <ProgressPreview />
      </CardContent>
    </Card>
  )
}

export function AppearanceTab() {
  // leaving the tab drops any half-adjusted preview back to the saved look
  useEffect(() => () => previewAppearance(null), [])
  return (
    <>
      <ThemeSection />
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <BackgroundSection />
        <div className="flex flex-col gap-4">
          <TopbarSection />
          <CardsSection />
          <ProgressSection />
        </div>
      </div>
    </>
  )
}
