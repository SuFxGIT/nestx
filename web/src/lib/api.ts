// Every call to the NestX server. Mutations all go through mutate(), which adds
// the X-NestX header the server requires on every POST/PUT/PATCH/DELETE (C1).
// Errors carry the server's own `error` text when it sent one (C5).

export const UNREACHABLE = "Can't reach the NestX server, check that it is running"

export class ApiError extends Error {
  status: number
  revs: Record<string, number> | null
  constructor(message: string, status: number, revs: Record<string, number> | null = null) {
    super(message)
    this.status = status
    this.revs = revs
  }
}

export function mutate(url: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers)
  headers.set('X-NestX', '1')
  return fetch(url, { method: 'POST', ...init, headers })
}

async function readJson(res: Response): Promise<any> {
  try { return await res.json() } catch { return null }
}

// The answer to a mutation, never thrown: action endpoints already answer
// { ok, error } and the callers render that, so a network fault or a bare
// HTTP error is folded into the same shape.
async function action(url: string, init: RequestInit = {}): Promise<any> {
  let res: Response
  try {
    res = await mutate(url, init)
  } catch {
    return { ok: false, error: UNREACHABLE }
  }
  const body = await readJson(res)
  if (res.ok) return body && typeof body === 'object' ? body : { ok: true }
  return { ...(body && typeof body === 'object' ? body : {}), ok: false, status: res.status, error: (body && body.error) || `NestX answered HTTP ${res.status}, reload the page and try again` }
}

function withTimeout(ms: number): { signal: AbortSignal; done: () => void } {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), ms)
  return { signal: ctrl.signal, done: () => clearTimeout(t) }
}

export async function getConfig(timeoutMs = 8000): Promise<any> {
  const { signal, done } = withTimeout(timeoutMs)
  try {
    const res = await fetch('/api/config', { signal, cache: 'no-store' })
    const body = await readJson(res)
    if (!res.ok || !body || typeof body !== 'object') throw new ApiError((body && body.error) || UNREACHABLE, res.status)
    return body
  } finally {
    done()
  }
}

// POST /api/config merges only the sections present in the body. baseRevs
// names the revision each posted section was edited from (C4); a mismatch is
// a 409 and nothing is saved.
export async function postConfig(sections: Record<string, any>, baseRevs?: Record<string, number>): Promise<any> {
  let res: Response
  try {
    res = await mutate('/api/config', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(baseRevs && Object.keys(baseRevs).length ? { ...sections, baseRevs } : sections),
    })
  } catch {
    throw new ApiError(`Not saved, ${UNREACHABLE.charAt(0).toLowerCase()}${UNREACHABLE.slice(1)}`, 0)
  }
  const body = await readJson(res)
  if (!res.ok) {
    throw new ApiError((body && body.error) || `Not saved, NestX answered HTTP ${res.status}`, res.status, (body && body.revs) || null)
  }
  return body
}

// Fire-and-forget save while the page is going away; keepalive lets the
// request outlive the page, and unlike sendBeacon it can carry the header.
export function postConfigOnExit(sections: Record<string, any>, baseRevs?: Record<string, number>) {
  try {
    mutate('/api/config', {
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(baseRevs && Object.keys(baseRevs).length ? { ...sections, baseRevs } : sections),
    }).catch(() => {})
  } catch {
    // nothing left to tell anyone, the page is closing
  }
}

export async function getData(timeoutMs = 8000): Promise<any> {
  const { signal, done } = withTimeout(timeoutMs)
  try {
    const res = await fetch('/api/data', { signal, cache: 'no-store' })
    if (!res.ok) throw new ApiError(`NestX answered HTTP ${res.status}`, res.status)
    return await res.json()
  } finally {
    done()
  }
}

export function runTask(id: string): Promise<any> {
  return action(`/api/tasks/${id}/run`)
}

export function resetTaskStats(): Promise<any> {
  return action('/api/tasks/stats/reset')
}

// apiKey undefined means "not typed": the server then uses the stored key,
// but only for the stored address (C3).
export function testConnection(service: string, url: string, apiKey?: string, username?: string): Promise<any> {
  const body: any = { service, url }
  if (apiKey !== undefined) body.apiKey = apiKey
  if (username !== undefined) body.username = username
  return action('/api/test', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
}

export function requestAction(id: string | number, kind: 'approve' | 'decline'): Promise<any> {
  return action(`/api/requests/${id}/${kind}`)
}

export const BOOKMARK_ICON_MAX_MB = 2
export const BACKGROUND_MAX_MB = 15

// Bookmark icons are stored in the data folder, one file per bookmark id.
export async function uploadBookmarkIcon(id: string, file: File): Promise<{ ok: boolean; url?: string; error?: string }> {
  const r = await action(`/api/bookmark-icon/${id}`, {
    headers: { 'Content-Type': file.type || 'application/octet-stream' },
    body: file,
  })
  if (!r.ok && r.status === 413) return { ok: false, error: `Upload failed, try a PNG, JPG or WebP under ${BOOKMARK_ICON_MAX_MB} MB` }
  return r
}

export function dockerAction(id: string, kind: 'start' | 'stop' | 'restart'): Promise<any> {
  return action(`/api/docker/${id}/${kind}`)
}

export function downloadsAction(kind: 'pause' | 'resume'): Promise<any> {
  return action(`/api/downloads/${kind}`)
}

export function runSpeedtest(): Promise<any> {
  return action('/api/speedtest/run')
}

export function testAllIndexers(): Promise<any> {
  return action('/api/indexers/testall')
}

// Fetches a new dynamic picture for a theme right now; the server stores it
// and points the theme's background at it, the caller reloads the config.
export function refreshDynamicBackground(theme: string): Promise<{ ok: boolean; error?: string | null }> {
  return action('/api/background/dynamic/refresh', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ theme }) })
}

// Uploads the raw file; the server sniffs the format and stores it in the data folder.
export async function uploadBackgroundImage(file: File): Promise<{ ok: boolean; url?: string; error?: string }> {
  const r = await action('/api/background', {
    headers: { 'Content-Type': file.type || 'application/octet-stream' },
    body: file,
  })
  if (!r.ok && r.status === 413) return { ok: false, error: `Upload failed, try a PNG, JPG or WebP under ${BACKGROUND_MAX_MB} MB` }
  return r
}

export function artUrl(thumb: string, w: number, h: number): string {
  return `/api/art?img=${encodeURIComponent(thumb)}&w=${w}&h=${h}`
}
