import { describe, expect, it } from 'vitest'
import { isApiAuthExempt } from '../apiAuth'

describe('isApiAuthExempt', () => {
  it('allows public, self-authenticating and browser-facing read routes', () => {
    const allowed = [
      '/api/health',
      '/api/ready',
      '/api/whatsapp/webhook',
      '/api/push/daily?secret=abc',
      '/api/notifications/read',
      '/api/images/search?q=paracetamol',
      '/api/drugs/abc/images',
      '/api/gemini/search-drug',
      '/api/ai/skills',
      '/api/library/search?q=aspirin',
      '/api/admin/images/stats',
    ]
    for (const url of allowed) expect(isApiAuthExempt(url)).toBe(true)
  })

  it('still protects privileged service routes', () => {
    const protectedPaths = [
      '/',
      '/api',
      '/api/admin/config',
      '/api/admin/embeddings/reindex',
      '/api/admin/clinical-cases',
      '/api/admin/jobs/enqueue',
      '/api/cloudinary/upload',
      '/api/gemini-extra',
      '/api/imagesecret',
    ]
    for (const url of protectedPaths) expect(isApiAuthExempt(url)).toBe(false)
  })

  it('normalizes query strings and trailing slashes', () => {
    expect(isApiAuthExempt('/api/push/daily/?secret=x')).toBe(true)
    expect(isApiAuthExempt('/api/admin/images/')).toBe(true)
    expect(isApiAuthExempt('')).toBe(false)
  })
})
