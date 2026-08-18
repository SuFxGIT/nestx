import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import {
  useStore, notify, saveAppearance, currentTheme, currentBackground, currentTopbar,
  resolveBackground, applyBackground, THEMES,
} from '@/lib/store'

function ThemeSection() {
  const active = useStore((s) => { s.config.appearance; return currentTheme() })
  return (
    <>
      <h2 className="appearance-h">Theme</h2>
      <p className="integrations-note">Themes restyle everything — dashboard, cards, and these settings pages. Picking one applies and saves it instantly.</p>
      <div className="themes">
        {THEMES.map((t) => (
          <button key={t.id} type="button" className={'theme-card' + (t.id === active ? ' active' : '')} aria-pressed={t.id === active}
            onClick={async () => {
              document.documentElement.dataset.theme = t.id
              if (await saveAppearance({ theme: t.id })) notify(`Theme: ${t.name}`)
            }}>
            <div className="theme-preview" style={{ background: t.sw.bg }}>
              <div className="tp-top" style={{ background: t.sw.surface }}><span className="tp-mark" style={{ color: t.sw.accent }}>N</span></div>
              <div className="tp-card" style={{ background: t.sw.surface }}>
                <span className="tp-line" style={{ background: t.sw.text }} />
                <span className="tp-line short" style={{ background: t.sw.muted }} />
                <span className="tp-prog" style={{ background: t.sw.accent }} />
              </div>
            </div>
            <div className="theme-name">{t.name}{t.id === 'canopy' ? <span className="theme-default">default</span> : null}</div>
            <div className="theme-desc">{t.desc}</div>
            <div className="theme-swatches">
              {Object.values(t.sw).map((c, i) => <span key={i} className="swatch" style={{ background: c }} />)}
            </div>
          </button>
        ))}
      </div>
    </>
  )
}

function BackgroundSection() {
  const saved = useStore((s) => { s.config.appearance; return currentBackground() })
  const [bg, setBg] = useState<any>(null)
  const cur = bg || saved

  const commit = async (next: any) => {
    setBg(next)
    if (await saveAppearance({ background: next })) notify('Background saved')
    applyBackground()
  }

  const preview = resolveBackground(cur) || 'var(--nx-bg)'
  const isImage = cur.type === 'image' && cur.url

  return (
    <div className="appearance-block">
      <h2 className="appearance-h">Background</h2>
      <p className="integrations-note">A color, gradient, or image behind every page — dashboard and settings share it.</p>
      <div className="bg-editor">
        <ToggleGroup value={[cur.type]} onValueChange={(v: any[]) => { if (v[0]) commit({ ...cur, type: v[0] }) }}>
          <ToggleGroupItem value="theme">Theme</ToggleGroupItem>
          <ToggleGroupItem value="color">Color</ToggleGroupItem>
          <ToggleGroupItem value="gradient">Gradient</ToggleGroupItem>
          <ToggleGroupItem value="image">Image</ToggleGroupItem>
        </ToggleGroup>
        <div className="bg-controls">
          {cur.type === 'theme' && <p className="field-hint">Uses the theme’s own background color.</p>}
          {cur.type === 'color' && (
            <div className="field">
              <label>Color</label>
              <input type="color" className="color-input" value={cur.color} aria-label="Background color"
                onChange={(e) => setBg({ ...cur, color: e.target.value })}
                onBlur={(e) => commit({ ...cur, color: e.target.value })} />
            </div>
          )}
          {cur.type === 'gradient' && (
            <>
              <div className="field">
                <label>From</label>
                <input type="color" className="color-input" value={cur.from} aria-label="Gradient start"
                  onChange={(e) => setBg({ ...cur, from: e.target.value })} onBlur={(e) => commit({ ...cur, from: e.target.value })} />
              </div>
              <div className="field">
                <label>To</label>
                <input type="color" className="color-input" value={cur.to} aria-label="Gradient end"
                  onChange={(e) => setBg({ ...cur, to: e.target.value })} onBlur={(e) => commit({ ...cur, to: e.target.value })} />
              </div>
              <div className="field">
                <label>Direction</label>
                <select className="select" aria-label="Gradient direction" value={cur.angle}
                  onChange={(e) => commit({ ...cur, angle: e.target.value })}>
                  <option value="180deg">Top → bottom</option>
                  <option value="90deg">Left → right</option>
                  <option value="135deg">Diagonal ↘</option>
                  <option value="45deg">Diagonal ↗</option>
                </select>
              </div>
            </>
          )}
          {cur.type === 'image' && (
            <>
              <div className="field grow">
                <label>Image URL</label>
                <Input type="url" defaultValue={cur.url} placeholder="https://example.com/wallpaper.jpg" spellCheck={false}
                  onBlur={(e) => commit({ ...cur, url: e.target.value.trim() })} />
              </div>
              <div className="field">
                <label>Opacity</label>
                <div className="range-wrap">
                  <input type="range" className="range" min={10} max={100} step={1} value={cur.opacity}
                    onChange={(e) => { setBg({ ...cur, opacity: Number(e.target.value) }) }}
                    onMouseUp={() => commit({ ...cur })} onTouchEnd={() => commit({ ...cur })} />
                  <span className="range-value">{cur.opacity}%</span>
                </div>
              </div>
              <div className="field">
                <label>Blur</label>
                <div className="range-wrap">
                  <input type="range" className="range" min={0} max={40} step={1} value={cur.blur}
                    onChange={(e) => { setBg({ ...cur, blur: Number(e.target.value) }) }}
                    onMouseUp={() => commit({ ...cur })} onTouchEnd={() => commit({ ...cur })} />
                  <span className="range-value">{cur.blur}px</span>
                </div>
              </div>
              <p className="field-hint">The image loads in your browser, so any URL your devices can reach works.</p>
            </>
          )}
        </div>
        <div className="bg-preview" style={{ background: preview, opacity: isImage ? (cur.opacity ?? 100) / 100 : undefined, filter: isImage && cur.blur ? `blur(${Math.min(8, cur.blur / 3)}px)` : undefined }} />
      </div>
    </div>
  )
}

