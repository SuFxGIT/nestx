export async function getConfig(): Promise<any> {
  const res = await fetch('/api/config')
  if (!res.ok) throw new Error('config fetch failed')
  return res.json()
}

// POST /api/config merges only the sections present in the body.
export async function postConfig(sections: Record<string, any>): Promise<any> {
  const res = await fetch('/api/config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(sections),
  })
  if (!res.ok) throw new Error('config save failed')
  return res.json()
}

export async function getData(): Promise<any> {
  const res = await fetch('/api/data')
  if (!res.ok) throw new Error('data fetch failed')
  return res.json()
}

export function runTask(id: string): Promise<any> {
  return fetch(`/api/tasks/${id}/run`, { method: 'POST' }).then((r) => r.json())
}

export function resetTaskStats(): Promise<any> {
  return fetch('/api/tasks/stats/reset', { method: 'POST' }).then((r) => r.json())
}

export function testConnection(service: string, url: string, apiKey: string, username?: string): Promise<any> {
  return fetch('/api/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ service, url, apiKey, username }),
  }).then((r) => r.json())
}

export function requestAction(id: string | number, action: 'approve' | 'decline'): Promise<any> {
  return fetch(`/api/requests/${id}/${action}`, { method: 'POST' }).then((r) => r.json())
}

// Bookmark icons are stored in the data folder, one file per bookmark id.
export async function uploadBookmarkIcon(id: string, file: File): Promise<{ ok: boolean; url?: string; error?: string }> {
  try {
    const res = await fetch(`/api/bookmark-icon/${id}`, {
      method: 'POST',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      body: file,
    })
    if (res.status === 413) return { ok: false, error: 'That image is too large, keep it under 2 MB' }
    return await res.json()
  } catch {
    return { ok: false, error: 'The NestX server is unreachable' }
  }
}

export function dockerAction(id: string, action: 'start' | 'stop' | 'restart'): Promise<any> {
  return fetch(`/api/docker/${id}/${action}`, { method: 'POST' }).then((r) => r.json())
}

export function downloadsAction(action: 'pause' | 'resume'): Promise<any> {
  return fetch(`/api/downloads/${action}`, { method: 'POST' }).then((r) => r.json())
}

export function runSpeedtest(): Promise<any> {
  return fetch('/api/speedtest/run', { method: 'POST' }).then((r) => r.json())
}

export function testAllIndexers(): Promise<any> {
  return fetch('/api/indexers/testall', { method: 'POST' }).then((r) => r.json())
}

// Uploads the raw file; the server sniffs the format and stores it in the data folder.
// Fetches a new dynamic picture for a theme right now; the server stores it
// and points the theme's background at it, the caller reloads the config.
export async function refreshDynamicBackground(theme: string): Promise<{ ok: boolean; error?: string | null }> {
  try {
    const res = await fetch('/api/background/dynamic/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ theme }) })
    return await res.json()
  } catch {
    return { ok: false, error: 'NestX is not reachable' }
  }
}

export async function uploadBackgroundImage(file: File): Promise<{ ok: boolean; url?: string; error?: string }> {
  try {
    const res = await fetch('/api/background', {
      method: 'POST',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      body: file,
    })
    if (res.status === 413) return { ok: false, error: 'That image is too large, keep it under 15 MB' }
    return await res.json()
  } catch {
    return { ok: false, error: 'The NestX server is unreachable' }
  }
}

export function artUrl(thumb: string, w: number, h: number): string {
  return `/api/art?img=${encodeURIComponent(thumb)}&w=${w}&h=${h}`
}
