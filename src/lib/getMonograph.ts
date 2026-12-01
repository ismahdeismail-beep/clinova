import { DrugMonographService } from '../services/drugMonograph.service'
import { dbPromise, MonographCacheEntry } from './localDb'

const CACHE_TTL_DAYS = 30

async function resolveImage(
  query: string,
  categoryName?: string,
): Promise<{ drugId?: string; thumbnailUrl?: string }> {
  const name = (query || categoryName || '').trim()
  if (!name) return {}
  try {
    const match = await DrugMonographService.resolveImageByName(name)
    if (!match) return {}
    return { drugId: match.id, thumbnailUrl: match.thumbnail_url || undefined }
  } catch {
    return {}
  }
}

export async function getMonographCached(
  query: string,
  categoryName?: string,
): Promise<MonographCacheEntry> {
  const key = (query || categoryName || '').trim().toLowerCase()

  if (!key) {
    throw new Error('Invalid query')
  }

  const db = await dbPromise
  const cached = await db.get('monographs', key)

  if (cached) {
    const ageMs = Date.now() - new Date(cached.accessedAt).getTime()
    const isStale = ageMs > CACHE_TTL_DAYS * 24 * 60 * 60 * 1000
    if (!isStale) {
      return cached
    }
  }

  const res = await fetch('/api/gemini/search-drug', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      drugName: query || undefined,
      category: categoryName || undefined,
    }),
  })

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}))
    throw new Error(errorData.error || 'Failed to retrieve drug monograph')
  }

  const data = await res.json()
  const image = await resolveImage(query, categoryName)
  const entry: MonographCacheEntry = {
    key,
    content: data.text,
    source: 'ai-generated',
    accessedAt: new Date().toISOString(),
    savedForOffline: cached?.savedForOffline ?? false,
    drugId: image.drugId,
    thumbnailUrl: image.thumbnailUrl,
  }
  await db.put('monographs', entry)
  return entry
}

export { pinMonograph } from './localDb'

export async function searchCachedMonographs(query: string): Promise<MonographCacheEntry[]> {
  const db = await dbPromise
  const all = await db.getAll('monographs')
  const q = query.trim().toLowerCase()

  return all.filter((m) => m.key.includes(q) || m.content.toLowerCase().includes(q))
}