function TopbarSection() {
  const saved = useStore((s) => { s.config.appearance; return currentTopbar() })
  const [tb, setTb] = useState<any>(null)
  const cur = tb || saved

  const commit = async (next: any) => {
    setTb(next)
    if (await saveAppearance({ topbar: next })) notify('Top bar saved')
  }

  return (
    <div className="appearance-block">
      <h2 className="appearance-h">Top bar</h2>
      <p className="integrations-note">One top bar spans dashboard and settings; this styles it everywhere.</p>
      <div className="bg-editor">
        <ToggleGroup value={[cur.style]} onValueChange={(v: any[]) => { if (v[0]) commit({ ...cur, style: v[0] }) }}>
          <ToggleGroupItem value="theme">Theme</ToggleGroupItem>
          <ToggleGroupItem value="color">Color</ToggleGroupItem>
          <ToggleGroupItem value="transparent">Transparent</ToggleGroupItem>
        </ToggleGroup>
        <div className="bg-controls">
          {cur.style === 'theme' && <p className="field-hint">A translucent strip of the theme’s ground color.</p>}
          {cur.style === 'transparent' && <p className="field-hint">The top bar disappears into the background; only its contents remain.</p>}
          {cur.style === 'color' && (
            <div className="field">
              <label>Color</label>
              <input type="color" className="color-input" value={cur.color} aria-label="Top bar color"
                onChange={(e) => setTb({ ...cur, color: e.target.value })} onBlur={(e) => commit({ ...cur, color: e.target.value })} />
            </div>
          )}
          <div className="field">
            <label>Blur</label>
            <Switch checked={cur.blur} onCheckedChange={(v: boolean) => commit({ ...cur, blur: v })} />
          </div>
        </div>
      </div>
    </div>
  )
}

export function AppearanceTab() {
  return (
    <>
      <ThemeSection />
      <BackgroundSection />
      <TopbarSection />
    </>
  )
}
